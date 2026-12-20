// The responding team holds the job. Another team can take over after a loss.
// Distances use world metres, the clock uses simulation seconds.
export const SUPPORT = {
  transport: {
    drag: { label: '低姿拖拽', speed: 1.08, load: 26, drain: 0.009, lift: 1.1 },
    rope: { label: '绳索拖拽', speed: 1.24, load: 21, drain: 0.007, lift: 1.5 },
    back: { label: '背负后送', speed: 1.97, load: 43, drain: 0.014, lift: 2.4 },
    shoulder: { label: '肩扛后送', speed: 1.77, load: 49, drain: 0.016, lift: 2.2 },
    stretcher: { label: '双人担架', speed: 2.08, load: 33, drain: 0.009, lift: 2.8 },
  },
  triage: { stabilize: 2.8, shelter: 4, recheck: 2.4, carryLimit: 1 },
  salvage: {
    inspect: 2.8,
    clear: 3.6,
    isolate: 2.1,
    field: 5.5,
    identify: 2.1,
    rig: 2.5,
    towSpeed: 1.47,
    patch: 0.72,
  },
  queueInterval: 0.64,
  retry: 6,
  warningInterval: 12,
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const point = (a) => ({ x: a.x, z: a.z })
const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))
// Stable properties survive interruption and do not consume the combat RNG stream.
function prop(key, seed = 0) {
  let n = 173 + seed
  for (let c of String(key)) n = (Math.imul(n, 16777619) ^ c.charCodeAt(0)) >>> 0
  return (Math.imul(n ^ (n >>> 16), 2246822519) >>> 0) / 4294967296
}
const team = (s, u) => s.units.filter((v) => v.side === u.side && v.n > 0 && !v.disabled && !v.wreck)
const field = (s, u) => s.bases[u.side]
const rsrc = (s, u) => s.resources[u.side]
const orders = (s, u) => s.orders[u.side]
const vehicle = (v) => v.role === 'apc' || v.role === 'tow' || v.role === 'supply'
const medic = (u) => u.role === 'medic'
const foot = (u) => ['rifle', 'scout', 'reserve', 'mg'].includes(u.role)
const evac = (u) => u.carry || u.towId != null
const getTask = (s, u) =>
  (u.service?.kind === 'vehicle' ? s.units : s.casualties).find((x) => x.id === u.assistId)
