import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { relayGain, serviceBase, updateNodes, runNodeWork, setPolicy, damageNodes } from '../src/nodes.js'
import { pendingPlan } from '../src/planner.js'
import { resupply } from '../src/logistics.js'

const at = (unit, location) => Object.assign(unit, { x: location.x, z: location.z })
const role = (s, kind, side = 0) => s.units.find((u) => u.side === side && u.role === kind && u.n)

// Drive the actual station machinery while holding all other military activity
// still. Enemies remain in the roster and withdrawing a guard is reversible.
function field(policy = { sop: 'field' }) {
  const s = new Sim({ theater: 'quarry', policy })
  for (const u of s.units) if (u.n) at(u, s.bases[u.side])
  return s
}
function work(s, seconds) {
  for (let i = 0; i < seconds * 10; i++) {
    s.t = ++s.tick / 10
    updateNodes(s)
    for (const u of s.units) if (u.nodeJob) runNodeWork(s, u, 0.1)
  }
}
function connect(s, site) {
  const team = role(s, 'rifle')
  at(team, site.point)
  work(s, 20)
  assert.equal(site.online, true, site.reason)
  assert.equal(site.owner, 0)
  return team
}

test('安全规程要求现场工兵，受压暂停并在复工后按顺序接网', () => {
  const s = field({ sop: 'safe' })
  const [a] = s.objectives
  const rifle = role(s, 'rifle')
  const engineer = role(s, 'engineer')
  s.orders[0].forward = false
  at(rifle, a.point)
  work(s, 24)
  assert.equal(a.stage, 1)
  assert.equal(a.online, false)
  assert.equal(a.operation.paused, true)
  assert.equal(a.operation.workerId, null)
  assert.match(a.reason, /工兵/)
  assert.equal(
    s.traces.some((t) => t.kind === 'marker'),
    false,
  )
  s.orders[0].forward = true
  at(engineer, a.point)
  work(s, 1)
  assert.equal(a.operation.workerId, engineer.id)
  assert.equal(engineer.action.id, 'disarm')
  assert.equal(engineer.action.hands, 2)
  const elapsed = a.operation.elapsed
  engineer.suppression = 0.9
  work(s, 3)
  assert.equal(a.operation.paused, true)
  assert.equal(a.operation.elapsed, elapsed)
  assert.equal(!!engineer.nodeJob, false)
  engineer.suppression = 0
  work(s, 14)
  assert.equal(a.online, true)
  assert(s.traces.some((t) => t.kind === 'marker'))
  const done = s.events.filter((e) => e.node === 'A' && e.side === 0 && e.kind === 'success')
  assert.deepEqual(
    done.map((e) => e.title),
    ['清剿', '排爆', '恢复', '警戒', '接网'].map((k) => 'A · ' + k + '完成'),
  )
  assert.equal(new Set(done.map((e) => e.chain)).size, 1)
})

test('步兵就地抢通仍须完成警戒与通信握手，掉线后记录降级', () => {
  const s = field()
  const [a] = s.objectives
  const unit = at(role(s, 'rifle'), a.point)
  unit.link = 0.1
  work(s, 14)
  assert.equal(a.stage, 4)
  assert.equal(a.online, false)
  assert(a.operation.paused)
  assert(s.events.some((e) => e.node === 'A' && e.kind === 'degrade'))
  assert(s.events.some((e) => e.kind === 'interrupt' && e.reason.includes('链路')))
  work(s, 8)
  assert(a.online)
})

