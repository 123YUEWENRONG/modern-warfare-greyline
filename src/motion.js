// Visual state only. Leave all path planning, detection, casualties and combat RNG to Sim.
const { sin, cos, hypot, atan2, min, max, abs, PI } = Math
const clamp = (x, a = 0, b = 1) => max(a, min(b, x))
const mix = (a, b, k) => a + (b - a) * k
const ease = (rate, dt) => 1 - Math.exp(-dt * rate)
const angle = (from, to) => atan2(sin(to - from), cos(to - from))
const dist = (p, q) => hypot(p.x - q.x, p.z - q.z)
const seed = (n) => (Math.imul(n ^ (n >>> 16), 2246822519) >>> 0) / 4294967296
const point = (p, yaw, side, forward) => ({
  x: p.x + cos(yaw) * side + sin(yaw) * forward,
  z: p.z - sin(yaw) * side + cos(yaw) * forward,
})

function member(id, i, side) {
  const key = Math.imul(id * 37 + i * 19 + 1, 1103515245)
  const roll = (k) => seed(key ^ Math.imul(k, 2654435761))
  const rank = Math.floor(i / 2)
  return {
    lane: side * (i % 2 ? -1 : 1) * (0.54 + roll(1) * 0.56 + rank * 0.33),
    lag: rank * 1.39 + roll(2) * 0.55 + (i % 2) * 0.34 - 0.39,
    delay: 0.03 + roll(3) * 0.33,
    pace: 0.86 + roll(4) * 0.3,
    effort: roll(5),
    clock: roll(6) * 37,
    sector: (i === 0 ? 0 : side * (i % 2 ? -1 : 1)) * (0.22 + roll(7) * 0.6),
    ready: roll(8),
    // A habit belongs to the person, not his current rank in the file.
    holdHeight: roll(12),
    fold: roll(13),
    stepCarry: roll(14) * 0.065,
    soreSide: roll(15) > 0.5 ? 1 : -1,
    caution: roll(16),
    limp: 0,
    stagger: 0,
    strafe: 0,
    reverse: 0,
    pivot: 0,
    signal: 0,
    freeArm: 0,
    signalUntil: -1,
    signalAfter: -1,
    strain: 0,
    breath: 2 * PI * roll(17),
    phase: roll(9),
    peek: 0,
    peekSide: 1,
    lift: 0,
    duck: 0,
    readyAt: roll(11) * 7,
    walk: 0,
    speed: 0,
    aim: 0,
    recoil: 0,
    gaze: 0,
    twist: 0,
    lean: 0,
    stance: 0,
    prone: 0,
    feet: [{ sign: -1 }, { sign: 1 }],
    next: roll(10) > 0.5 ? 0 : 1,
  }
}

// Follow a short trail by distance. Looking at a new target must never rotate the formation.
function record(s, u) {
  const last = s.trail[0],
    d = dist(last, u)
  if (d < 0.055) return
  const yaw = atan2(u.x - last.x, u.z - last.z)
  s.heading += angle(s.heading, yaw) * min(1, d * 1.95)
  s.trail.unshift({ x: u.x, z: u.z, yaw: s.heading, along: last.along + d })
  while (s.trail.length > 2 && s.trail[0].along - s.trail.at(-2).along > 6.5) s.trail.pop()
}
function follow(s, u, lag, lane) {
  let p = s.trail[0]
  if (lag <= 0) return point(u, s.heading, lane, -lag)
  const along = p.along - lag
  for (let i = 1; i < s.trail.length; i++) {
    const q = s.trail[i]
    if (q.along <= along) {
      const k = (p.along - along) / (p.along - q.along)
      return point({ x: mix(p.x, q.x, k), z: mix(p.z, q.z, k) }, p.yaw + angle(p.yaw, q.yaw) * k, lane, 0)
    }
    p = q
  }
  return point(p, p.yaw, lane, along - p.along)
}
function clear(sim, from, to) {
  if (sim.nav?.clear) return sim.nav.clear(from, to, 0.215)
  return !sim.map?.obstacles?.some(
    (o) => o.hp !== 0 && abs(to.x - o.x) < o.w / 2 + 0.215 && abs(to.z - o.z) < o.d / 2 + 0.215,
  )
}
function slot(sim, u, s, a, i, job) {
  const width = (u.cover > 0.28 ? 0.71 : 1) * (u.style === 'assault' ? 0.88 : 1)
  // A trench fits one file. During a drone alert the same slots spread out,
  // but placement still checks cover and terrain below.
  const spacing = u.action?.id === 'trench' ? 0.31 : u.action?.id === 'evade' ? 1.72 : 1
  const lane = (u.n === 1 ? 0 : a.lane * width * spacing) + a.drift
  const lag = u.n === 1 ? 0 : spacing < 1 ? i * 0.92 : a.lag
  const q = job || (!i && u.carry) ? { x: u.x, z: u.z } : follow(s, u, lag, lane)
  // Keep each pair separated, including the inside file turning a corner.
  for (let j = 0; j < i; j++) {
    const b = s.members[j]
    const d = dist(b, q)
    if (d > 0 && d < 0.83) {
      q.x += (q.x - b.x) * (0.83 / d - 1)
      q.z += (q.z - b.z) * (0.83 / d - 1)
    }
  }
  const base = follow(s, u, max(0, lag), 0)
  if (!clear(sim, base, base)) Object.assign(base, { x: u.x, z: u.z })
  for (let j = 0; j < 6 && !clear(sim, base, q); j++) {
    q.x = mix(q.x, base.x, 0.42)
    q.z = mix(q.z, base.z, 0.42)
  }
  if (!clear(sim, base, q)) return base
  if (a.x === undefined || clear(sim, a, q)) return q
  if (clear(sim, a, base)) return base
  for (const p of s.trail) if (clear(sim, a, p)) return p
  return clear(sim, a, a) ? a : q
}

