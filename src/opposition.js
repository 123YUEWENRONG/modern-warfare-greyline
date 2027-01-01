import { focusValue, tempoRules } from './armyAI.js'
import { halfX as edgeX, halfZ as edgeZ } from './frontier.js'
import { applyReads, posture, protection, thresholds } from './initiative.js'
// The planner consumes a copy of its own radio picture. No access to the
// opposing roster, plans, attention, queue, storage or unobserved traces.
import { actions, point, living, distance as d, note } from './command.js'

export const tempo = {
  training: { commit: 22, initiative: 0.5, reserve: 4.2, reaction: 6, third: false },
  standard: { commit: 14, initiative: 0.84, reserve: 3.2, reaction: 3, third: true },
  hard: { commit: 10, initiative: 1, reserve: 2.6, reaction: 2, third: true },
}
const limit = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const nearest = (p, list) => list.reduce((a, v) => (d(p, v) < d(p, a) ? v : a))
const functionsByRole = {
  relay: '临时中继',
  hq: '指挥通信',
  supply: '补给运输',
  engineer: '工兵作业',
  medic: '伤员接应',
  tow: '车辆回收',
  mortar: '炮组',
  scout: '侦察队',
  fpv: '无人机组',
}
const value = { relay: 7, hq: 8, supply: 7, engineer: 5, medic: 4, tow: 3 }
const clueValue = { rut: 2, antenna: 4, radio: 1.6, marker: 2.5, drag: 2, net: 1 }
const name = {
  move: '主攻',
  feint: '佯攻',
  probe: '渗透',
  retreat: '脱离',
  guard: '警戒',
  escort: '护卫',
  jam: '干扰',
  relocate: '转移',
}
const deploy = (u) =>
  living(u) && !u.carry && !u.towId && !u.servicing && !u.service && !u.nodeJob && !u.constructId && !u.manual
const line = (u) => ['rifle', 'mg', 'scout', 'reserve', 'at', 'apc', 'sniper'].includes(u.role)
const ready = (u, s) =>
  deploy(u) &&
  u.link >= 0.34 &&
  u.morale > 0.39 &&
  u.suppression < 0.49 &&
  u.fatigue < 0.76 &&
  u.ammo >= 3 &&
  !(u.departure > s.t)
