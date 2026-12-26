import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { updateNodes, runNodeWork } from '../src/nodes.js'

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const point = ({ x, z }) => ({ x, z })
const role = (s, role, side = 0) => s.units.find((u) => u.n && u.side === side && u.role === role)
function until(s, t) {
  while (s.tick < Math.round(t * 10) && !s.result) s.step()
}

for (const theater of ['village', 'river']) {
  test(theater + ' · 开场三个据点同时驻防，先夺 C、守军夺回均不额外刷人', () => {
    const s = new Sim({ theater, scale: 'large' })
    const roster = s.units.map((u) => u.id)
    assert.equal(s.objectives.length, 3)
    for (const site of s.objectives) {
      assert(s.units.some((u) => u.n && u.side === 1 && distance(u, site) < 9))
    }
    const c = s.objectives[2]
    // Exercise the actual local tasks without ordering the rest of either army
    // out of their initial positions. Time and unit presence alone cannot win.
    const operate = (n) => {
      for (let i = 0; i < n; i++) {
        s.t = ++s.tick / 10
        updateNodes(s)
        for (const u of s.units) if (u.nodeJob) runNodeWork(s, u, 0.1)
        s.victory()
      }
    }
    for (const net of s.network) net.policy.sop = 'field'
    for (const u of s.units) if (u.side && distance(u, c) < 9) Object.assign(u, s.bases[1])
    const v = role(s, 'rifle')
    Object.assign(v, point(c))
    for (let i = 0; i < 200; i++) s.victory()
    assert.equal(c.taken, false)
    operate(200)
    assert.deepEqual(
      s.events.filter((e) => e.node === 'C' && e.kind === 'success').map((e) => e.title),
      ['C · 清剿完成', 'C · 排爆完成', 'C · 恢复完成', 'C · 警戒完成', 'C · 接网完成'],
    )
    assert.deepEqual(
      s.objectives.map((p) => p.taken),
      [false, false, true],
    )
    Object.assign(v, s.bases[0])
    operate(150)
    assert.equal(c.taken, true, '空置据点不应自动失守')
    Object.assign(role(s, 'rifle', 1), point(c))
    operate(300)
    assert.equal(c.owner, 1)
    assert(!c.taken)
    assert.deepEqual(
      s.units.map((u) => u.id),
      roster,
    )
    assert.equal(s.result, null)
  })
  test(theater + ' · 部署预览无副作用，集结点约束在部署区内，换组、出发延迟与途经点可执行', () => {
    const s = new Sim({ theater, scale: 'large' }),
      p = structuredClone(s.plans[0])
    const v = role(s, 'rifle')
    const zone = s.zones[0]
    const [a, b, c] = p.groups
    a.ids = a.ids.filter((id) => id !== v.id)
    c.ids.push(v.id)
    Object.assign(c, {
      start: { x: zone.x, z: -27 },
      delay: 15,
      route: [{ x: zone.x + 6, z: -27 }],
      goal: point(s.objectives[1]),
      style: 'assault',
      auto: false,
    })
    b.start = { x: 150, z: 88 }
    const before = s.units.map(point),
      preview = s.preview(p)
    assert.deepEqual(s.units.map(point), before)
    assert.equal(preview.length, 20)
    for (const pos of preview) {
      assert(Math.abs(pos.x - zone.x) <= zone.w / 2)
      assert(Math.abs(pos.z - zone.z) <= zone.d / 2)
      assert(s.nav.clear(pos, pos, 0.33))
    }
    assert(s.deploy(p))
    assert.equal(v.groupKey, 'c')
    const start = point(preview.find((y) => y.id === v.id))
    assert.deepEqual(point(v), start)
    until(s, 14.9)
    assert.deepEqual(point(v), start)
    assert.equal(v.task, 'delay')
    assert.equal(s.deploy(p), false)
    until(s, 28)
    assert.equal(v.wayIndex, 1)
    assert.equal(v.style, 'assault')
    assert.deepEqual(s.groupFor(v).goal, point(s.objectives[1]))
  })
}

