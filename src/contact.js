// Emergency self-defence is local. A radio mark, trace or stale target ID
// can never initiate contact. Distances refer to the formation centres.
import { begin, cancel, event } from './atoms.js'
import { leave } from './traces.js'

const reach = 2.15
const foot = (u) => u && u.n > 0 && !u.disabled && !u.wreck && !['apc', 'tow', 'supply', 'hq'].includes(u.role)
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const trigger = (id) => id === 'single' || id === 'short' || id === 'long'
const touches = (s, u, t) =>
  foot(u) && foot(t) && u.side !== t.side && dist(u, t) <= reach && s.nav.los(u, t) && s.nav.clear(u, t, 0.08)
export function closeEnemy(s, u) {
  if (!foot(u) || u.carry || u.towId || u.servicing) return null
  let t = null,
    nearest = 3.6
  // Fast local check between the slower shared sight updates.
  for (const v of s.units) {
    if (v.side === u.side || Math.abs(v.x - u.x) > nearest || Math.abs(v.z - u.z) > nearest || !foot(v))
      continue
    const r = dist(v, u)
    if (r <= nearest && s.nav.los(u, v)) {
      nearest = r
      t = v
    }
  }
  if (t) {
    if (!u.seen.includes(t.id)) u.seen.push(t.id)
    u.lastContact = s.t
    u.unsafeUntil = s.t + 1.6
  }
  return t
}
export function unsafeHandoff(s, u) {
  return (
    u.unsafeUntil > s.t ||
    u.action?.id === 'melee' ||
    u.suppression > 0.54 ||
    (s.t - u.lastHit < 1.2 && u.suppression > 0.12) ||
    u.seen.some((id) => {
      const v = s.units[id - 1]
      return v && v.side !== u.side && v.n > 0 && !v.disabled && !v.wreck && dist(u, v) < 4.5 && s.nav.los(u, v)
    })
  )
}
export function defend(s, u, t) {
  const near = touches(s, u, t)
  const a = u.action
  const same = u.clash?.id === t.id && u.clash.until >= s.t
  if (!same) {
    u.clash = { id: t.id, chain: 'close-' + u.id + '-' + s.tick }
    event(s, u, 'counter', '近距接敌', t.name + ' · 本组目视', '优先自卫，暂缓补给', u.clash.chain)
  }
  u.clash.until = s.t + 1.6
  u.targetId = t.id
  u.observer = null
  u.nextPlan = 0
  u.yaw = Math.atan2(t.x - u.x, t.z - u.z)
  u.state = '近距自卫'
  u.reason = '目视近敌 · ' + t.name
  if (a?.id === 'melee' || (trigger(a?.id) && a.targetId === t.id) || u.firing) return true
  if (a) {
    // When there is still separation, let a reload or clearance finish.
    if (!near && ['reload', 'jam', 'barrel'].includes(a.id)) return false
    if (a.id === 'smoke') s.command[u.side].smokeReady = s.t + 1
    cancel(s, u, '近敌逼近 · 自卫优先')
  }
  const ready =
    u.ammo > 0 && u.mag > 0 && !u.jammed && !(u.role === 'mg' && u.heat >= 1) && u.suppression < 0.86
  u.reloadAt = null
  u.reloadDeadline = 0
  const opt = { targetId: t.id, chain: u.clash.chain }
  if (ready && s.t >= u.nextFire && s.t >= u.cool) {
    if (begin(s, u, 'single', { ...opt, reason: '近距自卫 · ' + t.name })) return true
  }
  if (near) {
    if (s.t >= (u.swingReady || 0)) {
      const reason = !u.ammo
        ? '弹药耗尽'
        : u.jammed
          ? '武器卡壳'
          : !u.mag
            ? '空匣来不及换弹'
            : u.suppression >= 0.86
              ? '受压无法瞄准'
              : '射击间隔内贴身接触'
      if (begin(s, u, 'melee', { ...opt, reason })) {
        u.state = '枪托格斗'
        u.reason = reason + ' · ' + t.name
      }
    }
    return true
  }
  // An empty squad disengages instead of chasing a target outside arm's reach.
  return false
}
export function strike(s, u, a) {
  const t = s.units[a.targetId - 1]
  u.nextPlan = 0
  u.swingReady = s.t + 0.31 + 0.27 * u.fatigue
  const ok = touches(s, u, t)
  const odds = Math.min(
    0.95,
    Math.max(
      0.34,
      0.82 +
        (u.training - 0.85) * 0.36 +
        (u.morale - 0.6) * 0.15 -
        0.18 * u.suppression -
        0.22 * u.fatigue -
        0.1 * u.load -
        (t?.moving ? 0.09 : 0),
    ),
  )
  const hit = ok && s.rng() < odds
  const damage = hit ? Math.round((38 + s.rng() * 15) * (1 - 0.24 * u.fatigue)) : 0
  if (ok) {
    s.fx('melee', u, t, u.side)
    Object.assign(s.effects.at(-1), { hit })
    leave(s, u, 'noise')
    t.lastHit = s.t
    t.nextPlan = 0
    if (hit) {
      t.suppression = Math.min(1, t.suppression + 0.08)
      s.hit(t, damage, u, true)
    }
  }
  const why = hit ? a.reason : ok ? '对手闪避' : '目标脱离或存在障碍'
  const outcome = hit ? '命中 · 伤害 ' + damage : '挥击落空 · 重新判断'
  event(s, u, hit ? 'success' : 'fail', '枪托格斗', why, outcome, a.chain).atom = 'melee'
  u.state = '枪托格斗'
  u.reason = outcome
}
