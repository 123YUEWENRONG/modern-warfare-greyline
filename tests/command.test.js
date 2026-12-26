import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import {
  actions,
  allowed,
  current,
  commandCost,
  lag,
  subjects,
  inSector,
  steer,
  stopDirect,
  point,
  rules,
  upkeep,
  opposing,
} from '../src/command.js'
import { blockade, rateServices, convoyRisk, missionWin, damageService } from '../src/services.js'
import { serviceBase, relayGain } from '../src/nodes.js'
import { resupply } from '../src/logistics.js'
const advance = (s, tick) => {
  while (s.tick < tick && !s.result) s.step()
}
const unit = (s, r, i = 0) => s.units.find((u) => u.role === r && u.side === i && u.n)
const task = (u, kind, extra = {}) => ({ kind, uid: u.id, route: [point(u)], ...extra })
const send = (s, d, i = 0) => {
  s.order({ directive: d }, i)
  s.t = s.queue.at(-1).eta + 0.01
  s.deliver()
}
const control = (s) => task(unit(s, 'apc'), 'retreat', { assist: true, route: [{ x: -47, z: 5 }] })

test('动作卡均有适用兵种、说明、费用和带宽，恢复自主仍占用链路', () => {
  for (const [kind, a] of Object.entries(actions)) {
    assert.ok(a.roles.length && a.hint && a.name && a.aim)
    const { cost, slots } = commandCost({ kind })
    assert.ok(cost > 0 || kind === 'release')
    assert.ok(slots > 0 && slots <= 2)
  }
})
for (const i of [0, 1])
  test('小队命令按窗口执行，射界有限，保留近距自卫 · ' + i, () => {
    const s = new Sim(),
      u = unit(s, 'rifle', i),
      b = s.staff[i]
    const q = task(u, 'cover', { route: [point(u), { x: u.x + 10, z: u.z }], angle: 45, wait: 5 })
    send(s, q, i)
    assert.equal(current(s, u), null)
    assert.equal(s.band[i], 2)
    assert.equal(b.attention, 100 - actions.cover.cost)
    s.t += 5
    upkeep(s)
    assert.equal(current(s, u).active, true)
    assert.ok(inSector(u, { x: u.x + 20, z: u.z }))
    assert.ok(!inSector(u, { x: u.x, z: u.z + 10 }))
    assert.ok(inSector(u, { x: u.x - 2, z: u.z }))
    assert.ok(lag(s, i) > 0)
    s.t += 46
    upkeep(s)
    assert.equal(current(s, u), null)
    assert.equal(b.history.at(-1).chain, b.history[0].chain)
    assert.equal(b.history[0].kind, 'success')
  })
