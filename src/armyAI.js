// Fictional commander decisions. Public faction selection can alter priorities,
// never supply a location. No unit data from the opposite roster enters a cycle.
import { allowed, commandCost, distance, living, point, note } from './command.js'
import { halfX, halfZ } from './frontier.js'
import { armyLog } from './armies.js'
import { concealedIntel } from './irregular.js'

export const pressureRules = {
  regular: {
    focus: { supply: 6, engineer: 4, relay: 4, hq: 4 },
    protect: '核实运输车、工兵和中继位置，优先打断前送',
    opening: '依托补给线接敌，留后手等装甲',
  },
  barrage: {
    focus: { mortar: 12, supply: 5, fpv: 3, hq: 2 },
    protect: '分散队形，复核炮位，留意运输车',
    opening: '火力准备时步兵展开，观察接触后再投入预备队',
  },
  irregular: {
    focus: { engineer: 5, medic: 3, scout: 2, tow: 3 },
    protect: '警戒补给路线，发现隐蔽工事后调工兵查验',
    opening: '分路隐蔽接近，接触后短停或脱离',
  },
}

// Distances, timing and priority are simulation units. No hit, damage, healing
// or speed modifiers. The same table drives both the field and node modes.
export const tempoRules = {
  brace: { title: '收拢防线', pace: 0.72, hold: 23, width: 14, lead: -13, reserve: 1, style: 'steady' },
  exploit: { title: '装甲反击', pace: 1, hold: 16, width: 13, lead: 8, reserve: -0.55, style: 'assault' },
  volley: { title: '压制推进', pace: 1, hold: 14, width: 11, lead: 6, reserve: -0.6, style: 'assault' },
  spread: { title: '分散转移', pace: 0.72, hold: 19, width: 25, lead: -5, reserve: 0.5, style: 'flank' },
  raid: { title: '分路袭扰', pace: 0.9, hold: 16, width: 24, lead: 2, reserve: 0.25, style: 'flank' },
  break: { title: '隐蔽脱离', pace: 0.63, hold: 14, width: 23, lead: -15, reserve: 0.8, style: 'smoke' },
  recover: { title: '保障优先', pace: 0.55, hold: 20, width: 12, lead: -17, reserve: 1, style: 'steady' },
}
const roleLabel = {
  supply: '补给车',
  engineer: '工兵',
  mortar: '炮组',
  hq: '指挥组',
  relay: '中继',
  fpv: '无人机组',
  tow: '拖救车',
  medic: '医疗组',
  scout: '侦察组',
  apc: '装甲',
}
const line = (u) => ['rifle', 'mg', 'scout', 'reserve', 'at', 'sniper', 'apc'].includes(u.role)
const ready = (u) => living(u) && !u.staging && !u.transit && !u.surrendered && !u.abandoned
const limit = (x, n) => Math.max(-n, Math.min(n, x))
const pointInMap = (p) => ({ x: limit(p.x, halfX - 5), z: limit(p.z, halfZ - 5) })
const nearest = (a, p) =>
  a.reduce((prev, v) => (!prev || distance(v, p) < distance(prev, p) ? v : prev), null)
const pos = (a, b, f) => pointInMap({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f })
export const focusValue = (foe, e) => pressureRules[foe]?.focus[e.role] || 0
export function contactPriority(foe, reports, now) {
  let top = null,
    score = -1
  for (const e of reports) {
    const age = now - e.time
    if (e.disabled || !(e.confidence >= 0.52) || !(age >= 0 && age < 7)) continue
    const weight =
      (1 + focusValue(foe, e) + (e.activity ? 1 : 0) + (e.role === 'apc' ? 1 : 0)) *
      e.confidence *
      (1 - age / 8)
    if (weight > score) {
      top = e
      score = weight
    }
  }
  return top
}

