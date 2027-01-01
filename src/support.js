import { careTime, repairTime } from './armies.js'
import { canFit, fitMount, crewStock, localRules } from './irregular.js'
import { current, nextLeg, objectFor, endOrder } from './command.js'
import { serviceBase } from './nodes.js'
import { mirror, cancel, event } from './atoms.js'
import { leave } from './traces.js'
import { kit } from './field.js'
import { knownWound, reportWound, patientChain, releasePatient, retrieve, shieldedLeg } from './rescue.js'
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
const team = (s, u) =>
  s.units.filter((v) => v.side === u.side && v.n > 0 && !v.disabled && !v.wreck && !v.transit)
const field = (s, u) => s.bases[u.side]
const rsrc = (s, u) => s.resources[u.side]
const orders = (s, u) => s.orders[u.side]
const vehicle = (v) => v.role === 'apc' || v.role === 'tow' || v.role === 'supply'
const medic = (u) => u.role === 'medic'
const foot = (u) => ['rifle', 'scout', 'reserve', 'mg'].includes(u.role)
const evac = (u) => u.carry || u.towId != null
const equipment = (kind) => ['vehicle', 'winch', 'relay'].includes(kind)
const getTask = (s, u) =>
  (equipment(u.service?.kind) ? s.units : s.casualties).find((x) => x.id === u.assistId)