test('通信站与补给站协同，补给车前装消耗总库存，受损仅切断对应服务', () => {
  const s = field()
  const [a, b, c] = s.objectives
  const truck = role(s, 'supply')
  at(truck, b)
  connect(s, a)
  const rifle = role(s, 'rifle')
  const single = relayGain(s, rifle)
  assert(single > 0)
  assert.equal(relayGain(s, truck), 0)
  assert.equal(serviceBase(s, truck, 'depot'), s.bases[0])
  connect(s, b)
  assert.deepEqual(s.network[0].routes, ['AB'])
  assert(relayGain(s, truck) > single)
  assert.equal(serviceBase(s, truck, 'depot'), b)
  rifle.ammo = 0
  const stock = s.resources[0].ammo
  for (let i = 0; i < 25 && !rifle.ammo; i++) {
    s.t = ++s.tick / 10
    resupply(s, truck, 0.1)
    if (i === 0) {
      assert.equal(truck.state, '装载中')
      assert.equal(rifle.ammo, 0)
      assert.equal(s.resources[0].ammo, stock)
    }
  }
  assert(rifle.ammo > 0)
  assert.equal(stock, s.resources[0].ammo + truck.supplyAmmo + rifle.ammo)
  damageNodes(s, b, 4)
  assert.equal(b.online, false)
  assert.equal(serviceBase(s, truck, 'depot'), s.bases[0])
  assert.equal(relayGain(s, truck), 0)
  assert.equal(a.online, true)
  assert.deepEqual(s.network[0].routes, [])
  const parts = s.resources[0].parts
  work(s, 16)
  assert.equal(b.online, true)
  assert.equal(s.resources[0].parts, parts - 1)
  assert.equal(c.online, false)
})

test('前沿退路支持后送，主动放弃后撤销值守，改用原基地', () => {
  const s = field()
  const [, , c] = s.objectives
  const medic = at(role(s, 'medic'), c.point)
  connect(s, c)
  assert.equal(serviceBase(s, medic, 'exit'), c)
  at(medic, s.bases[0])
  assert.equal(serviceBase(s, medic, 'exit'), s.bases[0])
  at(medic, c.point)
  setPolicy(s, 0, { modes: { C: 'drop' } })
  assert.equal(c.owner, null)
  assert.equal(c.online, false)
  assert.equal(serviceBase(s, medic, 'exit'), s.bases[0])
  work(s, 26)
  assert(!c.taken)
  assert(!c.operation)
})

test('两点联网时第三点须有警戒才能封锁，失去压制优势会恢复敌方网络', () => {
  const s = field()
  const [a, b, c] = s.objectives
  connect(s, a)
  const unit = connect(s, b)
  setPolicy(s, 0, { modes: { C: 'block' } })
  work(s, 1)
  s.victory()
  assert.equal(s.result, null)
  assert.equal(c.blocked, false)
  assert.equal(s.network[1].exit, c)
  at(unit, { x: c.x - 5, z: c.z })
  work(s, 1)
  assert.equal(c.blocked, true)
  assert.equal(c.taken, false)
  assert.equal(s.network[1].exit, null)
  unit.suppression = 0.85
  work(s, 1)
  assert.equal(c.blocked, false)
  assert.equal(s.network[1].exit, c)
  s.victory()
  assert.equal(s.result, null)
  unit.suppression = 0
  work(s, 1)
  s.victory()
  assert.equal(s.result?.win, true)
  assert.match(s.result.reason, /封锁/)
})

test('节点命令等待链路确认，优先顺序与预备队可在战中重新分配', () => {
  const s = field()
  const reserve = role(s, 'reserve')
  const [a, b, c] = s.objectives
  s.order({ policy: { sequence: 'CBA', modes: { A: 'block', B: 'drop' }, reserve: 'A', doctrine: 'fire' } })
  const deliver = () => {
    s.t = s.queue[0].eta + 0.1
    s.deliver()
  }
  s.deliver()
  assert.equal(s.nextSite(), a)
  assert(!reserve.postGoal)
  deliver()
  assert.equal(s.nextSite(), c)
  assert.equal(s.doctrine[0], 'fire')
  assert(s.orders[0].reserve)
  assert.equal(reserve.postGoal.code, 'A')
  assert.equal(s.network[0].posts.A, reserve.id)
  s.order({ policy: { sequence: 'BCA', modes: { A: 'drop', B: 'take' }, reserve: 'hold' } })
  deliver()
  assert.equal(s.nextSite(), b)
  assert.equal(s.orders[0].reserve, false)
  assert(!reserve.postGoal)
  assert.equal(s.network[0].posts.A, undefined)
  assert(s.plans[0].groups.every((g) => g.goal.x === b.x && g.goal.z === b.z))
})