function assessment(s, i, own, target, m) {
  const a = s.armies[i],
    c = s.command[i],
    n = s.network[i],
    stock = s.resources[i]
  const front = own.filter(line),
    weak = front.filter((u) => u.ammo < 3 || u.suppression > 0.62 || u.fatigue > 0.84)
  const truck = own.find((u) => u.role === 'supply')
  const strained = weak.length >= Math.max(2, front.length * 0.43)
  const interrupted =
    s.mode !== 'field' &&
    ((m.hadDepot && !n.depot) || Object.entries(n.cuts || {}).some(([k, v]) => k.includes('B') && v.cut))
  const delivery = truck && truck.link >= 0.28 && truck.suppression < 0.72
  if (n.depot) m.hadDepot = true
  if (a.policy === 'recover' || a.policy === 'save')
    return ['recover', a.policy === 'save' ? '奉命节约库存' : '奉命优先修复与后送']
  if (c.morale < 0.45 || c.link < 0.32 || strained)
    return ['recover', strained ? '多组缺弹、疲惫或受压' : '士气或通信不足']
  if (a.id === 'regular') {
    const tank = own.find((u) => u.variant === 'tank')
    if (!delivery || interrupted || stock.fuel < 1)
      return ['brace', !delivery ? '送补车辆失去调度' : interrupted ? '前送路径中断' : '燃料见底']
    if (!tank || !tank.ammo || tank.fuel < 1) return ['brace', !tank ? '机动装甲未就绪' : '主车待补弹油']
    return ['exploit', target ? '装甲就位，已收到接触报告' : '装甲就位，扩大搜索']
  }
  if (a.id === 'barrage') {
    if (stock.shells < 3 || !own.some((u) => u.role === 'mortar') || !delivery || interrupted || c.ew)
      return [
        'spread',
        stock.shells < 3
          ? '炮弹不足齐射'
          : c.ew
            ? '火力链路受扰'
            : interrupted || !delivery
              ? '前送中断'
              : '炮组失能',
      ]
    return ['volley', target ? '炮组可用，联络步兵推进' : '炮组可用，优先建立观察']
  }
  const backlog = s.casualties.filter((v) => v.side === i && !v.dead && !v.evacuated).length
  if (backlog >= 3 && !n.exit) return ['recover', '伤员积压，掩护后送']
  // Brief contact, then withdraw on pressure. Only own linked reporters count.
  if (
    m.phase !== 'break' &&
    target &&
    s.t >= (m.cool || 0) &&
    front.some((u) => u.link > 0.35 && (s.t - u.lastHit < 4 || u.suppression > 0.35))
  ) {
    m.breakUntil = s.t + 14
    m.cool = s.t + 38
  }
  return s.t < m.breakUntil ? ['break', '接触受压，掩护撤离'] : ['raid', '分组搜索，短促交战']
}
function review(s, i, own, contact, m, foe) {
  const [phase, why] = assessment(s, i, own, contact, m)
  const response = pressureRules[foe]?.protect || ''
  m.opening = pressureRules[s.armies[i].id].opening
  if (m.phase !== phase) {
    m.since = s.t
    m.replan = true
    m.title = tempoRules[phase].title
    armyLog(s, i, 'phase', m.title + ' · ' + why + '。' + response)
  }
  Object.assign(m, { phase, why, response })
  m.contact = contact
    ? { role: contact.role, time: contact.time, ...point(contact), confidence: contact.confidence }
    : null
}
const uncommitted = (s, i, u) =>
  !u.directive &&
  !u.manual &&
  !u.nodeJob &&
  !u.constructId &&
  !u.carry &&
  !u.towId &&
  !u.service &&
  !u.servicing &&
  !u.resting &&
  u.departure <= s.t &&
  u.link >= 0.35 &&
  u.morale > 0.42 &&
  u.suppression < 0.56 &&
  u.fatigue < 0.78 &&
  (u.role !== 'reserve' || s.orders[i].reserve)

function issue(s, i, m, unit, order, why) {
  if (!unit) return false
  const d = { uid: unit.id, fromSop: true, seconds: 21, ...order }
  const cost = commandCost(d)
  if (s.staff[i].attention < cost.cost + 8 || s.band[i] < cost.slots || allowed(s, unit, d)) return false
  s.order({ directive: d }, i)
  const text = unit.name + ' · ' + why
  note(
    s,
    i,
    '谋划',
    text,
    m.title + ' · ' + m.why,
    '等待确认，仍需消耗带宽与注意力',
    unit,
    s.queue.at(-1).chain,
  )
  m.last = text
  m.moves++
  m.responseAt = s.t + (s.armies[i].policy === 'push' ? 10 : 16)
  armyLog(s, i, 'response', text + ' · 已送出，等待确认')
  return true
}

