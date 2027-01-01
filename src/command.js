import { halfX as edgeX, halfZ as edgeZ } from './frontier.js'
import { readings, beginTest } from './initiative.js'
import { configure, fireWindow, screen, enter } from './approach.js'
// Buffered orders use simulation time only. The renderer never authorizes a shot.
import { event, mirror } from './atoms.js'
import { leave } from './traces.js'
import { knownWound } from './rescue.js'
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export const living = (u) => !!u && u.n > 0 && !u.wreck && !u.disabled
export const point = ({ x, z }) => ({ x, z })
export const percent = (v) => Math.round(100 * clamp(v)) + '%'
const troopers = 'rifle reserve scout mg at sniper'
const moving = troopers + ' apc engineer medic mortar fpv tow supply'
const spec = (name, roles, aim, hint, cost = 16, slots = 1) => ({
  name,
  roles: roles.split(' '),
  aim,
  hint,
  cost,
  slots,
})
export const actions = {
  move: spec('机动 · 按线推进', moving, 'path', '依次点图或拖线，末点为目的地。遭压制会寻找掩体。'),
  rally: spec('集结 · 休整', moving, 'path', '在末点集结休息，放弃当前推进机会。'),
  retreat: spec('脱离 · 撤退路线', moving, 'path', '沿线后撤，保留近距自卫。不会触发全军撤退。'),
  cover: spec('压制组', troopers + ' apc', 'arc', '先点阵位，再点射向。优先长点射，消耗更多弹药。', 21),
  guard: spec('警戒圈', troopers, 'point', '警戒中心附近，保护作业队。减少正面兵力。'),
  ambush: spec(
    '伏击 · 限定射界',
    troopers + ' apc',
    'arc',
    '先点伏击点，再点射向。抵达前隐蔽，近距自卫优先。',
    20,
  ),
  seal: spec('封锁线 · 接替警戒', troopers, 'block', '选择已计划封锁的节点。沿线抵达交接，替换原哨。', 21),
  feint: spec(
    '佯攻 · 回撤',
    troopers + ' apc',
    'path',
    '接近指定方向后以实弹牵制，受射界与交战规则约束，半程后脱离。',
    19,
  ),
  probe: spec('火力侦察', troopers + ' apc', 'path', '扩大本地搜索，优先复核末点附近报告。主动暴露。', 18),
  decoy: spec('假迹 · 诱饵', troopers + ' engineer', 'point', '到场留下可被识破的假迹，需占用分队。'),
  smoke: spec(
    '定时封烟',
    troopers + ' engineer medic',
    'point',
    '接近至 12 米再投放。消耗 1 烟幕，受风影响。',
    20,
  ),
  diversion: spec('烟幕佯动', troopers, 'point', '投烟并留下假迹，然后脱离。消耗 1 烟幕。', 22),
  focus: spec('狙击 · 优先目标', 'sniper', 'contact', '只选近期报告，个人射界与交战规则仍有效。', 18),
  drone: spec(
    '无人机 · 优先目标',
    'fpv',
    'contact',
    '调整打击排序，仍要通过审批、库存与友军安全检查。',
    22,
    2,
  ),
  adjust: spec('迫击炮 · 修正', 'mortar', 'fire', '点报告附近的修正位置，最大偏移 6 米。仍需审批。', 18),
  supply: spec(
    '补给车 · 前送路线',
    'supply',
    'delivery',
    '选择优先受援分队，可沿途点选绕行点。前送需有限库存。',
    20,
  ),
  escort: spec('伴随护卫', troopers + ' apc', 'ally', '在受护单位侧后随行并掩护，暂离原任务。', 18),
  stop: spec('停止派车 · 保存余货', 'supply', 'none', '中止派送并停车，其他分队可能自行回库。'),
  evacuate: spec(
    '优先后送 · 接应路线',
    'medic rifle reserve',
    'patient',
    '选伤员和移交站，沿后送方向点途经点。仍需止血与搬运。',
    20,
  ),
  repair: spec('工兵 · 指定抢修', 'engineer', 'repair', '优先前往受损车辆或指挥所。仍需现场安全和备件。', 22),
  sweep: spec('工兵 · 区域排险', 'engineer', 'point', '到场查验半径 8 米内残骸与路障，解除危险并标记。', 22),
  relay: spec(
    '工兵 · 架临时中继',
    'engineer',
    'point',
    '现场架设 6 秒，消耗 1 备件。临时中继可被摧毁。',
    24,
    2,
  ),
  tow: spec('拖救车 · 拖回路线', 'tow', 'tow', '选择已检查的失能车辆，点牵引返程拐点。消耗燃料。', 20),
  loot: spec(
    '缴获处置',
    'engineer rifle reserve',
    'loot',
    '选已发现的遗留物。处置受排险、授权与负重限制。',
    19,
  ),
  relocate: spec('通信组 · 转移架设', 'hq', 'path', '收拢后移动，停止后重新架设与伪装。移动时链路衰减。', 22),
  silent: spec('通信组 · 无线电静默', 'hq', 'none', '降低信号暴露，也会减慢同步、批准和命令传递。', 17),
  jam: spec('通信组 · 电子干扰', 'hq', 'none', '干扰对方通信，自身留下无线电痕迹并消耗电量。', 24, 2),
  release: spec('恢复自主执行', moving + ' hq', 'none', '撤下本队干预，已消耗的资源不返还。', 0),
}
export const levels = {
  training: { name: '熟悉操作', army: 0.65, training: 0.75, armor: 60 },
  standard: { name: '实战', army: 0.81, training: 0.88, armor: 82 },
  hard: { name: '强敌', army: 1, training: 1, armor: 100 },
}
export const budgets = {
  light: { name: '宽裕', max: 120, rate: 1.95, band: 4, period: 12, count: 4 },
  normal: { name: '常规', max: 100, rate: 1.35, band: 3, period: 15, count: 3 },
  strict: { name: '紧张', max: 80, rate: 0.95, band: 2, period: 19, count: 2 },
}
export const rules = {
  cooldown: 48,
  takeTime: 12,
  takeCost: 42,
  adjustCost: 3,
  retarget: 0.6,
  attentionDrain: 1.25,
  interruptLink: 0.38,
  pressureDelay: 3.6,
  assistDelay: 2.8,
  quietDelay: 2.4,
  reviewStart: 30,
  reviewPeriod: 40,
  warn: 45,
  urgent: 75,
  wait: 14,
  reportAge: 8,
  snapshot: 18,
  shift: 38,
  hold: 55,
  close: 35,
}
export const missions = {
  normal: ['自由夺控', '三站接网，或两站接网并封锁第三站，或接通一站并瓦解敌方作战分队。'],
  signal: ['保障通信', '保持通信站有效覆盖至少 55 秒，并同时接通另一站。'],
  convoy: ['补给接力', '补给车在前送站完成装载，随后完成两次交接，并保持补给站联网。'],
  aid: ['救护通道', '通过接应站后送 2 人并完成一次重整，保持接应站联网。'],
  isolate: ['孤立守军', '接通至少一站，切断对方通信与补给并持续 35 秒，使孤立守军放下武器。'],
}
export function initStaff(s, options) {
  const { difficulty, budget, mission, assist } = options
  s.scenario = {
    difficulty: levels[difficulty] ? difficulty : 'training',
    budget: budgets[budget] ? budget : 'normal',
    mission: missions[mission] ? mission : 'normal',
    assist: !!assist && difficulty !== 'hard',
  }
  s.limits = budgets[s.scenario.budget]
  s.staff = [0, 1].map((side) => ({
    side,
    attention: s.limits.max,
    pressure: 0,
    cool: 0,
    direct: null,
    notices: [],
    history: [],
    knowledge: { seen: {}, posts: [], patients: [], readings: readings(), audit: readings() },
    pressureStats: { ticks: 0, rounds: 0, chains: 0 },
    shifts: {},
    signal: 0,
    batteries: 1,
    posts: [],
    loads: 0,
    arrivals: 0,
    patients: 0,
    rested: 0,
    beds: [],
    held: 0,
    isolation: 0,
    cover: 0,
    capacity: 0,
    flow: 0,
    risk: 0,
    alerts: [],
    serial: 0,
    quiet: false,
    ew: false,
  }))
  s.band = [s.limits.band, s.limits.band]
}
export function commandCost(d) {
  const a = actions[d.kind]
  return { cost: d.assist ? rules.takeCost : (a?.cost ?? 0), slots: d.assist ? 2 : (a?.slots ?? 1) }
}
export function snapshot(s, i) {
  const b = s.staff[i],
    r = s.resources[i]
  return {
    A: b.cover,
    B: b.flow,
    C: b.capacity,
    online: s.network[i].online.join(''),
    loads: b.loads,
    delivered: s.stats[i].deliveries,
    patients: s.stats[i].evacuated,
    shots: s.stats[i].shots,
    stock: [r.ammo, r.fuel, r.parts, r.med, r.smoke],
    strength: s.command[i].strength,
    attention: Math.round(b.attention),
  }
}
export function note(s, i, status, title, reason, result, u, chain, changes = false) {
  const b = s.staff[i]
  const who = u || { side: i, name: '指挥部', id: 0, ...s.bases[i] }
  const e = event(
    s,
    who,
    { 拒绝: 'reject', 中断: 'interrupt', 确认: 'success', 延迟: 'degrade', 完成: 'success' }[status] ||
      'team',
    status + ' · ' + title,
    reason,
    result,
    chain || 'cmd-' + i + '-' + s.tick,
  )
  const log = {
    t: s.t,
    name: who.name,
    kind: e.kind,
    uid: who.id,
    title,
    status,
    reason,
    result,
    chain: e.chain,
    x: who.x,
    z: who.z,
  }
  if (changes) log.before = snapshot(s, i)
  if (u?.id) {
    log.fatigue = u.fatigue
    log.load = u.load
    log.ammo = u.ammo
  }
  b.history.push(log)
  b.notices.unshift(log)
  if (b.notices.length > 20) b.notices.pop()
  if (i && ['谋划', '反击', '重整', '佯攻', '降级'].includes(status)) s.log(i, title + ' · ' + reason)
  if (['拒绝', '中断', '确认', '完成'].includes(status))
    s.log(i, status + ' · ' + title + ' · ' + (status === '确认' ? result : reason), 1)
  return log
}
import { limitsFor, profile } from './armies.js'
import { sweepConcealed } from './irregular.js'
export function lag(s, i) {
  const b = s.staff[i]
  return (
    (s.armies ? profile(s.armies[i].id).lag + (s.armies[i].crisis ? 1 : 0) : 0) +
    b.pressure * rules.pressureDelay +
    (b.direct ? rules.assistDelay : 0) +
    (b.quiet ? rules.quietDelay : 0) +
    (s.command[i].ew ? 1 : 0)
  )
}
export function queueCommand(s, i, patch, text) {
  const b = s.staff[i],
    d = patch.directive,
    u = s.units[d?.uid - 1],
    price = d ? commandCost(d) : { cost: patch.armyPolicy ? 9 : 0, slots: 1 }
  const label = d
    ? (d.assist ? '接管' : '小队') +
      ' · ' +
      (u?.side === i ? u.name : '未知') +
      ' · ' +
      (actions[d.kind]?.name || '无效')
    : text
  const chain = 'command-' + i + '-' + ++b.serial
  return { text: label, chain, ...price }
}
// A new intention can preempt an approach, never a live lift or a coupled tow.
export const redirectable = (u) =>
  u.service &&
  !u.carry &&
  !u.towId &&
  !u.servicing &&
  !u.service.inShop &&
  !u.service.inspected &&
  ['vehicle', 'loot'].includes(u.service.kind) &&
  !u.action?.passive
