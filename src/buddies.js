// Local fire and movement. Every input is a soldier's own observation,
// a friendly body in the line of fire, or a squadmate close enough to signal.
// References between soldiers are IDs only. No cached target object survives
// loss of visibility and no simulation random draws are consumed here.
export const buddyRules = {
  radius: 0.21,
  interval: 0.56,
  clearance: 0.29,
  hold: 1.15,
  signalDelay: 0.48,
  maxLag: 2.15,
  isolatedPace: 0.78,
  recall: 3.6,
  shift: 1.2,
}
const sq = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2
const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v))
const armor = (u) => u.role === 'apc' || u.role === 'supply' || u.role === 'tow'

function crosses(a, x, z, rr, p, r) {
  const dx = p.x - a.x,
    dz = p.z - a.z
  const t = (dx * x + dz * z) / rr
  return t > 0 && t < 1 && (x * t - dx) ** 2 + (z * t - dz) ** 2 < r * r
}

// The final shot check must also cover squadmates of other formations.
// Consider their bodies, not just the team marker. The vehicle and HQ
// envelopes include the cab and equipment.
export function blocked(s, u, m, t, a = m) {
  const x = t.x - a.x,
    z = t.z - a.z,
    rr = x * x + z * z || 1
  for (const p of u.members) if (p !== m && p.hp && crosses(a, x, z, rr, p, buddyRules.clearance)) return true
  for (const ally of s.units) {
    if (ally === u || ally.side !== u.side || ally.transit || !ally.n || ally.disabled || ally.wreck) continue
    // Same footprint as Sim.shot. A vehicle blocking our shot should
    // trigger a move to another angle before we spend the aiming cycle.
    if (crosses(a, x, z, rr, ally, armor(ally) ? 1.28 : 0.45)) return true
    if (!ally.members) continue
    if (
      Math.abs(ally.x - a.x - x * 0.5) > Math.abs(x) * 0.5 + 4 ||
      Math.abs(ally.z - a.z - z * 0.5) > Math.abs(z) * 0.5 + 4
    )
      continue
    for (const p of ally.members) if (p.hp && crosses(a, x, z, rr, p, buddyRules.clearance)) return true
  }
  return false
}

export function sideStep(s, u, m, t) {
  const d = Math.sqrt(sq(m, t)) || 1,
    x = (t.z - m.z) / d,
    z = (m.x - t.x) / d
  let best,
    score = -Infinity
  for (const offset of [0.78, -0.78, 1.32, -1.32]) {
    const q = { x: m.x + x * offset, z: m.z + z * offset }
    if (sq(q, u) > 8.8 || !s.nav.clear(m, q, buddyRules.radius) || !s.nav.los(q, t)) continue
    if (
      u.members.some(
        (p) => p !== m && p.hp && (sq(p, q) < 0.43 || (p.destination && sq(p.destination, q) < 0.35)),
      )
    )
      continue
    if (blocked(s, u, m, t, q)) continue
    const cover = s.nav.cover(q, t)
    if (m.cover - cover > 0.32 && m.suppression > 0.23) continue
    const value = cover + (offset * m.sector > 0 ? 0.12 : 0) - Math.abs(offset) * 0.12
    if (value > score) {
      score = value
      best = q
    }
  }
  return best
}

function capable(m) {
  return (
    m.hp &&
    m.suppression < 0.57 &&
    m.fatigue < 0.84 &&
    m.morale > 0.25 &&
    m.mode !== 'aid' &&
    m.mode !== 'work' &&
    m.mode !== 'melee'
  )
}

function link(s, a, b) {
  // Voice at very short range, otherwise a visible hand signal. A wall
  // or separating smoke can interrupt the exchange even with good radio.
  const range = sq(a, b)
  return range <= 3.5 ** 2 && ((range <= 2.4 ** 2 && s.nav.clear(a, b, 0.05)) || s.nav.los(a, b))
}

function assign(u, next) {
  u.fileTeam = next
  for (const m of u.members) {
    const partner = next?.guardId === m.id ? next.runnerId : next?.runnerId === m.id ? next.guardId : null
    if (m.partnerId !== partner || m.fileGuard !== (next?.guardId === m.id)) m.nextThink = 0
    m.partnerId = partner
    m.fileGuard = next?.guardId === m.id
  }
}

