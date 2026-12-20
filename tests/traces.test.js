import test from 'node:test'
import assert from 'node:assert/strict'
import { Nav } from '../src/nav.js'
import { initAtoms } from '../src/atoms.js'
import { initTraces, leave, updateTraces, traceNames } from '../src/traces.js'

function field({ climate = 'clear', obstacles = [], seed = 27 } = {}) {
  const s = {
    t: 0,
    tick: 0,
    seed,
    climate,
    map: { obstacles },
    units: [],
    command: [{}, {}],
    intel: [[], []],
    smokes: [],
  }
  for (const side of [0, 1])
    s.units.push({
      id: side + 1,
      name: side ? '乙' : '甲',
      role: 'scout',
      n: 2,
      side,
      x: side ? 3 : -3,
      z: 0,
      sight: 30,
      link: 1,
      morale: 1,
      training: 1,
      suppression: 0,
      fatigue: 0,
    })
  s.nav = new Nav(s)
  initAtoms(s)
  initTraces(s)
  return s
}
function scan(s, at) {
  s.t = at
  s.tick = Math.round(at * 10)
  updateTraces(s)
  s.nav.update()
}

for (const side of [0, 1])
  test((side ? '乙' : '甲') + '方痕迹仅能由对手观测，线索是估计值，不会成为新目标', () => {
    const s = field(),
      owner = s.units[side],
      observer = s.units[1 - side]
    const source = leave(s, owner, 'snow')
    const before = s.nav.cost(0, 0, 1 - side)
    scan(s, 1)
    assert.equal(s.clues[side].length, 0)
    const [c] = s.clues[1 - side]
    assert.equal(c.source, observer.name)
    assert.equal(c.id, source.id)
    assert(c.confidence > 0 && c.confidence < 1)
    assert(!('side' in c || 'fake' in c || 'born' in c))
    const error = Math.hypot(c.x - owner.x, c.z - owner.z)
    assert(error > 0 && error <= c.error)
    assert.deepEqual(s.intel, [[], []])
    assert.equal(s.nav.sectors[1 - side].length, 0)
    assert.equal(s.nav.cost(0, 0, side), before)
    assert(s.nav.cost(0, 0, 1 - side) > before)
    const q = c.confidence
    scan(s, 6)
    assert(c.confidence < q)
    scan(s, 70)
    assert.equal(s.traces.length, 0)
    assert.equal(s.clues[1 - side].length, 0)
    assert.equal(s.nav.cost(0, 0, 1 - side), before)
  })

test('地形、烟幕与失联限制搜索。恢复链路后只同步原观察的剩余可信度', () => {
  const s = field({ obstacles: [{ kind: 'wall', x: 0, z: 0, w: 1, d: 10, h: 3, hp: 100 }] }),
    [a, b] = s.units
  leave(s, a, 'snow')
  scan(s, 0.5)
  assert.equal(b.clues.length, 0)
  s.map.obstacles[0].hp = 0
  s.nav.update()
  s.smokes.push({ x: 0, z: 0, r: 2, end: 2 })
  scan(s, 1)
  assert.equal(b.clues.length, 0)
  b.radioQuality = 0.18
  scan(s, 2)
  const c = b.clues[0]
  assert(c && !c.sent)
  assert.equal(s.clues[1].length, 0)
  b.radioQuality = 0.96
  scan(s, 6)
  assert.equal(s.clues[1][0].time, 2)
  assert(s.clues[1][0].confidence < c.initial)
  assert.equal(s.intel[1].length, 0)
})

test('无线电受干扰与接收角色限制，运动声与弹壳可被近处观察', () => {
  const s = field(),
    [a, b] = s.units
  a.x = -10
  b.x = 10
  s.command[1].ew = true
  leave(s, a, 'radio')
  scan(s, 0.5)
  assert.equal(s.clues[1].length, 0)
  s.command[1].ew = false
  b.role = 'rifle'
  scan(s, 1)
  assert.equal(s.clues[1].length, 0)
  b.role = 'scout'
  scan(s, 1.5)
  assert.equal(s.clues[1].length, 1)
  b.x = -9
  a.action = { id: 'reload', noise: 0.15 }
  leave(s, a, 'casing')
  scan(s, 2)
  scan(s, 2.5)
  assert(s.clues[1].some((c) => c.kind === 'casing'))
  assert(s.clues[1].some((c) => c.kind === 'noise'))
})

test('痕迹只补强过时的同区情报，不能改变目击时刻或原始报告坐标', () => {
  const s = field(),
    [a, b] = s.units
  b.x = -2
  const mark = { x: a.x, z: a.z, time: 0, confidence: 0.39, initial: 0.52, id: 700 }
  s.intel[1].push(mark)
  leave(s, a, 'casing')
  scan(s, 3)
  assert(mark.confidence > 0.39 && mark.confidence <= 0.45)
  assert.equal(mark.time, 0)
  assert.equal(mark.x, a.x)
  assert.equal(mark.z, a.z)
  assert.equal(s.intel[1].length, 1)
  assert.equal(mark.id, 700)
  assert(s.events.some((e) => e.side === 1 && e.result.includes('区域置信度')))
})

