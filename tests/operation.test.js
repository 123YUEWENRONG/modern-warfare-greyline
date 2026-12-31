import { Nav, navigation } from '../src/nav.js'
import { makeMap } from '../src/map.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { fresh, after, procurement } from '../src/campaign.js'
import {
  beginOperation,
  availableSectors,
  setSector,
  markProgress,
  ending,
  taskProgress,
  serviceName,
} from '../src/operation.js'
const create = () => beginOperation({ ...fresh(337), scale: 'large' })
function resolved(c, win = true, partial = false) {
  const s = new Sim(c)
  s.result = { win, partial, reason: 'test' }
  return after(c, s, false)
}
test('归途行动 · 不重复已经结算的战场，两条路线均抵达终局，保留完整战史', () => {
  for (const choice of ['river', 'quarry']) {
    let c = create()
    assert.deepEqual(availableSectors(c), ['village'])
    assert(!setSector(c, 'yard'))
    c = resolved(c)
    assert.equal(c.intel, 0.25)
    assert.deepEqual(availableSectors(c), ['river', 'quarry'])
    assert(setSector(c, choice))
    c = resolved(c)
    assert(!setSector(c, choice))
    assert.equal(c.theater, choice === 'river' ? 'quarry' : 'river')
    c = resolved(c)
    assert.equal(c.theater, 'yard')
    assert.equal(c.stage, 2)
    c = resolved(c)
    assert(c.finished)
    assert.equal(new Set(c.history.map((h) => h.theater)).size, 4)
    assert.equal(availableSectors(c).length, 0)
    assert.equal(ending(c).score, 8)
    assert(ending(c).win)
  }
})
test('结局需要末战胜利和战果门槛，部分成功可补足一分', () => {
  const check = (a) => ending({ history: a.map((x) => ({ win: x === 2, partial: x === 1 })) })
  assert.equal(check([2, 2, 2, 1]).win, false)
  assert.equal(check([0, 0, 2, 2]).win, false)
  assert.equal(check([0, 1, 2, 2]).win, true)
  assert.equal(check([1, 1, 1, 2]).score, 5)
})
test('松岬编组站 · 五线站场、完整节点与阻挡，属于独立可玩地图', () => {
  const s = new Sim({ ...fresh(), theater: 'yard' })
  assert.equal(s.map.rails.length, 5)
  assert(s.map.obstacles.filter((o) => o.kind === 'wagon').length >= 20)
  for (const o of s.objectives) assert.deepEqual(s.nav.free(o, 1.7), { x: o.x, z: o.z })
  const train = s.map.obstacles.find((o) => o.kind === 'wagon')
  assert(!s.nav.los({ x: train.x, z: train.z - 3 }, { x: train.x, z: train.z + 3 }))
  s.deploy(s.plans[0])
  for (let i = 0; i < 120; i++) s.step()
  assert(!s.result)
  assert.equal(s.map.tunnels.length, 0)
})
test('发车窗口因断线重算，独立作战不会触发战役胜利', () => {
  const s = { operation: true, theater: 'yard', network: [{ relay: true, online: ['A', 'C'] }], staff: [{}] }
  for (let i = 0; i < 349; i++) assert.equal(markProgress(s), '')
  s.network[0].relay = false
  markProgress(s)
  assert.equal(s.dispatchTicks, 0)
  s.network[0].relay = true
  for (let i = 0; i < 156; i++) markProgress(s)
  s.network[0].cuts = { AC: { cut: true } }
  markProgress(s)
  assert.equal(s.dispatchTicks, 0)
  assert.match(taskProgress(s), /联络路中断/)
  s.network[0].cuts.AC.cut = false
  for (let i = 0; i < 349; i++) markProgress(s)
  assert.match(taskProgress(s), /34 \/ 35/)
  assert.match(markProgress(s), /发出/)
  s.operation = false
  assert.equal(markProgress(s), '')
})
test('固定编号、个体差异、训练、阵亡除籍、后送休养和补员互相一致', () => {
  const c = create(),
    s = new Sim(c),
    u = s.units[0]
  assert.equal(new Set(Array.from({ length: 300 }, (_, i) => serviceName(i + 1, 337))).size, 300)
  const [fallen, patient, stranded, veteran] = u.members
  for (const m of [fallen, patient, stranded]) {
    m.hp = 0
    s.casualties.push({ memberId: m.id, side: 0, dead: m === fallen, evacuated: m === patient })
  }
  u.n -= 3
  s.result = { win: false, reason: '撤出' }
  Object.assign(s.stats[0], { killed: 1, wounded: 2, evacuated: 1 })
  const next = after(c, s, false),
    s2 = new Sim(next)
  assert.equal(next.hospital, 2)
  assert(
    !s2.units[0].members.some((m) => [fallen.serial, patient.serial, stranded.serial].includes(m.serial)),
  )
  const returning = s2.units[0].members.find((m) => m.serial === veteran.serial)
  assert.equal(returning.name, veteran.name)
  assert.equal(returning.bias, veteran.bias)
  assert(returning.training > veteran.training)
  assert.equal(returning.tours, 1)
  assert.equal(next.roll.find((r) => r.serial === stranded.serial).wait, 2)
  const later = resolved(next)
  assert.equal(later.roll.find((r) => r.serial === patient.serial).wait, 0)
  assert.equal(later.roll.find((r) => r.serial === stranded.serial).wait, 1)
  procurement(next)[0][4]()
  const s3 = new Sim(next)
  assert(s3.units[0].members.some((m) => m.serial === patient.serial))
  assert(!s3.units[0].members.some((m) => m.serial === fallen.serial))
  assert.equal(c.roll.length, 0)
})
test('同一战役检查点恢复后逐兵状态、目标和交替掩护可复现', () => {
  const c = resolved(create())
  const run = (cfg) => {
    const s = new Sim(cfg)
    s.deploy(structuredClone(s.plans[0]))
    for (let i = 0; i < 75; i++) s.step()
    return s.units.map((u) => [u.fileTeam, u.members?.map((m) => [m.serial, m.x, m.z, m.targetId, m.mode])])
  }
  assert.deepEqual(run(c), run(JSON.parse(JSON.stringify(c))))
})

test('松岬编组站 · 双方基地到各节点及节点之间均允许步兵、担架、装甲和拖车双向通行', () => {
  const wrecks = [
    [-16, 6],
    [1, -5],
    [18, -5],
    [-31, 9],
    [-9, 21],
    [30, 15],
  ].map(([x, z], id) => ({ id, x, z, disabled: true, role: 'apc' }))
  for (let stage = 0; stage <= 2; stage++) {
    const map = makeMap(stage, 'yard'),
      nav = new Nav({ map, units: wrecks, craters: [], smokes: [] })
    const endpoints = map.sites
      .map(([x, z]) => ({ x, z }))
      .concat([
        { x: -66, z: 0 },
        { x: 66, z: 0 },
      ])
    for (const a of endpoints)
      for (const b of endpoints)
        if (a !== b)
          for (const [type, r] of Object.entries(navigation.width)) {
            const u = {
              ...a,
              role: type === 'armor' ? 'supply' : type === 'trailer' ? 'tow' : 'rifle',
              side: Number(a.x > 0),
              towId: type === 'trailer' ? 8 : null,
            }
            const route = nav.plan(u, b, r)
            let p = a
            for (const next of route) {
              assert.ok(nav.clear(p, next, r))
              p = next
            }
            assert.ok(Math.hypot(p.x - b.x, p.z - b.z) < 0.05, JSON.stringify({ stage, type, a, b, p }))
          }
  }
})
