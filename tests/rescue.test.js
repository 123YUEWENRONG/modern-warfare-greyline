// Real navigation, supports and clocks. Only the listed responders are stepped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { support, updateSupport } from '../src/support.js'
import { subjects } from '../src/command.js'
import { knownWound, patientChain } from '../src/rescue.js'

function site(side = 0) {
  const s = new Sim({ seed: 12345 })
  const find = (team, role) => s.units.find((u) => u.role === role && u.side === team && u.n > 0)
  const medic = find(side, 'medic')
  const rifle = find(side, 'rifle')
  const threat = find(1 - side, 'rifle')
  const watcher = find(side, 'scout')
  for (const u of s.units) if (![medic, threat, rifle, watcher].includes(u)) u.n = 0
  s.orders[side].priority = 'combat'
  s.orders[side].salvage = false
  s.doctrine[side] = 'maneuver'
  s.resources[side].med = 4
  s.resources[side].smoke = 0
  const patient = {
    id: 2017,
    side,
    source: rifle.id,
    at: 0,
    x: -40,
    z: -16,
    bleed: 70,
    severity: 0.2,
    shock: false,
  }
  s.casualties.push(patient)
  s.stats[side].wounded = 1
  function place(u, x, z) {
    Object.assign(u, { x, z, link: 1, morale: 0.9, suppression: 0, fatigue: 0 })
    for (const m of u.members ?? []) Object.assign(m, { x, z })
  }
  place(medic, -44, -16)
  place(rifle, 42, 0)
  place(watcher, 42, 0)
  place(threat, -40, -6)
  s.nav.update()
  const run = (count, ...responders) => {
    for (let i = 0; i < count; i++) {
      s.t = ++s.tick / 10
      s.band = [3, 3]
      s.nav.update()
      updateSupport(s, 0.1)
      for (const u of responders) support(s, u, 0.1)
    }
  }
  const until = (stop, ...responders) => {
    for (let i = 0; i < 650 && !stop(); i++) run(1, ...responders)
    assert.ok(stop(), JSON.stringify(s.events.slice(-4)))
  }
  const logged = (title, kind) =>
    s.events.some((e) => e.title === title && e.kind === kind && e.chain === patientChain(patient))
  return { s, medic, rifle, watcher, threat, patient, place, run, until, logged }
}

for (const side of [0, 1]) {
  test('本地目视救援无需通联，远端接应必须收到同侧有效伤员报告 · ' + side, () => {
    const { s, medic, rifle, watcher, patient, place, run, until, logged } = site(side)
    place(medic, -64, 0)
    run(8, medic)
    assert.ok(!medic.service)
    assert.equal(subjects(s, medic, 'evacuate').length, 0)
    place(rifle, -42, -16)
    rifle.link = 0
    run(10, medic)
    assert.ok(knownWound(s, rifle, patient))
    assert.ok(!knownWound(s, medic, patient))
    place(watcher, -40, -14)
    s.staff[side].quiet = true
    run(10, medic)
    assert.ok(!patient.call)
    s.staff[side].quiet = false
    until(() => patient.call, medic)
    assert.ok(logged('伤员报点', 'team'))
    assert.equal(patient.call.from, watcher.id)
    assert.equal(subjects(s, medic, 'evacuate').length, 0)
    medic.link = 0.05
    run(12, medic)
    assert.ok(!medic.service)
    medic.link = 1
    assert.deepEqual(subjects(s, medic, 'evacuate'), [patient])
    until(() => medic.service, medic)
    assert.equal(patient.responding, medic.id)
    assert.ok(patient.enRoute, '远方救援接单时同组成员仍可在现场包扎')
  })

  test('利用掩体抛绳牵回暴露伤员，留拖痕，放下绳索后才止血 · ' + side, () => {
    const { s, medic, threat, patient, run, until, logged } = site(side)
    const start = { x: medic.x, z: medic.z }
    medic.seen = [threat.id]
    run(1, medic)
    assert.ok(logged('抛绳接应', 'team'))
    assert.equal(medic.action.id, 'rope')
    assert.equal(medic.action.hands, 2)
    assert.ok(!medic.action.fire)
    assert.equal(patient.x, -40)
    assert.equal(patient.enRoute, false)
    until(() => patient.x < -40.5, medic)
    assert.equal(medic.service.line.id, patient.id)
    assert.equal(medic.service.line.tension, 1)
    assert.equal(medic.service.line.x, patient.x)
    assert.ok(s.traces.some((q) => q.kind === 'drag'))
    assert.equal(s.resources[side].med, 4)
    until(() => logged('抛绳接应', 'success'), medic)
    assert.deepEqual({ x: medic.x, z: medic.z }, start)
    assert.ok(Math.abs(patient.x - medic.x) <= 1.2)
    assert.ok(!medic.carry && !patient.carrierId && !patient.stable)
    medic.seen = []
    until(() => patient.stable, medic)
    assert.equal(s.resources[side].med, 3)
    assert.equal(s.stats[side].evacuated, 0)
  })
}

