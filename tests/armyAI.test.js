import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { armyStep, contactPriority } from '../src/armyAI.js'
import { picture, assess, memory, serviceValue } from '../src/opposition.js'

const army = (blueArmy = 'regular', redArmy = 'regular', mode = 'field') => {
  const s = new Sim({ redArmy, blueArmy, mode, difficulty: 'standard', seed: 337 })
  s.t = 10
  s.tick = 100
  return s
}
const unit = (s, i, role) => s.units.find((u) => u.side === i && u.n && u.role === role)
const mark = (s, role, i = 1) => {
  const target = unit(s, 1 - i, role)
  const m = { role, x: 0, z: -1, id: target.id, confidence: 0.9, time: s.t, initial: 0.9 }
  s.intel[i].push(m)
  return m
}
const deliver = (s) => {
  s.t = Math.max(...s.queue.map((q) => q.eta)) + 0.001
  s.tick = Math.round(s.t * 10)
  s.deliver()
}
test('每个阵营只用本方报告，已知阵营只能改变同批报告的价值', () => {
  const s = army()
  const reports = ['supply', 'mortar', 'engineer'].map((role) => mark(s, role))
  for (const [foe, expected] of [
    ['regular', 'supply'],
    ['barrage', 'mortar'],
    ['irregular', 'engineer'],
  ]) {
    assert.equal(contactPriority(foe, reports, s.t)?.role, expected)
    assert.equal(contactPriority(foe, reports, s.t + 8), null)
    assert.equal(
      contactPriority(
        foe,
        reports.map((r) => ({ ...r, confidence: 0.4 })),
        s.t,
      ),
      null,
    )
  }
  const before = serviceValue(s, 1, reports[1])
  s.armies[0].id = 'barrage'
  assert.ok(serviceValue(s, 1, reports[1]) > before)
  assert.equal(serviceValue(s, 1, { ...reports[1], time: 0 }), 0)
})
test('双方的首轮野战计划走正常延迟和带宽，未知位置、库存与私有态势不改变蓝方计划', () => {
  const s = army('barrage', 'irregular'),
    b = army('barrage', 'irregular')
  Object.assign(unit(b, 0, 'engineer'), { x: 44, z: 38 })
  Object.assign(b.armies[0], {
    policy: 'save',
    tech: 2,
    fieldNotes: [{ kind: 'tunnel', x: 33, z: 0, time: 8 }],
  })
  b.resources[0].ammo = 0
  b.staff[0].attention = 0
  b.band[0] = 0
  const before = structuredClone(s.plans[1])
  for (const sim of [s, b]) assert.equal(armyStep(sim, 1), true)
  assert.deepEqual(s.queue, b.queue)
  assert.equal(s.queue.length, 1)
  assert.equal(s.queue[0].slots, 1)
  assert.ok(s.queue[0].eta > s.t)
  assert.deepEqual(s.plans[1], before)
  const band = s.band[1]
  deliver(s)
  assert.notDeepEqual(s.plans[1], before)
  assert.equal(s.band[1], band - 1)
  assert.equal(s.armies[1].cycle.phase, 'volley')
  assert.ok(s.armies[1].events.some((e) => e.key === 'plan'))
})
test('初始姿态、后续保障冲击与多线展开因阵营而异', () => {
  const widths = []
  for (const [id, phase] of [
    ['regular', 'brace'],
    ['barrage', 'volley'],
    ['irregular', 'raid'],
  ]) {
    const s = army(id)
    s.strategy(1)
    assert.equal(s.armies[1].cycle.phase, phase)
    const [a, b] = s.queue[0].patch.plan.groups
    widths.push(Math.abs(a.goal.z - b.goal.z))
    deliver(s)
    if (id === 'regular') {
      const u = s.units.find((u) => u.side === 1 && u.variant === 'tank')
      Object.assign(u, { n: 1, staging: false, fuel: 4, ammo: 8 })
    } else if (id === 'barrage') s.resources[1].shells = 0
    else s.casualties.push(...Array.from({ length: 3 }, () => ({ side: 1, dead: false })))
    s.strategy(1)
    assert.equal(s.armies[1].cycle.phase, { regular: 'exploit', barrage: 'spread', irregular: 'recover' }[id])
  }
  assert.equal(new Set(widths).size, 3)
})
test('脱离命令、玩家绘制路线与指挥预算不足都能阻断自动改令', () => {
  const s = army()
  s.plans[0].groups[0].route = [{ x: -31, z: 9 }]
  armyStep(s, 0)
  assert.equal(s.queue.length, 0)
  for (const reason of ['withdraw', 'signal', 'band', 'attention']) {
    const b = army()
    if (reason === 'withdraw') b.orders[1].mission = 'withdraw'
    if (reason === 'signal') b.command[1].link = 0.1
    if (reason === 'band') b.band[1] = 0
    if (reason === 'attention') b.staff[1].attention = 0
    b.strategy(1)
    assert.equal(b.queue.length, 0)
  }
})
test('节点模式通过报告触发炮位反制，实际占用注意力，手令能抢回优先级', () => {
  for (const i of [0, 1]) {
    const s = army('barrage', 'barrage', 'nodes')
    const spot = mark(s, 'mortar', i)
    const op = unit(s, i, 'fpv')
    s.resources[i].drones = 1
    s.orders[i].fpv = true
    s.band[i] = 3
    assert.ok(armyStep(s, i))
    const q = s.queue[0]
    assert.equal(q.patch.directive.subject, spot.id)
    assert.equal(q.patch.directive.kind, 'drone')
    assert.equal(q.patch.directive.uid, op.id)
    const attention = s.staff[i].attention
    deliver(s)
    assert.equal(op.directive.subject, spot.id)
    assert.equal(s.staff[i].attention, attention - q.cost)
    s.order({ directive: { uid: op.id, kind: 'release' } }, i)
    deliver(s)
    assert.ok(!op.directive)
  }
})
test('反隐蔽工事调令必须基于新鲜工事报告，无报告不能指定未观察到的地道口', () => {
  const s = army('regular', 'irregular', 'nodes')
  const engineer = unit(s, 1, 'engineer')
  s.map.tunnels.push({ side: 0, id: 1, a: { x: 34, z: -5 }, b: { x: 37, z: 14 } })
  armyStep(s, 1)
  assert.equal(s.queue.length, 0)
  const p = { x: engineer.x + 3, z: engineer.z }
  s.armies[1].fieldNotes = [{ kind: 'tunnel', ...p, time: s.t }]
  s.t += 2
  armyStep(s, 1)
  assert.equal(s.queue[0].patch.directive.kind, 'sweep')
  assert.deepEqual(s.queue[0].patch.directive.route, [p])
})
test('节点丢失后使用本方断联证据，正规优先补给、非正规优先接应', () => {
  for (const [id, expected] of [
    ['regular', 'B'],
    ['barrage', 'B'],
    ['irregular', 'C'],
  ]) {
    const s = army(id, 'regular', 'nodes')
    const packet = picture(
      s,
      1,
      s.units.filter((u) => u.side === 1),
    )
    for (const p of packet.sites) Object.assign(p, { online: false, observed: false, support: 0 })
    assert.equal(assess(packet, memory()).main.code, expected)
  }
})
