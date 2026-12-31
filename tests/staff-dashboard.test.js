import assert from 'node:assert/strict'
import test from 'node:test'
import { Sim } from '../src/sim.js'
import { staffCards, scenarioName, staffEquipmentShortcuts } from '../src/staffUI.js'
import { staffAvailable, staffEquipment, staffRole, staffRosterGroups, staffRosterUnits } from '../src/staffSummary.js'

test('staff dashboard displays actual friendly specialist and vehicle equipment, with actionable ids', () => {
  const s = new Sim()
  const html = staffCards(s)
  for (const label of ['当前目标', '快速操作', '装甲与车辆', '步兵战车', '反装甲火箭筒组', '无人机组', '迫击炮组', '补给车', '人员'])
    assert.ok(html.includes(label), label)
  for (const u of s.units.filter(u => u.side === 0 && staffAvailable(u))) {
    assert.ok(html.includes('data-sf="edit/' + u.id + '"'))
    assert.ok(html.includes('data-sf="focus/' + u.id + '"'))
    assert.ok(html.includes(staffEquipment(u)))
  }
  for (const u of s.units.filter(u => u.side === 1)) {
    assert.ok(!html.includes('data-sf="edit/' + u.id + '"'))
    assert.ok(!html.includes('data-sf="focus/' + u.id + '"'))
  }
  const grouped = staffRosterGroups(s).flatMap(g => g.units)
  assert.deepEqual(new Set(grouped), new Set(staffRosterUnits(s)))
  assert.equal(staffRole({ role: 'tank' }), '主战坦克')
  assert.ok(!html.includes('焦骸'))
})

test('disabled own equipment remains in the ledger but has no command buttons', () => {
  const s = new Sim()
  const u = s.units.find(u => u.side === 0 && u.role === 'apc')
  u.disabled = true
  const html = staffCards(s)
  assert.ok(html.includes('失能'))
  assert.ok(html.includes(staffRole(u) + ' · ' + u.name))
  assert.ok(!html.includes('data-sf="edit/' + u.id + '"'))
  assert.ok(!html.includes('data-sf="focus/' + u.id + '"'))
  const group = staffRosterGroups(s).find(g => g.key === 'armor')
  assert.equal(group.ready, group.units.filter(staffAvailable).length)
  assert.ok(group.ready < group.units.length)
})

test('field encounter dashboard presents force and time win condition without node tasks', () => {
  const s = new Sim({ mode: 'field' })
  const html = staffCards(s)
  assert.match(scenarioName(s.scenario), /野战遭遇/)
  assert.match(html, /野战遭遇/)
  assert.match(html, /主战坦克 · 山岳/)
  assert.match(html, /步兵战车 · 磐石/)
  const tank = s.units.find(u=>u.side === 0 && u.variant === 'tank')
  assert.equal(staffRole(tank), '主战坦克')
  assert.ok(html.includes('data-sf="edit/' + tank.id + '"'))
  const quick = staffEquipmentShortcuts(s)
  for (const label of ['主战坦克', '步兵战车', '反装甲火箭筒', '无人机', '迫击炮', '补给车'])
    assert.ok(quick.includes(label), label)
  assert.ok(quick.includes('data-sf="edit/' + tank.id + '"'))
  assert.match(html, /不要求占领/)
  assert.match(html, /剩余有效分队比例结算/)
  assert.doesNotMatch(html, /data-sf="nodes"|计划顺序|节点联网|三站接网/)
  assert.ok(html.includes('data-sf="edit/'))
})
