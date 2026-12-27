import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { readings, interpret, protection, posture } from '../src/initiative.js'
import { assess, memory, picture, opposing } from '../src/opposition.js'
import { infiltration, traverse } from '../src/approach.js'
import { allowed, upkeep, guide, endOrder, note, point } from '../src/command.js'
import { tickAction } from '../src/field.js'

const get = (s, role, i = 1) => s.units.find((v) => v.side === i && v.n && v.role === role)
const side = (s, i = 1) => s.units.filter((u) => u.side === i && u.n)
const setup = () => {
  const s = new Sim({ theater: 'quarry', difficulty: 'hard', scale: 'large' })
  s.t = 20
  s.tick = 200
  for (const i of [0, 1]) get(s, 'hq', i).deployed = true
  return s
}
const send = (s, u, d) => {
  const q = { uid: u.id, seconds: 50, ...d }
  assert.equal(allowed(s, u, q), '')
  s.order({ directive: q }, u.side)
  s.t = s.queue.at(-1).eta + 0.01
  s.tick = Math.round(s.t * 10)
  s.deliver()
  assert.equal(u.directive?.kind, d.kind)
}
const event = (id = 1, role = 'rifle', x = 0, z = 0) => ({
  id,
  role,
  x,
  z,
  confidence: 0.92,
  source: '测试观察员',
})
const feed = (b, t, ...data) =>
  interpret(
    b,
    data.map((v) => ({ ...v, time: t })),
    t,
  )
const guard = { ...event(), activity: '警戒' }