test('敌方反攻要重新完成五步接管，战中不显示对方作业队或具体工序', () => {
  const s = field()
  const [a] = s.objectives
  const rifle = connect(s, a)
  at(rifle, s.bases[0])
  setPolicy(s, 1, { sop: 'field' })
  at(role(s, 'rifle', 1), a.point)
  work(s, 4)
  assert.equal(a.online, false)
  assert.equal(a.operation.side, 1)
  assert(a.operation.stage > 0)
  assert(a.operation.workerId)
  assert.equal(a.worker, '')
  assert.equal(a.stage, 0)
  work(s, 18)
  assert.equal(a.owner, 1)
  assert.equal(s.network[1].relay, a)
  assert.equal(s.network[0].relay, null)
  assert.equal(s.events.filter((e) => e.side === 1 && e.node === 'A' && e.kind === 'success').length, 5)
})

test('装甲车辆单独驻守不能代替下车作业，现场改令会释放工序占用', () => {
  const s = field()
  const [a] = s.objectives
  at(role(s, 'apc'), a.point)
  work(s, 30)
  assert.equal(a.operation, null)
  assert.equal(a.taken, false)
  const rifle = at(role(s, 'rifle'), a.point)
  work(s, 3)
  assert.equal(rifle.nodeJob, 'A')
  assert.equal(rifle.action?.id, 'disarm')
  setPolicy(s, 0, { modes: { A: 'drop' } })
  assert.equal(a.operation, null)
  assert.equal(rifle.action, null)
  assert.equal(rifle.nodeJob, null)
  assert.equal(a.status, '放弃')
  work(s, 20)
  assert.equal(a.taken, false)
})

test('不改优先序也能恢复首攻，节点在途时提交新施工计划不会恢复旧目标', () => {
  const s = field({ modes: { A: 'drop' } })
  const [a, b] = s.objectives
  const aimed = (g, o) => g.goal.x === o.x && g.goal.z === o.z
  assert(s.plans[0].groups.every((g) => aimed(g, b)))
  setPolicy(s, 0, { modes: { A: 'take' } })
  assert(s.plans[0].groups.every((g) => aimed(g, a)))
  const old = structuredClone(s.plans[0])
  s.order({ policy: { modes: { A: 'drop' } } })
  const draft = pendingPlan(s)
  assert(draft.groups.every((g) => aimed(g, b)))
  assert.deepEqual(s.plans[0], old)
  draft.works = [{ kind: 'trench', x: -36, z: 10, tx: -36, tz: 18 }]
  s.order({ plan: draft })
  s.t = s.queue.at(-1).eta + 0.1
  s.deliver()
  assert(s.plans[0].groups.every((g) => aimed(g, b)))
  assert(s.works.some((w) => w.side === 0 && w.kind === 'trench'))
  s.applyPlan(old, 0)
  assert(s.plans[0].groups.every((g) => aimed(g, b)))
})

test('指定预备队支援或留守优先于编组路线，恢复常设指令可接续原路线', () => {
  const s = field()
  const unit = role(s, 'reserve')
  const group = s.groupFor(unit)
  Object.assign(group, { route: [{ x: -9, z: -17 }], auto: false, mission: 'hold' })
  setPolicy(s, 0, { reserve: 'hold' })
  s.plan(unit)
  assert.equal(unit.task, 'reserve')
  setPolicy(s, 0, { reserve: 'C', modes: { C: 'block' } })
  s.plan(unit)
  assert.equal(unit.state, '节点封锁')
  assert.equal(unit.postGoal.code, 'C')
  setPolicy(s, 0, { reserve: 'auto' })
  s.plan(unit)
  assert.equal(unit.task, 'route')
  assert.equal(unit.wayIndex, 0)
})

test('已联网设施转为封锁时撤下服务，须有现场警戒，不能空占胜利条件', () => {
  const s = field()
  const [a, b, c] = s.objectives
  const unit = connect(s, a)
  at(unit, s.bases[0])
  setPolicy(s, 0, { modes: { A: 'block' } })
  assert.equal(a.owner, null)
  assert.equal(s.network[0].relay, null)
  connect(s, b)
  connect(s, c)
  s.victory()
  assert(!s.result && !a.blocked)
  at(unit, a.point)
  work(s, 1)
  assert(a.blocked && !a.online)
  s.victory()
  assert(s.result.win)
})