const goal = (p) => ({ x: limit(p.x, 4 - edgeX, edgeX - 4), z: limit(p.z, 6 - edgeZ, edgeZ - 6) })
export function memory() {
  return {
    sites: {},
    last: -1,
    seen: {},
    losses: 0,
    cool: {},
    next: 0,
    commit: 0,
    failed: {},
    reserveAt: 0,
    threatAt: 0,
    watch: 0,
    rear: {},
  }
}
// Both forces use the same sight-based value of a reported service asset.
// Higher service use is inferred only from distinct visits and local activity.
export function serviceValue(s, i, e) {
  if (!e || e.disabled || e.confidence < 0.46 || s.t - e.time > 7) return 0
  const base = (value[e.role] || 0) + focusValue(s.armies?.[1 - i]?.id, e)
  const work =
    e.activity === '工程' || e.activity === '转运' || e.activity === '接应' || e.activity === '中继'
  const watch = e.activity === '警戒'
  const repeat = s.staff[i].knowledge?.seen[e.id]?.visits || 0
  return (base + (work ? 3 : watch ? 2.5 : 0) + (base ? Math.min(2, repeat * 0.45) : 0)) * e.confidence
}
export function picture(s, i, units) {
  const sites = s.objectives.map(({ code, x, z }) => ({
    code,
    x,
    z,
    online: s.network[i].online.includes(code),
  }))
  const hq = units.find((v) => v.role === 'hq' && living(v))
  const c = s.command[i]
  const link = hq
    ? limit(
        Math.min(c.link, hq.link) *
          (c.ew ? 0.72 : 1) *
          (hq.deployed ? 1 : 0.83) *
          (s.staff[i].quiet ? 0.35 : 1),
      )
    : 0
  const reports = s.intel[i]
    .concat(s.staff[i].knowledge.posts)
    .filter((e) => !e.disabled && e.confidence >= 0.43 && s.t - e.time <= 8)
    .map((e) => ({ ...e }))
  const clues = s.clues[i]
    .filter((e) => clueValue[e.kind] && e.confidence > 0.19 && s.t - e.time < 11)
    .map((e) => ({ ...e }))
  for (const site of sites) {
    site.observed = units.some(
      (u) =>
        u.link > 0.38 &&
        living(u) &&
        !u.manual &&
        u.suppression < 0.6 &&
        d(u, site) < Math.min(15, u.sight * 0.65) &&
        s.nav.los(u, site) &&
        !s.smokes.some((q) => d(q, site) < q.r + 2),
    )
    site.support = units
      .filter((u) => line(u) && living(u) && u.link > 0.32 && d(u, site) < 14 && u.ammo > 0)
      .reduce((a, u) => a + (1 - u.suppression) * u.morale, 0)
  }
  const windows = s.staff[i].knowledge.readings.windows
    .filter((v) => s.t - v.time < thresholds.window)
    .map((v) => ({ ...v }))
  return {
    sites,
    reports,
    clues,
    windows,
    link,
    t: s.t,
    base: point(s.bases[i]),
    morale: c.morale,
    foe: s.armies?.[1 - i]?.id,
    army: s.armies?.[i]?.id,
    phase: s.armies?.[i]?.cycle?.phase,
  }
}
// Pure tactical assessment: only the public geography and received packet
// contents cross this boundary. Silence without a local observer proves nothing.
export function assess(frame, m) {
  const { t, sites, reports, clues, link, base } = frame
  const dt = m.last < 0 ? 0 : limit(t - m.last, 0, 4)
  m.last = t
  for (const v of Object.values(m.sites)) {
    v.use *= Math.exp(-dt / 28)
    v.radio *= Math.exp(-dt / 8)
    v.watch *= Math.exp(-dt / 17)
  }
  for (const [id, v] of Object.entries(m.seen)) if (t - v.time > 35) delete m.seen[id]
  for (const p of sites) {
    const a = (m.sites[p.code] ??= {
      use: 0,
      radio: 0,
      watch: 0,
      lastSeen: -100,
      empty: 0,
      lost: -100,
      online: p.online,
    })
    if (a.online && !p.online) a.lost = t
    a.online = p.online
  }
  const rows = sites.map((p) => ({
    ...p,
    mass: 0,
    guards: 0,
    benefit: 0,
    signal: 0,
    clue: 0,
    asset: null,
    trace: null,
    history: m.sites[p.code],
  }))
  for (const e of reports) {
    const row = nearest(e, rows),
      a = row.history
    const prior = m.seen[e.id],
      fresh = !prior || prior.time < e.time
    const strength = e.confidence * limit(1 - (t - e.time) / 11) * (0.36 + 0.64 * link)
    const service = (value[e.role] || 0) + focusValue(frame.foe, e)
    const activity = e.activity === '警戒'
    const working = ['转运', '接应', '中继', '工程'].includes(e.activity)
    if (d(e, row) < 24) {
      row.mass += strength
      if (!service) row.guards += strength
      a.lastSeen = Math.max(a.lastSeen, e.time)
      if (activity && fresh) a.watch = Math.min(3, a.watch + strength)
    }
    if (fresh) {
      const revisit = prior && e.time - prior.sample >= 4
      const transit = prior && d(e, prior) > 1.2
      const visits = prior ? prior.visits + Number(revisit) : 1
      m.seen[e.id] = { ...point(e), time: e.time, sample: prior && !revisit ? prior.sample : e.time, visits }
      if (service && (!prior || revisit))
        a.use = Math.min(11, a.use + strength * (service * 0.43 + (working ? 1.5 : 0)))
      if (e.role === 'supply' && transit && e.time - prior.time <= 6) {
        a.route = { x: (e.x + prior.x) / 2, z: (e.z + prior.z) / 2, at: e.time }
      }
    }
    const gain = strength * (service + (working ? 2 : 0) + (activity ? 1 : 0))
    if (gain > row.benefit) {
      row.asset = e
      row.benefit = gain
    }
  }
  for (const c of clues) {
    const r = nearest(c, rows),
      gain = c.confidence * clueValue[c.kind]
    if (c.kind === 'radio') r.signal += c.confidence
    if (gain > r.clue) {
      r.trace = c
      r.clue = gain
    }
  }
  for (const r of rows) {
    const a = r.history
    a.radio = Math.max(a.radio, r.signal)
    const clear = r.observed && !r.mass && t - a.lastSeen > 4 && t - a.lastSeen < 32
    a.empty = clear && a.clear && dt <= 2 ? a.empty + dt : 0
    a.clear = clear
    r.vacated = a.empty >= 2
    r.weak = a.watch > 0.5 && r.guards < 1.3
    r.recent = t - a.lost < 18
    r.heat = a.radio + Math.min(1.6, r.mass * 0.31)
    r.dependency = r.benefit + a.use * 0.62
    r.gap = (r.weak ? 2 : 0) + (r.vacated ? 2.5 : 0)
    const screens = r.asset
      ? reports
          .filter((e) => e.id !== r.asset.id && !value[e.role] && d(r.asset, e) < 11)
          .reduce((a, e) => a + e.confidence, 0)
      : 0
    r.cost = Math.max(0, r.guards - r.support) * 0.9 + screens * 1.4 + (m.failed[r.code] > t ? 14 : 0)
    // A known faction affects the value of a route, not the probability
    // that an unobserved truck or engineer occupies it.
    const priority =
      (r.code === 'B' && ['regular', 'barrage'].includes(frame.army)) ||
      (r.code === 'C' && frame.army === 'irregular')
    const protect = priority && (r.recent || !r.online || r.mass > 0)
    const shift = frame.phase === 'raid' && r.guards >= 2 && !r.recent
    r.score =
      (protect ? 3.5 : 0) -
      (shift ? 2.5 : 0) +
      r.dependency +
      Math.min(3, r.clue) +
      Math.min(3, r.mass * 1.4) +
      (r.recent ? 3.7 : !r.online ? 1.6 : 0) +
      r.gap -
      r.cost
  }
  applyReads(rows, frame)
  const busy = [...rows].sort((a, b) => b.heat - a.heat)[0]
  const concentrated =
    busy.history.radio >= 0.43 &&
    busy.heat > Math.max(...rows.filter((v) => v !== busy).map((v) => v.heat)) + 0.32
  const sorted = [...rows].sort((a, b) => b.score - a.score)
  let main = sorted[0]
  if (m.main && t < m.commit) {
    const old = rows.find((r) => r.code === m.main)
    if (old && !(m.failed[old.code] > t) && old.score + 5 >= main.score) main = old
  }
  const others = rows.filter((r) => r !== main)
  const flankScore = (r) =>
    r.gap +
    r.dependency * 0.55 +
    r.clue -
    r.cost -
    r.guards * 0.8 +
    (concentrated && r !== busy ? 6 : 0) +
    (r.code === m.flank && m.commit > t ? 1.5 : 0)
  const flank = others.sort(
    (a, b) =>
      Number(concentrated && a === busy) - Number(concentrated && b === busy) ||
      flankScore(b) - flankScore(a) ||
      b.z - a.z,
  )[0]
  const spare = others[1]
  for (const r of rows) {
    const route = r.history.route
    const behind = { x: r.x + Math.sign(r.x - base.x) * 9, z: r.z }
    // A confirmed local withdrawal redirects the raid toward the connecting
    // road. No destination or movement order is ever read from the other side.
    const other = sorted.find((v) => v !== r && !v.vacated) || main
    const cutoff = { x: (r.x + other.x) * 0.5, z: (r.z + other.z) * 0.5 }
    if (r.vacated) r.cutKey = [r.code, other.code].sort().join('')
    r.aim = goal(
      r.vacated ? cutoff : r.intercept || r.asset || (route && t - route.at < 17 ? route : r.trace || behind),
    )
    r.why = r.vacated
      ? '目视确认撤空，转向联络路'
      : r.readReason ||
        (r.weak
          ? '警戒报告转弱'
          : r.asset && (value[r.asset.role] || focusValue(frame.foe, r.asset))
            ? functionsByRole[r.asset.role] + ' · 置信 ' + Math.round(r.asset.confidence * 100) + '%'
            : route && t - route.at < 17
              ? '补给车近期轨迹'
              : r.recent
                ? '本站掉线，反击窗口'
                : r.trace
                  ? '可疑痕迹，先侦察'
                  : r.mass
                    ? '目视接触'
                    : '未确认，前出搜索')
  }
  return { rows, main, flank, spare, concentrated, busy }
}

