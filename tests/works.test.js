import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Nav } from '../src/nav.js'
import {
  initWorks,
  checkWork,
  remainingMaterial,
  submitWorks,
  updateWorks,
  runWork,
  damageWorks,
  netDefense,
} from '../src/works.js'
import { buildWorks } from '../src/worksView.js'

const stock = { kind: 'wall', x: -3, z: 0, tx: 3, tz: 0 }
function sandbox() {
  const s = {
    t: 0,
    tick: 0,
    bases: [
      { x: -30, z: 0 },
      { x: 30, z: 0 },
    ],
    objectives: [{ x: 0, z: 20 }],
    map: { obstacles: [], bridges: [] },
    intel: [[], []],
    smokes: [],
    craters: [],
    orders: [{ forward: true }, { forward: true }],
    units: [],
    effects: [],
    fx(type) {
      this.effects.push({ type })
    },
  }
  for (const side of [0, 1])
    s.units.push({
      side,
      id: side + 1,
      x: side ? 25 : -8,
      z: 0,
      role: 'engineer',
      name: '工兵',
      n: 3,
      training: 1,
      morale: 1,
      link: 1,
      load: 0.3,
      suppression: 0,
      seen: [],
      fatigue: 0,
    })
  initWorks(s)
  s.nav = new Nav(s)
  return s
}
function advance(s, seconds) {
  for (let i = 0; i < seconds * 10; i++) {
    s.t = ++s.tick / 10
    s.nav.update()
    updateWorks(s)
    for (const u of s.units) runWork(s, u, 0.1)
  }
}
function completed(s, kind, side = 0, order = stock) {
  submitWorks(s, side, [{ ...order, kind }])
  const w = s.works.at(-1)
  Object.assign(w, { status: 'done', progress: 1 })
  s.workRevision++
  s.nav.update()
  return w
}
test('施工标线校验场地、长度、交叉、材料、桥面、出生区与功能节点，预览不改变库存', () => {
  const s = sandbox()
  assert(checkWork(s, 0, stock).ok)
  for (const order of [
    { tx: -1 },
    { tx: 16 },
    { x: -31, tx: -24 },
    { z: 21, tz: 21 },
    { x: NaN },
    { z: 90, tz: 90 },
  ])
    assert(!checkWork(s, 0, { ...stock, ...order }).ok)
  const cross = { kind: 'trench', x: 0, z: -3, tx: 0, tz: 3 }
  assert(!checkWork(s, 0, cross, [stock]).ok)
  assert(checkWork(s, 0, { ...cross, kind: 'net' }, [stock]).ok)
  s.map.bridges = [{ x: 0, z: 0, w: 5, d: 10 }]
  assert(!checkWork(s, 0, stock).ok)
  s.map.bridges = []
  s.map.obstacles.push({ x: 0, z: 1.4, w: 3, d: 1, hp: 80 })
  assert(checkWork(s, 0, stock).ok)
  assert(!checkWork(s, 0, { ...stock, kind: 'barrier' }).ok)
  assert.equal(remainingMaterial(s, 0, [stock]), 48 - checkWork(s, 0, stock).cost)
  assert.deepEqual(s.material, [48, 48])
  s.material[0] = 2
  submitWorks(s, 0, [stock])
  assert.equal(s.works.length, 0)
  assert.equal(s.material[0], 2)
  assert(s.events.some((e) => e.kind === 'reject'))
})
for (const side of [0, 1])
  test((side ? '东' : '西') + '侧需要到场动工、双手占用，受压中止后保留进度，竣工才有定向掩护', () => {
    const s = sandbox(),
      u = s.units[side]
    u.x = -8
    s.units[1 - side].x = 30
    submitWorks(s, side, [stock])
    const [w] = s.works,
      cost = w.cost
    advance(s, 1)
    assert.equal(w.progress, 0)
    assert.equal(w.status, 'moving')
    advance(s, 2)
    assert(w.progress > 0 && w.progress < 1)
    assert.equal(u.action.id, 'construct')
    assert.equal(u.action.hands, 2)
    const p = { x: 0, z: 1 },
      a = { x: 0, z: -5 }
    assert.equal(s.nav.cover(p, a), 0)
    u.suppression = 0.9
    const prior = w.progress
    advance(s, 2)
    assert.equal(w.status, 'paused')
    assert.equal(w.progress, prior)
    assert.equal(u.constructId, null)
    assert(!u.action)
    u.suppression = 0
    advance(s, 14)
    assert.equal(w.status, 'done')
    assert.equal(s.material[side], 48 - cost)
    assert(s.nav.cover(p, a) > 0.65)
    assert.equal(s.nav.cover(p, { x: 0, z: 5 }), 0)
    assert(s.traces.some((t) => t.kind === 'noise'))
    assert(s.events.some((e) => e.kind === 'interrupt' && e.chain === 'work-' + w.id))
    damageWorks(s, { x: 0, z: 0 }, 4, 200)
    s.nav.update()
    assert.equal(w.status, 'destroyed')
    assert.equal(s.nav.cover(p, a), 0)
  })