// The commander can only draw a response from units free to take another job.
// The transmission stage can still reject a request after priorities change.
function respond(s, i, own, m, target, foe) {
  if (s.t < (m.responseAt || 0) || s.staff[i].pressure > 0.67) return false
  const available = own.filter((u) => uncommitted(s, i, u))
  const mobile = available.filter((u) => line(u) && u.ammo > 2)
  const scouts = mobile.filter((u) => ['scout', 'rifle', 'reserve'].includes(u.role))
  const send = (u, d, why) => issue(s, i, m, u, d, why)
  const truck = own.find((u) => u.role === 'supply')
  if (foe === 'irregular') {
    const hazards = concealedIntel(s, i)
    const engineer = available.find((u) => u.role === 'engineer')
    const place = nearest(hazards, engineer || truck || s.bases[i])
    if (
      place &&
      engineer &&
      distance(engineer, place) < 39 &&
      send(
        engineer,
        { kind: 'sweep', route: [point(place)] },
        '查验已报告的' + (place.kind === 'trap' ? '可疑工事' : '地道口'),
      )
    )
      return true
    if (
      place?.kind === 'tunnel' &&
      send(nearest(scouts, place), { kind: 'guard', route: [point(place)] }, '警戒已见地道口')
    )
      return true
  }
  if (
    truck &&
    (foe === 'irregular' || m.phase === 'recover') &&
    (truck.supplyAmmo || truck.deliveryId || (target && distance(truck, target) < 34)) &&
    !own.some((u) => u.directive?.kind === 'escort') &&
    send(nearest(scouts, truck), { kind: 'escort', subject: truck.id }, '保全送补路线')
  )
    return true
  if (!target || m.phase === 'recover') return false
  if (m.phase === 'break') {
    const lead = nearest(scouts, target)
    return (
      lead &&
      send(lead, { kind: 'retreat', route: [pos(lead, s.bases[i], 0.35)], seconds: 15 }, '受压后短程脱离')
    )
  }
  const gun = available.find((u) => u.role === 'mortar')
  if (foe === 'barrage' && target.role === 'mortar') {
    const d = s.resources[i].drones && s.orders[i].fpv && available.find((u) => u.role === 'fpv')
    if (d && send(d, { kind: 'drone', subject: target.id }, '根据炮位报告调整无人机优先目标')) return true
    if (
      send(
        available.find((u) => u.role === 'sniper'),
        { kind: 'focus', subject: target.id },
        '重点复核已报告炮位',
      )
    )
      return true
  }
  if (foe === 'barrage' && gun && (s.t - gun.lastShift < 6 || s.t - gun.lastHit < 6)) {
    const p = pointInMap({ x: gun.x + (i ? 5 : -5), z: gun.z + (gun.z > 0 ? -12 : 12) })
    if (send(gun, { kind: 'move', route: [p] }, '炮组接触后转移，暂缓支援')) return true
  }
  if (!focusValue(foe, target) && m.phase !== 'volley' && m.phase !== 'exploit') return false
  const word = roleLabel[target.role] || '接触'
  if (m.phase === 'raid' || m.phase === 'brace' || target.role === 'supply') {
    const u = nearest(scouts, target)
    if (!u) return false
    if (m.phase === 'raid' && s.map.tunnels.some((t) => t.side === i && !t.closed && !t.busy))
      return send(
        u,
        { kind: 'probe', route: [point(target)], approach: 'tunnel', screen: s.resources[i].smoke > 0 },
        '沿己方可用地道复核' + word + '报告',
      )
    const p = pos(u, target, 0.39)
    return send(u, { kind: 'ambush', route: [p, point(target)], angle: 105 }, '就近警戒' + word + '报告方向')
  }
  const lead = nearest(mobile, target)
  return send(
    lead,
    { kind: 'move', route: [point(target)], approach: 'cover', prepare: true },
    '火力准备后接近' + word + '报告区',
  )
}