function note(s, u, key, text, level = 0, gap = SUPPORT.warningInterval) {
  u.serviceLog ??= {}
  if (s.t < (u.serviceLog[key] ?? -1)) return
  u.serviceLog[key] = s.t + gap
  s.log(u.side, u.name + ' · ' + text, level)
}
function action(u, job, state, reason, progress = 0) {
  u.job = job
  u.state = state
  u.reason = reason
  u.work = clamp(progress)
}
function burden(u, extra) {
  const baseline = clamp(u.load - (u.serviceLoad || 0))
  u.serviceLoad = clamp(extra, 0, 1 - baseline)
  u.load = baseline + u.serviceLoad
}
function release(s, u, retry = 0) {
  const target = getTask(s, u)
  if (target) {
    if (target.responding === u.id) {
      target.responding = null
      if (u.service.kind === 'vehicle') target.servicing = false
    }
    if (target.carrierId === u.id) target.carrierId = null
    if (target.towedBy === u.id) target.towedBy = null
  }
  if (retry > 0) u.retryService = { id: u.assistId, kind: u.service.kind, until: s.t + retry }
  u.towId = null
  u.carry = null
  u.service = null
  u.work = 0
  u.job = null
  u.assistId = null
  u.serviceCheck = s.t + 0.5
  burden(u, 0)
}
// Bleeding is based on the casualty, never on the role or side of its rescuer.
export function updateSupport(s, dt) {
  for (const u of s.units)
    if (u.service) {
      const j = u.service
      if (
        u.n < 1 ||
        u.disabled ||
        u.wreck ||
        (!evac(u) && (orders(s, u).mission === 'withdraw' || s.t - j.last > 1.5))
      ) {
        release(s, u)
      }
    }
  for (const c of s.casualties) {
    if (c.evacuated || c.dead) continue
    if (c.bleed == null) {
      c.severity = prop('severity' + c.id, s.stage)
      c.bleed = 135 - 67 * c.severity
      c.shock = c.severity > 0.6
    }
    if (c.stable) continue
    c.bleed -= dt * (c.compress ? 0.22 : 1)
    if (c.bleed <= 0) {
      c.dead = true
      c.diedAt = s.t
      const stats = s.stats[c.side]
      stats.killed++
      stats.wounded = Math.max(0, stats.wounded - 1)
      s.log(c.side, '后送超时 · 伤员失血，未能救回', 1)
    }
  }
}
function contacts(s, u, p) {
  let threat = null,
    range = 1e3
  for (const id of u.seen || []) {
    const local = s.units[id - 1]
    if (!local || local.disabled || local.side === u.side || !local.n) continue
    const d = dist(p, local)
    if (d < range && d < 23 && s.nav.los(p, local)) {
      threat = local
      range = d
    }
  }
  for (const e of s.intel[u.side]) {
    if (e.disabled || e.confidence < 0.4 || s.t - e.time > 7) continue
    const d = dist(p, e)
    if (d > range || d > 23 || (u.link < 0.32 && dist(u, e) > 12)) continue
    if (!s.nav.los(p, e)) continue
    range = d
    threat = e
  }
  return { threat, range }
}
function seen(s, u, v, allies) {
  if (v.side === u.side && !v.abandoned) return u.link > 0.28 || dist(u, v) < 16
  if (dist(u, v) < 14 && s.nav.los(u, v)) return true
  if (u.link < 0.35) return false
  return (
    s.intel[u.side].some((e) => e.id === v.id && e.confidence > 0.5 && s.t - e.time < 9) ||
    allies.some((a) => a.link > 0.32 && dist(a, v) < (a.role === 'scout' ? 26 : 16) && s.nav.los(a, v))
  )
}
function blocked(s, u, v, kind) {
  const r = u.retryService
  return v.responding != null || (r && r.kind === kind && r.id === v.id && r.until > s.t)
}
function pickJob(s, u) {
  const o = orders(s, u),
    base = field(s, u),
    allies = team(s, u),
    stock = rsrc(s, u)
  const aid = o.priority === 'medical' || s.doctrine[u.side] === 'preserve'
  const sector = s.groupFor?.(u) || s.sectors?.[u.side]?.support || o
  const salvage = o.priority === 'loot' || sector.mission === 'recover' || sector.mission === 'capture'
  const repairOrder = sector.mission === 'repair'
  const technical = repairOrder || ['recover', 'capture'].includes(sector.mission)
  const tend = medic(u) || u.role === 'engineer' || foot(u)
  let best = null
  function offer(kind, obj, score) {
    if (!best || best.score < score) best = { kind, obj, score }
  }
  if (tend) {
    const hasMedic = allies.some((m) => medic(m))
    for (const c of s.casualties) {
      if (c.evacuated || c.carrierId != null) continue
      const d = dist(c, u)
      if (c.side === u.side && !c.dead) {
        if (blocked(s, u, c, 'wound') || (d > 14 && u.link < 0.25)) continue
        if (!medic(u)) {
          const canUnload = aid && u.cargo > 0 && u.load - u.cargo * 0.026 <= 0.71
          if (
            (!aid && hasMedic) ||
            d > (aid ? 9 : 5) ||
            (u.load > 0.71 && !canUnload) ||
            u.n < 2 ||
            u.role === 'scout'
          )
            continue
          if (contacts(s, u, c).range < 15) continue
          if (allies.some((a) => medic(a) && !a.service && dist(a, c) < d + 6)) continue
        }
        const urgency = c.stable ? 4 : Math.max(12, 52 - (c.bleed ?? 90) * 0.38)
        offer('wound', c, (medic(u) ? 120 : aid ? 94 : 58) + urgency - d * 0.95)
      } else if (
        c.dead &&
        !c.looted &&
        o.salvage &&
        !medic(u) &&
        d < (salvage ? 7 : 3.1) &&
        u.load < 0.75 &&
        u.suppression < 0.22 &&
        u.ammo < u.maxAmmo &&
        (salvage || u.ammo <= u.maxAmmo * 0.36) &&
        !blocked(s, u, c, 'loot') &&
        s.nav.los(u, c) &&
        contacts(s, u, c).range > 17
      ) {
        offer('loot', c, 30 - d)
      }
    }
  }
  if (u.role === 'tow' || u.role === 'engineer') {
    for (const v of s.units) {
      if (!vehicle(v) || u === v || v.wreck || v.towedBy != null || blocked(s, u, v, 'vehicle')) continue
      const enemy = v.side !== u.side
      if (enemy && (!o.salvage || !v.disabled)) continue
      if (!v.disabled && (v.hp >= (repairOrder ? 82 : o.priority === 'repair' ? 68 : 55) || v.moving)) continue
      if (!seen(s, u, v, allies)) continue
      if (!o.forward && dist(base, v) > 20) continue
      const prepared = v.checked === u.side
      const towReady = prepared && v.recover && stock.fuel >= 4 && dist(base, v) > 8
      if (u.role === 'tow') {
        if (!towReady) continue
      } else if (towReady && allies.some((a) => a.role === 'tow' && a !== v)) continue
      const unavailable = costs(s, u, v)
      if (unavailable) {
        note(s, u, 'short', unavailable + ' · 已标记待修点', 0, 45)
        continue
      }
      if (enemy && !salvage && dist(v, base) > dist(base, s.objective) + 10) continue
      const worth = enemy
        ? sector.mission === 'capture'
          ? 200
          : salvage
            ? 170
            : 85
        : repairOrder
          ? 200
          : o.priority === 'repair'
            ? 177
            : 104
      offer(
        'vehicle',
        v,
        worth -
          dist(u, v) * 0.71 +
          (v.disabled ? 10 : 0) +
          (prepared ? 14 : 0) -
          (technical ? dist(sector.goal, v) * (sector.mission === 'recover' ? 0.55 : 2.1) : 0),
      )
    }
  }
  return best
}
function assign(s, u) {
  const plan = pickJob(s, u)
  if (!plan) return false
  const { obj, kind } = plan
  if (dist(u, obj) > 10 && !s.bandwidth(u.side)) {
    action(u, null, '支援排队', '指挥链繁忙 · 等待同步')
    return true
  }
  u.service = { kind, last: s.t, elapsed: 0, start: s.t, position: point(u), moved: s.t }
  u.assistId = obj.id
  obj.responding = u.id
  if (kind === 'wound' && u.load > 0.64 && u.cargo > 0) {
    const dropped = Math.min(u.cargo, u.ammo)
    u.ammo -= dropped
    u.cargo -= dropped
    u.load = clamp(u.load - 0.026 * dropped)
    note(s, u, 'unload', '伤员优先 · 放弃 ' + dropped + ' 份战利弹药')
  }
  if (kind === 'vehicle') {
    const label =
      u.role === 'tow' ? '拖救已排险车辆' : u.side !== obj.side ? '接近弃车 · 等待检查排爆' : '转入故障诊断'
    note(s, u, 'dispatch', label)
  }
  return true
}
function go(s, u, p, speed, dt) {
  const j = u.service
  const result = s.nav.move(u, p, speed * (1 - 0.24 * u.fatigue - 0.14 * u.load), dt)
  if (dist(u, j.position) > 0.65) {
    j.moved = s.t
    j.position = point(u)
  } else if (s.t - j.moved > 11) {
    note(s, u, 'stuck', '通路受阻 · 标记位置后重新选路', 1)
    if (u.role === 'tow') {
      const target = getTask(s, u)
      if (target) target.recover = false
    }
    release(s, u, SUPPORT.retry)
  }
  return result
}
function timed(s, u, dt, job, text, reason, seconds) {
  const j = u.service
  if (j.phase !== job) {
    j.phase = job
    j.elapsed = 0
  }
  j.elapsed += dt * (1 - 0.42 * u.suppression - 0.18 * u.fatigue)
  j.moved = s.t
  action(u, job, text, reason, j.elapsed / seconds)
  return j.elapsed >= seconds
}
// Threat assessment uses aged reports and local suppression. A blocked call for
// smoke falls back to cover; a carrier never drops a patient just to fire.
function safety(s, u, p, dt) {
  const j = u.service
  if (j.wait && j.wait > s.t) {
    action(u, null, '隐蔽待机', '等候掩护 · 工序暂缓')
    j.moved = s.t
    if (j.shelter && dist(u, j.shelter) > 1) go(s, u, j.shelter, 1.8, dt)
    return false
  }
  const { range, threat } = contacts(s, u, p)
  if (dist(u, p) > 16 && range > 4 && u.suppression < 0.35) return true
  const risk = u.suppression > 0.53 || range < (j.kind === 'wound' ? 9 : 12)
  if (!risk) return true
  if (j.kind === 'loot') {
    release(s, u, 8)
    return false
  }
  const protectedBySmoke = s.smokes.some((a) => a.end > s.t && dist(a, p) < a.r)
  if (
    !protectedBySmoke &&
    u.link > 0.36 &&
    u.suppression < 0.8 &&
    s.t > (u.lastAidSmoke ?? -40) + 18 &&
    dist(u, p) < 16
  ) {
    if (s.smoke(u, p)) {
      u.lastAidSmoke = s.t
      note(s, u, 'cover', '作业点暴露 · 友军烟幕掩护')
      return true
    }
  }
  if (u.suppression < 0.78 && (protectedBySmoke || (range > 5 && dist(u, p) < 2 && j.kind === 'wound')))
    return true
  if (j.kind === 'vehicle') p.servicing = false
  if ((j.waits = (j.waits || 0) + 1) > 3 || u.suppression > 0.87) {
    note(s, u, 'defer', '压制过强 · 标记后转移', 1)
    release(s, u, 9)
    return false
  }
  j.wait = s.t + 2.6
  j.shelter = s.nav.seek(u, u, threat || s.objective, SUPPORT.triage.shelter)
  action(u, null, '中止作业', '火力威胁 · 转入掩体')
  note(s, u, 'risk', '威胁未解除 · 等待安全窗口')
  return false
}
// Choose transport only at pickup or after a covered halt. The price of a
// litter is a second bearer. A heavily loaded rescuer has to pull instead.
function transport(s, u, c, j) {
  const atRisk = !j.rechecked && (u.suppression > 0.3 || contacts(s, u, c).range < 15)
  const spent = u.fatigue > 0.66 || u.load > 0.64
  if (atRisk || spent) return c.shock || spent ? 'rope' : 'drag'
  if (medic(u) && u.n >= 2 && c.shock && c.stable && u.load < 0.56) return 'stretcher'
  if (u.load + SUPPORT.transport.shoulder.load / 100 > SUPPORT.triage.carryLimit) return 'rope'
  if (c.severity < 0.45 && !c.shock) return 'back'
  return 'shoulder'
}
function rescue(s, u, c, dt) {
  const j = u.service
  const dress = SUPPORT.triage
  const base = field(s, u)
  if (c.dead || c.evacuated) {
    release(s, u)
    return false
  }
  const supplies = rsrc(s, u)
  if (!u.carry) {
    if (!safety(s, u, c, dt)) return true
    if (dist(u, c) > 1.65) {
      const risk = u.suppression > 0.21 || contacts(s, u, c).range < 16
      action(
        u,
        'treat',
        risk ? '低姿接近' : '接应伤员',
        c.stable ? '已止血 · 接替后送' : '检伤窗口 ' + Math.ceil(c.bleed || 0) + ' 秒',
      )
      go(s, u, c, risk ? 1.65 : 2.85, dt)
      return true
    }
    u.yaw = Math.atan2(c.x - u.x, c.z - u.z)
    if (j.recheck) {
      if (timed(s, u, dt, 'treat', '掩体内换手', '复检出血 · 重绑背带', dress.recheck)) {
        j.recheck = false
        u.fatigue = clamp(u.fatigue - 0.33)
      }
      return true
    }
    if (!c.stable && !c.compress) {
      const kit = supplies.med > 0
      const duration = dress.stabilize * (medic(u) ? 1 : 1.68) * (kit ? 1 : 1.3)
      if (
        timed(
          s,
          u,
          dt,
          'treat',
          kit ? '止血与固定' : '加压包扎',
          kit ? '检伤分类 · 消耗 1 医疗' : '医疗耗尽 · 临时减缓失血',
          duration,
        )
      ) {
        if (kit) {
          supplies.med--
          c.stable = true
        } else c.compress = true
      }
      return true
    }
    if (!j.mode) j.mode = transport(s, u, c, j)
    if (j.mode === 'stretcher' && u.n < 2) j.mode = 'rope'
    const m = SUPPORT.transport[j.mode]
    if (!timed(s, u, dt, 'load', '蹲姿固定', m.label + ' · 双手占用', m.lift)) return true
    u.carry = j.mode
    c.carrierId = u.id
    burden(u, m.load / 100)
    note(s, u, 'lift', m.label + ' · 转向后送点', 0, 6)
    j.leg = point(u)
    if (['rope', 'drag'].includes(j.mode) && !j.rechecked && dist(u, base) > 13) {
      const r = Math.max(1, dist(u, base))
      j.stop = s.nav.seek(
        u,
        { x: u.x + (8 * (base.x - u.x)) / r, z: u.z + (8 * (base.z - u.z)) / r },
        contacts(s, u, u).threat,
        4,
      )
    }
  }
  if (u.carry === 'stretcher' && u.n < 2) {
    u.carry = 'rope'
    j.mode = 'rope'
    burden(u, SUPPORT.transport.rope.load / 100)
    note(s, u, 'change', '担架人手不足 · 改用拖带', 1)
  }
  if (dist(u, base) < 5.6) {
    if (!timed(s, u, dt, 'recover', '转交救护站', '卸载与复检', 1.8)) return true
    c.evacuated = true
    c.stable = true
    s.stats[u.side].evacuated++
    u.morale = clamp(u.morale + 0.11)
    u.fatigue = clamp(u.fatigue - 0.24)
    s.log(u.side, u.name + ' · 伤员已移交，累计后送 ' + s.stats[u.side].evacuated + ' 人')
    release(s, u)
    return true
  }
  if (
    !j.stop &&
    !j.rechecked &&
    u.fatigue > 0.81 &&
    dist(j.leg, u) > 10 &&
    dist(u, base) > 12 &&
    u.cover > 0.33
  )
    j.stop = point(u)
  if (j.stop && dist(j.stop, u) < 2) {
    action(u, 'treat', '掩体内换手', '复检出血 · 重绑背带')
    u.carry = null
    c.carrierId = null
    c.x = u.x
    c.z = u.z
    j.recheck = true
    j.rechecked = true
    j.stop = null
    j.mode = null
    j.phase = null
    burden(u, 0)
    return true
  }
  const method = SUPPORT.transport[u.carry]
  if (u.suppression > 0.62 && s.t > (u.lastAidSmoke ?? -40) + 18 && s.smoke(u, u)) u.lastAidSmoke = s.t
  u.fatigue = clamp(u.fatigue + method.drain * dt)
  action(
    u,
    'carry',
    method.label,
    j.stop ? '先入掩体复检' : '距救护站 ' + Math.round(dist(u, base)) + ' 米 · 禁止射击',
    1 - dist(u, base) / Math.max(1, dist(j.leg, base)),
  )
  go(s, u, j.stop || base, method.speed, dt)
  c.x = u.x
  c.z = u.z
  return true
}
// Field recovery of limited, compatible ammunition. A pack is not an abstract
// score: only the rounds that fit into the carrier's load are recovered.
function loot(s, u, c, dt) {
  const j = u.service
  if (c.looted || !c.dead || !orders(s, u).salvage || !safety(s, u, c, dt)) {
    if (u.service) release(s, u, 4)
    return false
  }
  if (dist(c, u) > 1.7) {
    action(u, 'salvage', '靠近遗弃装备', '需要近距检查')
    go(s, u, c, 1.85, dt)
    return true
  }
  const hostile = c.side !== u.side
  if (!j.inspected) {
    if (timed(s, u, dt, 'inspect', '检查携行具', '核验弹种、排除危险', hostile ? 2.7 : 1.6)) {
      j.inspected = true
      if (hostile && prop('ammo' + c.id, s.stage) < 0.33) {
        note(s, u, 'ammoType', '弹种不兼容 · 放弃携带')
        c.looted = true
        release(s, u)
      }
    }
    return true
  }
  if (timed(s, u, dt, 'salvage', '分配备用弹匣', '余量受携行上限约束', 1.3)) {
    const found = Math.min(Math.floor((0.91 - u.load) / 0.026), hostile ? 6 : 4)
    const n = Math.max(0, Math.min(found, u.maxAmmo - u.ammo))
    if (n) {
      c.looted = true
      u.ammo += n
      u.cargo += n
      u.load = clamp(u.load + n * 0.026)
      s.stats[u.side].loot += n
      note(s, u, 'loot', '验收弹药 +' + n + ' · 携行负担增加')
      release(s, u)
    } else release(s, u, 24)
  }
  return true
}
function depot(s, u) {
  const b = field(s, u)
  return s.nav.free({ x: b.x + (u.side ? 3 : -3), z: b.z + (u.side ? -4 : 4) }, 1.8)
}
function towStation(s, u, v) {
  // A hitch must be reachable without routing the truck through its load.
  let score = Infinity,
    chosen
  const base = depot(s, u)
  for (let i = 0; i < 16; i++) {
    const x = v.x + 5.85 * Math.cos((i * Math.PI) / 8),
      z = v.z + 5.85 * Math.sin((i * Math.PI) / 8)
    const p = { x, z }
    if (!s.nav.clear(p, p, 1.75) || !s.nav.los(p, v, true)) continue
    const cost = dist(p, u) + 1.5 * dist(base, p) + (s.nav.clear(u, p, 1.46) ? 0 : 5)
    if (cost < score) {
      score = cost
      chosen = p
    }
  }
  return chosen || s.nav.free(v, 1.75)
}
// The vehicle follows the truck's actual tyre path. The drawbar length is
// measured along the polyline and the trailer never takes a corner shortcut.
function drawbar(s, u, v) {
  const path = u.service.trail
  if (dist(path.at(-1), u) > 0.1) path.push(point(u))
  let remain = 6.4
  for (let i = path.length - 1; i > 0; i--) {
    const a = path[i],
      b = path[i - 1],
      d = dist(a, b)
    if (d < remain) {
      remain -= d
      continue
    }
    v.yaw = Math.atan2(a.x - b.x, a.z - b.z)
    v.x = a.x + ((b.x - a.x) * remain) / d
    v.z = a.z + ((b.z - a.z) * remain) / d
    if (i > 1) path.splice(0, i - 1)
    return
  }
}
function recover(s, u, v, dt) {
  const j = u.service,
    f = SUPPORT.salvage,
    stock = rsrc(s, u)
  if (u.towId == null) {
    if (!safety(s, u, v, dt)) return true
    if (!j.hitch) j.hitch = towStation(s, u, v)
    if (dist(u, v) > 6.7 || dist(j.hitch, u) > 1.4) {
      action(u, 'recover', '接近拖救点', '工兵已解除危险')
      go(s, u, j.hitch, 3.4, dt)
      return true
    }
    if (stock.fuel < 2) {
      release(s, u, 10)
      return false
    }
    if (!timed(s, u, dt, 'tow', '挂接拖车', '封存车载弹药 · 锁定牵引架', f.rig)) return true
    u.towId = v.id
    v.towedBy = u.id
    j.trail = [point(v), point(u)]
    j.depot = depot(s, u)
    j.initial = dist(u, j.depot)
    stock.fuel -= 2
    s.log(u.side, u.name + ' · 牵引返场，消耗 2 燃料')
  }
  if (dist(u, j.depot) > 2.8) {
    action(u, 'tow', '拖曳回收', '返回后方修理点 · 低速转弯', 1 - dist(u, j.depot) / Math.max(j.initial, 1))
    go(s, u, j.depot, f.towSpeed, dt)
    if (u.service) drawbar(s, u, v)
    return true
  }
  if (!timed(s, u, dt, 'recover', '移交修理点', '解除挂接 · 复核车体', 1.6)) return true
  v.recover = false
  v.atDepot = true
  v.towedBy = null
  u.towId = null
  v.servicing = true
  s.log(u.side, u.name + ' · 已拖抵修理点，转入整备')
  j.inShop = true
  return true
}
function parts(v, u) {
  return 1 + Number(v.side !== u.side || v.hp < 24)
}
function costs(s, u, v) {
  const r = rsrc(s, u)
  if (r.parts < parts(v, u)) return '缺少兼容备件'
  if (r.fuel < (v.disabled ? 2 : 1)) return '燃料不足'
  if ((v.abandoned || u.side !== v.side) && !s.reserveCrew[u.side]) return '后备乘员已分配'
  return ''
}
function repair(s, u, v, dt) {
  const j = u.service,
    o = orders(s, u),
    f = SUPPORT.salvage,
    stock = rsrc(s, u)
  const hostile = v.side !== u.side,
    foreign = hostile || v.abandoned
  if (
    v.wreck ||
    (hostile && !v.disabled) ||
    (!evac(u) && !j.inShop && ((!o.forward && dist(v, field(s, u)) > 20) || (hostile && !o.salvage)))
  ) {
    release(s, u)
    return false
  }
  if (u.role === 'tow' && !j.inShop) return recover(s, u, v, dt)
  if (!j.inShop) {
    if (!safety(s, u, v, dt)) return true
    if (dist(u, v) > 3.28) {
      if (!j.access || dist(j.target, v) > 1.65) {
        const d = dist(u, v) || 1
        const delta = v.disabled ? 2.48 : 2
        j.target = point(v)
        j.access = s.nav.free({ x: v.x + ((u.x - v.x) * delta) / d, z: v.z + ((u.z - v.z) * delta) / d }, 0.4)
      }
      action(u, null, '接近维修点', hostile ? '弃车待查 · 禁止直接使用' : '接近受损载具')
      go(s, u, j.access, 2.42, dt)
      return true
    }
    u.yaw = Math.atan2(v.x - u.x, v.z - u.z)
  }
  v.servicing = true
  if (v.checked !== u.side) {
    if (!j.inspected) {
      if (timed(s, u, dt, 'inspect', '检查车体', '诊断油路、结构与备件兼容性', f.inspect)) {
        j.inspected = true
        if (v.hazard == null) v.hazard = foreign || prop('hazard' + v.id, s.seed) < 0.35
        if (v.hazard) note(s, u, 'trap', '发现危险物 · 先排险再接车')
      }
      return true
    }
    if (v.hazard) {
      if (timed(s, u, dt, 'clear', '排爆与清理', '未爆物风险 · 需要掩护', f.clear)) {
        v.hazard = false
        if (s.rng() < 0.035 + 0.12 * u.suppression) {
          s.log(u.side, u.name + ' · 排险受伤，抢修暂缓', 1)
          s.fx('explosion', v, v, u.side)
          s.hit(u, 102)
          release(s, u, 5)
          return true
        }
      }
      return true
    }
    if (foreign && !j.isolated) {
      if (timed(s, u, dt, 'salvage', '隔离原车载电台', '解除跟踪 · 密封异制弹药', f.isolate)) {
        j.isolated = true
        if (!v.documents) {
          v.documents = true
          s.stats[u.side].loot++
          // A captured log can refresh old, already known reports. No enemy
          // position is read from the live roster to invent information.
          const record = s.intel[u.side].find((e) => !e.disabled && e.confidence < 0.65 && dist(e, v) < 30)
          if (record) {
            record.initial = clamp(record.initial + 0.18)
            record.source = '缴获文件复核'
          }
        }
      }
      return true
    }
    v.checked = u.side
    v.recover = v.disabled && dist(field(s, u), v) > 8 && (foreign || v.hp < 18)
    if (v.recover && stock.fuel >= 4 && team(s, u).some((a) => a.role === 'tow' && a !== v)) {
      s.log(u.side, u.name + ' · 排险完成，移交拖救组', 1)
      release(s, u)
      return true
    }
    if (v.recover) note(s, u, 'alternative', '无法拖救 · 降级为就地抢修', 1)
  }
  const missing = costs(s, u, v)
  if (missing) {
    note(s, u, 'short', missing + ' · 封存待修', 1, 35)
    release(s, u, 26)
    return true
  }
  if (!j.fixed) {
    if (s.t >= (u.nextSpark || 0)) {
      u.nextSpark = s.t + 0.58
      s.fx('repair', v, v, u.side)
    }
    if (
      timed(
        s,
        u,
        dt,
        'repair',
        j.inShop ? '后方整备' : '战地抢修',
        '备件 −' + parts(v, u) + ' · 燃料 −' + (v.disabled ? 2 : 1),
        f.field + (hostile ? 1.5 : 0) + (u.n < 2 && !j.inShop ? 1 : 0),
      )
    )
      j.fixed = true
    return true
  }
  if (foreign) {
    if (u.link < 0.29) {
      action(u, 'inspect', '等待身份确认', '通信受阻 · 禁止启用异制车')
      if (!j.defer) j.defer = s.t
      if (s.t - j.defer > 7) {
        note(s, u, 'comm', '通信受阻 · 缴获车暂时封存', 1)
        release(s, u, 12)
      }
      return true
    }
    if (!timed(s, u, dt, 'load', '涂装识别标志', '通报友军 · 分配后备乘员', f.identify)) return true
  }
  const wasDisabled = v.disabled
  stock.parts -= parts(v, u)
  stock.fuel -= v.disabled ? 2 : 1
  if (foreign) {
    s.reserveCrew[u.side]--
    const ammo = Math.min(v.role === 'apc' ? 8 : 0, stock.ammo)
    stock.ammo -= ammo
    Object.assign(v, {
      name: v.role === 'tow' ? '回收牵引车' : v.role === 'supply' ? '缴获补给车' : '战利步战车',
      side: u.side,
      training: 0.72,
      sight: 30,
      captureTime: s.t,
      ammo,
      maxAmmo: v.role === 'apc' ? 16 : 0,
      seen: [],
      targetId: null,
      link: u.link,
      cool: 0,
      slot: 6,
      lane: u.side ? -3 : 3,
      morale: 0.68,
    })
    s.intel[u.side] = s.intel[u.side].filter((e) => e.id !== v.id)
  }
  if (foreign) s.reintegrate?.(v)
  if (hostile) s.stats[u.side].captured++
  s.stats[u.side].repaired++
  const fixed = foreign ? (j.inShop ? 70 : 56) : Math.max(v.hp + 22, 100 * f.patch)
  Object.assign(v, {
    n: Math.max(1, v.maxN),
    hp: Math.min(fixed, 90),
    disabled: false,
    abandoned: false,
    checked: null,
    recover: false,
    atDepot: false,
    hazard: null,
    servicing: false,
    work: 0,
    endpoint: null,
    nextPlan: 0,
    posture: 'idle',
    path: [],
    state: '整备完成',
    reason: '重新编入作战序列',
  })
  s.log(
    u.side,
    hostile
      ? '战利车编入 · 乘员熟练度 72% / 车况 ' + v.hp + '%'
      : u.name + ' · ' + (wasDisabled ? '恢复机动' : '修复受损载具') + ' / 车况 ' + Math.round(v.hp) + '%',
    1,
  )
  release(s, u)
  return true
}
export function support(s, u, dt) {
  if (u.n <= 0 || u.wreck || u.disabled) return false
  s.reserveCrew ??= [1, 1]
  if (u.cargo > 0 && u.cargo > u.ammo) {
    const consumed = u.cargo - u.ammo
    u.cargo -= consumed
    u.load = clamp(u.load - consumed * 0.026)
  }
  if (!u.service) {
    if (orders(s, u).mission === 'withdraw' || s.t < (u.serviceCheck || 0) || u.suppression > 0.74) return false
    u.serviceCheck = s.t + SUPPORT.queueInterval
    if (!assign(s, u)) return false
    if (!u.service) return true
  }
  u.service.last = s.t
  const target = getTask(s, u)
  if (!target || target.responding !== u.id) {
    release(s, u)
    return false
  }
  u.firing = false
  u.targetId = null
  switch (u.service.kind) {
    case 'wound':
      return rescue(s, u, target, dt)
    case 'vehicle':
      return repair(s, u, target, dt)
    case 'loot':
      return loot(s, u, target, dt)
  }
  release(s, u)
  return false
}
