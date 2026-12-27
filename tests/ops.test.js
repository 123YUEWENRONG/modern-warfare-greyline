// Isolate support from live combat while retaining the real action clock,
// movement, finite stores, casualties, command links and trace records.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { support, updateSupport } from '../src/support.js'
import { resupply, hasSupply } from '../src/logistics.js'
import { initAtoms } from '../src/atoms.js'

function drill(side = 0) {
  const s = new Sim({ seed: 8042 })
  if (!s.events) initAtoms(s)
  s.rng = () => 0.5
  s.smoke = () => false
  for (const v of s.units) {
    if (v.abandoned) v.wreck = true
    else if (v.side !== side) v.n = 0
  }
  Object.assign(s.orders[side], { forward: true, salvage: true, priority: 'combat' })
  const unit = (role) => s.units.find((v) => v.side === side && v.role === role && v.n)
  const eng = unit('engineer'),
    medic = unit('medic'),
    hull = unit('apc'),
    tow = unit('tow'),
    hq = unit('hq')
  const step = (...actors) => {
    s.t = ++s.tick / 10
    s.band = [3, 3]
    s.nav.update()
    updateSupport(s, 0.1)
    for (const actor of actors) support(s, actor, 0.1)
  }
  function until(done, ...actors) {
    for (let i = 0; i < 450 && !done(); i++) step(...actors)
    assert.ok(done(), JSON.stringify(s.events.slice(-3)))
  }
  return { s, eng, medic, hull, tow, hq, step, until, stock: s.resources[side], truck: unit('supply') }
}