test('积雪、泥泞与后送留下不同痕迹，伪装网与天线对应节点状态', () => {
  const s = field({ climate: 'snow' }),
    [a, b] = s.units
  a.moving = b.moving = true
  b.role = 'apc'
  s.map.mud = [{ x: 3, z: 0, w: 8, d: 8 }]
  scan(s, 0.5)
  assert(s.traces.some((t) => t.kind === 'snow'))
  assert(s.traces.some((t) => t.kind === 'rut'))
  a.carry = 'drag'
  scan(s, 1)
  assert(s.traces.some((t) => t.kind === 'drag'))
  b.moving = false
  b.role = 'hq'
  b.deployed = true
  scan(s, 1.5)
  b.camouflaged = true
  scan(s, 2)
  assert(s.traces.some((t) => t.kind === 'antenna'))
  assert(s.traces.some((t) => t.kind === 'net'))
  for (const k of ['prisoner', 'document', 'body', 'wreck', 'marker', 'fpv', 'smoke']) {
    const t = leave(s, a, k)
    assert(traceNames[t.kind])
    assert(t.end > s.t)
  }
})
test('隐蔽需要持续作业，受压会中断；旧报告不会因清扫立即消失', () => {
  const s = field(),
    [a, b] = s.units
  const first = leave(s, a, 'snow')
  a.action = { id: 'hide' }
  scan(s, 0.5)
  a.suppression = 0.75
  scan(s, 1.5)
  assert(s.events.some((e) => e.kind === 'interrupt'))
  assert(first.end > s.t)
  a.suppression = 0
  scan(s, 2)
  scan(s, 3.5)
  assert(first.end <= s.t)
  assert(s.clues[b.side].some((c) => c.id === first.id))
  assert(s.traces.some((t) => t.fake))
  assert(a.fatigue > 0)
})
test('伪迹可误导敌军，抵近识破后掉线不共享，复联后纠正，旧线索不能重新污染协同网', () => {
  const s = field(),
    [a, b] = s.units
  const t = leave(s, a, 'decoy')
  scan(s, 0.5)
  assert.equal(s.clues[1][0].id, t.id)
  assert(!('fake' in s.clues[1][0]))
  b.x = -2
  b.link = 0
  scan(s, 1)
  assert.equal(b.clues.length, 0)
  assert.equal(s.clues[1].length, 1)
  b.link = 1
  scan(s, 1.5)
  assert.equal(s.clues[1].length, 0)
  assert(s.events.some((e) => e.title === '识破假迹'))
  s.units.push({ ...b, x: 2, id: 3, traceRead: new Map(), clues: [] })
  scan(s, 2)
  assert.equal(s.clues[1].length, 0)
})

test('排爆事故作业点临时封锁，只有接收通报的本方分队绕行，过期后恢复通行', () => {
  const s = field(),
    [a, b] = s.units
  a.role = 'engineer'
  const p = { x: 0, z: 0, sealedUntil: 18 }
  const r = { x: -10, z: 0, side: 0, role: 'rifle', link: 1 }
  const dest = { x: 10, z: 0 }
  const going = { ...r, id: 4 }
  s.nav.move(going, dest, 2)
  assert(going.path.every((q) => q.z === 0))
  a.link = 0
  leave(s, a, 'marker', p)
  scan(s, 0.5)
  assert.equal(s.closedSites[0].length, 0)
  a.link = 1
  scan(s, 1)
  s.nav.move(going, dest, 2)
  assert(going.path.some((q) => Math.abs(q.z) >= 3))
  const deviation = (unit) => Math.max(...s.nav.plan(unit, dest).map((q) => Math.abs(q.z)))
  assert(s.nav.cost(0, 0, 0) > 0.9)
  assert(s.nav.cost(0, 0, 1) < 0.6)
  assert(deviation(r) >= 3)
  assert.equal(deviation({ ...r, link: 0.1 }), 0)
  assert.equal(deviation({ ...r, side: b.side, link: 0.1 }), 0)
  scan(s, 19)
  assert(s.nav.cost(0, 0, 0) < 0.6)
  assert.equal(deviation(r), 0)
})

test('固定种子复现所有搜索结果，不依赖战斗随机数流，痕迹数量受限', () => {
  const run = () => {
    const s = field(),
      [a] = s.units
    s.rng = () => assert.fail('不应调用战斗随机流')
    for (let i = 0; i < 340; i++) leave(s, a, 'document')
    for (let i = 1; i <= 30; i++) scan(s, i * 0.5)
    assert(s.traces.length <= 300)
    assert(s.clues[1].length <= 20)
    return { clues: s.clues, events: s.events }
  }
  assert.deepEqual(run(), run())
})