export function allowed(s, u, d) {
  if (!living(u)) return '分队失能'
  if (u.transit) return '分队在地道中，等待出洞后重新发令'
  if (d.kind === 'feint' && !u.ammo) return '佯攻缺少弹药'
  const a = actions[d.kind]
  if (!a?.roles.includes(u.role)) return '该兵种无法执行'
  if (d.kind === 'release') return u.directive ? '' : '目前没有小队干预'
  const i = u.side,
    o = s.orders[i],
    b = s.staff[i]
  if (d.route !== undefined && !Array.isArray(d.route)) return '路线数据无效'
  if (o.mission === 'withdraw') return '全军撤出中'
  if (u.role === 'reserve' && s.network[i].policy.reserve === 'hold') return '预备队已指定留守'
  if (
    u.nodeJob ||
    u.constructId ||
    u.servicing ||
    ((u.service || u.carry || u.towId) &&
      !redirectable(u) &&
      !(u.carry && d.kind === 'evacuate') &&
      !(u.towId && d.kind === 'tow') &&
      !(u.assistId === d.subject && ['loot', 'repair', 'evacuate', 'tow'].includes(d.kind)))
  )
    return '当前作业占用，先等交接'
  if (u.suppression > 0.82 || u.morale < 0.23) return '分队正在自保'
  if (d.assist) {
    if (!s.scenario.assist || i !== 0) return '本局关闭单机接管'
    if (!directKinds(u).includes(d.kind)) return '此任务不可接管'
    if (b.direct || s.t < b.cool) return '接管中或冷却未结束'
    if (u.link < 0.48 || s.command[i].ew) return '干扰或链路不足，无法接管'
  }
  if (!u.directive && s.units.filter((v) => v.side === i && v.directive).length >= s.limits.count)
    return '同时干预已达上限'
  if (
    d.route?.length > 8 ||
    d.route?.some((p) => !p || !Number.isFinite(p.x + p.z) || Math.abs(p.x) > edgeX || Math.abs(p.z) > edgeZ)
  )
    return '路线超出地图'
  if (['path', 'arc', 'point', 'fire'].includes(a.aim) && !d.route?.length) return '缺少地图位置'
  if (a.aim === 'arc' && (d.route.length !== 2 || distance(d.route[0], d.route.at(-1)) < 1)) return '缺少射向'
  if (a.aim === 'contact' && !reported(s, i, d.subject)) return '报告已失效，不能盲指目标'
  if (d.kind === 'adjust') {
    const q = s.requests.find(
      (q) => q.side === i && q.id === d.subject && q.unitId === u.id && q.type === 'mortar',
    )
    if (!q || q.decision === false || distance(q, d.route.at(-1)) > 6) return '申请已结束或修正超过 6 米'
  }
  if (d.kind === 'seal' && s.network[i].policy.modes[d.code] !== 'block') return '先在节点指挥中指定封锁'
  if (['drone', 'adjust'].includes(d.kind) && (o.fire === 'off' || (d.kind === 'drone' && !o.fpv)))
    return '火力授权关闭'
  if (['sweep', 'repair', 'relay', 'tow'].includes(d.kind) && !o.forward) return '工兵前出未授权'
  if (['smoke', 'diversion'].includes(d.kind) && !s.resources[i].smoke) return '烟幕库存耗尽'
  if (d.kind === 'relay' && !s.resources[i].parts) return '备件不足'
  if (d.kind === 'loot' && !o.salvage && d.disposal !== 'leave') return '缴获授权已关闭'
  if (d.kind === 'supply' && !s.resources[i].ammo && !s.resources[i].fuel && !u.supplyAmmo && !u.supplyFuel)
    return '库存与车载物资耗尽'
  if (d.kind === 'jam' && (!u.deployed || b.batteries < 0.18)) return '中继未架设或电量不足'
  if (
    ['ally', 'delivery', 'repair', 'patient', 'loot', 'tow'].includes(a.aim) &&
    !subjects(s, u, d.kind).some((x) => x.id === d.subject)
  )
    return '对象失效、已交接或尚未查明'
  if (d.kind === 'loot') {
    if (!['inspect', 'clear', 'take', 'leave', 'tow'].includes(d.disposal)) return '未指定缴获处置方式'
    const v = objectFor(s, d)
    if (!v || !subjects(s, u, 'loot').includes(v)) return '缴获对象未查明'
    if (v.role && u.role !== 'engineer' && d.disposal !== 'leave') return '车辆处置需要工兵'
    if (d.disposal === 'take' && v.role) return '车辆只能检查、排险或拖回'
    if (d.disposal === 'tow' && !v.role) return '遗留物需携带'
    if (['tow', 'clear'].includes(d.disposal) && u.role !== 'engineer') return '需工兵处理'
  }
  return ''
}
export const reported = (s, i, id) =>
  s.intel[i].find((e) => e.id === id && !e.disabled && s.t - e.time < rules.reportAge && e.confidence >= 0.5)