function orderTeam(s, i, u, kind, site, route, seconds, reason, extra = {}) {
  const intent = { uid: u.id, kind, code: site.code, route: route.map(goal), seconds, ...extra }
  s.order({ directive: intent }, i)
  const q = s.queue.at(-1)
  note(
    s,
    i,
    '谋划',
    name[kind] + ' ' + site.code + ' · ' + u.name,
    reason,
    '等待确认 · ' + actions[kind].cost + ' 注意力',
    u,
    q.chain,
  )
}
function pullBack(s, i, u, m, p, reason) {
  const base = s.bases[i]
  const mark = { x: u.x + (base.x - u.x) * 0.58, z: u.z + (base.z - u.z) * 0.58 }
  if (d(mark, u) < 4) {
    const sign = u.z > base.z ? 1 : -1
    mark.z = u.z + sign * 9
  }
  const kind = u.role === 'hq' ? 'relocate' : 'retreat'
  orderTeam(s, i, u, kind, p, [mark], 19, reason)
  m.cool[u.id] = s.t + 31
  if (u.directive?.code) m.failed[u.directive.code] = s.t + 24
}
function changeFront(s, i, m, view, profile, now) {
  const { main, flank, concentrated, busy } = view
  const key =
    main.code +
    flank.code +
    Number(flank.vacated) +
    Number(main.vacated) +
    Number(concentrated) +
    Number(flank.benefit > 2.5) +
    (main.read?.kind || '') +
    (flank.read?.kind || '') +
    Number(m.limited) +
    Number(s.orders[i].reserve) +
    (s.armies?.[i]?.cycle?.phase || '')
  if (m.front === key || (now < m.nextPlan && !(m.failed[m.main] > now && main.code !== m.main))) return false
  const groups = structuredClone(s.plans[i].groups)
  const reserve = s.units.find((u) => u.side === i && u.role === 'reserve' && living(u))
  if (reserve) {
    const target = groups.find((g) => g.key === (s.orders[i].reserve ? 'a' : 'b'))
    if (target) {
      for (const g of groups) g.ids = g.ids.filter((id) => id !== reserve.id)
      target.ids.push(reserve.id)
    }
  }
  for (const g of groups) {
    const site = g.key === 'b' ? flank : main
    const sweep =
      site.vacated ||
      (!!site.read && ['a', 'b'].includes(g.key) && !m.limited) ||
      (g.key === 'b' && (concentrated || site.benefit > 2.5))
    g.goal = point(sweep ? site.aim : site)
    g.style = g.key === 'b' ? 'flank' : g.key === 'a' ? (main.cost > 1.4 ? 'steady' : 'assault') : 'auto'
    const phase = s.armies?.[i]?.cycle?.phase
    if (phase && g.key === 'a') g.style = tempoRules[phase].style
    if (phase === 'spread' || phase === 'break') {
      const offset = g.key === 'a' ? 0 : g.key === 'b' ? -9 : 8
      g.goal = goal({ x: g.goal.x + (i ? 1 : -1) * (phase === 'break' ? 11 : 4), z: g.goal.z + offset })
    }
    if (m.limited) g.style = 'steady'
    g.auto = false
    g.mission = 'take'
    g.route = []
  }
  const cycle = s.armies?.[i]?.cycle
  const cautious = cycle && ['brace', 'recover', 'break'].includes(cycle.phase)
  s.order({ plan: { groups, sop: m.limited || cautious ? 'safe' : 'field' } }, i)
  if (cycle) {
    cycle.plans++
    cycle.last = '主攻 ' + main.code + ' · ' + main.why + '，侧翼 ' + flank.code
  }
  m.front = key
  m.main = main.code
  m.flank = flank.code
  m.commit = now + profile.commit
  m.nextPlan = now + profile.commit * 0.65
  note(
    s,
    i,
    '谋划',
    '主攻 ' + main.code + ' · 侧翼 ' + flank.code,
    main.why + '，' + flank.why,
    concentrated ? busy.code + ' 方向无线电密集，异向加压' : '分路行动，按链路传递',
    null,
    s.queue.at(-1).chain,
  )
  return true
}