// The simulation supplies individual positions at fixed ticks. Render the
// previous measured interval, with the next sample available to shape its
// tangents. A monotone cubic avoids overshooting a corner or stop, and a
// constant-speed interval remains exactly linear, not a start/stop pulse.
function sampleIndividual(a, goal, stamp, dt, reset) {
  const p = { x: goal.x, z: goal.z, t: stamp }
  if (reset || !a.samples) {
    a.samples = [p]
    a.sampleAge = 0
    return p
  }
  const samples = a.samples
  if (stamp !== samples.at(-1).t) {
    if (stamp < samples.at(-1).t || stamp - samples.at(-1).t > 0.35) {
      a.samples = [p]
      a.sampleAge = 0
      return p
    }
    samples.push(p)
    if (samples.length > 4) samples.shift()
    a.sampleAge = 0
  }
  a.sampleAge += dt
  if (samples.length < 3) return samples[0]
  const [before, left, right, after] = samples.length === 4 ? samples : [null, ...samples]
  const span = right.t - left.t
  const r = clamp(a.sampleAge / span)
  const r2 = r * r, r3 = r2 * r
  // Harmonic mean of neighbouring secants, with each component monotone.
  // Opposite-signed secants request a zero slope at the turning point.
  const tangent = (x, y) => x * y > 0 ? 2 * x * y / (x + y) : 0
  const evaluate = (key) => {
    const d = (right[key] - left[key]) / span
    const prior = before ? (left[key] - before[key]) / (left.t - before.t) : d
    const next = (after[key] - right[key]) / (after.t - right.t)
    const l = tangent(prior, d) * span
    const h = tangent(d, next) * span
    return (2 * r3 - 3 * r2 + 1) * left[key] + (r3 - 2 * r2 + r) * l + (-2 * r3 + 3 * r2) * right[key] + (r3 - r2) * h
  }
  return { x: evaluate('x'), z: evaluate('z') }
}

// Lock a boot to its world contact until the other leg has taken the weight.
// A step predicts the next support point from actual displacement, even while strafing.
function footfall(a, dt, vx, vz) {
  const v = hypot(vx, vz)
  const lateral = abs(a.strafe)
  const cadence =
    clamp((0.62 + 0.11 * a.run - 0.09 * a.stance - 0.16 * lateral - 0.09 * a.reverse) / (v + 0.26), 0.14, 0.38) /
    (a.carry ? 1.13 : 1) / a.pace
  const forward = mix(0.115 + a.stance * 0.183, 0.066 * lateral + 0.044 * a.reverse, a.walk)
  const radius = 0.14 + a.stance * 0.047 + 0.105 * lateral + 0.026 * a.reverse
  let candidate = null,
    error = 0
  for (const f of a.feet) {
    const dest = point(a, a.yaw, radius * f.sign, forward * f.sign)
    if (f.x === undefined) Object.assign(f, dest, { lift: 0, pitch: 0, yaw: a.yaw })
    f.goal = dest
    // Reset a heel on a sharp change of bearing even when the toes have
    // barely moved. The torso can look farther than a planted knee turns.
    const d = max(dist(dest, f), 0.24 * abs(angle(f.yaw, a.yaw)))
    if (d > error) {
      candidate = f
      error = d
    }
  }
  if (!a.swing && error > mix(0.124, 0.042, a.walk)) {
    const foot = a.feet[a.next]
    const outer = a.feet[a.strafe > 0 ? 1 : 0]
    const toe = (outer.x - a.x) * cos(a.yaw) - (outer.z - a.z) * sin(a.yaw)
    const f = lateral > 0.3 && toe * outer.sign < radius * 0.44
      ? outer
      : dist(foot, foot.goal) + 0.095 >= error ? foot : candidate
    // Spend less time standing on the injured side, then prolong the
    // sound leg's support phase. Back and side steps remain short.
    const duration = min(
      cadence * (1 + 0.27 * f.sign * a.soreSide * a.limp),
      max(0.113, 0.29 / max(0.01, v * lateral)),
      0.26 / max(0.01, abs(a.pivot)),
    )
    a.next = f.sign > 0 ? 0 : 1
    a.swing = { f, x: f.x, z: f.z, yaw: f.yaw, t: a.stepCarry / duration, duration }
    a.stepCarry = 0
  }
  if (a.swing) {
    const b = a.swing,
      f = b.f
    // Preserve the fractional step across frames. Rounding every landing
    // up to a whole frame made the file fall into lockstep at low FPS.
    const spent = b.t * b.duration + dt
    b.t = clamp(spent / b.duration)
    const r = b.t,
      k = r * r * r * (10 + r * (-15 + 6 * r))
    // Swing around the supporting leg. Finish the step into a planted
    // foot instead of chasing the target during the last part of contact.
    const ahead = min((1.52 - r) * b.duration, (0.45 - 0.18 * lateral) / max(0.01, v))
    const swingEnvelope = 16 * r * r * (1 - r) * (1 - r)
    const arc = swingEnvelope * (0.047 + 0.03 * a.stance) * f.sign * a.walk
    if (!b.lock || r < 0.68 || a.brake > 0.42) {
      const lead = ahead * (1 - 0.68 * a.brake)
      const target = { x: f.goal.x + vx * lead, z: f.goal.z + vz * lead }
      if (!b.lock) b.lock = target
      else {
        const blend = ease(a.brake > 0.42 ? 14 : 20, dt)
        b.lock.x = mix(b.lock.x, target.x, blend)
        b.lock.z = mix(b.lock.z, target.z, blend)
      }
    }
    f.x = mix(b.x, b.lock.x, k) + cos(a.yaw) * arc
    f.z = mix(b.z, b.lock.z, k) - sin(a.yaw) * arc
    f.lift =
      swingEnvelope * (0.075 + 0.048 * a.walk + 0.089 * a.run - 0.03 * a.stance) * (1 + 0.19 * cos(PI * r)) *
      (1 - 0.31 * lateral - 0.16 * a.reverse) * (1 - (f.sign === a.soreSide ? 0.24 * a.limp : 0))
    f.pitch = sin(2 * PI * r) * sin(PI * r) * (0.32 + 0.29 * a.run) * a.walk * (1 - 0.68 * lateral - 1.65 * a.reverse)
    f.yaw = b.yaw + angle(b.yaw, a.yaw) * k
    a.phase = (r + (f.sign > 0 ? 1 : 0)) * 0.5
    if (r >= 1) {
      a.stepCarry = clamp(spent - b.duration, 0, min(0.08, b.duration * 0.6))
      a.swing = null
    }
  }
}