export function team(s, u, moving, entry, authorized) {
  const previous = u.fileTeam
  let injury = 0,
    contact = false
  for (const m of u.members) {
    if (!m.hp) continue
    if (m.targetId) contact = true
    injury = Math.max(injury, clamp((80 - m.hp) / 80))
  }
  // Keep the group from outrunning a badly wounded member. During a
  // forced break contact takes priority over forming a new pair.
  u.exposedAdvance = false
  u.filePace = 1 - injury * 0.19
  if (
    !moving ||
    !contact ||
    u.n < 2 ||
    u.manual ||
    u.carry ||
    u.service ||
    u.action?.hands === 2 ||
    u.task === 'retreat' ||
    u.action?.id === 'reverse' ||
    u.drill?.mode === 'evade' ||
    u.task === 'seek' ||
    s.orders[u.side].mission === 'withdraw'
  ) {
    if (previous) assign(u, null)
    return
  }
  let guard,
    runner,
    best = -Infinity
  // A hand signal is not instantaneous. A briefly masked lane should not
  // cause two soldiers to exchange roles on every simulation tick. Injury
  // and heavy suppression release the replacement immediately.
  const last = u.lastGuardId && u.members.find((m) => m.id === u.lastGuardId)
  const sending = last && last.ammo && capable(last) && s.t < u.nextSignal && s.t - last.lastHit >= 0.8
  const ready = !u.jammed && u.ammo && u.mag && !u.servicing && u.suppression < 0.74
  if (ready)
    for (const m of u.members) {
      if (
        (sending && last !== m) ||
        !m.targetId ||
        !m.ammo ||
        !capable(m) ||
        m.shiftUntil > s.t ||
        s.t - m.lastHit < 0.8 ||
        sq(m, u) > buddyRules.maxLag ** 2
      )
        continue
      const t = s.units[m.targetId - 1]
      if (
        !u.seen.includes(m.targetId) ||
        !t?.n ||
        t.transit ||
        sq(m, t) < 12 ||
        !authorized(s, u, t, m) ||
        blocked(s, u, m, t)
      )
        continue
      const retained = m.id === previous?.guardId
      // A valid pair keeps its position until a replacement arrives or the
      // holding soldier gets too far behind. Prefer a fresh runner taking over.
      const steady =
        m.training +
        m.morale +
        1.5 * m.cover -
        1.6 * m.suppression -
        m.fatigue -
        sq(m, u) * 0.26 +
        m.hp * 0.004 +
        (retained ? (previous.until > s.t ? 7 : -1.2) : previous?.runnerId === m.id ? 0.48 : 0)
      for (const p of u.members) {
        if (
          p === m ||
          !capable(p) ||
          p.firing ||
          p.shiftUntil > s.t ||
          s.t - p.lastHit < 0.8 ||
          (p.targetId && p.memory && sq(p, p.memory) < 12) ||
          !link(s, m, p)
        )
          continue
        const value =
          steady +
          p.speed -
          p.fatigue +
          p.hp * 0.003 +
          (retained && previous.runnerId === p.id && previous.until > s.t ? 1.4 : 0)
        if (value > best) {
          guard = m
          runner = p
          best = value
        }
      }
    }
  if (!guard) {
    // No imaginary covering bonus. Keep moving deliberately if the
    // commander orders the formation on, at a reduced pace.
    u.exposedAdvance = true
    u.filePace = Math.max(0.68, u.filePace * buddyRules.isolatedPace)
    if (previous) {
      const m = u.members.find((m) => m.id === previous.guardId)
      if (!(u.pairWarn > s.t) && (!sending || !ready)) {
        const reason = !m.hp
          ? '掩护手受伤'
          : !ready || !m.ammo
            ? '武器未就绪'
            : !capable(m)
              ? '受压或体力不足'
              : '射线受阻、距离拉开或同伴失联'
        entry(s, u, m, 'degrade', '组内掩护中断', reason, '无人接替 · 降速跟进', previous.chain)
        u.pairWarn = s.t + 8
      }
      assign(u, null)
    }
    return
  }
  if (previous?.guardId === guard.id && previous.runnerId === runner.id) return
  if (guard.id !== u.lastGuardId || !sending) {
    u.lastGuardId = guard.id
    u.nextSignal =
      s.t + buddyRules.signalDelay * (1 + guard.fatigue + guard.suppression - 0.2 * guard.training)
  }
  const chain = previous?.chain || 'pair-' + u.id + '-' + s.tick
  assign(u, {
    guardId: guard.id,
    runnerId: runner.id,
    until: s.t + buddyRules.hold * (1 + 0.36 * (guard.bias - 0.5) - 0.23 * guard.fatigue),
    chain,
  })
  if (!(u.pairLog > s.t)) {
    entry(
      s,
      u,
      guard,
      'team',
      previous ? '接替掩护' : '组内掩护',
      '射界通畅 · 同伴在信号范围内',
      runner.name + ' 先行',
      chain,
    )
    u.pairLog = s.t + 8
  }
}

// Nearby allies are physical obstacles. Neither enemy positions nor the
// friendly radio net are used for this short-range separation reflex.
export function neighbours(s, u) {
  const bodies = []
  for (const a of s.units) {
    if (a.side !== u.side || !a.n || a.transit || a.disabled || a.wreck || sq(a, u) > 64) continue
    if (a.members) {
      for (const m of a.members) if (m.hp) bodies.push(m)
    } else bodies.push(a)
  }
  return bodies
}

function penalty(nearby, m, q, lag) {
  let cost = 0
  for (const p of nearby) {
    if (p === m) continue
    const r = p.members || p.role ? (armor(p) ? 1.58 : 0.82) : buddyRules.interval
    const d = sq(q, p)
    if (d >= r * r || d >= sq(m, p)) continue
    cost += (1 - d / (r * r)) * (lag ? 0.75 : 1)
  }
  return cost
}

export function stepAside(s, m, next, nearby, lag) {
  const cost = penalty(nearby, m, next, lag)
  if (!cost) return next
  let high = cost,
    best = next
  const x = next.x - m.x,
    z = next.z - m.z
  const preferred = m.passSide || Math.sign(m.sector)
  // Trial steps cover at most this tick's budget. The soldier cannot cut
  // through a wall or take two forward strides by choosing a new heading.
  for (const [cos, sin] of turns) {
    const q = { x: m.x + x * cos - z * sin * preferred, z: m.z + z * cos + x * sin * preferred }
    const value = penalty(nearby, m, q, lag) + 0.32 * (1 - cos)
    if (value < high && s.nav.clear(m, q, buddyRules.radius)) {
      high = value
      best = q
      m.passSide = Math.sign(sin) * preferred
    }
  }
  if (high > 0.35 && !lag) return null
  return best
}
const turns = [
  [0.8, 0.6],
  [0.8, -0.6],
  [0.28, 0.96],
  [0.28, -0.96],
]