test('不同时间的现场观察才能成立，重复旧报告、失联与猜测不能替代换防证据', () => {
  const b = readings()
  for (let i = 0; i < 20; i++) interpret(b, [{ ...guard, time: 0 }], i)
  assert.equal(b.windows.length, 0)
  for (let i = 20; i <= 32; i++) feed(b, i, guard, event(2, 'rifle', 2))
  assert.equal(b.windows[0].kind, 'fixed')
  feed(b, 33, { ...guard, id: 3 }, event(2, 'rifle', 2))
  assert.ok(!b.windows.some((v) => v.kind === 'fixed'))
  for (let i = 34; i <= 48; i++) feed(b, i, { ...guard, id: 3 })
  assert.equal(b.windows[0].kind, 'fixed')
  feed(b, 49, { ...guard, id: 3, x: 8 }, event(4, 'mg', 11))
  assert.equal(b.windows.length, 0)
})
test('孤立分队可被试探，护卫、转移和报告过期会打断判读', () => {
  const b = readings()
  for (let i = 0; i <= 7; i++) feed(b, i, event())
  assert.equal(b.windows[0].kind, 'alone')
  feed(b, 8, event(), event(2, 'mg', 6))
  assert.equal(b.windows.length, 0)
  for (let i = 9; i <= 18; i++) feed(b, i, event())
  assert.ok(b.windows.length)
  feed(b, 27)
  assert.equal(b.windows.length, 0)
})
test('运输车必须离开再回来才判为重复路线，改线和补上护卫均可解除', () => {
  const b = readings()
  const car = (x) => event(7, 'supply', x)
  for (let t = 0; t < 10; t++) feed(b, t, car(0))
  assert.equal(b.windows.length, 0)
  for (let t = 10; t <= 15; t++) feed(b, t, car(14))
  assert.equal(feed(b, 16, car(1))[0].kind, 'route')
  assert.equal(feed(b, 17, car(1), event(10, 'mg', 3)).length, 0)
  assert.equal(feed(b, 18, car(25)).length, 0)
})
test('伤员和受损通信设备需反复目视，观察到接应或修理后撤销推断', () => {
  const b = readings()
  const c = event(1001, 'patient'),
    h = { ...event(9, 'hq', 22), disabled: true }
  for (let i = 0; i <= 11; i++) feed(b, i, c, h)
  assert.deepEqual(b.windows.map((w) => w.kind).sort(), ['broken', 'patient'])
  assert.equal(feed(b, 12, c, h, event(4, 'medic', 3), event(6, 'engineer', 20)).length, 0)
})
test('现场救护线索不进入火力目标，遮挡会阻止新观察', () => {
  const s = setup(),
    u = get(s, 'scout')
  const c = { id: 1004, x: u.x + 3, z: u.z, side: 0, dead: false, evacuated: false }
  s.casualties = [c]
  s.nav.los = () => false
  s.sense(1)
  assert.equal(s.staff[1].knowledge.patients.length, 0)
  s.nav.los = () => true
  for (let j = 0; j < 12; j++) {
    s.t++
    s.sense(1)
  }
  assert.equal(s.staff[1].knowledge.patients[0].id, c.id)
  assert.ok(!s.intel[1].some((v) => v.id === c.id))
  s.intel[1] = []
  s.coordinate(1)
  assert.equal(s.requests.length, 0)
})
test('同一战场图像下，净收益和主攻方向会受历史观察及本方受挫记录影响', () => {
  const s = setup(),
    f = picture(s, 1, side(s)),
    r = f.sites[1]
  f.windows = [{ ...event(), ...point(r), kind: 'fixed', score: 7, age: 16 }]
  const m = memory(),
    v = assess(f, m)
  assert.equal(v.main.code, r.code)
  assert.ok(v.main.bypass)
  assert.notEqual(v.main.aim.x, r.x)
  m.failed[r.code] = 50
  assert.notEqual(assess({ ...f, t: 21 }, m).main.code, r.code)
})
test('已确认的受挫行动会进入复盘和下轮比较，不把收到命令等同于抵达', () => {
  const s = setup(),
    u = get(s, 'rifle')
  s.staff[1].operations = memory()
  send(s, u, { kind: 'move', code: 'B', route: [{ x: -50, z: 0 }] })
  s.t += 7
  endOrder(s, u, '高压中断', false)
  assert.ok(s.staff[1].operations.failed.B > s.t)
  assert.ok(s.staff[1].history.some((e) => e.status === '评估' && e.title.includes('未达预期')))
})
test('通信、补给或士气不足时缩短攻势，规程改变也必须等编组命令到达', () => {
  const s = setup(),
    units = side(s),
    f = picture(s, 1, units)
  assert.ok(!posture(f, units, s.resources[1], s.network[1]).limited)
  assert.match(posture({ ...f, morale: 0.42 }, units, s.resources[1], s.network[1]).reason, /士气/)
  assert.match(posture({ ...f, link: 0.33 }, units, s.resources[1], s.network[1]).reason, /通信/)
  for (const u of units) u.ammo = 1
  opposing(s)
  assert.equal(s.staff[1].operations.limited, true)
  assert.equal(s.network[1].policy.sop, 'field')
  assert.equal(s.queue[0].patch.plan.sop, 'safe')
  s.t = s.queue[0].eta + 0.01
  s.deliver()
  assert.equal(s.network[1].policy.sop, 'safe')
})
test('保障侧威胁取决于已知敌情和本地掩护，实际调一支在场分队走护卫队列', () => {
  const s = setup(),
    v = get(s, 'supply')
  Object.assign(v, { x: 32, z: 41 })
  s.intel[1] = [{ ...event(1, 'rifle', v.x - 7, v.z), time: s.t }]
  const own = side(s),
    f = picture(s, 1, own)
  assert.equal(protection(f, own, s.network[1], {}, s.t).subject, v.id)
  opposing(s)
  const q = s.queue[0]
  assert.equal(q.patch.directive.kind, 'escort')
  assert.equal(q.patch.directive.subject, v.id)
  assert.ok(!s.units[q.patch.directive.uid - 1].directive)
  s.t = q.eta + 0.01
  s.deliver()
  assert.equal(s.units[q.patch.directive.uid - 1].directive.subject, v.id)
  assert.ok(s.staff[1].attention < s.limits.max)
})
for (const i of [0, 1]) {
  test('地道从洞口进入、持续步行、途中失联且不射击，走完才回到地面 · ' + i, () => {
    const s = setup(),
      u = get(s, 'rifle', i),
      c = { id: 1, side: i, a: { x: -27, z: 14 }, b: { x: -6.8, z: 14 } }
    s.map.tunnels.push(c)
    const [from, to] = i ? [c.b, c.a] : [c.a, c.b]
    Object.assign(u, point(from))
    const via = infiltration(s, u, to, 'tunnel')
    assert.equal(via.passage, c.id)
    send(s, u, { kind: 'probe', approach: 'tunnel', route: [to] })
    assert.ok(u.transit)
    assert.equal(u.link, 0.08)
    assert.equal(s.nav.los(u, to), false)
    assert.match(allowed(s, u, { kind: 'release' }), /地道/)
    assert.ok(!infiltration(s, get(s, 'apc', i), to, 'tunnel').passage)
    const seconds = u.transit.seconds,
      ammo = u.ammo
    s.t += seconds * 0.5
    traverse(s, u, 0.1, note)
    assert.ok(Math.abs(u.x - (from.x + to.x) * 0.5) < 0.01)
    assert.ok(c.busy)
    assert.equal(ammo, u.ammo)
    endOrder(s, u, '全军止损', false)
    assert.ok(u.transit)
    s.t += seconds * 0.5 + 0.01
    traverse(s, u, 0.1, note)
    assert.ok(!u.transit && !c.busy)
    assert.ok(Math.abs(u.x - to.x) < 0.1)
    assert.ok(s.staff[i].history.some((e) => e.title.includes('走出地道')))
  })
  test('主攻会等准备，批准后真实消耗库存，未确认火力时保守降级 · ' + i, () => {
    const s = setup(),
      u = get(s, 'rifle', i),
      goal = { x: i ? -26 : 34, z: 35 }
    const report = { ...event(2, 'hq'), ...goal, time: s.t + 1 }
    s.intel[i] = [report]
    s.nav.los = () => true
    s.resources[i].drones = 0
    for (const v of side(s, i)) if (v !== u) Object.assign(v, { z: 1, x: i ? 28 : -28 })
    send(s, u, { kind: 'move', route: [goal], prepare: true })
    assert.equal(guide(s, u).pace, 0)
    const n = s.resources[i].shells
    s.coordinate(i)
    assert.equal(s.requests.length, 1)
    s.t = s.requests[0].ready + 0.1
    report.time = s.t
    s.salvos()
    upkeep(s)
    assert.equal(s.resources[i].shells, n - 1)
    assert.ok(u.directive.landAt > s.t)
    s.t = u.directive.landAt + 0.1
    upkeep(s)
    assert.ok(guide(s, u).pace > 0)
    s.intel[i] = []
    send(s, u, { kind: 'move', route: [goal], prepare: true })
    assert.ok(u.directive.prepared)
    assert.ok(s.staff[i].history.some((e) => e.status === '降级' && e.reason.includes('目标')))
  })
  test('渗透封烟由现场分队执行，传令和烟幕分别消耗带宽，完成后扣库存 · ' + i, () => {
    const s = setup(),
      u = get(s, 'scout', i)
    const p = { x: u.x + 5, z: u.z }
    const before = s.resources[i].smoke,
      band = s.band[i]
    s.intel[i] = [{ ...event(2, 'mg'), ...p, time: s.t }]
    send(s, u, { kind: 'probe', route: [p], screen: true })
    assert.equal(s.band[i], band - 2)
    assert.equal(s.resources[i].smoke, before)
    for (let k = 0; k < 35; k++) {
      s.t += 0.1
      tickAction(s, u, 0.1)
      upkeep(s)
    }
    assert.equal(s.resources[i].smoke, before - 1)
    assert.ok(s.smokes.length)
  })
}

