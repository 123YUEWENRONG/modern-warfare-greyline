import { halfX as edgeX, halfZ as edgeZ } from './frontier.js'
// Shared L2 approach planner. Only terrain and the recipient's delivered marks
// are available; the tunnel is a timed, single-track link, never a spawn.
import { cancel } from './atoms.js'
import { leave } from './traces.js'
import { exitGuarded } from './irregular.js'
import { armyLog } from './armies.js'
import { thresholds } from './initiative.js'
const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const pt = ({ x, z }) => ({ x, z })
const foot = (u) => !['apc', 'supply', 'tow', 'hq'].includes(u.role)
const bound = (a, r) => Math.max(-r, Math.min(r, a))
const available = (s, i) => s.intel[i].filter((v) => !v.disabled && v.confidence > 0.48 && s.t - v.time < 6)
export function infiltration(s, u, end, prefer = 'cover') {
  const reported = available(s, u.side),
    n = s.nav
  const danger = (p) =>
    reported.reduce((a, v) => a + Math.max(0, 1 - d(v, p) / 21) * v.confidence * (n.los(p, v) ? 12 : 2), 0)
  const len = d(u, end)
  const ux = (end.x - u.x) / (len || 1),
    uz = (end.z - u.z) / (len || 1)
  let best
  for (const offset of [-14, -8, -4, 4, 8, 14, 0]) {
    const a = Math.min(len * 0.55, 19)
    const p = n.free(
      { x: bound(u.x + ux * a - uz * offset, edgeX - 4), z: bound(u.z + uz * a + ux * offset, edgeZ - 6) },
      foot(u) ? 0.55 : 1.55,
      u.side,
    )
    const cost =
      (d(u, p) + d(p, end) - len) * 0.49 +
      danger(p) +
      n.cost(p.x, p.z, u.side) * 8 -
      6 * n.cover(p, reported[0] || end)
    if (!best || cost < best.cost) best = { cost, route: [pt(p), pt(end)], label: '沿掩体绕行' }
  }
  if (foot(u) && prefer !== 'surface')
    for (const tunnel of s.map.tunnels || []) {
      if (tunnel.closed || tunnel.side !== u.side) continue
      for (const [a, b] of [
        [tunnel.a, tunnel.b],
        [tunnel.b, tunnel.a],
      ]) {
        if (prefer === 'via-' + tunnel.id) {
          if (d(b, end) <= d(a, end))
            return {
              cost: 0,
              route: [pt(a), pt(b), pt(end)],
              passage: tunnel.id,
              label: tunnel.id + ' 号地道 · ' + (a === tunnel.a ? '正向' : '反向') + ' · 先到洞口',
            }
          continue
        }
        if (d(b, end) + 2 >= d(a, end) || d(u, a) > d(u, b) + 3) continue
        const travel = d(u, a) + d(b, end) + d(a, b)
        if (travel > len + 23 && prefer !== 'tunnel') continue
        const cost = (travel - len) * 0.49 + danger(a) + danger(b) * 1.45 - 9 - (prefer === 'tunnel' ? 28 : 0)
        if (cost < best.cost)
          best = { cost, route: [pt(a), pt(b), pt(end)], passage: tunnel.id, label: tunnel.id + ' 号地道' }
      }
    }
  return best
}
export function configure(s, u, t, note) {
  t.passage = null
  t.prepUntil = null
  t.prepared = false
  if (['move', 'probe'].includes(t.kind) && t.approach && t.route.length === 1) {
    const choice = infiltration(s, u, t.point, t.approach)
    t.route = choice.route
    t.passage = choice.passage
    note(
      s,
      u.side,
      '机动',
      u.name + ' · ' + choice.label,
      '按本方报告、掩体与路线代价重算',
      t.passage ? '进洞后失去联络，出口可能受阻' : '按可见威胁调整路线',
      u,
      t.chain,
    )
  }
  if (t.kind === 'move' && t.prepare && !t.assist) t.prepUntil = t.start + thresholds.prepare
}
export function fireWindow(s, u, t, note) {
  if (!t.prepUntil || t.prepared) return
  const i = u.side,
    b = s.resources[i],
    o = s.orders[i]
  const inbound = s.impacts.find((a) => a.t >= s.t && a.origin?.side === i && d(a.aim || a.p, t.point) < 13)
  const possible = o.fire !== 'off' && (b.shells > 0 || (o.fpv && b.drones > 0)) && u.link >= 0.35
  const fresh = available(s, i)
    .concat(s.staff[i].knowledge.posts.filter((e) => s.t - e.time < 4))
    .some((e) => d(e, t.point) < 13)
  if (!t.prepStarted) {
    t.prepStarted = true
    note(
      s,
      i,
      '协同',
      u.name + ' · 主攻火力准备',
      '等待已确认目标与友军安全复核',
      '最多等 ' + thresholds.prepare + ' 秒，仍须消耗授权、带宽与库存',
      u,
      t.chain,
    )
  }
  if (inbound && inbound.t <= t.prepUntil + 4) t.landAt = inbound.t + 0.25
  if (t.landAt ? s.t < t.landAt : s.t < t.prepUntil && possible && fresh) return
  t.prepared = true
  u.nextPlan = 0
  note(
    s,
    i,
    t.landAt ? '协同' : '降级',
    u.name + ' · 结束准备',
    t.landAt
      ? '己方火力已到达，效果待复核'
      : !possible
        ? '失联、缺弹或授权关闭'
        : !fresh
          ? '无有效目标'
          : '等待超时或射界受限',
    t.landAt ? '按计划前进' : '恢复自主机动，保留近距自卫',
    u,
    t.chain,
  )
}
export function screen(s, u, t, note) {
  if (!t.screen || t.smoked || (t.passage && t.idx < 2) || u.transit || u.suppression > 0.62 || u.link < 0.35)
    return
  if (t.thrown) {
    if (u.action?.id === 'smoke') return
    t.smoked = true
    const ok = s.smokes.some((v) => v.chain === t.chain)
    note(
      s,
      u.side,
      ok ? '协同' : '降级',
      u.name + ' · 渗透封烟',
      ok ? '烟幕已经展开' : '投烟受阻',
      ok ? '烟幕会遮挡双方视线' : '沿原路线寻找掩护',
      u,
      t.chain,
    )
    return
  }
  const p = t.route[t.idx] || t.point
  const gap = d(u, p)
  if (gap > 15 || gap < 3 || !available(s, u.side).some((e) => d(e, p) < 16)) return
  if (!s.resources[u.side].smoke) {
    t.smoked = true
    note(s, u.side, '降级', u.name + ' · 渗透封烟', '库存耗尽', '改用地形掩护', u, t.chain)
    return
  }
  const f = Math.min(1, 8 / gap)
  if (s.smoke(u, { x: u.x + (p.x - u.x) * f, z: u.z + (p.z - u.z) * f })) {
    t.thrown = s.t
    u.action.chain = t.chain
  }
}
// The physical transit survives a cancelled order. A team already below
// ground has to finish walking before it can take a new order.
export function enter(s, u, t, note) {
  if (
    !t.passage ||
    t.idx > 0 ||
    u.transit ||
    d(u, t.route[0]) > 1.6 ||
    u.link < 0.25 ||
    u.suppression > 0.53 ||
    u.carry ||
    u.service ||
    u.firing ||
    (u.seen.length && u.seen.some((id) => d(u, s.units[id - 1]) < 4))
  )
    return
  if (
    u.action &&
    (u.action.passive ||
      !['walk', 'highCrawl', 'lowCrawl', 'bound', 'slice', 'trench', 'guard', 'hide', 'reverse'].includes(
        u.action.id,
      ))
  )
    return
  if (u.action) cancel(s, u, '进入地道')
  const tunnel = s.map.tunnels.find((v) => v.side === u.side && v.id === t.passage)
  if (!tunnel || tunnel.closed || tunnel.busy || tunnel.mailUntil > s.t) {
    t.route = t.route.slice(2)
    t.passage = null
    u.nextPlan = 0
    note(
      s,
      u.side,
      '降级',
      u.name + ' · 洞口受阻',
      tunnel?.mailUntil > s.t ? '联络员正在传递口信' : tunnel?.busy ? '通道正被使用' : '地道已损毁',
      '转地面绕行',
      u,
      t.chain,
    )
    return
  }
  const end = pt(t.route[1])
  const seconds = 2 + d(u, end) / (1.7 * (1 - 0.28 * u.load - 0.18 * u.fatigue))
  tunnel.busy = true
  if (s.armies)
    armyLog(s, u.side, 'transit', u.name + '进入地道 · 单线占用，失联 ' + Math.ceil(seconds) + ' 秒')
  u.transit = { from: pt(u), end, start: s.t, seconds, id: t.passage, chain: t.chain }
  Object.assign(u, {
    link: 0.08,
    targetId: null,
    seen: [],
    firing: false,
    moving: true,
    peeking: false,
    endpoint: null,
    path: [],
    state: '地道穿行',
    reason: '通信中断 · 出口位置已知',
  })
  for (const m of u.members || []) if (m.hp > 0) Object.assign(m, { transit: true, seen: [], targetId: null })
  s.nav.route.delete(u)
  leave(s, u, 'noise')
  note(
    s,
    u.side,
    '机动',
    u.name + ' · 进入 ' + t.passage + ' 号地道',
    '徒步单向通行，洞口留下声响',
    '约 ' + Math.ceil(seconds) + ' 秒，途中无法射击或收发命令',
    u,
    t.chain,
  )
}
export function traverse(s, u, dt, note) {
  const q = u.transit
  if (!q) return false
  const tunnel = s.map.tunnels.find((v) => v.side === u.side && v.id === q.id)
  const obstructed = !q.back && s.t - q.start >= q.seconds && exitGuarded(s, u, q.end)
  if ((!tunnel || tunnel.closed || obstructed) && !q.back) {
    if (obstructed) armyLog(s, u.side, 'blocked', u.name + '抵达出口后发现封锁，原路返回')
    q.back = true
    q.end = q.from
    q.from = pt(u)
    q.seconds = Math.max(1, s.t - q.start)
    q.start = s.t
    note(
      s,
      u.side,
      '降级',
      u.name + (obstructed ? ' · 出口遭封锁' : ' · 洞口损毁'),
      '停止穿行',
      '原路退回',
      u,
      q.chain,
    )
  }
  const k = Math.min(1, (s.t - q.start) / q.seconds)
  u.x = q.from.x + (q.end.x - q.from.x) * k
  u.z = q.from.z + (q.end.z - q.from.z) * k
  u.fatigue = Math.min(1, u.fatigue + dt * 0.006)
  u.link = 0.08
  for (const m of u.members || [])
    if (m.hp > 0) Object.assign(m, { ...pt(u), targetId: null, firing: false, seen: [] })
  if (k < 1) return true
  if (tunnel) tunnel.busy = false
  Object.assign(u, s.nav.free(q.end, 0.55, u.side))
  if (u.directive?.chain === q.chain) u.directive.idx = 2
  Object.assign(u, {
    transit: null,
    nextPlan: 0,
    aimAt: 0,
    endpoint: null,
    state: '地道出口',
    reason: '恢复观察，等待链路',
  })
  for (const m of u.members || []) if (m.hp > 0) Object.assign(m, { ...pt(u), transit: false })
  leave(s, u, 'noise')
  note(
    s,
    u.side,
    '机动',
    u.name + ' · 走出地道',
    q.back ? '原路返回入口' : '到达 ' + q.id + ' 号出口',
    '恢复本地观察，重新建立通信',
    u,
    q.chain,
  )
  return true
}