test('绳路受压中断保留移动距离，不把伤员传送到救援者身边', () => {
  const { s, medic, threat, patient, run, until, logged } = site()
  medic.seen = [threat.id]
  until(() => patient.x < -40.5, medic)
  const x = patient.x
  medic.suppression = 0.93
  run(1, medic)
  assert.equal(patient.x, x)
  assert.ok(!patient.carrierId)
  assert.equal(s.resources[0].med, 4)
  assert.ok(!medic.service?.line)
  assert.ok(logged('抛绳接应', 'interrupt'))
  assert.ok(!logged('抛绳接应', 'success'))
})

test('休克、未发现威胁或陈旧报告均不触发抛绳', () => {
  for (const why of ['shock', 'unseen', 'stale', 'quiet']) {
    const { s, medic, threat, patient, run, logged } = site()
    if (why === 'shock') {
      patient.shock = true
      medic.seen = [threat.id]
    }
    if (why === 'stale' || why === 'quiet') {
      s.intel[0].push({ x: threat.x, z: threat.z, time: why === 'stale' ? -15 : 0, confidence: 0.95 })
      if (why === 'quiet') s.staff[0].quiet = true
    }
    run(6, medic)
    assert.ok(!logged('抛绳接应', 'team'), why)
  }
})

test('接应队目视前路威胁才改变行进方向，保留原目标', () => {
  for (const seen of [false, true]) {
    const { s, medic, threat, patient, place, run, logged } = site()
    place(medic, -48, -14)
    Object.assign(patient, { x: -34.4, z: -14 })
    place(threat, -42, -4)
    if (seen) medic.seen = [threat.id]
    const goal = { x: patient.x, z: patient.z }
    run(1, medic)
    assert.equal(logged('接应绕行', 'team'), seen)
    if (!seen) continue
    const detour = medic.service.bypass
    assert.deepEqual(detour.goal, goal)
    assert.ok(s.nav.clear(medic, detour, detour.width))
    assert.ok(detour.z < -15)
    assert.ok(s.nav.cover(detour, threat) > 0.35)
    run(5, medic)
    assert.ok(medic.z < -14)
    assert.equal(medic.assistId, patient.id)
  }
})

test('担架组失能后由邻组接替，同一后送链只扣一次药、只移交一次', () => {
  const { s, patient, medic, rifle, place, until, run, logged } = site()
  place(medic, -48, 0)
  Object.assign(patient, { x: -48, z: 0, shock: true, severity: 0.9 })
  until(() => medic.carry === 'stretcher', medic)
  const drop = { x: medic.x, z: medic.z }
  medic.n = 0
  place(rifle, drop.x + 2, drop.z)
  run(1)
  assert.ok(logged('现场交接中断', 'interrupt'))
  assert.deepEqual({ x: patient.x, z: patient.z }, drop)
  assert.ok(!medic.carry && !medic.service && !patient.carrierId)
  until(() => rifle.carry, rifle)
  assert.ok(logged('接替后送', 'team'))
  assert.equal(patient.carrierId, rifle.id)
  until(() => patient.evacuated, rifle)
  run(15, rifle)
  assert.equal(s.resources[0].med, 3)
  assert.equal(s.stats[0].evacuated, 1)
})

test('报告后无人接应的失血超时沿伤员原链追溯，死亡不重复计数', () => {
  const { s, patient, logged, run } = site()
  patient.bleed = 4
  run(55)
  assert.ok(patient.dead)
  assert.ok(logged('伤员报点', 'team'))
  assert.ok(logged('后送失血超时', 'fail'))
  assert.equal(s.stats[0].killed, 1)
  assert.equal(s.stats[0].wounded, 0)
  assert.equal(s.stats[0].evacuated, 0)
})
test('无医疗优先命令时，邻组仅就地止血，随后返回原任务，医疗兵接手不重复耗药', () => {
  const { s, patient, medic, rifle, watcher, place, until, run, logged } = site()
  place(medic, -65, 0)
  place(rifle, -42, -16)
  patient.source = watcher.id
  patient.bleed = 23
  until(() => rifle.job === 'treat', rifle)
  assert.ok(rifle.service.firstAid)
  assert.equal(s.resources[0].med, 4)
  until(() => logged('邻组急救', 'success'), rifle)
  assert.equal(s.resources[0].med, 3)
  assert.equal(patient.x, -40)
  assert.ok(patient.stable && !patient.evacuated)
  assert.ok(!patient.responding && !rifle.service && !rifle.carry)
  run(10, rifle)
  assert.ok(!rifle.service)
  until(() => medic.carry, medic)
  assert.equal(s.resources[0].med, 3)
  assert.equal(patient.carrierId, medic.id)
})
test('准备担架时失去第二人必须重新绑绳，旧动作的进度不能套用', () => {
  const { s, patient, medic, place, run, until, logged } = site()
  place(medic, -48, 0)
  Object.assign(patient, { x: -48, z: 0, shock: true, severity: 0.9, stable: true })
  until(() => medic.job === 'load' && medic.work > 0.7, medic)
  assert.equal(medic.service.mode, 'stretcher')
  medic.n = 1
  run(1, medic)
  assert.equal(medic.service.mode, 'rope')
  assert.ok(medic.work < 0.15)
  assert.ok(!medic.carry && !patient.carrierId)
  assert.ok(logged('准备双人担架', 'degrade'))
  until(() => medic.carry, medic)
  assert.equal(medic.carry, 'rope')
  assert.equal(patient.carrierId, medic.id)
  assert.equal(s.resources[0].med, 4)
})