test('中途再编组经链路交付，不瞬移，不重置旁组行进进度', () => {
  const s = new Sim(),
    v = role(s, 'rifle')
  const initial = structuredClone(s.plans[0])
  initial.groups[0].route = [point(v), { x: 7, z: 20 }]
  s.deploy(initial)
  s.step()
  assert.equal(v.wayIndex, 1)
  const newPlan = structuredClone(s.plans[0])
  const g = newPlan.groups[1],
    u = role(s, 'scout')
  Object.assign(g, {
    start: { x: 0, z: 45 },
    goal: point(s.objectives[2]),
    route: [{ x: -13, z: 16 }],
    auto: false,
  })
  s.order({ plan: newPlan })
  const pos = point(u)
  s.deliver()
  assert.notDeepEqual(s.groupFor(u).goal, g.goal)
  s.t = s.queue.find((q) => !q.side).eta + 0.1
  s.deliver()
  assert.deepEqual(s.groupFor(u).goal, g.goal)
  assert.deepEqual(point(u), pos)
  assert.equal(v.wayIndex, 1)
  s.order({ group: 'b', mission: 'take', goal: { x: 0, z: 0 }, auto: true })
  s.t = s.queue.find((q) => !q.side).eta + 0.1
  s.deliver()
  assert(s.groupFor(u).auto)
  assert.deepEqual(s.groupFor(u).route, [])
  assert.equal(v.wayIndex, 1)
})

for (const side of [0, 1]) {
  test((side ? '东' : '西') + '侧车辆送弹送油，接收方留在前沿，库存守恒且失车时有备用方案', () => {
    const s = new Sim()
    const truck = role(s, 'supply', side),
      v = role(s, 'apc', side),
      r = s.resources[side]
    const start = point(truck)
    Object.assign(v, { x: side ? 30 : -30, z: 0, fuel: 1, ammo: 0 })
    const station = point(v),
      stock = { ammo: r.ammo, fuel: r.fuel }
    s.plan(v)
    assert.equal(v.state, '就地待补')
    for (let i = 0; i < 240 && !v.ammo; i++) {
      s.t = ++s.tick / 10
      s.runUnit(truck)
    }
    assert.equal(s.stats[side].deliveries, 1)
    assert(distance(truck, start) > 8)
    assert(distance(truck, v) < 5.5)
    assert.deepEqual(point(v), station)
    assert.equal(v.ammo, v.maxAmmo)
    assert(v.fuel > 1)
    assert.equal(r.ammo + truck.supplyAmmo + v.ammo, stock.ammo)
    assert.equal(r.fuel + truck.supplyFuel + v.fuel, stock.fuel + 1)
    s.hit(truck, 300)
    v.ammo = 0
    s.plan(v)
    assert.equal(v.state, '后方取弹')
  })
}

test('疲劳触顶后原地恢复并重返行动，后方守军根据战况重新集结', () => {
  const s = new Sim({ scale: 'large' })
  const u = role(s, 'rifle', 1),
    v = role(s, 'mg', 1)
  const start = point(u)
  u.fatigue = 0.98
  s.t = 120
  s.tick = 1200
  // A reported local loss reaches the garrison via its own radio, never
  // from the other side's taken flag or an immediate goal assignment.
  s.network[1].online = ['A', 'B']
  s.intel[1] = [{ id: 1, role: 'engineer', confidence: 0.92, time: s.t, ...point(s.objectives[2]) }]
  s.direct(1)
  const order = s.queue.find((q) => q.side && q.patch.plan)
  assert.ok(order)
  assert.notDeepEqual(s.groupFor(v).goal, point(s.objectives[2]))
  s.t = order.eta + 0.01
  s.tick = Math.ceil(s.t * 10)
  s.deliver()
  assert.deepEqual(s.groupFor(v).goal, point(s.objectives[2]))
  assert(v.pressForward)
  s.runUnit(u)
  assert.equal(u.state, '就地轮休')
  for (let i = 0; i < 100; i++) {
    s.t = ++s.tick / 10
    s.runUnit(u)
  }
  assert(u.fatigue < 0.7)
  assert.deepEqual(point(u), start)
  for (let i = 0; i < 110; i++) {
    s.t = ++s.tick / 10
    s.runUnit(u)
  }
  assert(distance(u, start) > 1)
  assert.notEqual(u.state, '就地轮休')
})