function steps(a, dt, vx, vz, x, z, yaw) {
  // Subsample just the boot solver when the renderer skips several
  // contacts, preserving the planted foot through a low-frame-rate pivot.
  const endX = a.x, endZ = a.z, endYaw = a.yaw
  const slices = clamp(Math.ceil(dt * 20), 1, 6)
  for (let i = 1; i <= slices; i++) {
    a.x = mix(x, endX, i / slices)
    a.z = mix(z, endZ, i / slices)
    a.yaw = mix(yaw, endYaw, i / slices)
    footfall(a, dt / slices, vx, vz)
  }
  a.x = endX
  a.z = endZ
  a.yaw = endYaw
  for (const f of a.feet) {
    let dx = f.x - a.x,
      dz = f.z - a.z
    const k = min(1, (0.51 + 0.115 * a.run) / max(0.001, hypot(dx, dz)))
    f.side = f.sign * max(0.066, f.sign * (cos(a.yaw) * dx - sin(a.yaw) * dz) * k)
    f.front = (sin(a.yaw) * dx + cos(a.yaw) * dz) * k
    f.turn = clamp(angle(a.yaw, f.yaw) + 0.21 * a.strafe * +(f.sign * a.strafe > 0), -0.55, 0.55)
  }
}

// Upper-body movements overlap. Look first, bring the weapon up, settle the
// stock and finally load the forward knee. A hit breaks the pose immediately.
function postureLayers(
  a,
  u,
  dt,
  initial,
  free,
  lead,
  active,
  pinned,
  inCover,
  expose,
  suppression,
  mode,
  id,
) {
  const ready = free && !pinned && !a.shoot && !a.grip
  const standing = ready && !active && a.walk < 0.23
  const recoilAway = ready && (a.duck > 0.18 || id === 'hide' || mode === 'seek' || suppression > 0.53)
  const behindWall = inCover && a.wall && !a.over && !expose
  const busy = mode === 'aim' || mode === 'fire' || mode === 'guard' || id === 'guard' || mode === 'check' || mode === 'shift'
  const observer = lead && u.role === 'scout' && u.trade !== 'signaller'
  const binoculars =
    standing &&
    observer &&
    !recoilAway &&
    !behindWall &&
    a.aim < 0.91 &&
    (u.trade === 'observer' || (!busy && (a.clock + 2 * a.ready) % 6 < 3.5))
  const blend = (prev, target, enter, exit) =>
    initial ? +target : mix(prev || 0, +target, ease(target ? enter : exit, dt))
  a.glass = blend(a.glass, binoculars, 6.8, 13)
  a.tuck = blend(a.tuck, ready && (recoilAway || behindWall), 13 * a.pace, 6)
  a.brace = blend(a.brace, inCover && expose && a.over && a.wall && !recoilAway && !binoculars, 8.3, 11)
  // Differentiate a short carbine carried across the chest from a lowered
  // support weapon. Stow the gun first when both hands are needed elsewhere.
  const tucked = clamp((0.59 + 0.32 * a.fold) * a.run + 0.22 * a.walk + 0.43 * +(id === 'rest'))
  const sling = ready && (u.role === 'mg' || u.role === 'sniper') ? 0.5 : 1
  const coverMove = mode === 'shift' || mode === 'check' || id === 'reverse'
  a.cradle = blend(a.cradle, ready && !coverMove ? tucked * sling : 0, 7 * a.pace, 12)
  const onKnee =
    (standing || a.shoot) &&
    !active &&
    !pinned &&
    a.stance > 0.58 &&
    !a.job &&
    !a.carry &&
    (inCover || busy || recoilAway || id === 'rest' || u.role === 'mg')
  a.kneel = blend(a.kneel, onKnee, 6 * a.pace, 10)
  // Anticipate the prone transition with one free palm. Use the same
  // intermediate pose in reverse when pushing back up.
  a.plant = free && !a.shoot ? sin(PI * a.prone) ** 2 : 0
}

