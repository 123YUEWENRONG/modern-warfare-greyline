import { netDefense } from './works.js'
// Reactions use only published marks, local sight and the game clock.
// Smoke inventory is checked again at release. Wind can open a gap later.
import { begin, cancel, event } from './atoms.js'
import { leave } from './traces.js'
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const live = (u) => !!(u && u.n && !u.disabled && !u.wreck)
const copy = (p) => ({ x: p.x, z: p.z })
export function startSmoke(s, u, p) {
  const c = s.command[u.side]
  if (
    !live(u) ||
    !s.resources[u.side].smoke ||
    s.t < c.smokeReady ||
    !s.band[u.side] ||
    s.smokes.some((q) => dist(q, p) < 5) ||
    u.carry ||
    u.towId ||
    u.servicing ||
    u.firing
  )
    return false
  if (u.action) {
    if (
      u.action.passive ||
      !['walk', 'hide', 'guard', 'reverse', 'trench', 'slice', 'highCrawl', 'lowCrawl', 'bound'].includes(
        u.action.id,
      )
    )
      return false
    cancel(s, u, '转入封烟')
  }
  if (
    !begin(s, u, 'smoke', {
      point: copy(p),
      reason: '掩护转移',
      chain: u.warnChain && u.droneWarningUntil > s.t ? u.warnChain : u.drill?.chain,
    })
  )
    return false
  s.bandwidth(u.side)
  c.smokeReady = s.t + 8
  return true
}
export function finishSmoke(s, u, a) {
  const r = s.resources[u.side]
  if (!r.smoke || !a.point) return event(s, u, 'fail', '封烟未完成', '库存或位置无效', '改为就地隐蔽', a.chain)
  r.smoke--
  const q = {
    ...copy(a.point),
    r: 4.2,
    end: s.t + 12,
    start: s.t,
    side: u.side,
    from: u.id,
    anchor: copy(a.point),
    chain: a.chain,
  }
  s.smokes.push(q)
  s.fx('smoke', q, q, u.side)
  leave(s, u, 'smoke', q)
  event(s, u, 'success', '烟幕展开', '消耗 1 枚烟幕', '阻断双方视线', a.chain)
}
export function drift(s, dt) {
  for (const q of s.smokes) {
    if (!q.anchor) continue
    q.x += s.weather.windX * dt
    q.z += s.weather.windZ * dt
    if (!q.drifted && dist(q.anchor, q) > 1.65) {
      q.drifted = true
      const from = s.units[q.from - 1]
      let n = 0
      for (const v of s.units) {
        if (v.side !== q.side || !live(v) || dist(v, q) > 16 || !v.endpoint || !s.nav.los(v, q.anchor, true))
          continue
        // Recompute using the real moving obscuration map; explicit goals survive.
        s.nav.route.delete(v)
        v.nextPlan = 0
        v.replan = '风偏 · 重新评估遮蔽'
        n++
      }
      if (n)
        event(
          s,
          from,
          'degrade',
          '烟幕风偏',
          '遮蔽区偏移 ' + dist(q, q.anchor).toFixed(1) + ' m',
          n + ' 队重算通路',
          q.chain,
        )
    }
  }
}
export function guidance(s, u, mark) {
  const a = u.correction,
    observer = a && s.units[a.observerId - 1]
  return !!(
    a &&
    a.targetId === mark.id &&
    a.until > s.t &&
    live(observer) &&
    observer.side === u.side &&
    observer.link >= 0.38 &&
    u.link >= 0.48 &&
    observer.suppression < 0.65 &&
    s.t - mark.time < 2 &&
    dist(a.point, mark) < 6
  )
}
export function onLaunch(s, u, q, impact, corrected) {
  const chain = (corrected && u.correction?.chain) || q.chain || 'salvo-' + q.id
  impact.chain = chain
  u.lastShot = s.t
  u.lastShotTarget = q.target
  if (corrected) u.lastCorrectionChain = chain
  u.shiftWatch = { ...copy(u), due: s.t + 6.5, until: s.t + 14, chain }
  u.nextPlan = 0
  event(
    s,
    u,
    'team',
    q.programName ? q.programName + '出动' : q.type === 'fpv' ? 'FPV 出动' : '迫击炮发射',
    corrected ? '观察员完成修正' : '按最后有效标记',
    '射后复核转移',
    chain,
  )
  leave(s, u, 'radio')
}
// A local warning is tied to an observable inbound effect. Neither the firing
// unit nor its coordinates are disclosed to defenders by this check.
export function react(s) {
  for (const u of s.units) {
    const w = u.shiftWatch
    if (!live(u) || !w || s.t < w.due) continue
    if (dist(w, u) > 2.1) {
      event(s, u, 'success', '完成射后转移', '离开发射位置', '结束暴露窗口', w.chain)
      u.shiftWatch = null
    } else if (!w.failed) {
      w.failed = true
      u.nextPlan = 0
      event(
        s,
        u,
        'fail',
        '射后转移受阻',
        u.suppression > 0.5 ? '火力压制' : u.fatigue > 0.8 ? '体力不足' : '未能离开发射位',
        '暴露仍在持续 · 尝试隐蔽',
        w.chain,
      )
    } else if (s.t > w.until) u.shiftWatch = null
  }
  for (const a of s.impacts) {
    if (a.type !== 'fpv' || a.warned || a.t - s.t > 2.25) continue
    a.warned = true
    for (const u of s.units) {
      if (!live(u) || u.side === a.origin.side || dist(u, a.p) > 6 || u.suppression > 0.78) continue
      if (dist(u, a.p) > 3 && !s.nav.los(u, a.p)) continue
      const chain = 'def-' + a.chain
      u.droneWarningUntil = a.t + 0.2
      u.warnChain = chain
      u.nextPlan = 0
      event(s, u, 'counter', '察觉低空威胁', '本地预警', '寻求分散、烟幕或电子防护', chain)
      if (
        !u.carry &&
        !u.towId &&
        !u.servicing &&
        u.link > 0.32 &&
        u.role !== 'hq' &&
        s.t >= s.command[u.side].smokeReady
      )
        s.smoke(u, u)
    }
  }
}
export function resolveImpact(s, a) {
  if (a.type === 'fpv') {
    if (netDefense(s, a)) return
    const side = 1 - a.origin.side
    const screen = s.smokes.some((q) => dist(q, a.p) < q.r)
    const relay = s.units.find((u) => live(u) && u.side === side && u.role === 'hq' && u.deployed && u.hp > 40)
    const guarded = s.units.find(
      (u) =>
        live(u) && u.side === side && u.warnChain === 'def-' + a.chain && u.link > 0.44 && dist(u, a.p) < 10,
    )
    // In faction games, only an active jammer can spend defensive bandwidth.
    // The older command flag indicates received interference in 3.1 saves.
    const emitting = s.armies ? s.staff[side].ew : s.command[side].ew
    const jam = relay && guarded && emitting && s.band[side] > 0 && s.bandwidth(side)
    const risk = (screen ? 0.52 : 0) + (jam ? 0.52 : 0) + (a.origin.link < 0.25 ? 0.24 : 0)
    if (risk && s.rng() < risk) {
      leave(s, a.origin, 'fpv', a.p)
      s.fx('hit', a.p, a.p, a.origin.side)
      event(s, a.origin, 'fail', 'FPV 未能命中', '引导丢失', '消耗机体 · 未确认战果', a.chain)
      if (guarded)
        event(
          s,
          guarded,
          'counter',
          '低空威胁解除',
          jam ? '干扰争用 1 个带宽' : '烟幕遮蔽',
          '来袭失效',
          guarded.warnChain,
        )
      return
    }
    leave(s, a.origin, 'fpv', a.p)
    if (guarded)
      event(
        s,
        guarded,
        'counter',
        '规避判定',
        screen || jam ? '干扰未能阻断' : '无有效遮断',
        dist(guarded, a.p) > 3.2 ? '已离开影响区' : '仍在影响区',
        guarded.warnChain,
      )
  }
  s.blast(a.p, a.origin, a.type)
}