import { beginTest, evaluateTest } from '../src/initiative.js'
import { checkCrossings, crossing } from '../src/nodes.js'
test('佯攻必须先有实弹，随后多次复核同一队，失去观察不能推断守军调离', () => {
  const s = setup(),
    u = get(s, 'rifle')
  const t = { rounds: 0, point: { x: 0, z: 0 }, chain: 'demonstration' }
  const k = s.staff[1].knowledge
  s.intel[1] = [{ ...event(1, 'rifle', 23), time: s.t }]
  beginTest(s, u, t)
  assert.ok(!k.test)
  t.rounds = 1
  beginTest(s, u, t)
  assert.ok(k.test)
  for (let i = 26; i <= 30; i++) assert.equal(evaluateTest(k, i, [{ ...event(2), time: i }], 1), null)
  const observe = (i) => evaluateTest(k, i, [{ ...event(1), time: i }], 1)
  assert.equal(observe(31), null)
  assert.equal(observe(31), null)
  assert.equal(observe(32), null)
  assert.equal(observe(33).kind, 'drawn')
  s.intel[1] = [{ ...event(1), time: s.t }]
  beginTest(s, u, t)
  observe(26)
  observe(27)
  assert.equal(observe(28).kind, 'unchanged')
})
test('双方都能切断联络路，途中、缺弹与警戒到场时无法维持封锁', () => {
  for (const i of [0, 1]) {
    const s = setup(),
      net = s.network[1 - i],
      raid = get(s, 'rifle', i),
      guard = get(s, 'scout', 1 - i)
    const p = crossing(s, s.objectives[0], s.objectives[1])
    for (const v of s.units) if (v.n) Object.assign(v, { x: 50, z: 39 })
    net.online = ['A', 'B']
    send(s, raid, { kind: 'probe', route: [point(p)] })
    const advance = (n) => {
      for (let k = 0; k < n; k++) {
        s.tick += 5
        s.t += 0.5
        checkCrossings(s)
      }
    }
    advance(10)
    assert.ok(!net.cuts.AB.cut)
    Object.assign(raid, point(p))
    raid.ammo = 0
    advance(10)
    assert.ok(!net.cuts.AB.cut)
    raid.ammo = 6
    advance(7)
    assert.ok(!net.cuts.AB.cut)
    advance(1)
    assert.ok(net.cuts.AB.cut)
    assert.equal(s.intel[1 - i].length, 0)
    Object.assign(guard, point(p))
    advance(4)
    assert.ok(!net.cuts.AB.cut)
    assert.ok(s.staff[1 - i].history.some((e) => e.title.includes('AB 联络路恢复')))
  }
})
test('手绘多点路线优先，地道不能由车辆或客户端伪造坐标进入', () => {
  const s = setup(),
    u = get(s, 'apc')
  const route = [
    { x: 6, z: 2 },
    { x: -4, z: 3 },
  ]
  send(s, u, { kind: 'probe', passage: 1, route, approach: 'tunnel' })
  assert.deepEqual(u.directive.route, route)
  assert.ok(!u.directive.passage)
})