function animate(a, u, s, sim, dt, i, opponent, person, visible) {
  const isNew = a.x === undefined
  const time = (a.clock += dt)
  const lead = i === 0
  const mode = person?.mode
  const coveringAlone = mode === 'guard' || mode === 'aim' || mode === 'fire' || mode === 'check' || mode === 'shift'
  const assigned = u.action?.id
  // A teammate's bound or duck must not pull a covering soldier out of
  // his firing position. Keep coordinated, two-hand work on the operator.
  const id =
      lead && (u.action?.hands === 2 || assigned === 'melee')
        ? assigned
        : coveringAlone &&
            ['duck', 'bound', 'hide', 'rest', 'peek', 'evade', 'lowCrawl', 'highCrawl'].includes(assigned)
          ? 'guard'
          : mode === 'bound'
            ? 'bound'
            : mode === 'rest'
              ? 'rest'
              : assigned,
    progress = clamp(u.action?.progress || 0)
  const moving = person?.moving ?? u.moving
  const posture = person?.posture ?? u.posture
  const yaw = person?.yaw ?? u.yaw ?? 0
  const cover = person?.cover ?? u.cover ?? 0
  const suppression = person?.suppression ?? u.suppression ?? 0
  // The operator services his equipment. The other file covers the work.
  // Independent short offsets preserve the team timing without making
  // every member reach for a magazine on the same frame.
  const transfer = !!(u.handoff || u.receiving || id === 'handoff')
  const handling = transfer || ['reload', 'jam', 'barrel', 'switchAmmo', 'smoke', 'melee'].includes(id)
  const servicing = handling && (lead || (!person && id === 'reload' && i % 2 === 0)) && !u.carry
  const striking = servicing && id === 'melee'
  const hands = servicing ? (transfer ? 'handoff' : id) : null
  a.sharing = !!(lead && u.handoff)
  a.plate = person?.plate
  if (hands) {
    a.motionId = hands
    if (striking) {
      // Smooth the fixed simulation ticks. A cancelled swing must not finish.
      if (a.stroke !== u.action) {
        a.stroke = u.action
        a.progress = progress
      }
      a.progress = clamp(a.progress + dt / (u.action.duration || 0.82), progress, min(1, progress + 0.09))
    } else if (transfer) {
      a.progress = clamp(u.handoff?.progress ?? progress)
    } else a.progress = clamp((progress - (lead ? 0 : a.delay * 0.5)) / (lead ? 1 : 1 - a.delay * 0.5))
  } else if (a.motionId === 'melee' && u.lastAction === a.stroke && a.stroke?.outcome === 'done') {
    a.progress = 1
  }
  a.grip = isNew ? +!!hands : mix(a.grip, +!!hands, ease(hands ? 15 : 11, dt))
  if (!hands && a.grip < 0.015) {
    a.motionId = null
    a.stroke = null
    a.grip = 0
  }
  const aid = mode === 'aid' && !moving && !u.service && !u.carry && !handling
  const build = u.job === 'construct' && lead
  a.workId = u.job === 'rope' && lead && !u.carry ? 'rope' : aid
    ? 'treat'
    : build
      ? ['trench', 'tunnel'].includes(u.constructKind)
        ? 'dig'
        : 'construct'
      : id
  const pair = u.carry === 'stretcher' && i < 2
  const prepare = u.job === 'load' && u.service?.mode === 'stretcher' && u.n >= 2 && i < 2
  a.litter = pair || prepare
  a.litterHeight = s.litterHeight
  a.carry = lead || pair ? (u.carry === 'piggyback' ? 'back' : u.carry) : null
  a.job = !!(
    (lead || prepare || aid) &&
    !a.carry &&
    !servicing &&
    (aid || u.job === 'rope' ||
      build ||
      (u.job && u.job !== 'carry' && u.work > 0 && id !== 'guard') ||
      ['inspect', 'repair', 'disarm', 'treat', 'setup', 'construct'].includes(id))
  )
  if (a.job) {
    a.grip = 0
    a.motionId = null
    a.progress = aid ? clamp((person.aidTime || 0) / 3.6) : clamp(u.work || progress)
    if (u.service?.kind === 'wound' && lead && u.job === 'treat') a.workId = 'treat'
  }
  const free = !a.carry && !a.job && !servicing
  const active = moving && free
  const sampleAge = person
    ? sim.t - (person.lastShot ?? -100)
    : sim.t - (u.lastShot ?? -100) - (lead ? 0 : a.delay)
  // Simulation time advances in tenths. Advance visual pulses between
  // updates so a single discharge can settle before the next burst.
  a.interp = a.frameTick === sim.t ? min(0.099, a.interp + dt) : 0
  a.frameTick = sim.t
  const shotAge = sampleAge + a.interp
  if (hands && !striking && u.action?.duration > 0)
    a.progress = clamp(a.progress + a.interp / u.action.duration)
  const alert = (person?.firing ?? u.firing) || shotAge < 1.25 || posture === 'fire'
  const contact = alert || suppression > 0.15 || (person ? !!person.targetId : u.seen?.length > 0)
  const tracking = free && (mode === 'shift' || mode === 'check' ||
    (mode === 'seek' && !!(person?.targetId || person?.memory)) || id === 'reverse')
  const pinned = !striking && (posture === 'crawl' || id === 'lowCrawl' || id === 'highCrawl')
  const weight = clamp((u.load || 0) * 0.7 + (person?.fatigue ?? u.fatigue ?? 0) * 0.5 + (a.carry ? 0.49 : 0))
  // Damage, exhaustion and a recent hit feed separate layers. Chest
  // breathing persists through a halt while the impact twitch dies away.
  const injury = clamp((97 - (person?.hp ?? 100)) / 74)
  a.limp = isNew ? injury : mix(a.limp, injury, ease(6, dt))
  const strain = clamp(0.84 * (person?.fatigue ?? u.fatigue ?? 0) + 0.29 * suppression +
    0.25 * a.limp + 0.32 * a.walk + 0.15 * weight)
  a.strain = isNew ? strain : mix(a.strain, strain, ease(strain > a.strain ? 1.6 : 0.41, dt))
  a.breath += dt * (1.76 + 0.69 * a.effort + 2.04 * a.strain)
  // Alternate the files. An exposed runner catches up while a partner checks a flank.
  const period = contact ? 4.6 : 6.5
  const cycle = (s.clock + (i * period) / max(2, u.n) + 0.32 * a.effort) % period
  const pause =
    !person &&
    active &&
    !pinned &&
    id !== 'bound' &&
    id !== 'evade' &&
    id !== 'reverse' &&
    (cycle < (contact ? 0.9 : 0.52) || s.depart < a.delay)
  a.drift ??= 0
  if (active) a.drift = mix(a.drift, 0.29 * sin(time * 0.87) + 0.115 * cos(time * 1.51), ease(2, dt))
  const inCover = cover > 0.14 && free && !pinned && !active && !['mortar', 'fpv'].includes(u.role)
  // A nearby high wall favours a lateral lean toward its nearest edge. At sandbags,
  // the observer rises above the parapet, looks across, then folds back down.
  if (inCover && (a.checkAt == null || time >= a.checkAt)) {
    a.checkAt = time + 0.42
    const p = isNew ? person || u : a,
      yaw = isNew ? (person?.yaw ?? u.yaw ?? 0) : a.yaw
    const list = sim.nav?.local?.(p.x, p.z) || sim.map?.obstacles || []
    let nearest = 2.3
    a.peekSide = Math.sign(a.lane)
    a.over = true
    a.wall = false
    for (const o of list) {
      if (o.kind === 'water' || o.hp === 0) continue
      const ox = clamp(p.x, o.x - o.w / 2, o.x + o.w / 2) - p.x
      const oz = clamp(p.z, o.z - o.d / 2, o.z + o.d / 2) - p.z
      const distance = hypot(ox, oz)
      if (distance >= nearest) continue
      nearest = distance
      a.wall = distance < 1.44 && ox * sin(yaw) + oz * cos(yaw) > -0.1
      const side = cos(yaw) * (p.x - o.x) - sin(yaw) * (p.z - o.z)
      a.peekSide = Math.sign(side) || a.peekSide
      a.over = o.h < 1.46
    }
    if (!clear(sim, p, point(p, yaw, a.peekSide * 0.31, 0.1))) a.peekSide *= -1
  }
  if (!inCover) a.checkAt = null
  if (lead && u.peeking && u.peekOrigin) {
    const side = Math.sign(
      cos(a.yaw ?? u.yaw) * (u.peekOrigin.x - u.x) - sin(a.yaw ?? u.yaw) * (u.peekOrigin.z - u.z),
    )
    if (side && clear(sim, isNew ? u : a, point(isNew ? u : a, a.yaw ?? u.yaw, side * 0.3, 0.05)))
      a.peekSide = side
  }
  const seconds = contact ? 3.25 : 4.85
  const look = (s.clock + (i * seconds) / max(2, u.n) + a.readyAt * 0.091) % seconds
  const sinceHit = sim.t - (person ? (person.lastHit ?? -99) : (u.lastHit ?? -99))
  const flinch = clamp((0.43 - (sinceHit - a.delay * 0.4)) * 3)
  const impulse = free && sinceHit >= 0 && sinceHit < 0.23 && !pinned ? a.soreSide : 0
  a.stagger = mix(a.stagger, impulse, ease(impulse ? 24 : 6, dt))
  const expose =
    inCover &&
    !flinch &&
    (id && !(person && ['guard', 'watch'].includes(mode))
      ? id === 'peek' && (lead || (i === 1 && progress > 0.4))
      : (lead && u.peeking) || look < 1.06 + 0.35 * a.ready || (shotAge >= 0 && shotAge < 0.36))
  const edge = id === 'slice' && free ? Math.sign(a.lane) * (0.21 + 0.32 * sin(progress * PI)) : 0
  a.peek = mix(a.peek, expose ? a.peekSide * (a.over ? 0.55 : 1) : edge, ease(expose ? 8.2 : 10.4, dt))
  a.lift = mix(a.lift, expose ? (a.over ? 1 : 0.48) : 0, ease(expose ? 8 : 9, dt))
  a.duck = mix(
    a.duck,
    id === 'duck' ? 1 : flinch * (free ? 1 : 0.36),
    ease(flinch || id === 'duck' ? 15 : 4.7, dt),
  )

  let goal =
    pair || prepare ? point(s, s.yaw, 0, lead ? 1.184 : -1.184) : person || slot(sim, u, s, a, i, a.job)
  // Close only the two lead files, on opposite sides of a common contact
  // point. A wall blocks the visual step just as it blocks normal walking.
  let face
  if (lead && opponent && !a.carry && !a.job && !prepare) {
    const d = dist(opponent, u)
    face = d < 0.001 ? (u.side ? PI : 0) : atan2(opponent.x - u.x, opponent.z - u.z)
    const p = point(u, face, 0, clamp(d * 0.5 - 0.62, -0.62, 0.52))
    if (clear(sim, u, p) && (isNew || clear(sim, a, p))) goal = p
  }
  if (!pair && !prepare && u.job !== 'rope' && (aid || (lead && a.job && u.service?.kind === 'wound'))) {
    const target = sim.casualties?.find((c) => c.id === (aid ? person.aidId : u.assistId))
    if (target && !target.dead && target.carrierId == null && (!visible || visible(target))) {
      const p = point(target, aid ? yaw : u.yaw, 0, -0.57)
      if (clear(sim, u, p) && (isNew || clear(sim, a, p))) goal = p
    }
  }
  // A smoothed pose can lag behind an actual soldier around corners.
  // Return to its valid position rather than interpolating through a wall.
  const resetPosition = isNew || dist(a, goal) > 6.5 || !clear(sim, a, a) || (person && !clear(sim, a, goal))
  if (resetPosition) {
    a.x = goal.x
    a.z = goal.z
    a.yaw = pair ? s.yaw : yaw
    a.feet.forEach((f) => (f.x = undefined))
    a.swing = null
  }
  const d = dist(a, goal)
  const hold = pause && d < 1.85 && face == null
  const rate = hold ? 0 : min((a.carry ? 2.7 : 4.42) * a.pace, d * (person ? 12 : 7.2 - 6 * a.delay))
  a.speed = mix(a.speed, rate, ease(rate < a.speed ? 13 : 8, dt))
  const k = pair || (prepare && u.work >= 0.45) ? 1 : min(1, (dt * a.speed) / max(d, 0.00001))
  let x = a.x,
    z = a.z
  const walkingPersonal = person && goal === person && !pair && !prepare && !a.job && !a.carry
  // Rejoin a measured path gradually after loading/carrying or a special
  // pose whose visual position was offset from the normal walking root.
  if (walkingPersonal && (resetPosition || a.samples || d < 0.15)) {
    const p = sampleIndividual(a, goal, sim.t, dt, resetPosition)
    // A late obstacle or a correction invalidates the historical visual
    // segment. Never interpolate through geometry or change gameplay state.
    if (clear(sim, a, p)) {
      a.x = p.x
      a.z = p.z
    } else {
      a.samples = null
      a.x = x = goal.x
      a.z = z = goal.z
      a.feet.forEach((f) => (f.x = undefined))
      a.swing = null
    }
  } else {
    a.samples = null
    a.x = mix(x, goal.x, k)
    a.z = mix(z, goal.z, k)
  }
  const dx = a.x - x,
    dz = a.z - z
  const v = dt ? hypot(dx, dz) / dt : 0
  const flight = clamp(v * (pinned ? 1.98 : 0.67))
  a.crawlPhase =
    ((a.crawlPhase ?? a.phase) + (hypot(dx, dz) * a.pace) / (id === 'highCrawl' ? 0.97 : 0.73)) % 1
  a.walk = mix(a.walk, flight, ease((v < 0.1 ? 8 : 11) * a.pace, dt))
  const running = clamp((v - 1.45) * 0.63)
  const looking = free && !pinned && !alert && !tracking && !person?.targetId
  // Look first, follow with the shoulders. Stagger checks and recovery
  // across individuals, also when the simulation supplies personal orders.
  const cycleLook = (time * (0.79 + 0.49 * a.ready)) % 5.2
  const glance =
    cycleLook < 1.9 ? sin((PI * cycleLook) / 1.9) ** 2 * Math.sign(a.sector || a.effort - 0.5) : 0
  const scan = looking
    ? sin(time * (0.69 + a.effort * 0.19)) * 0.67 + 0.21 * sin(1.71 * time) + glance * 0.97
    : 0
  // Use a change in *simulation* velocity for braking and anticipation.
  // The visual root catches up between fixed ticks. Taking its derivative
  // caused a repeatable braking pulse every tenth of a second at 30 Hz.
  if (person && !pair && !prepare && a.goalAt !== sim.t) {
    const elapsed = sim.t - a.goalAt
    a.requestedSpeed = elapsed > 0 && elapsed < 0.95 ?
      min(4.8, hypot(goal.x - a.goalX, goal.z - a.goalZ) / elapsed) : v
    a.goalAt = sim.t
    a.goalX = goal.x
    a.goalZ = goal.z
  }
  const momentum = mix(a.momentum || 0, person && !pair && !prepare ? a.requestedSpeed ?? v : v, ease(8.6, dt))
  const accel = clamp((momentum - (a.momentum ?? momentum)) / max(0.01, dt), -6, 6)
  a.momentum = momentum
  a.velocity = v
  a.drive = mix(a.drive || 0, accel / 6, ease(5.4, dt))
  a.brake = mix(a.brake || 0, max(0, -accel) / 6, ease(accel < 0 ? 14 : 5, dt))
  a.rest = mix(
    a.rest || 0,
    looking && !moving && !a.job && !a.carry ? sin(time * (0.88 + a.ready * 0.3)) : 0,
    ease(3, dt),
  )
  a.look = mix(a.look || 0, looking ? glance : 0, ease(6, dt))
  const guard = !!(hold || (!moving && !alert && free))
  const covering =
    free &&
    (handling ||
      coveringAlone || tracking ||
      ['guard', 'slice', 'reverse'].includes(id) ||
      (!person && ['cover', 'guard'].includes(u.drill?.mode)))
  const burst = u.lastBurst === 'long' ? 5 : u.lastBurst === 'short' ? 3 : 1
  a.shoot = !!(
    free &&
    !handling &&
    !['duck', 'peek', 'bound', 'hide'].includes(id) &&
    ((shotAge >= 0 && shotAge < 0.16 + 0.086 * (burst - 1)) || (!person && u.firing && u.lastShot == null))
  )
  const target =
    free && (a.shoot || (alert && shotAge >= 0))
      ? 1
      : covering
        ? 0.83
        : expose
          ? 0.87
          : guard
            ? 0.19 + a.ready * 0.41
            : 0
  a.aim = isNew ? target : mix(a.aim, target, ease(target > a.aim ? 15 : 4, dt))
  const spike = shotAge - 0.086 * clamp(Math.floor(shotAge / 0.086), 0, burst - 1)
  const recoil = a.shoot ? Math.exp(-max(0, spike - 0.04) * 19) : 0
  a.recoil = mix(a.recoil, recoil, ease(31, dt))
  const steer = yaw + (guard && !person ? a.sector : 0) + (coveringAlone || tracking ? 0 : scan * (guard ? 0.215 : 0.064))
  const travel = v > 0.17 ? atan2(dx, dz) : steer
  let facing = travel + angle(travel, steer) * (alert ? 0.85 : guard ? 0.78 : 1 - a.walk)
  // Keep the shoulders and sight line on the last *observed* bearing.
  // The pelvis can crab a little toward travel without spinning around
  // when the soldier backs away. No lookup of a hidden opponent here.
  const sighted = tracking || (free && (a.shoot || (alert && mode !== 'bound') || mode === 'aim'))
  if (sighted) facing = steer + sin(travel - steer) * 0.39 * a.walk * (1 - a.prone)
  if (hands === 'handoff') {
    const peer = sim.units?.find((v) => v.id === (u.handoff?.targetId ?? u.receiving) && v.side === u.side)
    if (peer) facing = atan2(peer.x - a.x, peer.z - a.z)
  } else if (striking) facing = face ?? u.yaw ?? 0
  else if (pair || prepare) facing = s.yaw
  else if (build || (a.job && lead && u.service?.kind === 'wound')) facing = u.yaw ?? yaw
  else if (id === 'slice' && free && !sighted) facing += edge * 0.52
  const turn = angle(a.yaw, facing)
  const prevYaw = a.yaw
  const omega = striking ? 8 : 3.8 + 2.4 * a.pace - 1.6 * weight
  a.yaw +=
    isNew || pair || (prepare && u.work >= 0.45) ? turn : clamp(turn * ease(striking ? 12 : 8.3 - a.delay * 10, dt), -omega * dt, omega * dt)
  a.pivot = mix(a.pivot, clamp((a.yaw - prevYaw) / max(0.01, dt * 4), -1, 1), ease(12, dt))
  const heading = travel - a.yaw
  const stride = flight * +(free && !pinned)
  a.strafe = mix(a.strafe, sin(heading) * stride, ease(13, dt))
  a.reverse = mix(a.reverse, max(0, -cos(heading)) * stride, ease(13, dt))
  const leading = sighted ? clamp(angle(a.yaw, steer), -0.92, 0.92) : 0
  a.gaze = mix(
    a.gaze,
    clamp(scan * (guard ? 0.48 : 0.31) + a.look * 0.14 + (sighted ? leading - a.twist : turn * 0.45) + a.peek * 0.26, -0.66, 0.66),
    ease(8, dt),
  )
  a.twist = mix(
    a.twist,
    free ? clamp(sighted ? leading : turn * 0.53 + scan * 0.13 + a.peek * 0.21, -0.63, 0.63) : 0,
    ease(sighted ? 22 : 10, dt),
  )
  a.lean = mix(a.lean, clamp(turn * 0.16, -0.155, 0.155) * a.walk, ease(7, dt))
  let stance = a.litter
    ? 0.06 + 0.94 * (1 - a.litterHeight)
    : a.job
    ? 1
    : a.carry
      ? 0.06
      : posture === 'low' || posture === 'crouch' || suppression > 0.36
        ? 0.83 + a.effort * 0.17
        : cover > 0.19
          ? 0.38 + 0.46 * a.effort
          : 0.025 + 0.12 * a.effort
  if (id === 'trench' || id === 'duck' || id === 'hide' || id === 'rest') stance = 0.96
  if (servicing) stance = id === 'smoke' ? 0.64 - 0.43 * sin(PI * progress) : 0.78 + 0.18 * a.ready
  if (striking) stance = 0.35 + 0.2 * sin(PI * a.progress)
  if (guard && (i % 2 === 1 || u.role === 'sniper' || u.role === 'mg'))
    stance = max(stance, 0.53 + 0.37 * a.ready)
  if (a.shoot && !pinned) stance = max(stance, 0.16 + a.effort * 0.46)
  if (id === 'bound' && free) stance = 0.17
  if (inCover) stance = mix(max(stance, 0.73 + 0.19 * a.ready), 0.145, a.lift)
  if (free && !pinned && !striking) stance = clamp(stance + 0.17 * a.limp + 0.14 * abs(a.strafe) + 0.1 * a.reverse)
  if (free && !pinned) stance = clamp(stance + 0.5 * a.duck)
  a.stance = isNew ? stance : mix(a.stance, stance, ease(a.litter ? 18 : 7.5 - 9 * a.delay, dt))
  const high = +(id === 'highCrawl' && free)
  a.high = isNew ? high : mix(a.high, high, ease(6, dt))
  a.prone = isNew ? +(pinned && free) : mix(a.prone, +(pinned && free), ease(5.5 - 6 * a.delay, dt))
  const run = id === 'bound' ? max(running, 0.84 * a.walk) : running
  a.run = mix(a.run || 0, run * (1 - a.reverse) * (1 - 0.74 * abs(a.strafe)), ease(6, dt))
  a.weight = weight
  a.bob = a.litter ? s.bob : 0
  a.vx = mix(a.vx || 0, dt ? dx / dt : 0, ease(17, dt))
  a.vz = mix(a.vz || 0, dt ? dz / dt : 0, ease(17, dt))
  steps(a, dt, a.vx, a.vz, x, z, prevYaw)
  const sideLoad = sin(2 * PI * a.phase) * a.walk
  a.support = mix(a.support || 0, sideLoad, ease(17, dt))
  a.shoulder = mix(a.shoulder || 0, cos(2 * PI * a.phase) * a.walk, ease(13, dt))
  a.settle = mix(a.settle || 0, (a.stance - (a.prevLow ?? a.stance)) / max(dt, 0.01), ease(9, dt))
  a.prevLow = a.stance
  postureLayers(a, u, dt, isNew, free, lead, active, pinned, inCover, expose, suppression, mode, id)
  // A few unencumbered runners let the forward hand swing with the
  // opposite leg. They return it to the weapon before taking aim.
  const sprint = active && !pinned && !tracking && !contact && !covering && !a.grip &&
    !['mg','at','mortar','fpv','sniper'].includes(u.role) && a.caution < 0.59 &&
    a.limp < 0.31 && weight < 0.65 && a.stance < 0.44
  const release = sprint ? clamp((a.run - 0.37) * 2.2) * a.walk : 0
  a.freeArm = a.shoot || !free ? 0 : mix(a.freeArm, release, ease(release ? 6 : 19, dt))
  if(a.freeArm < 0.005) a.freeArm = 0
  // A single, brief hand-off on taking over guard. The hand returns
  // directly to the fore-end on firing or taking incoming fire.
  const canWave = free && mode === 'guard' && person?.partnerId && !alert && suppression < 0.24 &&
    !pinned && !a.wall && !moving && !a.grip && !a.shoot && !flinch && a.glass < 0.02 &&
    !['fpv','mortar'].includes(u.role)
  if (canWave && (a.lastMode !== mode || a.partnerId !== person.partnerId) && time > a.signalAfter) {
    a.signalUntil = time + 0.74
    a.signalAfter = time + 6 + a.caution * 3
  }
  if (!canWave) a.signalUntil = -1
  const wave = clamp((a.signalUntil - time) * 6) * clamp((time + 0.74 - a.signalUntil) * 5)
  a.signal = wave ? wave : a.shoot || !free ? 0 : mix(a.signal, 0, ease(21, dt))
  if (a.signal < 0.005) a.signal = 0
  a.lastMode = mode
  a.partnerId = person?.partnerId
}