export function objectFor(s, d) {
  return d.kind === 'evacuate' || (d.kind === 'loot' && d.item === 'body')
    ? s.casualties.find((c) => c.id === d.subject)
    : s.units[d.subject - 1]
}
export function subjects(s, u, kind) {
  const i = u.side,
    team = s.units.filter((v) => v.side === i && v !== u)
  const seen = (v) =>
    team.concat(u).some((a) => living(a) && distance(a, v) < Math.min(a.sight, 23) && s.nav.los(a, v))
  switch (actions[kind]?.aim) {
    case 'contact':
      return s.intel[i].filter((e) => reported(s, i, e.id))
    case 'fire':
      return s.requests.filter((q) => q.side === i && q.unitId === u.id && q.type === 'mortar')
    case 'ally':
      return team.filter(living).sort((a, b) => Number(b.role === 'supply') - Number(a.role === 'supply'))
    case 'delivery':
      return team
        .filter((v) => living(v) && v.maxAmmo)
        .sort((a, b) => a.ammo / a.maxAmmo - b.ammo / b.maxAmmo)
    case 'patient':
      return s.casualties.filter(
        (c) =>
          c.side === i &&
          !c.dead &&
          !c.evacuated &&
          knownWound(s, u, c) &&
          (!c.carrierId || c.carrierId === u.id) &&
          (!c.responding || c.responding === u.id),
      )
    case 'repair':
      return team.filter((v) =>
        v.role === 'hq'
          ? v.wreck || v.hp < 60
          : ['apc', 'supply', 'tow'].includes(v.role) && !v.wreck && (v.hp < 82 || v.disabled),
      )
    case 'tow':
      return s.units.filter(
        (v) => v.disabled && !v.wreck && v.checked === i && v.recover && (!v.towedBy || v.towedBy === u.id),
      )
    case 'loot':
      return [
        ...s.units.filter((v) => v.disabled && !v.wreck && (v.side !== i || v.abandoned) && seen(v)),
        ...s.casualties.filter((c) => c.dead && !c.looted && seen(c)),
      ]
    default:
      return []
  }
}
export function handleOrder(s, q) {
  const d = q.patch.directive,
    i = q.side,
    b = s.staff[i],
    u = s.units[d.uid - 1]
  const reason = u?.side !== i ? '分队已不可用' : allowed(s, u, d)
  if (reason) {
    note(s, i, '拒绝', q.text, reason, '保留原任务', u?.side === i ? u : null, q.chain)
    return
  }
  if (u.directive) endOrder(s, u, '新命令替换原干预', false)
  if (d.kind === 'release') {
    note(s, i, '确认', q.text, '撤销干预', '恢复常设任务', u, q.chain, true)
    return
  }
  const route = (d.route || []).slice(0, 8).map(point)
  const start = s.t + (d.assist ? 0 : clamp(d.wait || 0, 0, 30)),
    seconds = d.assist ? rules.takeTime : clamp(d.seconds || 45, 12, 90)
  const task = (u.directive = {
    ...d,
    route,
    idx: 0,
    origin: point(u),
    committed: u.n,
    rounds: 0,
    start,
    until: start + seconds,
    chain: q.chain,
    point: route.at(-1),
    elapsed: 0,
  })
  configure(s, u, task, note)
  if (!b.quiet && d.kind !== 'silent') leave(s, u, 'radio')
  u.nextPlan = u.serviceCheck = u.checkDelivery = 0
  u.endpoint = null

  if (d.kind === 'drone' && d.assist) {
    for (const q of s.requests)
      if (q.unitId === u.id && q.type === 'fpv' && q.target !== d.subject) q.recalled = true
    s.command[i].retry = 0
  }
  if (d.kind === 'supply' || d.kind === 'stop') {
    u.deliveryId = null
    u.transfer = u.loading = 0
  }
  if (d.kind === 'seal') {
    const n = s.network[i]
    task.relief = n.posts[d.code]
    b.shifts[d.code] = { id: u.id, at: s.t, old: task.relief }
  }
  if (d.kind === 'loot') {
    const v = objectFor(s, task)
    v.avoidSide = d.disposal === 'leave' ? i : null
    if (d.disposal === 'leave') task.finished = '已标记放弃'
  }
  if (d.kind === 'evacuate' && u.carry) task.idx = 0
  if (d.assist) {
    b.direct = u.id
    u.manual = true
    u.drill = null
  }
  note(
    s,
    i,
    '确认',
    q.text,
    '耗费 ' + q.cost + ' 注意力 · ' + q.slots + ' 带宽',
    '传递 ' +
      (s.t - q.sent).toFixed(1) +
      ' 秒 · ' +
      seconds +
      ' 秒窗口' +
      (d.wait ? ' · 延后 ' + d.wait + ' 秒' : ''),
    u,
    q.chain,
    true,
  )
  if (start <= s.t) maintain(s, u, b, 0)
}
export function endOrder(s, u, why, ok = true) {
  const t = u.directive
  if (!t) return
  const b = s.staff[u.side]
  if (t.assist) {
    b.direct = null
    b.cool = s.t + rules.cooldown
    u.manual = false
  }
  if (t.kind === 'sweep' || t.kind === 'relay' || t.kind === 'decoy')
    if (u.action?.passive && !u.service) mirror(s, u, null)
  if (t.kind === 'seal' && b.shifts[t.code]?.id === u.id) delete b.shifts[t.code]
  if (t.kind === 'feint') why += ' · 本段实耗 ' + t.rounds + ' 份弹药'
  if (
    t.active &&
    ['probe', 'move', 'feint'].includes(t.kind) &&
    t.code &&
    b.operations &&
    u.link > 0.31 &&
    !u.transit &&
    s.t - t.start >= 4
  ) {
    const left = distance(t.point, u),
      reached = (t.closest ?? left) < 6,
      disrupted = u.n < t.committed * 0.66 || u.ammo < 2 || u.morale < 0.35
    const result = t.kind === 'feint' ? !!t.rounds : reached || left < 6
    const lost = !result || disrupted
    if (lost) b.operations.failed[t.code] = s.t + 22
    note(
      s,
      u.side,
      '评估',
      t.code + ' · ' + u.name + ' ' + (lost ? '未达预期' : '完成阶段任务'),
      '最接近目标 ' +
        Math.round(t.closest ?? left) +
        ' 米 · 在队 ' +
        u.n +
        '/' +
        t.committed +
        ' · 消耗 ' +
        t.rounds +
        ' 份弹药',
      lost ? '降低本方向优先级，重新比较其他路线' : '继续复核目标与撤出条件',
      u,
      t.chain,
    )
  }
  if (t.kind === 'supply') u.leg = null
  if (t.kind === 'relocate' && ok) u.relayPosition = point(u)
  u.directive = null
  u.nextPlan = 0
  u.endpoint = null
  note(
    s,
    u.side,
    ok ? '完成' : '中断',
    actions[t.kind].name,
    why,
    '恢复常设任务' + (t.assist ? ' · 接管冷却 ' + rules.cooldown + ' 秒' : ''),
    u,
    t.chain,
  )
}
export const current = (s, u) => (u?.directive && s.t >= u.directive.start ? u.directive : null)
export function inSector(u, p) {
  const t = u.directive
  if (!t?.active) return true
  if (distance(u, p) < 4) return true
  if (t.kind === 'retreat' || t.returning) return false
  if (t.kind === 'focus' && t.assist) return t.subject === p.id && (!t.aim || distance(t.aim, p) < 5)
  if (!['ambush', 'cover'].includes(t.kind)) return true
  if (distance(u, t.route[0]) > 3) return t.kind !== 'ambush'
  const [a, b] = [t.route[0], t.point]
  const diff = Math.atan2(b.z - a.z, b.x - a.x) - Math.atan2(p.z - u.z, p.x - u.x)
  return Math.cos(diff) >= Math.cos(((t.angle || 90) * Math.PI) / 360)
}
export function nextLeg(s, u, mode, radius = 1.65) {
  const t = current(s, u)
  if (!t || t.kind !== mode) return null
  if (t.passage && t.idx === 0) return t.route[0]
  while (t.idx < t.route.length) {
    const p = s.nav.free(t.route[t.idx], radius > 2 ? 1.55 : 0.46)
    if (distance(u, p) > radius) return p
    t.idx++
  }
  return null
}
export function guide(s, u) {
  const t = current(s, u)
  if (!t || u.tier === '自保' || u.resting || u.suppression > 0.7 || s.orders[u.side].mission === 'withdraw')
    return null
  let goal = t.point,
    pace = 1,
    state = actions[t.kind].name
  const role = u.role
  if (t.prepUntil && !t.prepared)
    return { mark: point(u), pace: 0, state: '等待火力准备', why: '复核目标与安全距离，超时恢复自主' }
  if (t.kind === 'seal') {
    const o = s.objectives.find((o) => o.code === t.code)
    goal = t.route.length ? nextLeg(s, u, t.kind) : null
    goal = goal || { x: o.x + (u.side ? 4 : -4), z: o.z }
  } else if (t.kind === 'escort') {
    const a = s.units[t.subject - 1]
    if (!living(a) || a.side !== u.side) return null
    goal = { x: a.x + (u.side ? -2 : 2), z: a.z + (u.id % 2 ? 2 : -2) }
    pace = 1.18
  } else if (t.returning) goal = t.origin
  else if (['ambush', 'cover'].includes(t.kind)) goal = t.route[0]
  else if (actions[t.kind].aim === 'path') {
    goal = nextLeg(s, u, t.kind, ['supply', 'tow', 'apc'].includes(role) ? 2.45 : 1.5) || goal
    pace = t.kind === 'retreat' ? 1.27 : t.kind === 'move' ? 1.14 : 1
  } else if (['silent', 'jam', 'focus', 'adjust', 'drone', 'stop'].includes(t.kind)) goal = u
  else if (['smoke', 'diversion'].includes(t.kind) && distance(u, t.point) <= 12) goal = u
  else if (t.kind === 'guard') {
    const theta = u.id * 2.4
    goal = { x: t.point.x + 3 * Math.cos(theta), z: t.point.z + 3 * Math.sin(theta) }
  } else if (['relay', 'sweep', 'decoy'].includes(t.kind)) goal = t.point
  else if (['evacuate', 'repair', 'loot', 'tow', 'supply'].includes(t.kind)) {
    const obj = objectFor(s, t)
    goal = obj && obj.side === u.side ? obj : t.lastKnown || u
    if (t.kind === 'supply' || u.carry || u.towId) goal = u
  } else return null
  if (!goal) return null
  const mark = s.nav.free(goal, ['supply', 'apc', 'tow'].includes(role) ? 1.55 : 0.48)
  if (t.kind === 'guard' || t.kind === 'rally' || (t.kind === 'retreat' && t.idx === t.route.length))
    Object.assign(mark, s.nav.seek(u, mark, { x: mark.x + (u.side ? -20 : 20), z: mark.z }, 2.5))
  return {
    mark,
    pace,
    state,
    why: (u.manual ? '直接接管' : '小队指令') + ' · 剩余 ' + Math.ceil(t.until - s.t) + ' 秒',
  }
}