test('同侧命令按序等待，失联超时后不覆盖旧任务，另一侧仍可确认', () => {
  const s = new Sim({ budget: 'strict' }),
    u = unit(s, 'rifle'),
    other = unit(s, 'rifle', 1)
  assert.deepEqual(s.band, [2, 2])
  u.link = 0
  s.order({ directive: task(u, 'guard') })
  s.order({ priority: 'medical' })
  s.order({ directive: task(other, 'guard') }, 1)
  s.t = 4
  s.deliver()
  assert.equal(s.queue.length, 2)
  assert.equal(s.staff[0].history[0].status, '延迟')
  assert.equal(other.directive.kind, 'guard')
  assert.equal(s.orders[0].priority, 'combat')
  s.t = rules.wait + 2
  s.deliver()
  assert.equal(s.orders[0].priority, 'medical')
  assert.ok(!u.directive)
  assert.ok(s.staff[0].history.some((e) => e.status === '拒绝' && e.reason.includes('失联')))
})
test('带宽、注意力与并发上限分别竞争，原任务保留', () => {
  const s = new Sim({ budget: 'strict' }),
    b = s.staff[0]
  s.band[0] = 0
  send(s, task(s.units[0], 'move'))
  assert.equal(s.queue[0].waiting, '带宽排队')
  s.band[0] = 2
  b.attention = 1
  s.t += 2
  s.deliver()
  assert.equal(s.queue[0].waiting, '注意力不足')
  b.attention = 80
  s.t += 2
  s.deliver()
  send(s, task(s.units[1], 'rally'))
  assert.match(allowed(s, s.units[2], task(s.units[2], 'probe')), /上限/)
  assert.equal(allowed(s, s.units[1], task(s.units[1], 'release')), '')
})
test('过期、低置信及从未发现的目标均不能点名，火力修正受距离和授权限制', () => {
  const s = new Sim(),
    u = unit(s, 'sniper'),
    v = unit(s, 'apc', 1)
  const d = task(u, 'focus', { subject: v.id })
  assert.match(allowed(s, u, d), /报告/)
  s.intel[0].push({ id: v.id, time: s.t, confidence: 0.49, ...point(v) })
  assert.equal(subjects(s, u, 'focus').length, 0)
  s.intel[0][0].confidence = 0.8
  send(s, d)
  assert.equal(u.directive.kind, 'focus')
  s.t = 9
  upkeep(s)
  assert.ok(!u.directive)
  assert.match(s.staff[0].history.at(-1).reason, /过期/)
  const m = unit(s, 'mortar'),
    a = task(m, 'adjust', { subject: 77, route: [{ x: 7, z: 0 }] })
  s.requests.push({ side: 0, unitId: m.id, type: 'mortar', id: 77, x: 0, z: 0 })
  assert.match(allowed(s, m, a), /6 米/)
  a.route[0].x = 5
  s.orders[0].fire = 'off'
  assert.match(allowed(s, m, a), /授权/)
  s.orders[0].fire = 'manual'
  send(s, a)
  assert.deepEqual(s.requests[0].correction, a.route[0])
  assert.ok(s.requests[0].decision == null)
})
test('封烟消耗最后一枚库存，成功不误报；先检查现场再架中继，爆炸能打掉转发点', () => {
  const s = new Sim(),
    r = s.resources[0]
  r.smoke = 1
  s.order({ directive: task(s.units[0], 'smoke') })
  advance(s, 32)
  assert.equal(r.smoke, 0)
  assert.ok(s.smokes.length)
  assert.ok(s.staff[0].history.some((e) => e.reason === '烟幕已展开'))
  const t = new Sim(),
    eng = unit(t, 'engineer'),
    parts = t.resources[0].parts
  t.order({ directive: task(eng, 'relay') })
  advance(t, 32)
  assert.equal(t.resources[0].parts, parts)
  assert.ok(eng.directive.elapsed > 0 && eng.action.passive)
  advance(t, 89)
  assert.equal(t.resources[0].parts, parts - 1)
  assert.equal(t.staff[0].posts.length, 1)
  assert.ok(relayGain(t, eng) > 0)
  damageService(t, t.staff[0].posts[0], 4)
  assert.equal(relayGain(t, eng), 0)
})
test('区域排险可清路障，停止前出授权则中断', () => {
  for (const cancel of [true, false]) {
    const s = new Sim(),
      eng = unit(s, 'engineer')
    const h = { ...point(eng), clear: false, r: 3, known: [] }
    s.hazards.push(h)
    s.order({ directive: task(eng, 'sweep') })
    advance(s, 29)
    if (cancel) s.orders[0].forward = false
    advance(s, 78)
    assert.equal(h.clear, !cancel)
    assert.ok(!eng.directive)
  }
})
test('辅助接管仅在体验局可用，接管减少同步，有冷却、操作间隔、通信中断和自然到期', () => {
  for (const cfg of [{}, { difficulty: 'hard', assist: true }]) {
    const s = new Sim(cfg)
    assert.match(allowed(s, unit(s, 'apc'), control(s)), /关闭/)
  }
  for (const cause of ['ew', 'player', 'timer']) {
    const s = new Sim({ assist: true }),
      v = unit(s, 'apc'),
      b = s.staff[0]
    s.order({ directive: control(s) })
    advance(s, 25)
    assert.ok(v.manual)
    assert.equal(b.direct, v.id)
    assert.equal(v.radioQuality, 0)
    assert.ok(lag(s, 0) > 4)
    assert.ok(b.attention < 100 - rules.takeCost)
    const before = b.attention
    assert.ok(steer(s, { x: -41, z: 4 }))
    assert.equal(b.attention, before - 3)
    assert.ok(!steer(s, { x: 9, z: 5 }))
    if (cause === 'ew') {
      s.command[0].ew = true
      upkeep(s)
      assert.equal(b.history.at(-1).status, '中断')
    }
    if (cause === 'player') assert.ok(stopDirect(s))
    if (cause === 'timer') advance(s, 136)
    assert.equal(b.direct, null)
    assert.ok(!v.manual)
    assert.ok(b.cool > s.t + 47)
    assert.ok(!steer(s, { x: 0, z: 4 }))
  }
})
test('两次重放接管和小队改令，复盘前后快照和轨迹一致', () => {
  function run() {
    const s = new Sim({ assist: true })
    s.order({ directive: control(s) })
    advance(s, 25)
    steer(s, { x: -42, z: 5 })
    stopDirect(s)
    s.order({ directive: task(s.units[1], 'guard') })
    advance(s, 285)
    const { history } = s.staff[0]
    assert.ok(history[0].before && history[0].after)
    assert.ok(history.some((e) => e.title.includes('警戒圈') && e.after))
    return [s.units.map(point), history, s.stats]
  }
  assert.deepEqual(run(), run())
})
test('封锁随轮换、烟幕与敌军优势而改变，受干扰时通信站效能下降', () => {
  const s = new Sim(),
    u = s.units[0],
    v = s.units[1],
    a = s.objectives[0],
    b = s.staff[0]
  const watch = (power = [9, 0]) => blockade(s, a, 0, [[u, v], []], power, () => true)
  b.shifts.A = { id: v.id, old: u.id }
  assert.equal(watch(), v)
  assert.equal(b.A.status, '稳固')
  s.smokes = [{ ...point(a), r: 4 }]
  assert.equal(watch(), null)
  assert.equal(b.A.status, '失效')
  s.smokes = []
  watch([1, 4])
  assert.equal(b.A.status, '被切断')
  s.network[0].relay = a
  unit(s, 'hq').deployed = true
  rateServices(s)
  const cover = b.cover
  s.command[0].ew = true
  rateServices(s)
  assert.ok(b.cover > 0 && b.cover < cover)
})
test('补给前送站要先装载再交付，优先队高于自动阈值也可以补充，护卫降低已知路线风险', () => {
  const s = new Sim({ mission: 'convoy' }),
    truck = unit(s, 'supply'),
    u = s.units[0],
    b = s.staff[0],
    r = s.resources[0]
  s.network[0].depot = { ...point(truck), code: 'B' }
  Object.assign(u, { x: truck.x + 2, z: truck.z, ammo: u.maxAmmo - 2 })
  const stock = u.ammo + r.ammo + truck.supplyAmmo
  send(s, task(truck, 'supply', { subject: u.id, route: [] }))
  resupply(s, truck, 0.1)
  assert.equal(b.loads, 0)
  assert.equal(truck.state, '装载中')
  for (let n = 0; n < 23 && !b.arrivals; n++) resupply(s, truck, 0.1)
  assert.equal(u.ammo, u.maxAmmo)
  assert.equal(stock, u.ammo + r.ammo + truck.supplyAmmo)
  assert.equal(b.loads, 1)
  assert.equal(b.arrivals, 1)
  assert.equal(missionWin(s), '')
  s.intel[0].push({ ...point(truck), time: s.t, confidence: 1 })
  convoyRisk(s, truck)
  const risk = b.risk
  send(s, task(u, 'escort', { subject: truck.id }))
  convoyRisk(s, truck)
  assert.ok(b.risk < risk)
  b.arrivals++
  assert.ok(missionWin(s))
})
test('接应站需要空床、医疗库存和连续七次安全检查，伤员交接不等于重整', () => {
  const s = new Sim({ mission: 'aid' }),
    u = s.units[0],
    b = s.staff[0],
    n = s.network[0],
    r = s.resources[0]
  n.exit = { ...point(u), code: 'C' }
  b.beds = [33, 34]
  b.patients = 2
  assert.equal(serviceBase(s, u, 'exit'), s.bases[0])
  assert.equal(missionWin(s), '')
  b.beds = []
  const med = r.med
  u.fatigue = 0.8
  for (let k = 1; k <= 9; k++) {
    s.t = k
    s.tick = k * 10
    u.suppression = k === 2 ? 0.8 : 0
    rateServices(s)
    if (k < 9) assert.equal(b.rested, 0)
  }
  assert.equal(b.rested, 1)
  assert.equal(r.med, med - 1)
  assert.ok(missionWin(s))
})
test('实战及强敌按报告下达小队意图，仍要通过相同的命令队列', () => {
  const s = new Sim({ difficulty: 'hard' })
  s.t = 31
  unit(s, 'hq', 1).deployed = true
  opposing(s)
  assert.ok(s.queue[0].patch.plan)
  const orders = s.queue.slice(1).map((q) => q.patch.directive)
  assert.deepEqual(
    orders.map((d) => d.kind),
    ['move', 'feint', 'probe'],
  )
  assert.equal(new Set(orders.map((d) => d.uid)).size, 3)
  assert.equal(new Set(orders.map((d) => d.code)).size, 3)
  assert.ok(!s.queue.some((q) => q.patch.directive?.kind === 'jam'), '没有截获电讯不能凭空判断干扰时机')
  assert.ok(s.queue.every((q) => q.side && q.eta > s.t))
  assert.equal(s.staff[1].attention, 100)
})
test('通信维持和断供倒计时达标才触发附加胜利', () => {
  const s = new Sim({ mission: 'signal' }),
    n = s.network[0],
    b = s.staff[0]
  n.relay = s.objectives[0]
  n.online = ['A', 'B']
  b.held = 54
  assert.equal(missionWin(s), '')
  b.held++
  assert.ok(missionWin(s))
  s.scenario.mission = 'isolate'
  b.isolation = 34
  assert.equal(missionWin(s), '')
  b.isolation++
  assert.ok(missionWin(s))
})