test('撤销工单仅返还未使用的材料，重复撤单和跨阵营撤单无效', () => {
  const s = sandbox()
  submitWorks(s, 0, [stock])
  advance(s, 4)
  const w = s.works[0],
    cancel = { cancel: w.id }
  assert(w.progress > 0 && w.progress < 1)
  const expect = 48 - w.cost + Math.floor(w.cost * (1 - w.progress))
  assert.equal(remainingMaterial(s, 0, [cancel, cancel]), expect)
  submitWorks(s, 1, [cancel])
  assert.equal(w.status, 'building')
  submitWorks(s, 0, [cancel, cancel])
  assert.equal(s.material[0], expect)
  assert.equal(s.units[0].constructId, null)
  assert(!s.units[0].action)
})
test('斜向拒马让车辆重规划，同时保留步行通路，未侦知时不在对方预览泄露路障', () => {
  const s = sandbox()
  const start = { x: -5, z: 5 },
    end = { x: 5, z: -5 }
  const v = { ...start, n: 1, role: 'apc', side: 1 }
  const before = s.nav.plan(v, end)
  const w = completed(s, 'barrier', 0, { x: -4, z: -4, tx: 4, tz: 4 })
  assert(!s.nav.clear(start, end, 1.46))
  assert(s.nav.clear(start, end, 0.33))
  assert.deepEqual(s.nav.plan(v, end), before)
  v.side = 0
  const path = s.nav.plan(v, end)
  assert.deepEqual(path.at(-1), end)
  let p = start
  for (const q of path) {
    assert(s.nav.clear(p, q, 1.46))
    p = q
  }
  assert.notDeepEqual(path, before)
  damageWorks(s, { x: 0, z: 0 }, 3, 120)
  s.nav.update()
  assert.equal(w.status, 'destroyed')
  assert(s.nav.clear(start, end, 1.46))
})
test('新建堑壕可通行并提供低姿掩护，网下 FPV 被拦截但消耗网具耐久', () => {
  const s = sandbox()
  completed(s, 'trench')
  const p = { x: 1, z: 0.3 }
  assert(s.nav.inTrench(p))
  assert(!s.nav.inTrench({ x: 1, z: 2 }))
  assert(s.nav.cover(p) > 0.7)
  assert(s.nav.clear(p, stock))
  const net = completed(s, 'net')
  const a = { p, type: 'fpv', origin: s.units[1] }
  assert(!netDefense(s, { ...a, p: { x: 0, z: 5 } }))
  assert(!netDefense(s, { ...a, type: 'mortar' }))
  assert(netDefense(s, a))
  assert(net.hp > 0 && net.hp < 72)
  assert(netDefense(s, a))
  assert.equal(net.status, 'destroyed')
  assert(!netDefense(s, a))
  assert(s.traces.some((t) => t.kind === 'fpv'))
})
test('3D 工事逐段长出，只绘制可见敌段，销毁后释放网格', () => {
  for (const kind of ['net', 'trench', 'wall', 'barrier']) {
    const s = sandbox(),
      scene = new T.Scene(),
      view = buildWorks(scene)
    const w = completed(s, kind, 1)
    view.sync(s, () => false)
    let visible = 0
    scene.traverseVisible((o) => {
      if (o.isInstancedMesh) visible++
    })
    assert.equal(visible, 0)
    view.sync(s, () => true)
    scene.traverseVisible((o) => {
      if (!o.isInstancedMesh) return
      assert(o.instanceMatrix.array.every(Number.isFinite))
      visible++
    })
    assert(visible)
    w.status = 'destroyed'
    view.sync(s)
    assert.equal(scene.children[0].children.length, 0)
    view.dispose()
    assert.equal(scene.children.length, 0)
  }
})
