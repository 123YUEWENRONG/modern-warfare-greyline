import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { initAtoms } from '../src/atoms.js'
import { coordinateTeams } from '../src/tactics.js'

function scene(side = 0) {
  const s = new Sim({ scale: 'large', seed: 337 })
  if (!s.events) initAtoms(s)
  const get = (role, team = side) => s.units.find((u) => u.side === team && u.role === role && u.n)
  const scout = get('scout'),
    sniper = get('sniper'),
    mortar = get('mortar'),
    enemy = get('sniper', 1 - side)
  for (const u of s.units) {
    if (!u.n) continue
    u.deployed = true
    u.seen = []
    u.link = 1
    u.suppression = 0
    u.x = side === u.side ? -31 : 42
    u.z = -1
  }
  s.t = 20
  s.tick = 200
  s.command[side].fireReady = 0
  s.nav.los = () => true
  enemy.x = 0
  scout.x = -15
  sniper.x = -24
  scout.seen = [enemy.id]
  const pulse = () => {
    s.t += 0.5
    s.tick += 5
    coordinateTeams(s)
  }
  return { s, get, scout, sniper, mortar, enemy, pulse }
}
for (const side of [0, 1]) {
  test((side ? '东' : '西') + '侧 · 侦察、狙击复核、观察修正及撤离关联同一条因果链', () => {
    const { s, scout, sniper, mortar, enemy, pulse } = scene(side)
    coordinateTeams(s)
    const board = s.board[side]
    assert.equal(board.jobs[0].key, 'sniper')
    const chain = board.jobs[0].chain
    assert.equal(sniper.drill.targetId, enemy.id)
    assert.equal(sniper.drill.chain, chain)
    sniper.lastShot = s.t
    sniper.lastShotTarget = enemy.id
    s.band[side] = 3
    pulse()
    assert.equal(board.observation.stage, 'mortar')
    for (let i = 0; i < 5 && !mortar.correction; i++) pulse()
    assert.equal(mortar.correction?.targetId, enemy.id)
    assert.equal(mortar.correction?.observerId, scout.id)
    mortar.lastCorrectionChain = chain
    pulse()
    assert.equal(mortar.correction, null)
    assert.equal(scout.drill?.mode, 'withdraw')
    assert.equal(scout.drill?.chain, chain)
    const steps = s.events.filter((e) => e.chain === chain)
    assert(steps.some((e) => e.kind === 'success' && e.title === '狙击复核'))
    assert(steps.some((e) => e.kind === 'success' && e.title === '观察修正'))
  })
}

test('黑板不读取未观测单位，断链衰减而不更新位置，引导中断', () => {
  const { s, scout, enemy, pulse } = scene()
  coordinateTeams(s)
  const net = s.board[0]
  assert.equal(net.reports.length, 1)
  const mark = net.reports[0]
  enemy.x = 19
  scout.seen = []
  s.command[0].ew = true
  scout.link = 0.1
  pulse()
  assert(scout.radioQuality < 0.35)
  assert(net.reports[0].confidence < mark.confidence)
  assert.equal(net.reports[0].x, mark.x)
  assert(s.events.some((e) => e.kind === 'interrupt' && e.title === '狙击复核'))
  for (let i = 0; i < 11; i++) pulse()
  assert.equal(net.reports.length, 0)
})

test('伤员和缴获同时求援时优先救护，无空闲响应单位会记录拒绝并释放警戒', () => {
  const { s, get, scout, pulse } = scene()
  scout.seen = []
  const medic = get('medic'),
    engineer = get('engineer'),
    mg = get('mg')
  s.orders[0].priority = 'medical'
  for (const v of s.units)
    if (v !== mg && v.side === 0 && ['rifle', 'scout', 'reserve', 'mg'].includes(v.role)) v.departure = 99
  Object.assign(medic, { x: -21, z: 0, carry: 'back', service: { kind: 'wound', chain: '后送待测' } })
  Object.assign(engineer, { x: -20, z: 2, work: 0.5, service: { kind: 'loot', chain: '缴获待测' } })
  Object.assign(mg, { x: -24, z: 0 })
  coordinateTeams(s)
  const net = s.board[0]
  assert.equal(net.jobs.length, 1)
  assert.equal(net.jobs[0].from, medic.id)
  assert.equal(medic.escortId, mg.id)
  assert.equal(mg.drill.mode, 'guard')
  assert(s.events.some((e) => e.kind === 'reject' && e.chain === '缴获待测' && e.reason && e.result))
  mg.suppression = 0.92
  pulse()
  assert.equal(medic.escortId, null)
  assert(s.events.some((e) => e.kind === 'interrupt' && e.chain === '后送待测'))
})

test('弱链路远程协同拒绝，近距手势不能传递间瞄引导', () => {
  const { s, get, mortar, scout, sniper, pulse } = scene()
  Object.assign(scout, { link: 0.15, x: -17 })
  Object.assign(sniper, { x: -18 })
  Object.assign(mortar, { x: -21 })
  get('hq').hp = 66
  s.command[0].ew = true
  coordinateTeams(s)
  for (let i = 0; i < 3; i++) pulse()
  assert(!mortar.correction)
  assert(!sniper.drill?.targetId)
  assert.equal(s.board[0].accepted, 0)
  assert(s.events.filter((e) => e.kind === 'reject' && e.reason.includes('干扰')).length >= 2)
})

test('同组掩护轮换，告警优先，指定途经点不被操典覆盖', () => {
  const { s, scout, enemy } = scene()
  scout.seen = []
  const team = s.units.filter((v) => v.side === 0 && v.role === 'rifle')
  const [one, two] = team
  for (const v of team) v.departure = 95
  for (const v of [one, two])
    Object.assign(v, { departure: 0, groupKey: 'a', style: 'steady', seen: [enemy.id], x: -15, z: 0 })
  coordinateTeams(s)
  assert.deepEqual(new Set([one.drill.mode, two.drill.mode]), new Set(['cover', 'bound']))
  const lastMode = one.drill.mode
  s.t += 3
  s.tick += 30
  coordinateTeams(s)
  assert.notEqual(one.drill.mode, lastMode)
  s.groupFor(one).route = [{ x: -5, z: 5 }]
  two.droneWarningUntil = s.t + 2
  coordinateTeams(s)
  assert.equal(one.drill.mode, 'normal')
  assert.equal(two.drill.mode, 'evade')
})

test('指挥节点离线时就近调派工兵，现场接手后清理请求', () => {
  const { s, get, scout, pulse } = scene()
  scout.seen = []
  const hq = get('hq'),
    eng = get('engineer')
  Object.assign(hq, { wreck: true, n: 0, hp: 0 })
  coordinateTeams(s)
  assert.equal(eng.relayRequest?.id, hq.id)
  assert.equal(s.board[0].online, 0)
  const chain = eng.relayRequest.chain
  hq.responding = eng.id
  eng.assistId = hq.id
  eng.service = { kind: 'relay', chain }
  pulse()
  assert.equal(eng.relayRequest, null)
  assert(s.events.some((e) => e.chain === chain && e.kind === 'success' && e.reason.includes('接手')))
})