export function opposing(s, i = 1) {
  const b = s.staff[i],
    m = (b.operations ??= memory()),
    now = s.t
  if (now < m.next || s.orders[i].mission === 'withdraw') return
  const profile = { ...tempo[s.scenario.difficulty] },
    branch = s.forces?.[i],
    cmd = s.command[i]
  const units = s.units.filter((u) => u.side === i && living(u))
  if (branch === 'guard') {
    profile.commit *= 1.2
    profile.reserve += 0.55
    profile.initiative *= 0.89
  }
  if (branch === 'coast') {
    profile.commit *= 0.84
    profile.reserve -= 0.32
    profile.initiative *= 1.06
  }
  const cycle = s.armies?.[i]?.cycle
  if (cycle) {
    const pace = tempoRules[cycle.phase]
    profile.commit *= pace.hold / 16
    profile.initiative *= pace.pace
    profile.reserve += pace.reserve
    if (['brace', 'recover', 'break'].includes(cycle.phase)) profile.third = false
  }
  const frame = picture(s, i, units)
  m.next = now + 1
  if (frame.link < 0.24 || cmd.morale < 0.32) {
    for (const site of Object.values(m.sites)) site.clear = false
    if (!m.offline) note(s, i, '降级', '指挥网中断', '链路或士气不足', '保留既有任务，暂停重排')
    m.offline = true
    return
  }
  if (m.offline) {
    m.offline = false
    m.front = null
    note(s, i, '恢复', '指挥网恢复', '链路重新可用', '复核各路报告')
  }
  const view = assess(frame, m),
    { main, flank, spare, rows, busy, concentrated } = view
  if (s.queue.some((q) => q.side === i)) return
  const stance = posture(frame, units, s.resources[i], s.network[i])
  if (cycle && ['recover', 'break', 'spread'].includes(cycle.phase)) {
    stance.limited = true
    stance.reason ||= cycle.why
  }
  if (!!m.limited !== stance.limited) {
    m.limited = stance.limited
    note(
      s,
      i,
      m.limited ? '降级' : '恢复',
      m.limited ? '进攻转为稳扎' : '恢复主动分路',
      stance.reason || '链路、物资和士气已恢复',
      m.limited ? '缩短推进距离，优先保障，暂缓第三路' : '重新评估两翼',
    )
  }
  const signature = rows
    .filter((p) => p.read)
    .map((p) => p.code + ':' + p.read.kind)
    .join('-')
  if (signature !== m.lastRead && now >= (m.readAt || 0)) {
    if (signature || m.lastRead)
      note(
        s,
        i,
        '研判',
        '观察变化 · 主攻 ' + main.code,
        rows
          .filter((p) => p.read)
          .map((p) => p.code + ' ' + p.readReason)
          .join('，') || '接应、换防、位移或报告过期',
        rows.map((p) => p.code + ' 净收益 ' + p.score.toFixed(1)).join('　'),
      )
    m.lastRead = signature
    m.readAt = now + 6
  }
  const engaged = units.filter((u) => u.directive)
  const free = units.filter((u) => ready(u, s) && !u.directive && !(m.cool[u.id] > now))
  const reserve = units.find((u) => u.role === 'reserve')
  const signal = frame.link * frame.morale
  const loss = s.stats[i].killed + s.stats[i].wounded
  if (loss > m.losses) {
    m.threatAt = now + 10
    m.losses = loss
  }
  const danger =
    rows.reduce((a, p) => Math.max(a, p.mass - p.support * 0.3 + (p.recent ? 2 : 0)), 0) +
    (m.threatAt > now ? 1 : 0)
  const counter = rows.find((v) => v.recent && v.support + 0.65 > v.guards && v.cost < 3)
  const rescue = units
    .filter(
      (u) =>
        ['hq', 'supply', 'mortar', 'fpv', 'sniper', 'engineer', 'medic', 'tow'].includes(u.role) &&
        deploy(u) &&
        u.link > 0.3 &&
        !(m.cool[u.id] > now) &&
        u.directive?.kind !== 'retreat' &&
        (now - u.lastHit < 4 || frame.reports.some((e) => d(e, u) < 10)) &&
        (u.hp < 65 || u.suppression > 0.26 || u.role === 'hq'),
    )
    .sort((a, b) => a.hp - b.hp)[0]
  const spent = engaged.find(
    (u) =>
      ['probe', 'move', 'feint'].includes(u.directive.kind) &&
      !u.directive.returning &&
      u.link > 0.28 &&
      (u.ammo < 2 ||
        u.morale < 0.35 ||
        u.fatigue > 0.81 ||
        u.suppression > 0.59 ||
        u.n < u.directive.committed * 0.66 ||
        (now - u.directive.start > 12 && d(u, u.directive.origin) < 2 && d(u, u.directive.point) > 9)),
  )
  if (spent) {
    const site = rows.find((p) => p.code === spent.directive.code) || nearest(spent, rows)
    if (
      spent.n >= spent.directive.committed * 0.66 &&
      spent.ammo >= 4 &&
      spent.morale > 0.45 &&
      spent.suppression < 0.42 &&
      spent.fatigue < 0.72 &&
      spent.directive.kind === 'move'
    ) {
      orderTeam(s, i, spent, 'feint', site, [site], 18, '推进受阻，缩短接触后回撤')
      m.failed[site.code] = now + 22
    } else pullBack(s, i, spent, m, site, '兵力、弹药或压制越过止损线')
    return
  }
  if (rescue && (engaged.length < s.limits.count || rescue.directive) && b.attention >= 22) {
    pullBack(s, i, rescue, m, nearest(rescue, rows), '高价值分队受威胁，保全人员和装备')
    return
  }
  const exposed = protection(frame, units, s.network[i], m.rear, now)
  if (
    exposed &&
    b.attention >= 20 &&
    !engaged.some((u) => ['guard', 'escort'].includes(u.directive.kind)) &&
    now >= (m.protectAt || 0)
  ) {
    const group =
      engaged.length < s.limits.count
        ? free
        : engaged.filter((u) => u.directive.kind === 'feint' && ready(u, s) && exposed.risk > 1.8)
    const escort = group
      .filter((u) => line(u) && u.role !== 'apc' && (u.role !== 'reserve' || s.orders[i].reserve))
      .sort((a, b) => d(a, exposed.p) - d(b, exposed.p))[0]
    if (escort) {
      const kind = exposed.subject ? 'escort' : 'guard'
      orderTeam(
        s,
        i,
        escort,
        kind,
        exposed,
        [exposed.p],
        22,
        exposed.title + ' 面临威胁 · 抽调前线警戒',
        exposed.subject ? { subject: exposed.subject } : {},
      )
      m.rear[exposed.title] = now + 23
      m.protectAt = now + 12
      return
    }
  }
  const opportunity =
    !m.limited && !!main.read && main.score > 7 && main.support >= 0.4 && signal > 0.34 && reserve?.ammo >= 5
  if (reserve && reserve.link > 0.32 && now >= m.reserveAt) {
    if (
      !s.orders[i].reserve &&
      (danger >= profile.reserve || counter || opportunity || cmd.strength < 7) &&
      signal > 0.18
    ) {
      s.order({ reserve: true }, i)
      m.reserveAt = now + 23
      note(
        s,
        i,
        '反击',
        '投入预备队',
        counter
          ? counter.code + ' 掉线，附近尚有兵力'
          : opportunity
            ? main.code + ' 出现突破机会，投入主攻组'
            : '威胁评分 ' + danger.toFixed(1),
        '等待预备队确认',
        reserve,
        s.queue.at(-1).chain,
      )
      return
    }
    if (
      s.orders[i].reserve &&
      (!reserve.directive || reserve.directive.kind === 'retreat') &&
      (reserve.morale < 0.44 ||
        reserve.ammo < 3 ||
        reserve.fatigue > 0.72 ||
        (danger < 0.45 && !counter && !opportunity && cmd.strength > 6))
    ) {
      s.order({ reserve: false }, i)
      m.reserveAt = now + 20
      note(s, i, '重整', '收回预备队', '威胁缓和或余力不足', '留守待命', reserve, s.queue.at(-1).chain)
      return
    }
  }
  if (now < profile.reaction) return
  const hq = units.find((u) => u.role === 'hq')
  // Avoid relocating into a reported contact just because EW reduced reception.
  if (
    hq &&
    deploy(hq) &&
    !hq.directive &&
    now >= (m.moveAt || 0) &&
    now > 12 &&
    engaged.length < s.limits.count &&
    b.attention >= 40 &&
    !cmd.ew &&
    cmd.link < 0.63 &&
    hq.deployed
  ) {
    const rear = goal({ x: frame.base.x * 0.83 + main.x * 0.17, z: frame.base.z * 0.75 + main.z * 0.25 })
    if (d(hq, rear) > 5 && frame.reports.every((e) => d(e, rear) > 25)) {
      orderTeam(s, i, hq, 'relocate', main, [rear], 20, '前线链路衰减，移至后方空隙')
      m.moveAt = now + 66
      return
    }
  }
  const changed = changeFront(s, i, m, view, profile, now)
  const priority =
    concentrated || !!flank.read || !!main.bypass || flank.vacated || flank.benefit > 2.2 || !!counter
  const second = counter && counter !== main && (!concentrated || counter !== busy) ? counter : flank
  const job = (kind) => engaged.find((u) => u.directive.kind === kind)
  let room = s.limits.count - engaged.length,
    money = b.attention
  const assignments = []
  const add = (kind, site, why, raid = false) => {
    if (
      room <= 0 ||
      money < actions[kind].cost ||
      job(kind) ||
      assignments.some((a) => a.kind === kind || a.code === site.code)
    )
      return
    const candidate = free.filter(
      (v) =>
        !assignments.some((a) => a.uid === v.id) &&
        line(v) &&
        (v.role !== 'reserve' || s.orders[i].reserve) &&
        (kind !== 'feint' || ['scout', 'rifle', 'reserve', 'mg'].includes(v.role)) &&
        (kind !== 'probe' || ['rifle', 'scout', 'reserve', 'at'].includes(v.role)),
    )
    const usable = (u) =>
      kind === 'probe' &&
      !m.limited &&
      s.map.tunnels.some(
        (t) =>
          t.side === i && !t.busy && !t.closed && d(t.a, u) < 18 && d(t.b, site.aim) + 7 < d(t.a, site.aim),
      )
    const merit = (u) =>
      d(u, site.aim) -
      (usable(u) ? 23 : 0) +
      u.fatigue * 17 +
      u.suppression * 12 -
      u.n * 1.4 -
      (kind === 'probe' && u.role === 'scout' ? (branch === 'ridge' ? 14 : 8) : 0) -
      (kind === 'move' && u.trade === 'assault' ? 6 : 0) -
      (kind === 'move' && u.role === 'apc' ? 9 : 0)
    const u = candidate.sort((a, b) => merit(a) - merit(b))[0]
    if (!u) return
    const aim = point(s.junctions[site.cutKey] || site.aim)
    // Beyond the last report, approach in stages. A force with poor
    // communications must earn a closer observation before committing.
    const reach = (m.limited ? 0.53 : 1) * (16 + profile.initiative * 26) * (0.65 + 0.35 * frame.link)
    if (d(u, aim) > reach) {
      const step = reach / d(u, aim)
      aim.x = u.x + step * (aim.x - u.x)
      aim.z = u.z + step * (aim.z - u.z)
    }
    const prepare =
      kind === 'move' &&
      !m.limited &&
      s.orders[i].fire !== 'off' &&
      cmd.fireReady <= now + 7 &&
      (s.resources[i].shells || s.resources[i].drones) &&
      frame.reports.some((v) => v.confidence > 0.64 && d(v, aim) < 13)
    const extra =
      kind === 'probe' || (kind === 'move' && site.bypass)
        ? {
            approach: usable(u) ? 'tunnel' : 'cover',
            screen: !m.limited && s.resources[i].smoke > 0,
            prepare: !!prepare,
          }
        : prepare
          ? { prepare: true }
          : {}
    const duration = limit(Math.ceil(d(u, aim) * 0.72) + (kind === 'feint' ? 17 : raid ? 31 : 22), 18, 60)
    orderTeam(s, i, u, kind, site, [aim], duration, why + (prepare ? ' · 火力准备' : ''), extra)
    room--
    money -= actions[kind].cost
    assignments.push({ uid: u.id, kind, code: site.code })
  }
  if (priority) {
    // A well-supported off-axis report can redirect the standing secondary
    // effort before its window expires. Commitment and cooldown bound churn.
    const old = engaged.find(
      (u) =>
        ['probe', 'feint'].includes(u.directive.kind) &&
        u.directive.code !== second.code &&
        ready(u, s) &&
        now - u.directive.start > profile.commit * 0.6,
    )
    if (
      old &&
      !old.directive.returning &&
      now >= m.watch &&
      money >= actions.probe.cost &&
      (!job('probe') || job('probe') === old)
    ) {
      orderTeam(s, i, old, 'probe', second, [second.aim], 27, second.why + ' · 转移侧翼压力', {
        approach: 'cover',
        screen: !m.limited,
      })
      m.watch = now + profile.commit
      return
    }
  }
  if (signal < 0.16 || cmd.morale < 0.39) return
  const busyCodes = engaged.filter((u) => !u.directive.returning).map((u) => u.directive.code)
  const sideTarget = [second, flank, spare].find((p) => p !== main && !busyCodes.includes(p.code)) || flank
  // Prefer a second distinct lane over stacking a new lead squad on
  // a raid that is already underway.
  const lead = busyCodes.includes(main.code) && !job('move') ? sideTarget : main
  if (!job('move')) {
    if (cycle?.phase === 'break' || cycle?.phase === 'recover') add('feint', lead, cycle.why + '，掩护脱离')
    else if (cycle?.phase === 'raid') add('probe', lead, cycle.why + '，隐蔽接近', true)
    else add('move', lead, lead.why)
  }
  // An observed fixed screen is an opportunity for a second route, never
  // permission to shoot. Put the flanking probe behind it and tie down
  // the adjacent approach with a separate element.
  if (main.bypass && !job('probe') && !job('move') && room > 0 && !m.limited && lead === main) {
    const other = sideTarget
    add('feint', other, '牵制邻线，观察固定警戒是否换防')
  }
  const unused = () =>
    [spare, second, flank, main].find(
      (p) => !busyCodes.includes(p.code) && !assignments.some((a) => a.code === p.code),
    ) || spare
  const scouting =
    priority || flank.weak || flank.clue > 0.8 || main.guards > 1.5 || m.failed[flank.code] > now
  if (
    (!job('feint') && !job('probe')) ||
    !engaged.some(
      (u) =>
        !u.directive.returning &&
        ['probe', 'feint'].includes(u.directive.kind) &&
        u.directive.code !== lead.code,
    )
  ) {
    const next = sideTarget === lead ? unused() : sideTarget
    if (!job('probe') && (scouting || job('feint')))
      add('probe', next, next.why + (concentrated ? ' · 另一方向电讯密集' : ''), true)
    else if (!job('feint')) add('feint', next, next.why + ' · 诱使对方分兵')
  }
  if (!m.limited && room > 0 && profile.third && money > 25 && frame.link > 0.4) {
    const hq = free.find((v) => v.role === 'hq' && v.deployed)
    if (
      hq &&
      s.scenario.difficulty === 'hard' &&
      concentrated &&
      b.batteries > 0.42 &&
      now >= (m.jamAt || 0)
    ) {
      orderTeam(s, i, hq, 'jam', busy, [], 15, '电台活动集中，干扰同步')
      m.jamAt = now + 46
    } else if (!job('feint') && (job('probe') || assignments.some((a) => a.kind === 'probe')))
      add('feint', unused(), unused().why + ' · 侧向牵制')
    else if (!job('probe')) add('probe', unused(), unused().why, true)
  }
  if (assignments.length) {
    m.next = now + profile.reaction
  } else if (changed) m.next = now + 1.5
}