test('参谋判读只比较已同步的两份报告，不受对方实时位置和命令影响', () => {
  const s = new Sim(),
    v = unit(s, 'reserve', 1),
    b = s.staff[0]
  s.t = 5
  s.tick = 50
  rateServices(s)
  assert.equal(b.trends.length, 0)
  const report = { id: v.id, role: 'reserve', x: 12, z: 0, time: s.t, confidence: 0.76 }
  s.intel[0] = [report]
  rateServices(s)
  assert.equal(b.trends[0].motion, '活动')
  Object.assign(v, { x: 68, z: 48 })
  s.t = 10
  s.tick = 100
  report.time = 10
  report.x = 4
  rateServices(s)
  assert.equal(b.trends[0].motion, '正接近')
  assert.equal(b.trends[0].x, 4)
  s.t = 15
  s.tick = 150
  rateServices(s)
  assert.equal(b.trends.length, 0)
})
test('前送风险区分可维修和损毁，待批申请按剩余时间提醒', () => {
  const s = new Sim(),
    v = unit(s, 'supply'),
    b = s.staff[0]
  v.disabled = true
  rateServices(s)
  assert.ok(b.alerts.some((a) => a.choice.includes('抢修')))
  v.wreck = true
  rateServices(s)
  assert.ok(b.alerts.some((a) => a.reason.includes('无可出动')))
  s.requests.push({ side: 0, text: '迫击炮', decision: null, expires: 9 })
  rateServices(s)
  assert.ok(b.alerts.some((a) => a.title.includes('火力待决')))
})
test('辅助改指无人机后取消原目标，不能绕过授权或扣除旧任务弹药', () => {
  const s = new Sim({ assist: true }),
    op = unit(s, 'fpv'),
    a = unit(s, 'mg', 1),
    b = unit(s, 'apc', 1)
  s.report(0, a, '侦察', 0.9)
  s.report(0, b, '侦察', 0.9)
  send(s, task(op, 'drone', { subject: a.id, assist: true }))
  s.requests.push({
    id: 1002,
    unitId: op.id,
    target: a.id,
    type: 'fpv',
    side: 0,
    decision: null,
    expires: 20,
    ready: 10,
  })
  s.orders[0].fire = 'manual'
  const stock = s.resources[0].drones
  assert.ok(!steer(s, { x: -75, z: -40 }))
  assert.ok(steer(s, point(b)))
  assert.equal(op.directive.subject, b.id)
  s.salvos()
  assert.equal(s.requests.length, 0)
  assert.equal(s.resources[0].drones, stock)
  assert.ok(s.events.some((e) => e.reason.includes('原目标取消')))
})
test('优先级、放弃和增援写入战报，确认时间含排队下限', () => {
  const s = new Sim()
  s.order({ directive: task(s.units[0], 'probe') })
  const expected = s.estimate()
  s.order({
    policy: { sequence: 'BCA', modes: { A: 'drop', B: 'take', C: 'block' }, reserve: 'B', sop: 'field' },
  })
  assert.equal(s.queue.at(-1).eta, expected)
  s.t = 5
  s.deliver()
  const row = s.staff[0].history.find((e) => e.title.includes('节点重排'))
  assert.match(row.title, /夺取B.*封锁C.*放弃A.*预备队 B/)
  assert.ok(row.before)
  assert.equal(s.network[0].policy.modes.A, 'drop')
})