for (const side of [0, 1]) {
  test((side ? '东' : '西') + '侧工兵受压中断后续修，进度保留，备件结算一次', () => {
    const { s, eng, hull, stock, step, until } = drill(side)
    const parts = stock.parts
    Object.assign(hull, { x: eng.x, z: eng.z, hp: 42, hazard: false })
    until(() => eng.action?.id === 'repair' && eng.action.progress > 0.25, eng)
    const { elapsed, chain } = eng.service
    assert.equal(eng.action.fire, false)
    eng.suppression = 0.7
    step(eng)
    assert.equal(eng.action, null)
    assert.equal(eng.service.elapsed, elapsed)
    assert.equal(stock.parts, parts)
    assert.equal(hull.servicing, false)
    eng.suppression = 0
    until(() => s.stats[side].repaired, eng)
    assert.equal(stock.parts, parts - 1)
    const records = s.events.filter((e) => e.chain === chain)
    assert.ok(records.some((e) => e.kind === 'interrupt' && e.reason.includes('压制')))
    assert.ok(records.some((e) => e.title === '恢复作业'))
    assert.ok(records.some((e) => e.title === '车辆恢复机动'))
  })
}
test('排爆失败造成伤亡，封锁现场并留下标记，不上报排爆成功', () => {
  const { s, eng, hull, stock, step, until } = drill()
  Object.assign(hull, { x: eng.x, z: eng.z, hp: 19, n: 0, disabled: true, hazard: true })
  const parts = stock.parts,
    n = eng.n
  s.rng = () => 0
  until(() => hull.sealedUntil > s.t, eng)
  assert.equal(eng.n, n - 1)
  assert.equal(s.casualties.length, 1)
  assert.equal(hull.responding, null)
  assert.equal(stock.parts, parts)
  assert.ok(s.events.some((e) => e.kind === 'fail' && e.title === '排爆失败'))
  assert.ok(!s.events.some((e) => e.kind === 'success' && e.atom === 'disarm'))
  assert.ok(s.traces.some((t) => t.kind === 'marker'))
  assert.ok(s.craters.length)
  assert.ok(s.closedSites[0].some((c) => c.end === hull.sealedUntil))
  for (let i = 0; i < 120; i++) step(eng)
  assert.equal(hull.responding, null)
})
test('背负途中疲劳超限改为拖拽，保留伤员归属，移交后解除负重', () => {
  const { s, medic, step, until } = drill()
  Object.assign(medic, { x: s.bases[0].x + 17, z: 0 })
  const patient = {
    x: medic.x,
    z: medic.z,
    id: 8001,
    side: 0,
    bleed: 100,
    stable: true,
    severity: 0.1,
    shock: false,
  }
  s.casualties.push(patient)
  const load = medic.load
  until(() => medic.carry === 'back', medic)
  const high = medic.load
  medic.fatigue = 0.82
  step(medic)
  assert.equal(medic.carry, 'drag')
  assert.equal(medic.action.id, 'drag')
  assert.equal(medic.action.fire, false)
  assert.equal(patient.carrierId, medic.id)
  assert.ok(medic.load < high)
  assert.ok(s.events.some((e) => e.kind === 'degrade' && e.reason === '体力不足'))
  until(() => patient.evacuated, medic)
  assert.equal(patient.carrierId, null)
  assert.ok(Math.abs(medic.load - load) < 1e-8)
  assert.equal(s.stats[0].evacuated, 1)
})
test('工兵重建被毁中继，只恢复硬件，仍需重新架设', () => {
  const { s, eng, hq, stock, until } = drill()
  const parts = stock.parts
  Object.assign(hq, { x: eng.x, z: eng.z, n: 0, hp: 0, wreck: true, deployed: true, camouflaged: true })
  until(() => hq.n === 1, eng)
  assert.equal(stock.parts, parts - 2)
  assert.ok(!hq.deployed && !hq.camouflaged && !hq.wreck && !hq.servicing)
  assert.ok(s.events.some((e) => e.title === '恢复指挥节点'))
})
test('陷车时保持挂接，工兵消耗燃料解困，恢复牵引', () => {
  const { s, hull, tow, eng, stock, step, until } = drill()
  Object.assign(hull, { x: -22, z: 5, n: 0, disabled: true, checked: 0, hp: 10, recover: true })
  until(() => tow.towId === hull.id, tow)
  const fuel = stock.fuel
  Object.assign(eng, { x: tow.x, z: tow.z })
  tow.bogged = true
  step(tow, eng)
  assert.equal(tow.responding, eng.id)
  until(() => !tow.bogged, tow, eng)
  assert.equal(stock.fuel, fuel - 1)
  assert.equal(hull.towedBy, tow.id)
  assert.ok(tow.service.winched)
  assert.ok(s.events.some((e) => e.title === '牵引受阻'))
  assert.ok(s.events.some((e) => e.title === '解除受困'))
})
test('缴获空弹仓车辆必须确认身份，接车时重建武器并清除旧方情报', () => {
  const { s, eng, stock, until, step } = drill()
  const hull = s.units.find((v) => v.abandoned)
  Object.assign(eng, { x: s.bases[0].x + 2, z: 1 })
  Object.assign(hull, {
    x: eng.x,
    z: eng.z,
    side: 1,
    n: 0,
    wreck: false,
    hp: 19,
    disabled: true,
    hazard: false,
    magCap: 0,
    mag: 0,
    clues: [{ kind: 'foot' }],
  })
  until(() => eng.service?.fixed, eng)
  const parts = stock.parts
  eng.link = 0
  step(eng)
  assert.equal(hull.side, 1)
  assert.equal(stock.parts, parts)
  assert.ok(s.events.some((e) => e.kind === 'interrupt' && e.reason.includes('通信中断')))
  eng.link = 1
  until(() => hull.side === 0, eng)
  assert.ok(hull.mag > 0 && hull.mag === hull.magCap && hull.mag <= hull.ammo)
  assert.deepEqual(hull.clues, [])
  assert.equal(s.stats[0].captured, 1)
})
test('前送任务断链停止定位和交付，近距接应仍能交接', () => {
  const { s, hull, stock, truck } = drill()
  Object.assign(hull, { x: -25, z: 1, ammo: 0 })
  const rounds = stock.ammo + truck.supplyAmmo
  resupply(s, truck, 0.1)
  assert.equal(truck.deliveryId, hull.id)
  assert.equal(truck.state, '装载中')
  assert.equal(truck.supplyAmmo, 0)
  assert.equal(stock.ammo, rounds)
  hull.radioQuality = 0
  resupply(s, truck, 0.1)
  assert.equal(truck.deliveryId, null)
  assert.equal(hasSupply(s, hull), false)
  assert.ok(s.events.some((e) => e.kind === 'interrupt' && e.reason === '通信中断'))
  Object.assign(hull, { x: truck.x + 1, z: truck.z })
  assert.equal(hasSupply(s, hull), true)
  for (let i = 0; i < 45; i++) {
    s.t = ++s.tick / 10
    resupply(s, truck, 0.1)
    if (i === 25) {
      assert.equal(truck.state, '卸载补给')
      assert.equal(hull.ammo, 0)
      assert.equal(stock.ammo + truck.supplyAmmo, rounds)
    }
  }
  assert.equal(hull.ammo, hull.maxAmmo)
  assert.equal(stock.ammo + truck.supplyAmmo + hull.ammo, rounds)
  assert.ok(s.events.some((e) => e.title === '前送交接' && e.kind === 'success'))
})
