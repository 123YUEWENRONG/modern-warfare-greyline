// Isolated support drills. Use the real map, navigation, units and inventories.
// Only the support branch runs, so every observation and injury is controlled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { support, updateSupport } from '../src/support.js'

const role = (s, r) => s.units.find((v) => v.side === s.testSide && v.role === r && !v.abandoned)
function setup(side = 0) {
  const s = new Sim({ seed: 8042 })
  s.testSide = side
  for (const v of s.units) {
    if (v.abandoned) {
      v.wreck = true
      v.disabled = false
    } else if (v.side !== side) v.n = 0
    else if (v.role === 'apc') v.hp = 100
  }
  const hull = s.units.find((a) => a.abandoned)
  Object.assign(hull, {
    x: side ? 16 : -16,
    z: side ? -6 : 6,
    side: 1 - side,
    hp: 19,
    n: 0,
    maxN: 1,
    disabled: true,
    wreck: false,
    role: 'apc',
  })
  s.hull = hull
  Object.assign(s.orders[side], { salvage: true, forward: true, priority: 'combat' })
  Object.assign(s.resources[side], { parts: 6, ammo: 180, med: 6, fuel: 20 })
  s.rng = () => 0.5 // no additional accidents in the controlled repair drill
  return s
}
function casualty(s, extra = {}) {
  const c = {
    id: 1501 + s.casualties.length,
    x: s.testSide ? 26 : -26,
    z: 1,
    side: s.testSide,
    dead: false,
    carrierId: null,
    evacuated: false,
    bleed: 110,
    severity: 0.1,
    shock: false,
    ...extra,
  }
  if (!c.dead) s.stats[c.side].wounded++
  s.casualties.push(c)
  return c
}
function run(s, seconds, observe = () => {}) {
  const side = s.testSide,
    bag = s.resources[side]
  for (let n = 0; n < seconds * 10; n++) {
    s.tick++
    s.t = s.tick / 10
    s.nav.update()
    s.band = [3, 3]
    if (s.hull.side !== side) s.report(side, s.hull, '演习报点', 0.99)
    s.smokes = s.smokes.filter((a) => a.end > s.t)
    updateSupport(s, 0.1)
    for (const u of s.units) {
      if (u.side !== side || u.n < 1 || !['tow', 'engineer', 'medic', 'rifle', 'scout', 'mg'].includes(u.role))
        continue
      const { x, z } = u
      u.cover = s.nav.cover(u)
      support(s, u, 0.1)
      u.moving = Math.hypot(x - u.x, z - u.z) > 0.0001
      if (u.moving) u.yaw = Math.atan2(u.x - x, u.z - z)
      for (const k of ['x', 'z', 'load', 'morale', 'fatigue', 'work', 'ammo']) assert(Number.isFinite(u[k]), k)
      assert(u.load >= 0 && u.load <= 1)
      if (u.carry) assert(!u.firing)
      if (u.carry === 'stretcher') assert(u.n >= 2)
    }
    for (const value of Object.values(bag)) assert(value >= 0)
    observe(s)
  }
}
for (const side of [0, 1]) {
  test((side ? '东侧' : '西侧') + '工兵检查排险、拖曳、整备，后备乘员接车', () => {
    const s = setup(side),
      jobs = new Set()
    run(s, 120, () => {
      for (const u of s.units) if (u.job) jobs.add(u.job)
    })
    for (const job of ['inspect', 'clear', 'salvage', 'tow', 'repair', 'load']) assert(jobs.has(job), job)
    assert.equal(s.stats[side].captured, 1)
    assert.equal(s.hull.side, side)
    assert.equal(s.hull.disabled, false)
    assert(s.hull.hp < 100 && s.hull.training < 1)
    assert.equal(s.reserveCrew[side], 0)
    assert.equal(s.resources[side].ammo, 172)
    assert.equal(s.resources[side].parts, 4)
    assert.equal(s.resources[side].fuel, 16)
  })
}
test('取消缴获授权，或缺少备件、油料、乘员时禁止启用弃车', () => {
  for (const deny of [
    (s) => (s.orders[0].salvage = false),
    (s) => (s.orders[0].forward = false),
    (s) => (s.resources[0].parts = 1),
    (s) => (s.resources[0].fuel = 1),
    (s) => (s.reserveCrew = [0, 0]),
  ]) {
    const s = setup()
    deny(s)
    run(s, 100)
    assert.equal(s.stats[0].captured, 0)
    assert.equal(s.hull.side, 1)
    assert(s.hull.disabled)
  }
})
test('拖救力量损失后改用现场临修，保留车损', () => {
  const s = setup()
  role(s, 'tow').n = 0
  run(s, 90)
  assert.equal(s.stats[0].captured, 1)
  assert(s.hull.hp < 70)
  assert.equal(s.resources[0].fuel, 18)
})
test('止血、背负与双人担架后送占用时间和医疗品', () => {
  const s = setup()
  s.orders[0].salvage = false
  const modes = new Set(),
    m = role(s, 'medic')
  casualty(s, { shock: true, severity: 0.84, bleed: 73 })
  casualty(s, { severity: 0.2 })
  casualty(s, { severity: 0.53 })
  run(s, 145, () => {
    if (m.carry) modes.add(m.carry)
  })
  assert.equal(s.stats[0].evacuated, 3)
  assert.equal(s.resources[0].med, 3)
  assert.deepEqual([...modes].sort(), ['back', 'shoulder', 'stretcher'])
  assert(s.casualties.every((c) => c.evacuated && c.stable && c.carrierId == null))
})
test('压制下先拖入掩体，随后换手后送', () => {
  for (const shock of [true, false]) {
    const s = setup(),
      m = role(s, 'medic')
    s.orders[0].salvage = false
    casualty(s, { shock })
    m.suppression = 0.36
    const modes = new Set()
    run(s, 100, () => {
      if (m.carry) {
        modes.add(m.carry)
        m.suppression = 0
      }
    })
    assert(modes.has(shock ? 'rope' : 'drag'))
    assert(modes.size >= 2)
    assert.equal(s.stats[0].evacuated, 1)
  }
})
test('搬运组失能，原地放下伤员并释放任务', () => {
  const s = setup(),
    m = role(s, 'medic')
  s.orders[0].salvage = false
  const c = casualty(s)
  let dropped
  run(s, 40, () => {
    if (m.carry && !dropped) {
      m.n = 0
      dropped = [m.x, m.z]
    }
  })
  assert(dropped)
  assert.equal(c.carrierId, null)
  assert.deepEqual([c.x, c.z], dropped)
  assert.equal(s.stats[0].evacuated, 0)
})
test('检查兼容弹药后增加负重，不能重复拾取', () => {
  const s = setup(),
    u = role(s, 'rifle')
  const load = u.load
  u.ammo = 2
  const c = casualty(s, { x: u.x, z: u.z, dead: true })
  run(s, 15)
  assert(c.looted)
  assert.equal(u.ammo, 6)
  assert(u.load > load)
  assert.equal(s.stats[0].loot, 4)
})