const mud = (s, u) => s.map.mud.some((o) => Math.abs(u.x - o.x) <= o.w / 2 && Math.abs(u.z - o.z) <= o.d / 2)
const guarded = (s, u) => u.coveredUntil > s.t
function report(s, u, kind, title, reason, result) {
  event(s, u, kind, title, reason, result, u.service?.chain || '')
}
function pause(s, u, why, result) {
  if (u.action?.passive) cancel(s, u, why)
  report(s, u, 'interrupt', u.state, why, result)
}
function doing(s, u, id, progress, why) {
  mirror(s, u, id, clamp(progress), why)
  if (u.action?.passive) u.action.chain = u.service?.chain
}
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
      if (u.service.kind === 'wound') releasePatient(s, u, target)
      target.responding = null
      if (equipment(u.service.kind)) target.servicing = false
    }
    if (target.carrierId === u.id) target.carrierId = null
    if (target.towedBy === u.id) target.towedBy = null
  }
  if (retry > 0) u.retryService = { id: u.assistId, kind: u.service.kind, until: s.t + retry }
  if (u.action?.passive) {
    if (retry > 0 && u.action.progress < 1) cancel(s, u, '暂缓作业，等待重新派工')
    else mirror(s, u, null)
  }
  if (u.bogged) u.bogged = false
  u.towId = null
  u.carry = null
  u.service = null
  u.work = 0
  u.job = null
  u.assistId = null
  u.serviceCheck = s.t + 0.5
  burden(u, 0)
}
// An unladen team can interrupt a job to defend itself. Preserve the
// casualty / salvage object and release its reservation for other teams.
export function releaseApproach(s, u) {
  pause(s, u, '小队改令', '撤销接近任务，释放原对象')
  release(s, u)
}
export function suspendForContact(s, u) {
  if (!u.service || evac(u)) return
  pause(s, u, '近敌逼近', '解除占用 · 先自卫，再重新派工')
  release(s, u, 3)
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
        (!evac(u) &&
          (orders(s, u).mission === 'withdraw' || (s.t - j.last > 1.5 && u.action?.id !== 'smoke')))
      ) {
        pause(
          s,
          u,
          u.n < 1 || u.disabled || u.wreck
            ? '作业单位失能'
            : orders(s, u).mission === 'withdraw'
              ? '收到撤离命令'
              : '任务超时',
          '解除占用，等待其他分队接手',
        )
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
    reportWound(s, c)
    if (c.stable) continue
    c.bleed -= dt * (c.compress ? 0.22 : 1)
    if (c.bleed <= 0) {
      c.dead = true
      c.diedAt = s.t
      const stats = s.stats[c.side]
      stats.killed++
      stats.wounded = Math.max(0, stats.wounded - 1)
      const source = s.units.find((v) => v.id === c.source && v.side === c.side)
      leave(s, source || c, 'body', c)
      const responder = s.units.find((v) => v.id === c.responding && v.side === c.side)
      event(
        s,
        responder || source || c,
        'fail',
        '后送失血超时',
        c.compress
          ? '临时包扎未能维持到交接'
          : responder
            ? '接应中未能及时止血'
            : c.call
              ? '报点后无人及时接手'
              : '伤员尚未上报',
        '伤员死亡 · 解除后送任务',
        patientChain(c),
      )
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
    if (d < range && d < 23 && s.nav.los(p, local) && (u === p || s.nav.los(u, local))) {
      threat = local
      range = d
    }
  }
  if (u.link >= 0.32 && !s.staff[u.side].quiet && !u.manual)
    for (const e of s.intel[u.side]) {
      if (e.disabled || e.confidence < 0.4 || s.t - e.time > 7) continue
      const d = dist(p, e)
      if (d > range || d > 23) continue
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
  return (
    v.sealedUntil > s.t || v.responding != null || (r && r.kind === kind && r.id === v.id && r.until > s.t)
  )
}
function pickJob(s, u) {
  const o = orders(s, u),
    base = field(s, u),
    allies = team(s, u),
    stock = rsrc(s, u)
  const directive = current(s, u)
  const tasked = directive && objectFor(s, directive)
  const aid = directive?.kind === 'evacuate' || o.priority === 'medical' || s.doctrine[u.side] === 'preserve'
  const sector = s.groupFor?.(u) || s.sectors?.[u.side]?.support || o
  const salvage =
    directive?.kind === 'loot' ||
    o.priority === 'loot' ||
    sector.mission === 'recover' ||
    sector.mission === 'capture'
  const repairOrder = directive?.kind === 'repair' || sector.mission === 'repair'
  const technical = repairOrder || ['recover', 'capture'].includes(sector.mission)
  const tend = medic(u) || u.role === 'engineer' || foot(u)
  let best = null
  function offer(kind, obj, score, firstAid = false) {
    if (obj.avoidSide === u.side || (directive && obj !== tasked)) return
    if (
      !directive &&
      allies.some(
        (v) =>
          v !== u &&
          v.directive?.active &&
          ['evacuate', 'repair', 'tow', 'loot'].includes(v.directive.kind) &&
          objectFor(s, v.directive) === obj,
      )
    )
      return
    if (!best || best.score < score) best = { kind, obj, score, firstAid }
  }
  if (tend) {
    const hasMedic = allies.some((m) => medic(m))
    for (const c of s.casualties) {
      if (c.evacuated || c.carrierId != null) continue
      const d = dist(c, u)
      if (c.side === u.side && !c.dead) {
        if (blocked(s, u, c, 'wound') || !knownWound(s, u, c)) continue
        const relief = c.relieved?.until > s.t && c.relieved.by !== u.id && d < 9 && s.nav.los(u, c)
        const aidHere = aid || relief
        // If no medic is close enough, spare a nearby section for a brief
        // dressing. Return to its orders instead of pulling it off the line.
        const firstAid =
          !aidHere &&
          hasMedic &&
          foot(u) &&
          c.source !== u.id &&
          d <= 5 &&
          !c.stable &&
          !c.compress &&
          c.bleed <= (c.shock ? 53 : 31) &&
          u.suppression < 0.3 &&
          u.morale > 0.42 &&
          u.fatigue < 0.73 &&
          s.nav.clear(u, c, 0.22) &&
          s.nav.los(u, c) &&
          !allies.some(
            (a) => a.id === c.source && a.members?.some((m) => m.mode === 'aid' && m.aidId === c.id),
          )
        if (!medic(u)) {
          const canUnload = aidHere && u.cargo > 0 && u.load - u.cargo * 0.026 <= 0.71
          if (
            (!aidHere && hasMedic && !firstAid) ||
            (c !== tasked && d > (aidHere ? 9 : 5)) ||
            (u.load > 0.71 && !canUnload) ||
            u.n < 2 ||
            u.role === 'scout'
          )
            continue
          if (contacts(s, u, c).range < 15) continue
          if (c !== tasked && allies.some((a) => medic(a) && !a.service && dist(a, c) < d + 6)) continue
        }
        const left = (c.bleed ?? 90) / (c.compress ? 0.22 : 1)
        const urgency = c.stable ? 4 : Math.max(12, 52 - left * 0.38)
        const exposed = contacts(s, u, c).range < 10 && !guarded(s, u)
        const risk = exposed ? (stock.smoke ? 9 : 18) : 0
        const priority = (medic(u) ? 120 : aidHere ? 94 : 58) + (relief ? 26 : 0)
        offer('wound', c, priority + urgency - d * 0.95 - risk, firstAid)
      } else if (
        c.dead &&
        !c.looted &&
        o.salvage &&
        !medic(u) &&
        (!c.flagged || u.role === 'engineer' || !c.hazard) &&
        d <
          (tasked === c
            ? 35
            : c.flagged && u.role === 'engineer' && u.link > 0.36
              ? 22
              : salvage
                ? 7
                : 3.1) &&
        u.load < 0.75 &&
        u.suppression < 0.22 &&
        (tasked === c || (c.flagged && c.hazard) || u.ammo < u.maxAmmo) &&
        (c.flagged || salvage || u.ammo <= u.maxAmmo * 0.36) &&
        !blocked(s, u, c, 'loot') &&
        (s.nav.los(u, c) || (c.flagged && u.link > 0.36)) &&
        contacts(s, u, c).range > 17
      ) {
        offer('loot', c, (c.flagged && c.hazard ? 115 : 30) - d)
      }
    }
  }
  // A severed relay can always be visited at its own last known friendly site.
  // A stranded truck must be in sight or able to transmit a distress call.
  if (u.role === 'engineer') {
    for (const v of s.units) {
      if (v.side !== u.side) continue
      const relay = v.role === 'hq' && (v.wreck || v.hp < 60)
      const winch = v.role === 'tow' && v.bogged && !v.disabled && !v.wreck
      if (!relay && !winch) continue
      const kind = relay ? 'relay' : 'winch'
      if (blocked(s, u, v, kind) || (!o.forward && dist(v, base) > 20)) continue
      const call = relay ? u.relayRequest : u.winchRequest
      const ack = call?.id === v.id && call.until > s.t
      if (!ack && dist(u, v) > 12 && (u.link < 0.3 || v.link < 0.3) && (!relay || dist(v, base) > 8)) continue
      if (relay ? stock.parts < (v.wreck ? 2 : 1) : stock.fuel < 1) {
        note(s, u, 'rescueStock', relay ? '中继受损 · 缺少备件' : '拖救受阻 · 缺少燃料')
        continue
      }
      offer(kind, v, (winch ? 320 : v.wreck ? 290 : 172) + (ack ? 40 : 0) - dist(u, v) * 0.65)
    }
  }
  if (u.role === 'tow' || u.role === 'engineer') {
    for (const v of s.units) {
      if (
        !vehicle(v) ||
        u === v ||
        v.wreck ||
        v.towedBy != null ||
        v.towId != null ||
        blocked(s, u, v, 'vehicle')
      )
        continue
      const enemy = v.side !== u.side
      if (enemy && (!o.salvage || !v.disabled)) continue
      if (!v.disabled && (v.hp >= (repairOrder ? 82 : o.priority === 'repair' ? 68 : 55) || v.moving))
        continue
      if (!seen(s, u, v, allies)) continue
      if (!o.forward && dist(base, v) > 20) continue
      const prepared = v.checked === u.side
      const towReady = prepared && v.recover && stock.fuel >= 4 && dist(base, v) > 8
      if (u.role === 'tow') {
        if (!towReady) continue
      } else if (towReady && allies.some((a) => a.role === 'tow' && a !== v)) continue
      const unavailable = costs(s, u, v)
      if (unavailable && !(directive?.kind === 'loot' && directive.disposal !== 'take')) {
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
  const call = kind === 'relay' ? u.relayRequest : kind === 'winch' ? u.winchRequest : null
  const label = {
    relay: '中继',
    winch: '解困',
    wound: plan.firstAid ? '邻组急救' : '后送',
    vehicle: u.role === 'tow' ? '拖救' : u.side === obj.side ? '工程' : '缴获',
    loot: '缴获',
  }[kind]
  const chain =
    kind === 'wound'
      ? patientChain(obj)
      : (call?.id === obj.id && call.until > s.t ? call.chain : null) || label + ' · ' + u.id + '/' + obj.id
  if (dist(u, obj) > 10 && !s.bandwidth(u.side)) {
    if (!(u.pendingLog > s.t)) {
      event(s, u, 'reject', label + '请求', '带宽占满', '下个窗口重试', chain)
      u.pendingLog = s.t + 4
    }
    action(u, null, '支援排队', '指挥链繁忙 · 等待同步')
    return true
  }
  u.service = { chain, kind, last: s.t, elapsed: 0, start: s.t, position: point(u), moved: s.t }
  u.assistId = obj.id
  obj.responding = u.id
  report(s, u, 'team', label + '受理', obj.name || '现场 #' + obj.id, '接近作业点')
  if (kind === 'wound') {
    u.service.firstAid = plan.firstAid
    obj.enRoute = dist(u, obj) > 3
    if (obj.relieved && obj.relieved.by !== u.id) {
      report(
        s,
        u,
        'team',
        '接替后送',
        obj.relieved.name + ' 中断交接',
        obj.stable ? '沿用既有包扎' : '优先止血',
      )
      note(s, u, 'relief', '接替' + obj.relieved.name + '后送伤员')
    }
    obj.relieved = null
  }
  if (kind === 'wound' && !plan.firstAid && u.load > 0.64 && u.cargo > 0) {
    const dropped = Math.min(u.cargo, u.ammo)
    u.ammo -= dropped
    u.cargo -= dropped
    u.load = clamp(u.load - 0.026 * dropped)
    note(s, u, 'unload', '伤员优先 · 放弃 ' + dropped + ' 份战利弹药')
    report(s, u, 'degrade', '携行冲突', '救护负重超限', '放弃 ' + dropped + ' 份缴获弹药')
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
  const result = s.nav.move(
    u,
    p,
    speed * (1 - 0.24 * u.fatigue - 0.14 * u.load) * (mud(s, u) ? 1 - 0.14 * (s.weather?.wet || 0) : 1),
    dt,
  )
  if (dist(u, j.position) > 0.65) {
    j.moved = s.t
    j.position = point(u)
  } else if (s.t - j.moved > 11) {
    note(s, u, 'stuck', '通路受阻 · 标记位置后重新选路', 1)
    pause(s, u, '连续 11 秒受阻', '标记当前位置，重新派工')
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
    j.phaseSeconds = seconds
  }
  const weather = s.weather || {}
  const terrain = mud(s, u) ? 0.06 : 0
  const skill = clamp((u.training - 1) * 0.35, -0.2, 0.12)
  const penalties =
    terrain +
    0.08 * (weather.wet || 0) +
    0.06 * (weather.snow || 0) +
    0.07 * Math.max(0, u.load - 0.45) +
    0.16 * Math.max(0.72 - u.morale, 0)
  const rate = clamp(
    1 + skill - penalties - 0.42 * u.suppression - 0.18 * u.fatigue + (guarded(s, u) ? 0.06 : 0),
    0.36,
    1.15,
  )
  j.elapsed += dt * rate * (u.manual ? 1.33 : 1)
  j.moved = s.t
  action(u, job, text, reason, j.elapsed / seconds)
  const id =
    job === 'load'
      ? j.mode || 'inspect'
      : job === 'clear'
        ? 'disarm'
        : job === 'recover'
          ? u.carry
            ? 'treat'
            : 'tow'
          : job === 'salvage'
            ? j.kind === 'loot'
              ? 'haul'
              : 'inspect'
            : job
  doing(s, u, id, u.work, reason)
  if (u.action?.passive) u.action.duration = seconds / rate
  if (j.elapsed >= seconds && job !== 'clear') report(s, u, 'success', text, reason, '阶段完成')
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
  const distress =
    u.morale < 0.25 ? '士气崩溃' : u.fatigue > 0.92 ? '体力耗尽' : u.load > 0.93 ? '携行超限' : null
  if (distress) {
    pause(s, u, distress, '暂缓作业，移交或休整')
    release(s, u, 9)
    return false
  }
  if (dist(u, p) > 16 && range > 4 && u.suppression < 0.35) return true
  const escort = guarded(s, u)
  const risk =
    u.suppression > (escort ? 0.61 : 0.53) || range < (j.kind === 'wound' ? 9 : 12) - (escort ? 2 : 0)
  if (!risk) {
    if (j.paused) {
      j.paused = false
      report(s, u, 'team', '恢复作业', escort ? '警戒组到位' : '威胁减弱', '重新接近作业点')
    }
    return true
  }
  if (j.kind === 'loot') {
    pause(s, u, '现场未清', '中断检查 · 延后复查')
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
    if (u.action?.passive) cancel(s, u, '作业点暴露')
    if (s.smoke(u, p)) {
      u.lastAidSmoke = s.t
      note(s, u, 'cover', '作业点暴露 · 等待烟幕')
      report(s, u, 'team', '等待遮蔽', '作业点暴露', '封烟后复核威胁')
      j.wait = s.t + 1.6
      j.shelter = null
      j.moved = s.t
      return false
    }
  }
  if (u.suppression < 0.78 && (protectedBySmoke || (range > 5 && dist(u, p) < 2 && j.kind === 'wound')))
    return true
  if (equipment(j.kind)) p.servicing = false
  pause(s, u, u.suppression > 0.53 ? '遭受压制' : '近距威胁', '保存作业进度，寻找掩体')
  if ((j.waits = (j.waits || 0) + 1) > 3 || u.suppression > 0.87) {
    note(s, u, 'defer', '压制过强 · 标记后转移', 1)
    release(s, u, 9)
    return false
  }
  j.wait = s.t + 2.6
  j.paused = true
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
  const base = serviceBase(s, u, 'exit')
  if (c.dead || c.evacuated) {
    if (c.dead) {
      if (u.action?.passive) cancel(s, u, '伤员失血死亡')
      report(s, u, 'fail', '救护终止', '失血超时', '解除后送任务')
    }
    release(s, u)
    return false
  }
  const supplies = rsrc(s, u)
  if (!u.carry) {
    if (j.firstAid && (c.stable || c.compress)) {
      report(
        s,
        u,
        'success',
        '邻组急救',
        c.stable ? '出血已控制' : '已减缓失血',
        '伤员留在原位待接，救援组归队',
      )
      release(s, u)
      u.state = '恢复原任务'
      u.reason = '现场已处理 · 等待后送'
      return true
    }
    c.enRoute = !j.line && dist(u, c) > 3
    const { range, threat } = contacts(s, u, c)
    if (retrieve(s, u, c, dt, range < 16 ? threat : null, go)) return true
    if (!safety(s, u, c, dt)) return true
    if (dist(u, c) > 1.65 || !s.nav.clear(u, c, 0.08)) {
      const risk = u.suppression > 0.21 || range < 16
      const target = shieldedLeg(s, u, c, contacts)
      action(
        u,
        'treat',
        j.bypass ? '接应绕行' : risk ? '低姿接近' : '接应伤员',
        c.stable ? '已止血 · 接替后送' : '检伤窗口 ' + Math.ceil(c.bleed || 0) + ' 秒',
      )
      go(s, u, target, risk ? 1.65 : 2.85, dt)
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
      const duration = dress.stabilize * careTime(s, u.side) * (medic(u) ? 1 : 1.68) * (kit ? 1 : 1.3)
      if (
        timed(
          s,
          u,
          dt,
          'treat',
          kit ? '止血与固定' : '加压包扎',
          (c.shock ? '重伤优先' : '一般伤情') + (kit ? ' · 医疗 −1' : ' · 医疗耗尽，临时减缓失血'),
          duration,
        )
      ) {
        if (kit) {
          supplies.med--
          c.stable = true
        } else {
          c.compress = true
          report(
            s,
            u,
            'degrade',
            '临时包扎',
            '医疗耗尽',
            j.firstAid ? '减缓失血，等待接应' : '减缓失血，继续后送',
          )
        }
      }
      return true
    }
    if (!j.mode) j.mode = transport(s, u, c, j)
    if (j.mode === 'stretcher' && u.n < 2) {
      if (u.action?.passive) cancel(s, u, '担架人手不足')
      report(s, u, 'degrade', '准备双人担架', '搭档失能', '重新固定绳索')
      j.phase = null
      j.mode = 'rope'
    }
    const m = SUPPORT.transport[j.mode]
    if (!timed(s, u, dt, 'load', '蹲姿固定', m.label + ' · 双手占用', m.lift)) return true
    u.carry = j.mode
    j.bypass = null
    j.lookAgain = 0
    c.carrierId = u.id
    c.call = null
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
  if (['stretcher', 'back', 'shoulder'].includes(u.carry)) {
    const why =
      u.carry === 'stretcher' && u.n < 2
        ? '担架人手不足'
        : u.fatigue > 0.79
          ? '体力不足'
          : u.suppression > 0.64
            ? '搬运者受压制'
            : u.load > 0.96
              ? '负重超限'
              : null
    if (why) {
      const old = SUPPORT.transport[u.carry].label
      if (u.action?.passive) cancel(s, u, why)
      u.carry = j.mode = c.shock ? 'rope' : 'drag'
      const alt = SUPPORT.transport[j.mode]
      burden(u, alt.load / 100)
      report(s, u, 'degrade', old, why, '改用' + alt.label)
      note(s, u, 'change', why + ' · 改用' + alt.label, 1)
      j.changeUntil = s.t + alt.lift
      j.moved = s.t
    }
  }
  if (j.changeUntil > s.t) {
    const fraction = 1 - (j.changeUntil - s.t) / SUPPORT.transport[u.carry].lift
    action(u, 'load', '改换搬运方式', '重新固定伤员', fraction)
    doing(s, u, u.carry, fraction, u.reason)
    return true
  }
  const waypoint = nextLeg(s, u, 'evacuate')
  if (!waypoint && dist(u, base) < 5.6) {
    if (!timed(s, u, dt, 'recover', '转交救护站', '卸载与复检', 1.8)) return true
    if (base.code === 'C') {
      const staff = s.staff[u.side]
      staff.patients++
      staff.beds.push(s.t + 18)
    }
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
  if (u.suppression > 0.62 && !(u.lastAidSmoke > s.t - 18)) {
    u.lastAidSmoke = s.t
    report(
      s,
      u,
      'team',
      '搬运者受压制',
      '双手占用，无法自行封烟',
      guarded(s, u) ? '在掩护下低姿后送' : '请求邻组掩护',
    )
  }
  u.fatigue = clamp(u.fatigue + method.drain * dt)
  const target = shieldedLeg(s, u, j.stop || waypoint || base, contacts)
  action(
    u,
    'carry',
    method.label,
    j.bypass
      ? '后送绕行 · 前路暴露'
      : j.stop
        ? '先入掩体复检'
        : '距救护站 ' + Math.round(dist(u, base)) + ' 米 · 禁止射击',
    1 - dist(u, base) / Math.max(1, dist(j.leg, base)),
  )
  doing(s, u, u.carry, u.work, u.reason)
  go(s, u, target, method.speed * (u.suppression > 0.62 && !guarded(s, u) ? 0.72 : 1), dt)
  c.x = u.x
  c.z = u.z
  return true
}
// The damaged item remains quarantined after an accident. No benefit or stock
// is granted on that path. Another team can inspect it after the lock expires.
function disarm(s, u, v, dt) {
  if (!timed(s, u, dt, 'clear', '排爆与清理', '未爆物风险 · 需要掩护', SUPPORT.salvage.clear)) return
  const accident = clamp(
    0.035 +
      0.12 * u.suppression +
      0.08 * u.fatigue +
      0.06 * (1 - u.training) +
      0.04 * (s.weather?.wet || 0) -
      (guarded(s, u) ? 0.025 : 0),
    0.01,
    0.36,
  )
  if (s.rng() < accident) {
    v.sealedUntil = s.t + 18
    leave(s, u, 'marker', v)
    s.craters.push({ ...point(v), r: 1.4 })
    cancel(s, u, '未爆物引爆')
    report(s, u, 'fail', '排爆失败', '未爆物引爆', '人员伤亡 · 作业点封锁 18 秒')
    s.log(u.side, u.name + ' · 排险失败，现场封锁 18 秒', 1)
    s.fx('explosion', v, v, u.side)
    s.hit(u, 102)
    release(s, u, 18)
    return
  }
  v.hazard = false
  leave(s, u, 'marker', v)
  report(s, u, 'success', '解除危险', '检查通过', '留下排险标记')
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
      if (c.hazard == null) c.hazard = hostile && prop('decoy' + c.id, s.seed) < 0.28
      if (hostile && prop('ammo' + c.id, s.stage) < 0.33) {
        note(s, u, 'ammoType', '弹种不兼容 · 放弃携带')
        report(s, u, 'reject', '缴获检查', '弹种不兼容', '放弃携带')
        c.looted = true
        release(s, u)
      }
    }
    return true
  }
  const disposal = current(s, u)?.disposal
  if (disposal === 'inspect' || (disposal === 'clear' && !c.hazard)) {
    c.flagged = true
    c.avoidSide = u.side
    release(s, u)
    endOrder(s, u, c.hazard ? '已发现危险，保留现场' : '检查完毕，原地封存')
    return true
  }
  if (c.hazard) {
    if (u.role !== 'engineer') {
      c.flagged = true
      leave(s, u, 'marker', c)
      report(s, u, 'counter', '疑似诱饵', '携行具存在危险', '申请工兵排查')
      release(s, u, 12)
    } else disarm(s, u, c, dt)
    return true
  }
  if (timed(s, u, dt, 'salvage', '分配备用弹匣', '余量受携行上限约束', 1.3)) {
    const found = Math.min(Math.floor((0.91 - u.load) / 0.026), hostile ? 6 : 4)
    const n = Math.max(0, Math.min(found, u.maxAmmo - u.ammo))
    if (n) {
      c.looted = true
      if (current(s, u)?.kind === 'loot') u.directive.finished = '缴获弹药已携带'
      u.ammo += n
      u.cargo += n
      u.load = clamp(u.load + n * 0.026)
      s.stats[u.side].loot += n
      note(s, u, 'loot', '验收弹药 +' + n + ' · 携行负担增加')
      report(s, u, 'success', '接收战利品', '弹药 +' + n, '当前负重 ' + Math.round(u.load * 100) + '%')
      release(s, u)
    } else {
      report(s, u, 'reject', '放弃拾取', '负重或弹药容量已满', '保留现场')
      release(s, u, 24)
    }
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
  if (nextLeg(s, u, 'tow', 2.5) || dist(u, j.depot) > 2.8) {
    // A bogged convoy remains physically coupled. The engineer has to reach
    // the truck, not its trailer. If the request fails the hull is left for
    // on-site recovery, and the hitch cannot deadlock the transport queue.
    if (!j.bogChecked && mud(s, u)) {
      j.bogChecked = true
      const risk = 0.08 + 0.7 * (s.weather?.wet || 0) + 0.16 * (1 - u.hp / 100)
      if (prop('bog' + v.id, s.seed) < risk) u.bogged = true
    }
    if (s.t - j.moved > 7 && !j.winched) u.bogged = true
    if (u.bogged) {
      if (!j.stallAt) {
        j.stallAt = s.t
        report(s, u, 'fail', '牵引受阻', mud(s, u) ? '拖车陷入泥地' : '连续 7 秒受阻', '停车，申请工兵解困')
        note(s, u, 'winch', '拖曳受阻 · 请求工兵解困', 1)
      }
      const wait = team(s, u).some((a) => a.role === 'engineer') && stock.fuel > 0 ? 32 : 4
      if (s.t - j.stallAt >= wait) {
        report(s, u, 'degrade', '解困超时', '无可用工兵或缺少燃料', '解挂，改为现场抢修')
        v.recover = false
        release(s, u, 9)
        return true
      }
      action(u, 'tow', '拖车受阻', u.responding ? '工兵解困中' : '停车待援 · 保持牵引')
      doing(s, u, 'tow', 0, u.reason)
      j.moved = s.t
      return true
    }
    action(u, 'tow', '拖曳回收', '返回后方修理点 · 低速转弯', 1 - dist(u, j.depot) / Math.max(j.initial, 1))
    doing(s, u, 'tow', u.work, u.reason)
    go(s, u, nextLeg(s, u, 'tow', 2.5) || j.depot, f.towSpeed, dt)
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
  return 1 + Number(v.side !== u.side || v.hp < 24) + (v.mount ? localRules.mountRepair : 0)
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
    (hostile && !o.salvage) ||
    (!evac(u) && !j.inShop && !o.forward && dist(v, field(s, u)) > 20)
  ) {
    pause(s, u, v.wreck ? '目标已损毁' : hostile && !v.disabled ? '原车已恢复机动' : '授权撤销', '停止回收')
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
    if (current(s, u)?.disposal === 'inspect') {
      v.avoidSide = u.side
      release(s, u)
      endOrder(s, u, v.hazard ? '发现诱饵，原地封存' : '检查完成，等待处置')
      return true
    }
    if (v.hazard) {
      disarm(s, u, v, dt)
      return true
    }
    if (current(s, u)?.disposal === 'clear') {
      v.avoidSide = u.side
      release(s, u)
      endOrder(s, u, '现场已安全，停止接车')
      return true
    }
    if (foreign && !j.isolated) {
      if (timed(s, u, dt, 'salvage', '隔离原车载电台', '解除跟踪 · 密封异制弹药', f.isolate)) {
        j.isolated = true
        if (!v.documents) {
          v.documents = true
          s.stats[u.side].loot++
          leave(s, u, 'document', v)
          report(s, u, 'counter', '隔离原车电台', '截断跟踪信号', '回收随车文件')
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
    v.recover =
      v.disabled && dist(field(s, u), v) > 8 && (foreign || v.hp < 18 || current(s, u)?.disposal === 'tow')
    if (v.recover && stock.fuel >= 4 && team(s, u).some((a) => a.role === 'tow' && a !== v)) {
      s.log(u.side, u.name + ' · 排险完成，移交拖救组', 1)
      if (current(s, u)?.kind === 'loot') u.directive.finished = '排险完成，移交拖救组'
      report(s, u, 'team', '移交拖救组', '排险完成', '等待挂接')
      release(s, u)
      return true
    }
    if (v.recover) note(s, u, 'alternative', '无法拖救 · 降级为就地抢修', 1)
  }
  const missing = costs(s, u, v)
  if (missing) {
    note(s, u, 'short', missing + ' · 封存待修', 1, 35)
    report(s, u, 'reject', '中止修理', missing, '封存待修')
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
        f.field * repairTime(s, u.side) + (hostile ? 1.5 : 0) + (u.n < 2 && !j.inShop ? 1 : 0),
      )
    )
      j.fixed = true
    return true
  }
  if (foreign) {
    if (u.link < 0.29) {
      action(u, 'inspect', '等待身份确认', '通信受阻 · 禁止启用异制车')
      if (!j.defer) {
        j.defer = s.t
        pause(s, u, '通信中断', '无法确认身份，暂缓交付')
      }
      if (s.t - j.defer > 7) {
        note(s, u, 'comm', '通信受阻 · 缴获车暂时封存', 1)
        release(s, u, 12)
      }
      return true
    }
    if (!j.identified && !timed(s, u, dt, 'load', '涂装识别标志', '通报友军 · 分配后备乘员', f.identify))
      return true
    j.identified = true
  }
  const converting = foreign && canFit(s, u.side, v)
  if (
    converting &&
    !timed(s, u, dt, 'repair', '加装缴获副枪', '占用额外乘员 · 有偏转误击风险', localRules.mountTime)
  )
    return true
  const wasDisabled = v.disabled
  stock.parts -= parts(v, u)
  stock.fuel -= v.disabled ? 2 : 1
  if (foreign) {
    if (hostile && !v.abandoned) {
      leave(s, u, 'prisoner', v)
      s.stats[u.side].prisoners = (s.stats[u.side].prisoners || 0) + 1
      report(s, u, 'success', '原车乘员移交', '车辆已隔离', '原乘员组转交后方')
    }
    s.reserveCrew[u.side]--
    const ammo = Math.min(v.role === 'apc' ? 8 : 0, stock.ammo - (converting ? localRules.mountAmmo : 0))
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
    // A recovered hull can start with zero magazine capacity. Fit the new
    // crew's weapon and remove the previous side's local reports and orders.
    if (s.armies) v.army = s.armies[u.side].id
    fitMount(s, v, converting)
    kit(v)
    Object.assign(v, {
      drill: null,
      correction: null,
      clues: [],
      traceRead: new Map(),
      traceCorrections: [],
      pendingCordon: null,
      lastAction: null,
      deliveryId: null,
      deliveryChain: null,
      transfer: 0,
    })
    s.intel[u.side] = s.intel[u.side].filter((e) => e.id !== v.id)
  }
  if (foreign) s.reintegrate?.(v)
  if (hostile) s.stats[u.side].captured++
  if (current(s, u)) u.directive.finished = '车辆已交付'
  report(s, u, 'success', hostile ? '缴获车辆编入' : '车辆恢复机动', v.name, '已交付')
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
function restore(s, u, v, dt) {
  const j = u.service
  const relay = j.kind === 'relay'
  if (relay ? v.side !== u.side || (!v.wreck && v.hp >= 60) : !v.bogged || v.towId == null || !v.service) {
    release(s, u)
    return false
  }
  if (!orders(s, u).forward && dist(field(s, u), v) > 20) {
    pause(s, u, '撤销前出授权', '等待新指令')
    release(s, u, 4)
    return true
  }
  if (!safety(s, u, v, dt)) return true
  if (dist(u, v) > 3.2) {
    action(u, null, relay ? '接近中继' : '接近受阻拖车', '在现场施工')
    go(s, u, v, 2.38, dt)
    return true
  }
  v.servicing = true
  const cost = relay ? (v.wreck ? 2 : 1) : 1
  const stock = rsrc(s, u)
  const resource = relay ? 'parts' : 'fuel'
  if (stock[resource] < cost) {
    report(s, u, 'reject', '恢复失败', relay ? '缺少备件' : '缺少燃料', '等待补给')
    release(s, u, 12)
    return true
  }
  if (
    !timed(
      s,
      u,
      dt,
      'repair',
      relay ? '恢复中继' : '牵引解困',
      relay ? '备件 −' + cost : '燃料 −1',
      relay ? cost * 4.5 : 4.6,
    )
  )
    return true
  stock[resource] -= cost
  if (relay) {
    if (v.action) cancel(s, v, '中继维修后需重新架设')
    Object.assign(v, {
      n: 1,
      wreck: false,
      disabled: false,
      abandoned: false,
      hp: v.wreck ? 64 : 90,
      deployed: false,
      camouflaged: false,
      nextPlan: 0,
      endpoint: null,
      posture: 'idle',
      state: '中继修复',
      reason: '等待重新架设',
    })
    s.stats[u.side].repaired++
    s.log(u.side, u.name + ' · 中继抢修完成，等待重新架设', 1)
    report(s, u, 'success', '恢复指挥节点', '消耗备件 ' + cost, '等待重新架设')
    u.relayRequest = null
    if (current(s, u)?.kind === 'repair') u.directive.finished = '中继抢修完成，等待架设'
  } else {
    v.bogged = false
    v.service.winched = true
    v.service.moved = s.t
    v.service.stallAt = null
    v.path = []
    s.nav.route.delete(v)
    u.winchRequest = null
    report(s, u, 'success', '解除受困', '消耗燃料 1', '拖救车恢复牵引')
  }
  s.fx('repair', v, v, u.side)
  release(s, u)
  return true
}
export function support(s, u, dt) {
  if (u.n <= 0 || u.wreck || u.disabled) return false
  s.reserveCrew ??= crewStock(s)
  if (u.cargo > 0 && u.cargo > u.ammo) {
    const consumed = u.cargo - u.ammo
    u.cargo -= consumed
    u.load = clamp(u.load - consumed * 0.026)
  }
  if (!u.service) {
    if (orders(s, u).mission === 'withdraw' || s.t < (u.serviceCheck || 0) || u.suppression > 0.74)
      return false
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
  if (u.action?.id === 'smoke') return true
  switch (u.service.kind) {
    case 'winch':
    case 'relay':
      return restore(s, u, target, dt)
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
