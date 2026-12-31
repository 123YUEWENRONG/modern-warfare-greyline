import { inSector } from './command.js'
// Independent soldiers share orders, the squad's weapon cycle and its finite
// supply ledger. Their choices belong to the fixed simulation, never the rig.
// No decision here advances the battle's random number stream.
import { event, cards } from './atoms.js'
import { weapons, balance } from './doctrine.js'
import { buddyRules, blocked, sideStep, team, neighbours, stepAside } from './buddies.js'

const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v))
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2
const angle = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)
const vehicle = (u) => ['apc', 'tow', 'supply'].includes(u.role)
const exists = (u) => u && u.n > 0 && !u.wreck && !u.disabled
const radius = buddyRules.radius
function sample(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
function entry(s, u, m, kind, title, why, result, chain) {
  const e = event(s, u, kind, m.name + ' · ' + title, why, result, chain || 'member-' + m.id)
  Object.assign(e, { memberId: m.id, x: m.x, z: m.z })
}
function intent(m, mode, state, reason) {
  m.mode = mode
  m.state = state
  m.reason = reason
}

// Receipts and recoveries remain in the existing logistics code. Distribute
// only a change in total; a previous shooter does not magically refill each tick.
function reconcile(u) {
  let delta = Math.max(0, u.ammo)
  let available = 0
  for (const m of u.members)
    if (m.hp > 0) {
      delta -= m.ammo
      available++
    }
  if (!available) return
  while (delta !== 0) {
    let best = null
    for (const m of u.members) {
      if (!m.hp) continue
      if (!best || (delta > 0 ? m.ammo < best.ammo : m.ammo > best.ammo)) best = m
    }
    const adjustment = clamp(delta, -1, 1)
    best.ammo += adjustment
    delta -= adjustment
  }
}
function slot(u, m, rank) {
  const heading = u.fileHeading
  const narrow = u.action?.id === 'trench'
  const offset =
    u.n === 1
      ? 0
      : (rank % 2 ? -1 : 1) *
        (narrow ? 0.18 : 0.62 + 0.49 * m.bias + 0.24 * (rank >> 1)) *
        (u.action?.id === 'evade' ? 1.8 : 1)
  const lag = u.n === 1 ? 0 : (narrow ? 0.92 * rank : 1.08 * (rank >> 1) + 0.3 * (rank % 2)) + 0.32 * m.bias
  return {
    x: u.x + Math.cos(heading) * offset - Math.sin(heading) * lag,
    z: u.z - Math.sin(heading) * offset - Math.cos(heading) * lag,
  }
}
function deploy(s, u) {
  u.fileTeam = null
  u.filePace = 1
  u.lastGuardId = null
  u.nextSignal = 0
  u.exposedAdvance = false
  u.fileHeading = u.yaw
  u.filePath = [{ x: u.x, z: u.z }]
  let rank = 0
  for (const m of u.members) {
    if (!m.hp) continue
    let q = slot(u, m, rank++)
    // Do not spawn a second file across a wall in a narrow deployment zone.
    if (!s.nav.clear(u, q, radius)) q = { x: u.x, z: u.z }
    m.x = q.x
    m.z = q.z
    m.yaw = u.yaw
    m.partnerId = m.targetId = m.memory = null
    m.fileGuard = false
    m.shiftUntil = m.seekUntil = 0
    m.seen.length = 0
    m.destination = null
    m.nextThink = 0
  }
}
export function initMembers(s, u) {
  if (!u.n || vehicle(u) || u.role === 'hq') return
  if (!u.members) {
    u.members = Array.from({ length: u.n }, (_, slot) => {
      const id = u.id * 100 + slot + 1
      const seed = Math.imul(id, 2654435761) ^ s.seed
      const bias = sample(seed)
      return {
        id,
        slot,
        side: u.side,
        name: u.name + '·' + String(slot + 1).padStart(2, '0'),
        bias,
        hp: 100,
        plate: u.kit === 'plate',
        ammo: 0,
        training: clamp(u.training * (0.94 + 0.12 * sample(seed + 1)), 0.45, 1.25),
        morale: clamp(u.morale + 0.08 * (bias - 0.5)),
        fatigue: u.fatigue,
        suppression: u.suppression,
        speed: 0.9 + 0.2 * sample(seed + 2),
        cover: 0,
        lastShot: -99,
        lastHit: -99,
        targetId: null,
        seen: [],
        posture: 'idle',
        moving: false,
        firing: false,
        mode: 'watch',
        state: '观察',
        reason: '保持间隔',
        sector: (slot % 2 ? -1 : 1) * (0.32 + bias * 0.67),
        lastDecision: -99,
      }
    })
    u.shooterId = null
  }
  deploy(s, u)
  reconcile(u)
}
function current(s, u) {
  if (!exists(u)) return false
  if (!u.members) initMembers(s, u)
  if (!u.members) return false
  // Deployment changes happen before the first tick. Reproject formation
  // positions when the entire unit was moved in the planning screen.
  if (dist2(u.filePath[0], u) > 9) deploy(s, u)
  reconcile(u)
  return true
}
export function memberSight(s, u, t, range) {
  if (!u.members || dist2(u, t) > (range + 4) ** 2) return false
  for (const m of u.members) {
    const reach = range * (1 - 0.2 * Math.max(0, m.suppression - u.suppression))
    if (m.hp > 0 && dist2(m, t) <= reach * reach && s.nav.los(m, t)) return true
  }
  return false
}

// A stored aim point can outlive the observation by several simulation
// ticks. Recheck the actual source at trigger time, including link loss.
function confirmed(s, u, t) {
  if (u.seen.includes(t.id) || (dist2(u, t) <= 3.6 ** 2 && s.nav.los(u, t))) return true
  if (u.link <= balance.link.fire || !['at', 'mg', 'sniper'].includes(u.role)) return false
  return s.intel[u.side].some(
    (q) => q.id === t.id && !q.disabled && q.confidence > 0.68 && s.t - q.time < 1.2,
  )
}
function authorized(s, u, t, m) {
  if (!exists(t) || t.side === u.side || !inSector(u, t)) return false
  const weapon = s.weapon(u, t),
    range = weapons[weapon][0]
  const r = dist2(m, t)
  if (r > range * range) return false
  if (vehicle(t) && weapon !== 'at' && weapon !== 'mg' && r > 100) return false
  const roe = s.orders[u.side].roe
  if (roe === 'return' && s.t - u.lastHit > 9 && r > 81) return false
  if (roe === 'careful' && r > (range * 0.77) ** 2 && m.cover < 0.38 && s.t - u.lastHit > 5) return false
  if (weapon === 'at' && (!s.safe(u.side, t, 'fpv') || (m.cover < 0.12 && r > 576 && m.suppression > 0.36)))
    return false
  return s.nav.los(m, t)
}
function observe(s, u, m) {
  m.seen.length = 0
  let best = null,
    high = -Infinity
  // The squad passes candidate sightings only. A soldier at a different
  // corner cannot act on a teammate's line of sight through solid cover.
  const range =
    u.sight *
    (1 - 0.22 * m.suppression - 0.12 * m.fatigue) *
    (1 - 0.08 * s.weather.wet - 0.05 * s.weather.snow)
  for (const id of u.seen) {
    const t = s.units[id - 1]
    if (!exists(t) || t.side === u.side) continue
    const r = dist2(m, t)
    if (r > range * range || !s.nav.los(m, t)) continue
    m.seen.push(id)
    const facing = m.sector + u.fileHeading
    const score =
      (m.targetId === id ? 2 : 0) +
      (t.firing ? 4 : 0) +
      (u.drill?.targetId === id && u.link > 0.38 ? 4 : 0) +
      (u.role === 'at' && vehicle(t) ? 9 : 0) +
      Math.cos(angle(m, t) - facing) * 3 -
      Math.sqrt(r) * 0.38
    if (score > high) {
      high = score
      best = t
    }
  }
  m.targetId = best?.id ?? null
  // Last observation is a value snapshot, never a live pointer. Direction
  // and cover remain meaningful for a short time after contact breaks.
  if (best) {
    m.memory = {
      x: best.x,
      z: best.z,
      at: s.t,
      until:
        s.t +
        buddyRules.recall *
          (0.64 +
            0.41 * m.training +
            0.19 * m.bias -
            0.26 * m.suppression -
            0.16 * m.fatigue -
            0.11 * s.weather.wet),
    }
  } else if (m.memory?.until <= s.t) m.memory = null
  m.cover = s.nav.cover(m, best || m.memory)
  return best
}

function firingLine(s, u, m, t) {
  if (!m.hp || !m.ammo || !authorized(s, u, t, m)) return false
  const close = dist2(m, t) < 16
  if (m.mode === 'aid' || m.mode === 'work' || m.mode === 'melee') return false
  if (
    !close &&
    (m.suppression > 0.8 || m.fatigue > 0.94 || m.mode === 'rest' || (m.mode === 'seek' && m.moving))
  )
    return false
  if (!close && m.mode === 'shift' && m.moving) return false
  return !blocked(s, u, m, t)
}
function merit(s, m, t) {
  return (
    (m.targetId === t.id ? 1 : 0) +
    (m.mode === 'guard' || m.mode === 'aim' ? 0.8 : 0) +
    (m.fileGuard ? 1.2 : 0) +
    m.training +
    m.morale +
    0.55 * m.cover -
    m.fatigue -
    1.8 * m.suppression -
    (m.moving ? 0.6 : 0) +
    Math.min(1, (s.t - m.lastShot) / 6) -
    0.034 * Math.sqrt(dist2(m, t))
  )
}
export function memberAim(s, u, t) {
  if (!exists(u)) return null
  if (!current(s, u)) return t
  if (!t || u.jammed || u.carry || u.servicing || u.towId || !u.ammo || !confirmed(s, u, t)) return null
  let selected = null,
    choice = null,
    best = -Infinity
  for (const m of u.members) {
    if (!m.hp) continue
    const local = m.targetId && u.seen.includes(m.targetId) ? s.units[m.targetId - 1] : null
    for (const candidate of local && local !== t ? [t, local] : [t]) {
      if (!firingLine(s, u, m, candidate)) continue
      const priority =
        candidate === t ? (u.drill?.targetId === t.id || u.role === 'at' || u.role === 'sniper' ? 5 : 1) : 0
      const score = priority + merit(s, m, candidate)
      if (score > best) {
        choice = candidate
        selected = m
        best = score
      }
    }
  }
  u.aimMemberId = selected?.id ?? null
  if (choice && choice !== t) u.observer = null
  return choice
}
export function memberShooter(s, u, t) {
  if (!exists(u)) return null
  if (!current(s, u)) return u
  if (
    !exists(t) ||
    u.jammed ||
    u.carry ||
    u.towId ||
    u.servicing ||
    u.action?.hands === 2 ||
    !confirmed(s, u, t)
  )
    return null
  let selected = null,
    best = -Infinity
  for (const m of u.members) {
    if (!firingLine(s, u, m, t)) continue
    const score = merit(s, m, t) + (m.id === u.aimMemberId ? 0.5 : 0)
    if (score > best) {
      selected = m
      best = score
    }
  }
  u.shooterId = selected?.id ?? null
  if (!selected && !(u.lastHeldFire > s.t)) {
    u.lastHeldFire = s.t + 3
    event(
      s,
      u,
      'interrupt',
      '单兵射界复核',
      '无可射击人员或队友挡住射线',
      '保留弹药 · 重新分配射手',
      u.lastAction?.chain,
    )
  }
  return selected
}
// Called after fired() debits the team ledger. Shared bursts may use a
// second round from a partner if the gunner only held one.
export function memberFire(s, u, t, spent) {
  if (!u.members) return
  const m = u.members.find((v) => v.id === u.shooterId)
  if (!m) return
  m.ammo = Math.max(0, m.ammo - spent)
  reconcile(u)
  m.lastShot = s.t
  m.nextThink = 0
  m.firing = true
  m.moving = false
  m.targetId = t.id
  m.yaw = angle(m, t)
  m.posture = 'fire'
  m.fatigue = clamp(m.fatigue + 0.012)
  intent(m, 'fire', '开火', '射界复核通过')
  entry(
    s,
    u,
    m,
    'action',
    '开火',
    m.reason,
    '消耗 ' + spent + ' 份 · 个人余弹 ' + m.ammo,
    u.lastAction?.chain,
  )
}
export function memberHit(s, u, damage, attacker, smallArms = false) {
  if (!current(s, u)) return null
  const direct = attacker?.lastShot === s.t && attacker.lastShotTarget === u.id
  const origin = (direct && attacker.members?.find((m) => m.id === attacker.shooterId)) || attacker
  let selected = null,
    best = -Infinity,
    total = 0,
    n = 0
  for (const m of u.members) {
    if (!m.hp) continue
    total += m.hp
    n++
    const exposed = !origin || s.nav.los(origin, m, true)
    // A marker on an open road is not a hitbox for soldiers who have
    // already reached hard cover. Smoke conceals but does not stop rounds.
    if (!exposed && direct && smallArms) continue
    const value =
      (exposed ? 5 : 0) -
      s.nav.cover(m, origin) +
      (m.firing ? 0.42 : 0) +
      (m.moving ? 0.16 : 0) -
      (m.posture === 'crawl' ? 0.32 : 0) -
      (origin?.x != null ? 0.15 * Math.sqrt(dist2(m, origin)) : 0)
    if (value > best) {
      selected = m
      best = value
    }
  }
  if (!selected) {
    if (!n || !direct || !smallArms) return null
    if (!(u.coverWarn > s.t)) {
      event(s, u, 'counter', '直射受阻', '队员已躲入实体掩体', '仅受压制 · 人员与护板完好')
      u.coverWarn = s.t + 6
    }
    return { lost: false, protected: true, hp: total / n, x: u.x, z: u.z }
  }
  const m = selected
  m.lastHit = s.t
  m.suppression = clamp(m.suppression + 0.31)
  m.morale = clamp(m.morale - 0.15)
  m.nextThink = 0
  if (smallArms && m.plate && damage > 0) {
    m.plate = false
    u.plates--
    s.stats[u.side].plateHits++
    const absorbed = Math.round(0.6 * damage)
    damage *= 0.4
    entry(
      s,
      u,
      m,
      'counter',
      '护板破损',
      '挡下 ' + absorbed + ' 点轻武器伤害',
      '本队完好护板 ' + u.plates + ' 块',
    )
  }
  total -= Math.min(m.hp, damage)
  m.hp = Math.max(0, m.hp - damage)
  if (!m.hp) {
    if (m.plate) u.plates--
    n--
    m.aidId = null
    m.memory = null
    m.partnerId = null
    m.fileGuard = false
    m.moving = m.firing = false
    m.targetId = null
    m.ammo = 0
    m.seen.length = 0
    intent(m, 'down', '失能', '等待伤情判定')
    reconcile(u)
    entry(s, u, m, 'interrupt', '失去战力', '队员伤亡', '重新分配警戒与弹药', u.action?.chain)
  }
  return { lost: !m.hp, hp: n ? total / n : 0, x: m.x, z: m.z, memberId: m.id }
}
// A point on the squad's clear path is a fallback when the offset would
// take a soldier through a corner. Never rotate a file around an aiming gun.
function track(u) {
  const last = u.filePath[0]
  const r = Math.sqrt(dist2(u, last))
  if (r < 0.04) return false
  const da = angle(last, u) - u.fileHeading
  u.fileHeading += Math.atan2(Math.sin(da), Math.cos(da)) * Math.min(0.74, r * 1.45)
  u.filePath.unshift({ x: u.x, z: u.z })
  if (u.filePath.length > 48) u.filePath.pop()
  return true
}
function follow(s, u, m, rank) {
  const p = slot(u, m, rank)
  if (s.nav.clear(u, p, radius) && s.nav.clear(m, p, radius)) return p
  for (const q of u.filePath) if (s.nav.clear(m, q, radius) && dist2(m, q) > 0.002) return q
  // Blockage appeared behind the squad, for example a disabled vehicle.
  if (!s.nav.clear(m, m, radius)) {
    const open = s.nav.free(m, radius)
    m.x = open.x
    m.z = open.z
  }
  if (m.detour && dist2(m, m.detour) > 0.05 && s.nav.clear(m, m.detour, radius)) return m.detour
  if (!(s.t < m.nextDetour)) {
    m.nextDetour = s.t + 1
    m.link = u.link
    m.detour = s.nav.plan(m, u, radius, 'steady').find((q) => dist2(m, q) > 0.01)
    if (m.detour) return m.detour
  }
  return null
}
// Compare a handful of local positions in each person's own sector. A
// watcher values a firing lane. A pinned soldier values a blocked lane.
function shelter(s, u, m, t, hide) {
  let best = null,
    score = m.cover + 0.05
  for (let k = 0; k < 6; k++) {
    const a = m.bias * 3 + (k * Math.PI) / 3
    const reach = k % 2 ? 1.45 : 0.88
    const q = { x: m.x + Math.cos(a) * reach, z: m.z + Math.sin(a) * reach }
    if (dist2(u, q) > 10 || !s.nav.clear(m, q, radius)) continue
    const cover = s.nav.cover(q, t)
    let value = cover
    if (t && !s.nav.los(q, t)) value += hide ? 0.42 : -0.76
    if (value <= score) continue
    if (
      u.members.some(
        (p) =>
          p !== m && p.hp > 0 && (dist2(p, q) < 0.42 || (p.destination && dist2(p.destination, q) < 0.3)),
      )
    )
      continue
    score = value
    best = q
  }
  return best
}
function availablePatient(u, c) {
  return (
    c.side === u.side &&
    c.source === u.id &&
    !c.dead &&
    !c.stable &&
    !c.compress &&
    !c.evacuated &&
    c.carrierId == null &&
    (c.responding == null || c.enRoute === true) &&
    dist2(c, u) < 11
  )
}
function tryAid(s, u, m, t) {
  // One nearby survivor can dress a squadmate while a second keeps watch.
  // Continue first aid while a medic is en route. Yield on arrival.
  if (
    u.n < 2 ||
    u.service ||
    u.nodeJob ||
    u.constructId ||
    u.carry ||
    u.firing ||
    u.action?.hands === 2 ||
    u.suppression > 0.38 ||
    m.suppression > 0.38 ||
    m.fatigue > 0.82 ||
    (t && dist2(m, t) < 100) ||
    s.orders[u.side].mission === 'withdraw'
  )
    return false
  if (u.members.some((p) => p !== m && p.hp && p.mode === 'aid')) return false
  const c = s.casualties.find((c) => availablePatient(u, c) && dist2(m, c) < 7 && s.nav.clear(m, c, radius))
  if (!c) return false
  // The closest capable survivor responds. Low stamina, injury and leaving
  // an exposed sector unattended can make another survivor a better choice.
  if (m.aidId !== c.id) {
    const cost = (p) =>
      dist2(p, c) + p.fatigue * 1.7 + p.suppression * 2 + (100 - p.hp) / 60 + (p.targetId && p.ammo ? 2 : 0)
    const value = cost(m)
    for (const p of u.members) {
      if (
        p === m ||
        !p.hp ||
        p.suppression > 0.38 ||
        p.fatigue > 0.82 ||
        p.firing ||
        p.morale < 0.25 ||
        s.t - p.lastHit < 0.8 ||
        dist2(p, c) >= 7 ||
        !s.nav.clear(p, c, radius) ||
        (p.targetId && p.memory && dist2(p, p.memory) < 100)
      )
        continue
      if (cost(p) < value || (cost(p) === value && p.id < m.id)) return false
    }
  }
  if (m.aidId !== c.id) {
    m.aidId = c.id
    m.aidTime = 0
    entry(
      s,
      u,
      m,
      'team',
      '就地急救',
      c.enRoute ? '救护分队赶来途中' : '本组伤员尚无人接手',
      '同伴警戒',
      'aid-' + c.id,
    )
  }
  m.destination = dist2(c, m) > 0.7 ? { x: c.x, z: c.z } : null
  m.yaw = angle(m, c)
  intent(m, 'aid', m.destination ? '接近伤员' : '就地急救', '同组队员负伤 · 暂停射击')
  return true
}
function dress(s, u, m, dt) {
  const c = s.casualties.find((p) => p.id === m.aidId)
  if (
    !c ||
    !availablePatient(u, c) ||
    m.suppression > 0.46 ||
    u.suppression > 0.38 ||
    u.action?.hands === 2
  ) {
    m.nextThink = 0
    return
  }
  if (dist2(c, m) > 1 || !s.nav.clear(m, c, radius)) return
  m.aidTime += dt * m.training * (1 - 0.3 * m.fatigue)
  if (m.aidTime < 3.6) return
  const stock = s.resources[u.side]
  if (stock.med) {
    stock.med--
    c.stable = true
  } else c.compress = true
  entry(
    s,
    u,
    m,
    'success',
    '就地急救',
    c.stable ? '消耗医疗品 1' : '药品不足，临时压迫',
    c.stable ? '止血完成 · 等待后送' : '减缓失血 · 等待后送',
    'aid-' + c.id,
  )
  m.aidId = null
  m.nextThink = 0
}
function decide(s, u, m, rank, moving) {
  const t = m.targetId ? s.units[m.targetId - 1] : null
  const last = m.destination
  const contact = t || m.memory
  const peer = m.partnerId && u.members.find((p) => p.id === m.partnerId)
  m.nextThink = s.t + 0.24 + 0.22 * m.bias + 0.09 * m.suppression + 0.08 * m.fatigue
  m.destination = null
  const a = u.action
  const operator =
    rank === 0 ||
    (rank === 1 && (u.carry === 'stretcher' || (u.job === 'load' && u.service?.mode === 'stretcher')))
  const far = dist2(u, m) > 10
  const handling = u.carry || a?.hands === 2 || a?.id === 'melee' || (u.job === 'construct' && u.work > 0)
  m.yaw = contact ? angle(m, contact) : u.fileHeading + m.sector
  if (handling && operator) {
    m.destination = moving || far || u.carry ? follow(s, u, m, rank) : null
    m.yaw = u.yaw
    return intent(
      m,
      a?.id === 'melee' ? 'melee' : 'work',
      cards[a?.id]?.name || u.state,
      a?.reason || u.reason || '执行任务',
    )
  }
  if (m.firing) return intent(m, 'fire', '开火', '完成本轮射击')
  if (!far && t && dist2(m, t) < 12) {
    return intent(m, 'aim', '近距自卫', m.ammo ? '威胁接近 · 等待射界' : '个人弹药耗尽 · 近距警戒')
  }
  if (far) {
    m.destination = follow(s, u, m, rank)
    return intent(m, 'move', '归队', '重新接近本组')
  }
  const keepStep = last && dist2(m, last) > 0.02 && dist2(u, last) < 10 && s.nav.clear(m, last, radius)
  if (m.suppression > 0.6 || m.morale < 0.25 || s.t - m.lastHit < 0.8) {
    if (m.mode === 'seek' && keepStep && s.t < m.seekUntil) m.destination = last
    else {
      m.destination = shelter(s, u, m, contact, true)
      m.seekUntil = s.t + 1.65
    }
    return intent(
      m,
      'seek',
      m.destination ? '寻找掩体' : '低姿隐蔽',
      m.morale < 0.25 ? '士气低落' : s.t - m.lastHit < 0.8 ? '中弹 · 暂避' : '受到火力压制',
    )
  }
  if (!moving && m.fatigue > 0.84) return intent(m, 'rest', '轮休', '体力不足 · 让同伴接替')
  if (!moving && s.casualties.length && tryAid(s, u, m, t)) return
  if (m.fileGuard && peer) {
    return intent(m, 'guard', '交替掩护', peer.name + ' 机动 · 保持射界')
  }
  // Do not abandon a lateral step halfway through because the next
  // staggered decision saw the muzzle clear for one frame.
  if (m.mode === 'shift' && t && s.t < m.shiftUntil && keepStep) {
    m.destination = last
    return intent(m, 'shift', '侧移换位', '先让出友军射线，再复核目标')
  }
  if (!moving && t && m.ammo && !handling && authorized(s, u, t, m) && blocked(s, u, m, t)) {
    if (!(m.checkLane > s.t)) {
      m.checkLane = s.t + 0.72 + 0.32 * m.bias
      m.destination = sideStep(s, u, m, t)
      if (m.destination) {
        m.shiftUntil = s.t + buddyRules.shift
        return intent(m, 'shift', '侧移换位', '同伴挡住射线 · 暂缓射击')
      }
    }
    return intent(m, 'guard', '等待净空', '射线受阻且无安全换位点 · 保留弹药')
  }
  if (moving) {
    m.destination = follow(s, u, m, rank)
    if (a?.id === 'reverse')
      return intent(m, 'move', '倒退转移', contact ? '观察威胁方向 · 逐步撤出' : '保持朝向 · 避免转身暴露')
    const bound = !!(t || peer || a?.id === 'bound' || u.drill?.mode === 'bound')
    return intent(
      m,
      bound ? 'bound' : 'move',
      bound ? '短跃进' : '跟进',
      peer
        ? peer.name + ' 掩护 · 先行'
        : t && u.exposedAdvance
          ? '缺少掩护 · 降速前出'
          : bound
            ? '交替转移'
            : '保持队形与通路',
    )
  }
  if (m.mode === 'seek' && keepStep && s.t < m.seekUntil) {
    m.destination = last
    return
  }
  if (t && m.ammo && m.cover < 0.28 && s.t >= (m.nextCover || 0)) {
    m.nextCover = s.t + 2.6 + m.bias
    m.destination = shelter(s, u, m, t, false)
    if (m.destination) {
      m.seekUntil = s.t + 1.45
      return intent(m, 'seek', '移向掩体', '寻找有射界的位置')
    }
  }
  if (t && m.ammo) {
    const watch =
      handling ||
      u.members.some(
        (p) =>
          p !== m &&
          p.hp &&
          (p.mode === 'aid' || p.mode === 'rest' || p.mode === 'shift' || p.mode === 'seek' || !p.ammo),
      )
    return intent(
      m,
      watch ? 'guard' : 'aim',
      watch ? '掩护' : '观察目标',
      handling ? '掩护同伴作业' : watch ? '掩护同伴 · 保持射界' : '本地目视 · 复核射界',
    )
  }
  if (m.memory && !t) {
    // Sweep about the last observed bearing. Do not follow the hidden unit.
    const age = s.t - m.memory.at
    m.yaw += Math.sign(m.sector) * Math.sin(age * (2.1 + m.bias)) * Math.min(0.46, age * 0.18)
    return intent(m, 'check', '复查方位', '目视中断 · 复查最后方位，禁止盲射')
  }
  if (handling || u.service || u.constructId || u.nodeJob || u.drill?.mode === 'guard') {
    return intent(m, 'guard', '外围警戒', '同组队员作业中')
  }
  const helper = u.members.find((p) => p.hp && p.mode === 'aid')
  return intent(
    m,
    'watch',
    helper ? '掩护急救' : '分区观察',
    helper ? helper.name + ' 正在救护 · 警戒本侧' : m.ammo ? '警戒本侧视野' : '个人弹药耗尽 · 观察通报',
  )
}

function walk(s, u, m, rank, dt, nearby) {
  if (m.mode === 'move' || m.mode === 'bound' || (m.mode === 'work' && m.destination))
    m.destination = follow(s, u, m, rank)
  const q = m.destination
  m.moving = false
  if (!q) return
  const gap = Math.sqrt(dist2(m, q))
  if (gap < 0.09) return
  const lag = dist2(u, m) > 7
  const pace = lag
    ? 4.8
    : m.mode === 'bound'
      ? 3.9
      : m.mode === 'seek'
        ? 1.8
        : m.mode === 'shift'
          ? 1.52
          : 3.35
  const wound = 1 - clamp((90 - m.hp) / 90) * (lag ? 0.22 : 0.38)
  const speed = pace * m.speed * wound * (1 - m.fatigue * 0.18 - u.load * 0.11 - 0.2 * m.suppression)
  const step = Math.min(1, (speed * dt) / gap)
  const next = stepAside(s, m, { x: m.x + (q.x - m.x) * step, z: m.z + (q.z - m.z) * step }, nearby, lag)
  if (!next) {
    m.state = '避让同伴'
    return
  }
  if (!s.nav.clear(m, next, radius)) {
    m.nextThink = 0
    m.destination = null
    return
  }
  if (u.action?.id === 'reverse') {
    if (!m.targetId && !m.memory) m.yaw = u.yaw
  } else if ((!m.targetId && !(m.memory && m.mode === 'seek')) || m.mode === 'bound') m.yaw = angle(m, next)
  m.x = next.x
  m.z = next.z
  m.moving = true
}

function adjust(s, u, m, dt) {
  const stress = u.suppression * (1 - 0.36 * m.cover)
  m.suppression = clamp(m.suppression + (stress - m.suppression) * dt * (m.suppression > stress ? 0.54 : 2))
  m.morale = clamp(
    m.morale + dt * (0.09 * (u.morale - m.morale) - 0.013 * m.suppression + 0.001 * (m.training - 1)),
  )
  m.fatigue = clamp(
    m.fatigue +
      dt *
        ((m.moving
          ? 0.006 + 0.003 * u.load + (m.mode === 'bound' ? 0.005 : 0) + (100 - m.hp) * 0.00006
          : m.mode === 'rest'
            ? -0.036
            : m.firing
              ? 0.002
              : -0.006) +
          0.04 * (u.fatigue - m.fatigue)),
  )
  m.posture = m.firing
    ? 'fire'
    : m.mode === 'work'
      ? u.action?.pose || 'crouch'
      : m.mode === 'melee'
        ? 'low'
        : m.suppression > 0.65 || u.action?.id === 'lowCrawl'
          ? 'crawl'
          : m.moving
            ? m.mode === 'shift' ||
              (m.mode === 'seek' && !!m.memory) ||
              m.suppression > 0.3 ||
              u.action?.id === 'reverse' ||
              u.action?.id === 'trench'
              ? 'low'
              : 'walk'
            : m.targetId ||
                m.mode === 'check' ||
                m.cover > 0.25 ||
                m.mode === 'aid' ||
                m.mode === 'rest' ||
                m.mode === 'seek'
              ? 'crouch'
              : 'idle'
}
export function thinkMembers(s, u, dt = 0.1) {
  if (!current(s, u)) return
  const moving = track(u)
  const action = u.action?.id
  // Observe from the positions at the beginning of the tick. Signal the
  // handover before anyone moves to keep soldier ordering from moving a
  // firing lane across a teammate during the very same decision pass.
  let rank = 0
  for (const m of u.members) {
    if (!m.hp) continue
    m.firing = s.t - m.lastShot < 0.28
    const acting =
      m.assigned !== action ||
      m.rank !== rank ||
      m.firing ||
      m.inMotion !== moving ||
      (m.mode === 'fire' && !m.firing) ||
      (m.memory && m.memory.until <= s.t) ||
      (m.targetId && !u.seen.includes(m.targetId)) ||
      (m.aidId != null && !s.casualties.some((c) => c.id === m.aidId && availablePatient(u, c)))
    if (acting) m.nextThink = 0
    if (s.t >= m.nextThink) observe(s, u, m)
    rank++
  }
  team(s, u, moving, entry, authorized)
  rank = 0
  let active = moving
  for (const m of u.members) {
    if (!m.hp) continue
    if (s.t >= m.nextThink) {
      const previous = m.mode
      if (m.memory?.at !== s.t && m.targetId) observe(s, u, m)
      decide(s, u, m, rank, moving)
      m.lastDecision = s.t
      m.assigned = action
      m.rank = rank
      m.inMotion = moving
      if (m.aidId != null && m.mode !== 'aid') {
        const c = s.casualties.find((p) => p.id === m.aidId)
        const relief = c?.responding != null && !c.enRoute
        entry(
          s,
          u,
          m,
          relief ? 'team' : 'interrupt',
          '就地急救',
          relief ? '救护分队到场' : '作业条件改变',
          relief ? '让出位置 · 转入警戒' : '保留医疗物资 · 重新评估',
          'aid-' + m.aidId,
        )
        m.aidId = null
      }
      if (previous !== m.mode && ['shift', 'check'].includes(m.mode) && !(m.laneLog > s.t)) {
        entry(
          s,
          u,
          m,
          'action',
          m.state,
          m.reason,
          m.mode === 'check' ? '等待重新确认' : '换位后复核',
          u.drill?.chain,
        )
        m.laneLog = s.t + 12
      }
      if (previous !== m.mode && ['seek', 'guard', 'bound', 'rest'].includes(m.mode) && !(m.logAfter > s.t)) {
        entry(
          s,
          u,
          m,
          'action',
          m.state,
          m.reason,
          m.targetId ? '保持目视' : '按本地条件判断',
          m.partnerId ? u.fileTeam?.chain : u.drill?.chain,
        )
        m.logAfter = s.t + 24
      }
    }
    if (m.destination || m.mode === 'move' || m.mode === 'bound') active = true
    rank++
  }
  const nearby = active ? neighbours(s, u) : null
  for (const m of u.members) {
    if (!m.hp) continue
    walk(s, u, m, m.rank, dt, nearby)
    if (m.mode === 'aid') dress(s, u, m, dt)
    adjust(s, u, m, dt)
  }
}