export function poseSquad(cache, sim, u, dt, opponent, loading, visible) {
  let s = cache.get(u.id)
  const reset = !s || sim.t < s.stamp || sim.t - s.stamp > 0.95 || dist(u, s.trail[0]) > 5
  if (reset) {
    const yaw = u.yaw || 0
    s = {
      x: u.x,
      z: u.z,
      yaw,
      heading: yaw,
      members: [],
      depart: 0,
      clock: seed(u.id) * 7,
      trail: [{ x: u.x, z: u.z, yaw, along: 0 }],
    }
    cache.set(u.id, s)
  }
  if (!reset && !dt && s.members.length === u.n && sim.t === s.stamp) return s.members
  s.stamp = sim.t
  record(s, u)
  s.clock += dt
  s.depart = u.moving ? s.depart + dt : 0
  const anchor = loading || u
  s.x = mix(s.x, anchor.x, reset ? 1 : ease(loading ? 14 : 10, dt))
  s.z = mix(s.z, anchor.z, reset ? 1 : ease(loading ? 14 : 10, dt))
  s.yaw += clamp(angle(s.yaw, s.heading) * ease(5, dt), -dt * 1.94, dt * 1.94)
  // Swing the stretcher along the clear side of a bend. The two handles
  // stay on a single rigid axis, including the approach during loading.
  if (u.carry === 'stretcher' || (u.job === 'load' && u.service?.mode === 'stretcher')) {
    const room = (yaw) => clear(sim, s, point(s, yaw, 0, 1.184)) && clear(sim, s, point(s, yaw, 0, -1.184))
    if (!room(s.yaw)) {
      for (let j = 1; j <= 8; j++) {
        const a = (j * PI) / 16
        if (room(s.yaw + a)) {
          s.yaw += a
          break
        }
        if (room(s.yaw - a)) {
          s.yaw -= a
          break
        }
      }
    }
  }
  s.bob = u.moving ? sin(s.clock * 13) * 0.023 : 0
  const raise = u.carry === 'stretcher' ? (u.job === 'recover' ? 1 - clamp(((u.work || 0) - 0.12) / 0.83) : 1)
    : clamp(((u.work || 0) - 0.52) / 0.43)
  s.litterHeight = raise * raise * (3 - 2 * raise)
  if (u.members?.length) {
    // Compact the draw list without reassigning gait, foot contacts or recoil
    // when a casualty leaves a hole in the middle of the original formation.
    s.byId ??= new Map()
    let i = 0
    for (const m of u.members) {
      if (m.hp <= 0) {
        s.byId.delete(m.id)
        continue
      }
      let a = s.byId.get(m.id)
      if (!a) {
        a = member(u.id, m.slot ?? i, seed(u.id) > 0.5 ? 1 : -1)
        a.memberId = m.id
        s.byId.set(m.id, a)
      }
      s.members[i] = a
      animate(a, u, s, sim, dt, i++, opponent, m, visible)
    }
    s.members.length = i
    return s.members
  }
  s.members.length = u.n
  for (let i = 0; i < u.n; i++) {
    const a = (s.members[i] ??= member(u.id, i, seed(u.id) > 0.5 ? 1 : -1))
    animate(a, u, s, sim, dt, i, opponent, null, visible)
  }
  return s.members
}
