// A reported wound has a last position, not a live tracking beacon.
// These helpers depend on neither the command dispatcher nor the renderer.
import { cancel, event, mirror } from './atoms.js'
import { leave } from './traces.js'

export const rescueRules = {
  sight: 14,
  radio: 0.29,
  relayWindow: 21,
  line: { cast: 1.2, reach: 6, grip: 1.18, speed: 1.4, strain: 0.018, pressure: 0.56 },
  route: { interval: 2.2, remember: 7, distance: 5.5 },
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const at = (p) => ({ x: p.x, z: p.z })
const active = (u) => u.n > 0 && !u.transit && !u.wreck && !u.disabled
const link = (u) => Math.min(u.link, u.radioQuality ?? u.link)
const online = (s, u) =>
  !s.staff[u.side].quiet &&
  !u.manual &&
  link(u) >= rescueRules.radio &&
  u.morale > 0.23 &&
  u.suppression < 0.82
export const patientChain = (c) => '后送 · 伤员 #' + c.id

function witness(s, u, c) {
  if (u.side !== c.side || !active(u)) return false
  const d = dist(u, c)
  if (d > rescueRules.sight + 4) return false
  if (d < Math.min(u.sight, rescueRules.sight) && s.nav.los(u, c)) return true
  return !!u.members?.some(
    (m) => m.hp > 0 && dist(m, u) <= 4 && dist(m, c) < rescueRules.sight && s.nav.los(m, c),
  )
}

export function knownWound(s, u, c) {
  if (u.side !== c.side || !active(u) || c.dead || c.evacuated) return false
  if (c.responding === u.id || witness(s, u, c)) return true
  if (!online(s, u)) return false
  // Scenario casualties supplied without a source are pre-briefed locations.
  if (c.source == null && !c.relieved) return true
  return !!c.call && c.call.ready <= s.t && dist(c.call, c) < 0.5
}

export function reportWound(s, c) {
  if (c.responding != null || c.carrierId != null || c.checkWitness > s.t) return
  if (c.source == null && !c.relieved) return
  if (c.call && dist(c.call, c) < 0.5) return
  c.checkWitness = s.t + 0.6
  const sender = s.units.find((u) => u.side === c.side && online(s, u) && witness(s, u, c))
  if (!sender) return
  const delay = 0.55 + 1.7 * (1 - link(sender)) + (s.command[c.side].ew ? 0.75 : 0)
  c.call = { ...at(c), ready: s.t + delay, from: sender.id }
  event(
    s,
    sender,
    'team',
    '伤员报点',
    c.relieved ? '确认接替位置' : '发现本方伤员',
    delay.toFixed(1) + ' 秒后可远程派工',
    patientChain(c),
  )
}

export function releasePatient(s, u, c) {
  c.enRoute = false
  if (c.dead || c.evacuated) return
  const carrying = c.carrierId === u.id
  if (carrying) Object.assign(c, at(u))
  if (carrying || u.service.line) {
    c.call = null
    c.checkWitness = 0
  }
  if (!(carrying || u.service.line || (!active(u) && dist(u, c) < 8))) return
  c.relieved = { by: u.id, name: u.name, until: s.t + rescueRules.relayWindow }
  event(
    s,
    u,
    'interrupt',
    '现场交接中断',
    active(u) ? '作业受阻' : '接应人员失能',
    (c.stable ? '已止血' : '仍在失血') + ' · 留在原地，等待邻组接替',
    patientChain(c),
  )
}

// A patient who can grasp the loop may be pulled to the near side of cover.
// Validate the full line every tick. No moving through walls or hidden patients.
const line = rescueRules.line
function anchored(s, p, casualty, threat) {
  const d = dist(p, casualty)
  if (d < 2.25 || d > line.reach || !s.nav.clear(p, casualty, 0.21) || !s.nav.los(p, casualty)) return false
  return (
    (threat && !s.nav.los(p, threat)) ||
    s.nav.cover(p, threat) >= Math.max(0.36, s.nav.cover(casualty, threat) + 0.17)
  )
}
function anchor(s, u, c, threat) {
  if (anchored(s, u, c, threat)) return at(u)
  const a = Math.atan2(u.z - c.z, u.x - c.x)
  let best,
    cost = Infinity
  for (const turn of [0, -0.68, 0.68, -1.23, 1.23]) {
    for (const d of [5.45, 3.5]) {
      const p = { x: c.x + d * Math.cos(a + turn), z: c.z + d * Math.sin(a + turn) }
      if (!s.nav.clear(u, p, 0.36) || !anchored(s, p, c, threat)) continue
      const price = dist(u, p) + (threat && s.nav.los(threat, p) ? 1.6 : 0) - 2 * s.nav.cover(p, threat)
      if (price < cost) {
        cost = price
        best = p
      }
    }
  }
  return best
}

export function retrieve(s, u, c, dt, threat, go) {
  const j = u.service
  if (!j.line) {
    if (
      c.shock !== false ||
      j.lineDone ||
      j.recheck ||
      j.phase ||
      j.wait > s.t ||
      j.lineCheck > s.t ||
      (u.suppression < 0.25 && !threat) ||
      u.suppression > line.pressure ||
      u.fatigue > 0.8 ||
      u.load > 0.77 ||
      u.morale < 0.3 ||
      dist(u, c) < 2.25 ||
      dist(u, c) > 11 ||
      !s.nav.los(u, c)
    )
      return false
    if (!j.anchor || !anchored(s, j.anchor, c, threat) || !s.nav.clear(u, j.anchor, 0.36))
      j.anchor = anchor(s, u, c, threat)
    if (!j.anchor) {
      j.lineCheck = s.t + 1.5
      return false
    }
    if (dist(u, j.anchor) > 0.25) {
      u.state = '准备抛绳'
      u.reason = '避开伤员身侧的暴露地段'
      u.job = 'treat'
      go(s, u, j.anchor, 1.75, dt)
      return true
    }
    if (!anchored(s, u, c, threat)) {
      j.anchor = null
      return false
    }
    c.enRoute = false
    j.line = { ...at(c), id: c.id, tension: 0, distance: dist(u, c), clock: 0 }
    event(s, u, 'team', '抛绳接应', '伤员可抓握，绳路畅通', '留在掩体牵引，双手占用', j.chain)
  }
  const l = j.line
  const d = dist(u, c)
  const blocked = d > line.reach || !s.nav.clear(u, c, 0.21) || !s.nav.los(u, c)
  if (blocked || u.suppression > line.pressure || u.fatigue > 0.91 || u.morale < 0.24) {
    const why = blocked ? '绳路被遮断' : u.suppression > line.pressure ? '牵引者受压制' : '牵引者力竭或动摇'
    if (u.action?.id === 'rope') cancel(s, u, why)
    event(s, u, 'interrupt', '抛绳接应', why, '保留已拖动距离，重新评估接近路线', j.chain)
    j.line = j.anchor = null
    j.lineCheck = s.t + 5
    return false
  }
  const rate = Math.min(1.18, u.training) * (1 - u.fatigue * 0.33 - u.suppression * 0.36)
  l.clock += dt * rate
  l.tension = Math.min(1, l.clock / line.cast)
  if (l.tension === 1 && d > line.grip) {
    const t = Math.min(d - line.grip, dt * rate * line.speed) / d
    c.x += (u.x - c.x) * t
    c.z += (u.z - c.z) * t
    Object.assign(l, at(c))
    leave(s, u, 'drag', c)
    u.fatigue = Math.min(1, u.fatigue + line.strain * dt)
  }
  j.moved = s.t
  u.yaw = Math.atan2(c.x - u.x, c.z - u.z)
  u.job = 'rope'
  u.work = Math.min(
    1,
    (l.tension * line.cast + (l.distance - dist(u, c)) / line.speed) /
      (line.cast + (l.distance - line.grip) / line.speed),
  )
  u.state = l.tension < 1 ? '抛绳接应' : '掩体牵引'
  u.reason = '距伤员 ' + dist(u, c).toFixed(1) + ' 米 · 双手占用'
  mirror(s, u, 'rope', u.work, u.reason)
  if (dist(u, c) <= line.grip + 1e-6) {
    mirror(s, u, null)
    j.line = j.anchor = null
    j.lineDone = true
    event(s, u, 'success', '抛绳接应', '伤员已拉到身边', c.stable ? '准备后送' : '转入止血', j.chain)
  }
  return true
}

// The global navigator already weighs remembered threats. During rescue the
// bearer also checks the next few metres for a newly observed firing lane.
// Each detour must be reachable with the *current* transport width and still
// make progress towards the ordered waypoint, which is never consumed here.
export function shieldedLeg(s, u, target, contacts) {
  const j = u.service
  const fork = j.bypass
  if (
    fork &&
    (fork.until <= s.t ||
      dist(fork, u) < 0.8 ||
      dist(fork.goal, target) > 1 ||
      fork.mode !== u.carry ||
      !s.nav.clear(u, fork, fork.width))
  )
    j.bypass = null
  if (j.bypass) return j.bypass
  if (j.lookAgain > s.t || dist(u, target) < 4.5) return target
  j.lookAgain = s.t + rescueRules.route.interval
  const width = u.carry === 'stretcher' ? 0.75 : u.carry ? 0.5 : 0.36
  const length = Math.min(rescueRules.route.distance, dist(u, target) - 1.3)
  const angle = Math.atan2(target.z - u.z, target.x - u.x)
  const toward = (a) => ({ x: u.x + length * Math.cos(a), z: u.z + length * Math.sin(a) })
  const straight = toward(angle)
  const { range, threat } = contacts(s, u, straight)
  if (!threat || range > 16) return target
  const exposed = (p) => {
    const proximity = Math.max(0, 14 - dist(p, threat)) / 14
    return (s.nav.los(p, threat) ? 0.7 + proximity : 0.1) * (1 - 0.8 * s.nav.cover(p, threat))
  }
  let best
  let risk = exposed(straight) - 0.33
  if (!s.nav.clear(u, straight, width)) return target
  for (const turn of [-0.52, 0.52, -0.91, 0.91, -1.18, 1.18]) {
    const p = toward(angle + turn)
    if (dist(u, target) - dist(p, target) < 1 || !s.nav.clear(u, p, width)) continue
    const middle = { x: (u.x + p.x) / 2, z: (u.z + p.z) / 2 }
    const score = exposed(p) * 0.72 + exposed(middle) * 0.28 + 0.11 * Math.abs(turn)
    if (score < risk) {
      risk = score
      best = p
    }
  }
  if (!best) return target
  event(
    s,
    u,
    'team',
    u.carry ? '后送绕行' : '接应绕行',
    '前路暴露于已知威胁',
    '先到侧方掩体，再回原路线',
    j.chain,
  )
  j.bypass = { ...best, mode: u.carry, width, goal: at(target), until: s.t + rescueRules.route.remember }
  return j.bypass
}