// A field game has no compulsory front. Search across the map until a report
// arrives, then commit only to that reported position and its nearby flank.
function fieldPlan(s, i, own, m, target, foe) {
  const timing = tempoRules[m.phase],
    a = s.armies[i],
    forward = i ? -1 : 1
  const advance = a.policy === 'push' && m.phase !== 'recover' ? 7 : 0
  const search = Math.floor(s.t / 46)
  const origin = target
    ? pos(target, s.bases[i], 0.09)
    : { x: forward * [-2, 13, 29, 47, 21][search % 5], z: [0, 12, -16, 0, 15][search % 5] }
  const anchor = {
    x: origin.x + forward * (target ? Math.min(1, timing.lead) : timing.lead) + advance * forward,
    z: origin.z,
  }
  // A shortage should never send an exhausted formation searching deep in
  // unfamiliar ground. Regroup behind its own connected front instead.
  if (m.phase === 'recover') {
    const observed = own.filter((u) => line(u) && u.link >= 0.35)
    const front = observed.reduce((best, u) => Math.max(best, forward * u.x), forward * s.bases[i].x)
    anchor.x = forward * Math.max(forward * s.bases[i].x + 4, Math.min(front - 8, anchor.x * forward))
  }
  const spread = Math.max(timing.width, foe === 'barrage' ? 19 : 0)
  // The public map and own terrain can shape search lanes even with no reports.
  const flank = s.t < 46 ? forward : origin.z > 0 ? -1 : 1
  const groups = structuredClone(s.plans[i].groups)
  let changed = false
  for (const g of groups) {
    if (!g.ids.some((id) => own.some((u) => u.id === id && u.link >= 0.32))) continue
    const p = pointInMap({
      x: anchor.x - (g.key === 'd' ? 6 : g.key === 'b' ? 4 : 0) * forward,
      z: anchor.z + flank * (g.key === 'b' ? spread : g.key === 'c' ? -spread * 0.48 : 0),
    })
    const style = g.key === 'b' ? 'flank' : g.key === 'a' ? timing.style : 'auto'
    if (distance(g.goal, p) >= 6 || (i && g.style !== style)) changed = true
    g.goal = p
    if (i) g.style = style
  }
  if (!changed) {
    m.replan = false
    m.nextPlan = s.t + 3
    return false
  }
  s.order({ plan: { groups } }, i)
  m.plans++
  m.last = target
    ? (roleLabel[target.role] || '接触') + '报告 · 置信 ' + Math.round(target.confidence * 100) + '%'
    : '没有近期报告，展开搜索'
  m.nextPlan = s.t + timing.hold
  m.replan = false
  armyLog(s, i, 'plan', m.title + ' · ' + m.last + ' · 分路命令在途')
  return true
}

function manageReserve(s, i, own, m, target) {
  const a = s.armies[i],
    o = s.orders[i],
    c = s.command[i]
  const reserve = own.find((u) => u.role === 'reserve')
  if (!reserve || reserve.link < 0.32 || (i === 0 && c.reserveOverride) || s.t < (m.reserveAt || 0))
    return false
  const loss = s.stats[i].killed + s.stats[i].wounded
  const firstReview = i ? { training: 65, standard: 40, hard: 25 }[s.scenario.difficulty] : 40
  const tired = reserve.suppression > 0.58 || reserve.ammo < 3 || reserve.fatigue > 0.72
  const ready =
    target &&
    !tired &&
    (s.t >= firstReview || loss >= 2 || a.policy === 'push' || m.phase === 'volley') &&
    (a.policy === 'push' ||
      m.phase === 'exploit' ||
      m.phase === 'volley' ||
      loss >= 3 ||
      own.some((u) => line(u) && distance(u, target) < 11))
  const withdraw = (m.phase === 'recover' || tired) && !reserve.directive
  const next = withdraw ? false : ready ? true : o.reserve
  if (next === o.reserve) return false
  s.order({ reserve: next }, i)
  m.reserveAt = s.t + 32
  armyLog(s, i, 'reserve', next ? '接触报告已复核，投入预备队' : '收回预备队，保持人员与余弹')
  return true
}