// Arrival jobs are physical. Cutting the link never teleports cargo or a casualty.
export function workIntent(s, u, dt) {
  const t = current(s, u)
  if (
    !t ||
    !['relay', 'sweep', 'decoy'].includes(t.kind) ||
    distance(u, t.point) > 3.7 ||
    !s.nav.los(u, t.point, true)
  )
    return false
  if (u.suppression > 0.45 || u.fatigue > 0.89 || u.seen.some((id) => distance(s.units[id - 1], u) < 9)) {
    if (t.elapsed) t.elapsed = Math.max(0, t.elapsed - dt)
    t.blocked = '近敌、疲劳或压制，暂停作业'
    return false
  }
  if (u.action && !u.action.passive && u.action.hands === 2) return false
  const b = s.staff[u.side],
    type = t.kind,
    seconds = type === 'relay' ? 6 : type === 'decoy' ? 2 : 5
  t.blocked = ''
  t.elapsed += dt * u.training * (t.assist ? 1.45 : 1)
  u.state = actions[type].name
  u.reason = '现场作业 · 占用双手'
  u.posture = 'crouch'
  u.fatigue = clamp(u.fatigue + dt * 0.008)
  const a = mirror(
    s,
    u,
    type === 'relay' ? 'setup' : type === 'decoy' ? 'hide' : 'disarm',
    t.elapsed / seconds,
    u.reason,
  )
  if (a) a.chain = t.chain
  if (t.elapsed < seconds) return true
  if (type === 'relay') {
    if (!s.resources[u.side].parts) {
      endOrder(s, u, '备件耗尽', false)
      return true
    }
    s.resources[u.side].parts--
    b.posts.push({ ...point(u), until: s.t + 88, id: -(1 + s.tick * s.units.length + u.id) })
    leave(s, u, 'antenna')
    endOrder(s, u, '临时中继已工作 · 88 秒')
  } else if (type === 'decoy') {
    leave(s, u, 'decoy')
    endOrder(s, u, '假迹留在现场')
  } else {
    let count = sweepConcealed(s, u)
    for (const v of [...s.units, ...s.casualties])
      if ((v.disabled || v.dead) && distance(v, u) < 8 && s.nav.los(u, v, true)) {
        v.hazard = false
        v.sealedUntil = 0
        count++
      }
    for (const h of s.hazards)
      if (!h.clear && distance(h, u) < 8) {
        h.clear = true
        count++
      }
    leave(s, u, 'marker')
    endOrder(s, u, '排险标记已设置 · 处理 ' + count + ' 处')
  }
  return true
}
export function serviceAllowed(s, u) {
  const t = current(s, u)
  return !t || ['evacuate', 'tow', 'repair', 'loot'].includes(t.kind) || !!u.service
}
function maintain(s, u, b, dt) {
  const t = u.directive
  if (
    !living(u) ||
    s.orders[u.side].mission === 'withdraw' ||
    (u.role === 'reserve' && s.network[u.side].policy.reserve === 'hold')
  )
    return endOrder(s, u, '失能、留守或全军撤出', false)
  if (t.finished) return endOrder(s, u, t.finished)
  if (s.t < t.start) return
  if (!t.active) {
    if (u.service && u.assistId !== t.subject) {
      if (!redirectable(u)) return endOrder(s, u, '执行时已开始交接，保留当前作业', false)
      s.releaseApproach(u)
    }
    if (t.kind === 'adjust') {
      const q = s.requests.find((q) => q.id === t.subject && q.side === u.side && q.decision !== false)
      if (!q) return endOrder(s, u, '火力申请已失效，未执行修正', false)
      q.correction = t.point
    }
    t.active = true
    t.lastKnown = point(objectFor(s, t) || u)
    u.nextPlan = u.checkDelivery = u.serviceCheck = 0
  }
  if (['relay', 'sweep', 'repair', 'tow'].includes(t.kind) && !s.orders[u.side].forward)
    return endOrder(s, u, '工兵前出授权撤销', false)
  if (t.kind === 'loot' && !s.orders[u.side].salvage) return endOrder(s, u, '缴获授权撤销', false)
  if (t.kind === 'supply' && !living(objectFor(s, t))) return endOrder(s, u, '受援分队失能', false)
  if (t.kind === 'seal' && s.network[u.side].policy.modes[t.code] !== 'block')
    return endOrder(s, u, '封锁已撤销', false)
  if (t.kind === 'loot' && objectFor(s, t)?.looted) return endOrder(s, u, '对象已处置或弹药不兼容', false)
  if (t.kind === 'escort' && (!living(objectFor(s, t)) || objectFor(s, t).side !== u.side))
    return endOrder(s, u, '受护对象已不可用', false)
  if (t.kind === 'repair' && objectFor(s, t)?.role !== 'hq' && objectFor(s, t)?.wreck)
    return endOrder(s, u, '修理对象已损毁', false)
  if (t.kind === 'adjust' && !s.requests.some((q) => q.id === t.subject))
    return endOrder(s, u, '火力申请已撤销，未发射', false)
  if (t.kind === 'evacuate' && (objectFor(s, t)?.evacuated || objectFor(s, t)?.dead))
    return endOrder(s, u, objectFor(s, t).dead ? '伤员失去生命体征' : '伤员已移交', !objectFor(s, t).dead)
  if (['focus', 'drone'].includes(t.kind) && !reported(s, u.side, t.subject))
    return endOrder(s, u, '目标报告过期，禁止盲追', false)
  if (t.assist) {
    u.fatigue = clamp(u.fatigue + dt * 0.008)
    if (
      u.link < rules.interruptLink ||
      s.command[u.side].ew ||
      u.suppression > 0.62 ||
      u.fatigue > 0.9 ||
      b.attention < 0.5
    )
      return endOrder(s, u, '接管链路中断、压制或注意力耗尽', false)
  }
  if (u.transit) return
  if (t.point) t.closest = Math.min(t.closest ?? Infinity, distance(t.point, u))
  if (t.kind === 'move') fireWindow(s, u, t, note)
  if (
    (t.kind === 'probe' || (t.kind === 'move' && t.approach)) &&
    (!t.prepUntil || t.prepared) &&
    s.t < t.until
  ) {
    enter(s, u, t, note)
    if (u.transit) return
    screen(s, u, t, note)
  }
  t.outage = u.link < 0.2 ? t.outage + dt || dt : 0
  if (t.outage > 4 || u.morale < 0.18) return endOrder(s, u, '失联或士气过低，转入自主', false)
  if (s.t >= t.until) {
    const incomplete =
      (t.kind === 'feint' && !t.rounds) ||
      ['sweep', 'decoy', 'relay', 'smoke', 'repair', 'tow', 'loot', 'evacuate', 'supply', 'drone'].includes(
        t.kind,
      ) ||
      (t.kind === 'diversion' && !t.smoked)
    return endOrder(
      s,
      u,
      t.blocked || (incomplete ? '窗口结束，作业未确认完成' : '干预窗口结束'),
      !incomplete,
    )
  }
  if (['smoke', 'diversion'].includes(t.kind) && !t.smoked && distance(u, t.point) <= 12) {
    if (!t.thrown && !s.resources[u.side].smoke) return endOrder(s, u, '烟幕耗尽', false)
    if (!t.thrown) t.blocked = '未能封烟，检查带宽、投烟间隔或现场安全'
    if (!t.thrown && s.smoke(u, t.point)) {
      t.thrown = s.t
      u.action.chain = t.chain
    }
    if (t.thrown && u.action?.id !== 'smoke') {
      if (!s.smokes.some((h) => distance(h, t.point) < 6)) {
        t.thrown = 0
        t.blocked = '投烟中断，等待重试'
        return
      }
      if (t.kind === 'smoke') return endOrder(s, u, '烟幕已展开')
      t.smoked = true
      t.blocked = ''
      t.returning = true
      leave(s, u, 'decoy')
      u.nextPlan = 0
    }
  }
  if (t.assist && !b.quiet && s.tick % 20 === 0) leave(s, u, 'radio')
  if (t.kind === 'feint') {
    if (!t.contact && t.rounds > 0) {
      t.contact = true
      beginTest(s, u, t)
      note(s, u.side, '佯攻', u.name + ' 建立火力接触', '已消耗实弹', '暴露位置 · 按时脱离', u, t.chain)
    }
    if (!t.returning && s.t >= (t.start + t.until) / 2) {
      t.returning = true
      u.nextPlan = 0
    }
  }
  if (t.returning && distance(t.origin, u) < 2)
    return endOrder(
      s,
      u,
      t.kind !== 'feint' ? '完成脱离' : t.rounds ? '佯攻脱离' : '未形成有效射界，佯攻中止',
      t.kind !== 'feint' || !!t.rounds,
    )
  if (t.kind === 'rally' && distance(u, t.point) < 4 && !u.seen.length) {
    u.fatigue = clamp(u.fatigue - dt * 0.014)
    u.morale = clamp(u.morale + dt * 0.004)
  }
  if (t.kind === 'jam' && (!u.deployed || b.batteries <= 0.05))
    return endOrder(s, u, '通信组收拢或供电不足', false)
  if (t.kind === 'jam' || t.kind === 'probe')
    if (s.tick % 20 === 0) leave(s, u, t.kind === 'jam' ? 'radio' : 'noise')
}
export function upkeep(s) {
  const dt = 0.1
  for (const b of s.staff) {
    const i = b.side,
      units = s.units.filter((v) => v.side === i && v.directive)
    for (const u of units) maintain(s, u, b, dt)
    // Credit only acknowledged, active teams on distinct axes. Do not
    // count plans in the queue, aborted orders or the disengagement leg.
    const fronts = units.filter(
      (u) =>
        living(u) &&
        current(s, u)?.active &&
        !(u.directive.prepUntil && !u.directive.prepared) &&
        !u.directive.returning &&
        u.directive.code &&
        ['move', 'feint', 'probe'].includes(u.directive.kind),
    )
    if (
      fronts.some((u) =>
        fronts.some((v) => u.directive.code !== v.directive.code && u.directive.kind !== v.directive.kind),
      )
    )
      b.pressureStats.ticks++

    b.quiet = units.some((u) => current(s, u)?.kind === 'silent')
    b.ew = units.some((u) => current(s, u)?.kind === 'jam' && u.deployed)
    const n = units.filter((u) => u.directive).length
    b.attention = clamp(
      b.attention + dt * (b.direct ? -rules.attentionDrain : s.limits.rate / (1 + n * 0.5)),
      0,
      s.limits.max,
    )
    b.pressure = clamp(n * 0.12 + (1 - b.attention / s.limits.max) * 0.65 + (b.direct ? 0.36 : 0))
    const limits = limitsFor(s, i)
    if (s.tick % limits.period === 0 && !(b.direct && s.tick % (limits.period * 2)))
      s.band[i] = Math.min(limits.band, s.band[i] + 1)
    if (s.tick % 10 === 0)
      for (const e of b.history)
        if (e.before && !e.after && s.t >= e.t + rules.snapshot) e.after = snapshot(s, i)
  }
}
export function transmit(s, q) {
  const i = q.side,
    b = s.staff[i],
    d = q.patch.directive,
    u = s.units[d?.uid - 1]
  const timed = d || q.patch.armyPolicy || q.patch.plan || q.patch.construction || q.patch.reserve != null
  const offline = s.command[i].link < 0.23
  const why = offline
    ? '指挥网中断'
    : s.band[i] < q.slots
      ? '带宽排队'
      : b.attention < q.cost
        ? '注意力不足'
        : d && living(u) && u.side === i && u.link < 0.23
          ? '目标分队失联'
          : ''
  if (why) {
    // Standing L1 orders wait FIFO for bandwidth, never spending a nonexistent slot.
    if ((timed || offline) && s.t - q.sent > rules.wait) {
      q.done = true
      if (b.operations) {
        if (q.patch.plan) b.operations.front = null
        if (q.patch.reserve != null) b.operations.reserveAt = s.t + 2
      }
      if (q.patch.mission === 'withdraw') s.command[i].regrouped = false
      if (q.patch.reserve != null) s.command[i].reserveTip = false
      note(s, i, '拒绝', q.text, why + ' · 传递超时', '恢复自主', null, q.chain)
      return false
    } else {
      q.eta += 1
      if (q.waiting !== why) {
        note(s, i, '延迟', q.text, why, '等待下一窗口', null, q.chain)
        q.waiting = why
      }
      return false
    }
  }
  s.band[i] = Math.max(0, s.band[i] - q.slots)
  b.attention = Math.max(0, b.attention - q.cost)
  if (d) handleOrder(s, q)
  else
    note(s, i, '下达', q.text, '通信确认', '耗时 ' + (s.t - q.sent).toFixed(1) + ' 秒', null, q.chain, true)
  return true
}
export { opposing } from './opposition.js'
export function directKinds(u) {
  if (u.carry) return ['evacuate']
  return (
    {
      sniper: ['focus'],
      engineer: ['sweep', 'smoke', 'relay', 'repair', 'loot'],
      tow: ['tow', 'retreat'],
      supply: ['retreat'],
      apc: ['retreat', 'move'],
      fpv: ['drone'],
      medic: ['evacuate', 'smoke'],
    }[u.role] || []
  )
}
// Inputs belong to the same tick-indexed replay log as approvals. Only the
// controlled squad may receive them. A reticle cannot invent a contact.
export function stopDirect(s) {
  const u = s.units[s.staff[0].direct - 1]
  if (!u?.manual) return false
  endOrder(s, u, '指挥官主动交还控制')
  return true
}
export function steer(s, p) {
  const b = s.staff[0],
    u = s.units[b.direct - 1],
    t = u && current(s, u)
  if (
    !u?.manual ||
    !t?.assist ||
    !Number.isFinite(p.x + p.z) ||
    Math.abs(p.x) > edgeX ||
    Math.abs(p.z) > edgeZ
  )
    return false
  if (s.t < t.adjustAt || b.attention < rules.adjustCost) return false
  const moving = ['retreat', 'move', 'tow', 'evacuate']
  if (['focus', 'drone'].includes(t.kind)) {
    const e = s.intel[0]
      .filter((e) => reported(s, 0, e.id) && distance(e, p) < 5)
      .sort((a, b) => distance(a, p) - distance(b, p))[0]
    if (!e) return false
    t.subject = e.id
    t.aim = point(p)
    u.aimAt = 0
    u.targetId = null
    if (t.kind === 'drone') {
      s.command[0].retry = 0
      for (const q of s.requests)
        if (q.unitId === u.id && q.type === 'fpv' && q.target !== e.id) q.recalled = true
    }
  } else if (moving.includes(t.kind) || ['smoke', 'relay', 'sweep'].includes(t.kind)) {
    if (t.thrown || t.elapsed > 0) return false
    t.point = point(p)
    t.route = [point(p)]
    t.idx = 0
  } else {
    const v = subjects(s, u, t.kind).find((v) => distance(v, p) < 5)
    if (!v || u.service) return false
    t.subject = v.id
    t.item = v.role ? 'vehicle' : 'body'
    t.lastKnown = point(v)
  }
  b.attention -= rules.adjustCost
  t.adjustAt = s.t + rules.retarget
  u.nextPlan = 0
  u.endpoint = null
  note(
    s,
    0,
    '接管',
    '手动修正 · ' + actions[t.kind].name,
    '指向 ' + Math.round(p.x) + ' / ' + Math.round(p.z),
    '注意力 −' + rules.adjustCost + ' · 保留安全复核',
    u,
    t.chain,
  )
  return true
}
