import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { fresh, after, procurement } from '../src/campaign.js'
import {
  armyTick,
  buildWorkshop,
  limitsFor,
  muster,
  profile,
  setupDefaults,
  startingStock,
  workshop,
} from '../src/armies.js'
import { armyHistory, armyStaff, armyStrip } from '../src/armyUI.js'
import { lag } from '../src/command.js'
import { resupply } from '../src/logistics.js'
const cfg = { ...fresh(337), ...setupDefaults, scale: 'large', mode: 'field' }
const team = (s, i, role) => s.units.find((u) => u.side === i && u.n && u.role === role)
const play = (s, t) => {
  while (!s.result && s.tick < t * 10) {
    s.step()
    s.effects.length = 0
  }
}
const make = (id, pack = 0, extra = {}) =>
  new Sim({ ...cfg, redArmy: id, blueArmy: id, redPack: pack, bluePack: pack, ...extra })
for (const id of ['regular', 'barrage', 'irregular']) {
  test(id + ' · 双方的成本、编组、携行库存、带宽和车载量相同', () => {
    for (const pack of [0, 1]) {
      const s = make(id, pack)
      const { stock, p, groups, pool } = muster(id, pack, 'large')
      for (const [i, a] of s.armies.entries()) {
        const troops = s.units.filter((u) => u.side === i && u.n && !u.trade && u.role === 'rifle')
        assert.equal(troops.length, groups)
        assert.ok(groups * profile(id).cost + p.price <= pool)
        assert.deepEqual(s.resources[i], stock)
        assert.equal(s.band[i], limitsFor(s, i).band)
        assert.equal(lag(s, i), profile(id).lag)
        assert.equal(s.network[i].policy.sop, profile(id).sop)
        const v = team(s, i, 'supply')
        s.groupFor(v).start = { ...s.bases[i] }
        resupply(s, v, 0.1)
        assert.equal(v.supplyAmmo, profile(id).haul)
        assert.equal(v.supplyAmmo + s.resources[i].ammo, stock.ammo)
        assert.equal(!!team(s, i, 'apc'), id !== 'irregular')
        assert.equal(a.id, id)
      }
      assert.equal(s.fieldStatus().own, s.fieldStatus().opponent)
    }
  })
}
test('工兵现场施工可以暂停，启动成本只收一次。断供、静默让火控降级，复联需要时间', () => {
  const s = make('regular')
  const n = s.units.length
  for (const [i, a] of s.armies.entries()) {
    const e = team(s, i, 'engineer'),
      h = team(s, i, 'hq')
    h.deployed = true
    Object.assign(e, { x: h.x, z: h.z })
    for (let j = 0; j < 30; j++) {
      s.tick++
      assert.ok(buildWorkshop(s, e, 0.1))
    }
    e.suppression = 0.92
    assert.equal(buildWorkshop(s, e, 0.1), false)
    e.suppression = 0
    for (let j = 0; j < 50; j++) {
      s.tick++
      buildWorkshop(s, e, 0.1)
    }
    assert.equal(a.tech, 1)
    assert.equal(s.resources[i].parts, profile(a.id).stock.parts - 2)
    assert.equal(s.units.filter((u) => u.side === i && u.staging).length, 1)
  }
  for (let j = 0; j < workshop.uplink; j++) armyTick(s)
  assert.equal(n, s.units.length)
  for (const [i, a] of s.armies.entries()) {
    assert.equal(a.tech, 2)
    assert.equal(a.counts.reinforce, 1)
    assert.equal(s.fieldStatus().ownRatio, 1)
    const v = team(s, i, 'supply')
    v.disabled = true
    armyTick(s)
    assert.equal(a.tech, 1)
    v.disabled = false
    s.staff[i].quiet = true
    armyTick(s)
    assert.equal(a.tech, 0)
    s.staff[i].quiet = false
    armyTick(s)
    assert.equal(a.tech, 1)
    for (let j = 1; j < workshop.lossDelay; j++) armyTick(s)
    assert.equal(a.tech, 2)
  }
})
test('炮弹转运受交接、站点、弹药与冷却限制。无交接或失去 B 不自动补炮弹', () => {
  const s = make('barrage', 0, { mode: 'nodes' })
  const r = s.resources[0],
    a = s.armies[0]
  r.shells = 1
  armyTick(s)
  assert.equal(r.shells, 1)
  s.stats[0].deliveries++
  armyTick(s)
  assert.equal(r.shells, 1)
  s.network[0].depot = s.objectives[1]
  const before = r.ammo
  armyTick(s)
  assert.equal(r.shells, 3)
  assert.equal(r.ammo, before - 22)
  s.stats[0].deliveries++
  armyTick(s)
  assert.equal(r.shells, 3)
  s.t = 45
  armyTick(s)
  assert.equal(r.shells, 5)
  s.t = 90
  r.shells = 1
  s.stats[0].deliveries++
  armyTick(s)
  assert.equal(a.depotUses, 2)
  assert.equal(r.shells, 1)
})
test('混合队的后送积压与回收有上限，不能凭空复制库存', () => {
  const s = make('irregular')
  const r = s.resources[0],
    v = r.ammo
  s.casualties = Array.from({ length: 3 }, () => ({ side: 0 }))
  s.stats[0].loot = 12
  for (let j = 0; j < 12; j++) armyTick(s)
  assert.equal(lag(s, 0), 2.45)
  assert.equal(r.ammo - v, 30)
  s.casualties[0].evacuated = true
  armyTick(s)
  assert.equal(lag(s, 0), 1.45)
  assert.equal(s.armies[0].counts.triage, 1)
})
test('资源指令按原队列受理并耗用注意力与带宽。战中界面隐藏对手私有记录，复盘可寻时', () => {
  const s = make('irregular')
  s.order({ armyPolicy: 'save' })
  s.band[0] = 0
  s.t = 6
  s.deliver()
  assert.equal(s.armies[0].policy, 'auto')
  s.t = 7
  s.band[0] = 2
  s.deliver()
  assert.equal(s.armies[0].policy, 'save')
  assert.equal(s.band[0], 1)
  assert.equal(s.staff[0].attention, s.limits.max - 9)
  s.armies[1].events[0].text = '敌方私有计划'
  assert.doesNotMatch(armyStaff(s) + armyStrip(s), /敌方私有计划/)
  assert.match(armyHistory(s), /敌方私有计划/)
  assert.match(armyHistory(s), /armyJump\/7/)
})
test('战役坦克损伤进入下一场，排除重复缴获，物资与维修独立结转', () => {
  const s = make('regular')
  Object.assign(
    s.units.find((u) => u.variant === 'tank' && !u.side),
    { n: 1, staging: false, hp: 17 },
  )
  s.result = { win: true }
  const c = after(cfg, s, false)
  assert.equal(c.tankHealth, 0.17)
  assert.equal(c.garage, 0)
  assert.deepEqual(startingStock(c), c.resources)
  procurement(c)[1][4]()
  assert.ok(c.tankHealth > 0.65)
  const next = new Sim(c)
  assert.deepEqual(next.resources[0], c.resources)
  assert.equal(next.units.find((u) => u.variant === 'tank' && !u.side).hp, c.tankHealth * 100)
})
test('野战同种子、同调度可复现，3.1 旧配置不引入新的阵营循环', () => {
  assert.equal(new Sim(fresh()).armies, undefined)
  const run = () => {
    const s = make('barrage', 1, { blueArmy: 'irregular' })
    play(s, 6)
    s.order({ armyPolicy: 'push' })
    play(s, 22)
    return [s.armies, s.resources, s.rand, s.fieldStatus(), s.units.map((u) => [u.id, u.x, u.z, u.ammo])]
  }
  assert.deepEqual(run(), run())
})
test('非对称野战须明确选择保障任务裁定，双方都达标或未达标时按原规则打平', () => {
  const setup = (enabled, red = 'regular', blue = 'barrage') => {
    const s = make(red, 0, { blueArmy: blue, missionTie: enabled })
    s.t = s.limit
    s.armies[0].counts.reinforce = 1
    s.stats[0].deliveries = 2
    return s
  }
  const a = setup(true)
  a.victory()
  assert(a.result.win)
  assert.match(a.result.reason, /保障任务/)
  const b = setup(false)
  b.victory()
  assert(b.result.draw)
  const c = setup(true, 'regular', 'regular')
  c.victory()
  assert(c.result.draw)
  const d = setup(true)
  d.armies[1].counts.barrage = 2
  d.stats[1].deliveries = 1
  d.victory()
  assert(d.result.draw)
  const e = setup(true, 'irregular', 'regular')
  e.armies[1].counts.reinforce = 1
  e.stats[1].deliveries = 2
  e.victory()
  assert(!e.result.win && !e.result.draw)
  const f = setup(true)
  for (const u of f.units) if (!u.side && u.role === 'rifle') u.n = 0
  f.victory()
  assert(!f.result.win && !f.result.draw)
})
test('蓝方因炮弹不足申请节约，仍需传令、花费和冷却', () => {
  const s = make('barrage')
  s.t = 60
  s.tick = 600
  s.resources[1].shells = 1
  s.strategy(1)
  const q = s.queue.find((e) => e.patch.armyPolicy === 'save')
  assert(q && q.eta > s.t && q.slots === 1 && q.cost === 9)
  assert.equal(s.armies[1].policy, 'auto')
  s.t = q.eta + 0.01
  s.deliver()
  assert.equal(s.armies[1].policy, 'save')
  assert.equal(s.staff[1].attention, s.limits.max - 9)
  assert.equal(s.band[1], 2)
  s.resources[1].shells = 12
  s.t += 3
  s.strategy(1)
  assert(!s.queue.some((e) => e.patch.armyPolicy))
})
