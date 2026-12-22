import test from 'node:test'
import assert from 'node:assert/strict'
import { Nav, navigation } from '../src/nav.js'
import { makeMap } from '../src/map.js'
import { objectives, chart } from '../src/chart.js'
import { theaters } from '../src/ui.js'
import { quarryFeature, rim } from '../src/quarryArt.js'

test('采石场 · 地形遮蔽与地图简报一致，重开恢复场景', () => {
  const map = makeMap(0, 'quarry')
  assert.deepEqual(
    objectives({ map }).map((o) => o.name),
    theaters.quarry.points,
  )
  const nav = new Nav({ map, units: [], craters: [], smokes: [] })
  assert.equal(nav.los({ x: -27, z: -3 }, { x: -27, z: -24 }), false)
  assert.equal(nav.los({ x: -47, z: 0 }, { x: 47, z: 0 }), true)
  map.sites[0][0] += 1
  map.obstacles.find((o) => o.kind === 'crusher').hp = 0
  const fresh = makeMap(0, 'quarry')
  assert.notEqual(fresh.sites[0][0], map.sites[0][0])
  assert.ok(fresh.obstacles.find((o) => o.kind === 'crusher').hp > 0)
})

test('采石场 · 双方基地到各节点及节点之间均允许步兵、担架、装甲和拖车双向通行', () => {
  const wrecks = [
    [-16, 6],
    [1, -5],
    [18, -5],
    [-31, 9],
    [-9, 21],
    [30, 15],
  ].map(([x, z], id) => ({ id, x, z, disabled: true, role: 'apc' }))
  for (let stage = 0; stage <= 2; stage++) {
    const map = makeMap(stage, 'quarry'),
      nav = new Nav({ map, units: wrecks, craters: [], smokes: [] })
    const endpoints = map.sites
      .map(([x, z]) => ({ x, z }))
      .concat([
        { x: -47, z: 0 },
        { x: 47, z: 0 },
      ])
    for (const a of endpoints)
      for (const b of endpoints)
        if (a !== b)
          for (const [type, r] of Object.entries(navigation.width)) {
            const u = {
              ...a,
              role: type === 'armor' ? 'supply' : type === 'trailer' ? 'tow' : 'rifle',
              side: Number(a.x > 0),
              towId: type === 'trailer' ? 8 : null,
            }
            const route = nav.plan(u, b, r)
            let p = a
            for (const next of route) {
              assert.ok(nav.clear(p, next, r))
              p = next
            }
            assert.ok(Math.hypot(p.x - b.x, p.z - b.z) < 0.05, JSON.stringify({ stage, type, a, b, p }))
          }
  }
})

test('采石场 · 高低画质均生成完整且有效的台阶、设备、天线和远景', () => {
  const map = makeMap(0, 'quarry')
  const random = (lo = 0, hi = 1) => lo + (hi - lo) * 0.76
  const counts = [false, true].map((low) => {
    let count = 0
    const record = (...args) => {
      assert.ok(args.flat().every(Number.isFinite))
      count++
    }
    const g = { box: record, face: record, rod: record }
    const built = new Set()
    for (const o of map.obstacles) {
      const before = count
      if (quarryFeature(g, o, random, low)) {
        built.add(o.kind)
        assert.ok(count > before)
      }
    }
    assert.deepEqual(built, new Set(['bench', 'mast', 'crusher', 'scales']))
    const before = count
    rim(g, random, low)
    assert.ok(count > before)
    return count
  })
  assert.ok(counts[1] < counts[0])
})

test('采石场 · 战报时间轴只绘制当时可用的节点状态', (t) => {
  const texts = []
  function canvas() {
    const el = { clientWidth: 550, clientHeight: 340 }
    const context = new Proxy(
      {
        canvas: el,
        fillText(v) {
          texts.push(v)
        },
        createRadialGradient() {
          return { addColorStop() {} }
        },
      },
      { get: (o, k) => o[k] ?? (() => {}) },
    )
    el.getContext = () => context
    return el
  }
  globalThis.document = { createElement: canvas }
  globalThis.window = { devicePixelRatio: 1 }
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
  })
  const el = canvas(),
    map = makeMap(0, 'quarry')
  const sim = { map, objectives: objectives({ map }).map((o) => ({ ...o, status: '终局' })) }
  const history = [
    { t: 3, nodes: [{ code: 'A', label: '通信', status: '排险' }] },
    { t: 30, nodes: [{ code: 'A', label: '通信', status: '联网', online: true }] },
  ]
  function replay(until) {
    texts.length = 0
    chart(el, 'report', sim, { history, nodes: history[1].nodes, until })
    return texts.join(' ')
  }
  assert.doesNotMatch(replay(0), /排险|联网|终局/)
  assert.match(replay(20), /通信.*排险/)
  assert.doesNotMatch(replay(20), /联网|终局/)
  assert.match(replay(30), /通信.*联网/)
  assert.doesNotMatch(replay(30), /排险|终局/)
})