function untouched(s, i, own) {
  const o = s.orders[i]
  return (
    o.mission === 'take' &&
    o.group === 'all' &&
    o.style === 'auto' &&
    !own.some((u) => u.legacy || (u.directive && !u.directive.fromSop)) &&
    s.plans[i].groups.every(
      (g) =>
        g.mission === 'take' &&
        g.auto &&
        !g.route.length &&
        g.style === 'auto' &&
        !g.start &&
        !g.delay &&
        !g.window,
    )
  )
}

// The human commander can change posture in the staff panel. The simulated
// commander transmits the very same order. Only own stock, staff reports and
// locally confirmed contacts can trigger it.
export const resourceReview = { first: 35, cooldown: 38, minAttention: 36, backlog: 3 }
export function managePolicy(s, i, own, m, target) {
  const a = s.armies[i],
    r = s.resources[i]
  if (
    s.t < (m.reviewAt ?? resourceReview.first) ||
    s.staff[i].attention < resourceReview.minAttention ||
    s.band[i] < 2
  )
    return false
  const backlog = s.casualties.filter((v) => v.side === i && !v.dead && !v.evacuated).length
  const damaged = own.some((v) => ['apc', 'supply', 'hq'].includes(v.role) && v.hp < 45)
  const urgent = backlog >= resourceReview.backlog || (damaged && r.parts > 0)
  const shortage = (a.id === 'barrage' && r.shells < 3) || (a.id === 'irregular' && r.parts < 2)
  const opening = target && m.phase !== 'break' && r.shells >= 3 && (a.id !== 'regular' || a.tech === 2)
  const policy = urgent ? 'recover' : shortage ? 'save' : opening ? 'push' : 'auto'
  if (a.policy === policy) return false
  m.reviewAt = s.t + resourceReview.cooldown
  s.order({ armyPolicy: policy }, i)
  armyLog(
    s,
    i,
    'review',
    '调度复核 · ' +
      (urgent
        ? '积压或车辆受损'
        : shortage
          ? '支援库存不足'
          : opening
            ? '收到有效接报，火力可用'
            : '恢复常规调度') +
      ' · 等待传令',
  )
  return true
}

// Called once per strategy evaluation. Return false to let the existing node
// planner run. Return true in a field game to replace generic dispatch there.
export function armyStep(s, i) {
  const a = s.armies?.[i]
  if (!a) return false
  const field = s.mode === 'field',
    foe = s.armies[1 - i]?.id
  const m = (a.cycle ??= { next: 0, plans: 0, moves: 0, nextPlan: 0, last: '等待侦察回报' })
  if (m.next > s.t) return field
  m.next = s.t + 1
  const own = s.units.filter((u) => u.side === i && ready(u))
  const b = s.staff[i],
    c = s.command[i]
  const linked =
    c.link >= 0.31 && c.morale > 0.32 && !b.quiet && own.some((u) => u.role === 'hq' && u.link >= 0.31)
  const target = linked ? contactPriority(foe, s.intel[i].concat(b.knowledge.posts), s.t) : null
  review(s, i, own, target, m, foe)
  if (s.orders[i].mission === 'withdraw') return field
  if (!linked || b.direct || b.attention < 12 || s.band[i] < 1 || s.queue.some((q) => q.side === i))
    return field
  // A player's route, hold, deliberate style, unit assignment or pending order
  // always owns the decision. Autonomous detours only consume leftover capacity.
  if (!i && !untouched(s, i, own)) return field
  if (i && managePolicy(s, i, own, m, target)) return true
  if (field && (m.replan || s.t >= m.nextPlan) && fieldPlan(s, i, own, m, target, foe)) return true
  if (field && manageReserve(s, i, own, m, target)) return true
  // Routine responses leave enough capacity for an urgent command on either side.
  if (a.policy !== 'push' && (s.band[i] <= 1 || b.attention < Math.min(55, s.limits.max * 0.72))) return field
  if (respond(s, i, own, m, target, foe)) return true
  return field
}
