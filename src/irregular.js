import { armyLog } from './armies.js'
import { leave } from './traces.js'

// All values are game parameters. The same checks apply to either side.
export const localRules = Object.freeze({
  tunnelCost: 0.65,
  tunnelTime: 0.78,
  mapDiscount: 0.85,
  entranceRadius: 4,
  scoutRange: 11,
  footRange: 4,
  reportLife: 35,
  sweepRadius: 8,
  trapDelay: 3,
  trapFault: 0.18,
  trapFriendly: 0.09,
  trapClearFault: 0.08,
  trapRadius: 2.8,
  trapPower: 72,
  courierRange: 12,
  doorRange: 6,
  courierDelay: 4,
  courierRest: 7,
  courierLink: 0.35,
  mountParts: 1,
  mountAmmo: 4,
  mountLoad: 0.36,
  mountTime: 3,
  mountFailure: 0.04,
  mountBaseAim: 0.91,
  mountMovingAim: 0.68,
  mountShot: 25,
  mountRepair: 1,
})
const cfg = localRules
const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const live = (u) => !!u?.n && !u.transit && !u.disabled && !u.wreck && !u.abandoned
const foot = (u) => !['hq', 'supply', 'tow', 'apc'].includes(u.role)
const ready = (u) => live(u) && !u.manual && !u.carry && u.suppression < 0.5 && u.morale > 0.3
export const irregular = (s, side) => s.armies?.[side]?.id === 'irregular'
export const buildable = (s, side, kind) => kind !== 'trap' || irregular(s, side)
export function workScale(s, side, kind) {
  if (!irregular(s, side) || kind !== 'tunnel') return { cost: 1, time: 1 }
  return { cost: cfg.tunnelCost, time: cfg.tunnelTime * (s.theater === 'quarry' ? cfg.mapDiscount : 1) }
}
export const crewStock = (s) => [0, 1].map((side) => (irregular(s, side) ? 2 : 1))

// A messenger carries one old observation at a time. No new contact is
// fabricated at delivery, even when the target moved or left observation.
function delivery(s, side) {
  const a = s.armies[side],
    pending = a.message
  if (!pending || s.t < pending.due) return
  a.message = null
  const v = s.units[pending.runner - 1]
  if (
    !ready(v) ||
    v.side !== side ||
    v.link < 0.38 ||
    s.staff[side].quiet ||
    (pending.tube && pending.tube.closed)
  ) {
    armyLog(s, side, 'courierLost', '联络中断 · 口信未能送达')
    return
  }
  const f = pending.mark,
    index = s.intel[side].findIndex((t) => t.id === f.id)
  if (index >= 0 && s.intel[side][index].time >= f.time) return
  if (index >= 0) s.intel[side][index] = f
  else s.intel[side].push(f)
  armyLog(s, side, 'courier', '联络员送回 ' + Math.round(s.t - f.time) + ' 秒前的低置信目击，仅供搜索')
}
function tunnelMessenger(s, u) {
  for (const tube of s.map.tunnels || []) {
    if (tube.side !== u.side || tube.closed || tube.busy || tube.mailUntil > s.t) continue
    for (const [a, b] of [
      [tube.a, tube.b],
      [tube.b, tube.a],
    ]) {
      if (d(a, u) > cfg.doorRange || !s.nav.los(a, u)) continue
      const v = s.units.find(
        (v) =>
          v.side === u.side &&
          foot(v) &&
          ready(v) &&
          v.link >= 0.38 &&
          d(v, b) < cfg.doorRange &&
          s.nav.los(v, b),
      )
      if (v) return { runner: v, tube }
    }
  }
  return {}
}
export function applyCourier(s, u) {
  const side = u.side
  if (!irregular(s, side)) return
  delivery(s, side)
  if (u.link >= cfg.courierLink || !ready(u) || !foot(u) || s.staff[side].quiet) return
  const army = s.armies[side]
  const direct = s.units.find(
    (v) =>
      v !== u &&
      v.side === side &&
      foot(v) &&
      ready(v) &&
      (v.trade === 'signaller' || v.role === 'scout') &&
      v.link >= 0.38 &&
      d(v, u) < cfg.courierRange &&
      s.nav.los(v, u),
  )
  const { runner, tube } = direct ? { runner: direct } : tunnelMessenger(s, u)
  if (!runner) return
  // Below the synchronisation threshold. This only enables local initiative.
  u.link = cfg.courierLink
  if (army.message || army.restUntil > s.t || !u.seen?.length || runner.fatigue > 0.75) return
  const target = u.seen
    .map((id) => s.units[id - 1])
    .find(
      (v) =>
        live(v) &&
        v.side !== side &&
        d(u, v) <= Math.min(u.sight, 16) &&
        s.nav.los(u, v) &&
        !s.intel[side].some((e) => e.id === v.id && s.t - e.time < 4),
    )
  if (!target) return
  const delay = cfg.courierDelay + (tube ? 2 : 0)
  army.message = {
    runner: runner.id,
    tube,
    due: s.t + delay,
    mark: {
      id: target.id,
      x: Math.round(target.x / 3) * 3,
      z: Math.round(target.z / 3) * 3,
      role: target.role,
      initial: 0.59,
      confidence: 0.59 - delay * 0.033,
      time: s.t,
      source: tube ? '洞口口信' : '联络员',
      activity: null,
      disabled: false,
    },
  }
  if (tube) tube.mailUntil = s.t + delay
  runner.fatigue = Math.min(1, runner.fatigue + 0.045)
  army.restUntil = s.t + delay + cfg.courierRest
  armyLog(s, side, 'courierSent', runner.name + '携带目击摘要 · 单路传递 ' + delay + ' 秒，期间不接新件')
}

// Discovery is local to a particular mouth. The map and the AI only receive
// their own last reported points. They do not get the entire geometry.
const point = (w, k) => (k ? { x: w.tx, z: w.tz } : { x: w.x, z: w.z })
const center = (w) => ({ x: (w.x + w.tx) / 2, z: (w.z + w.tz) / 2 })
const ends = (w) => (w.kind === 'tunnel' ? [point(w, 0), point(w, 1)] : [center(w)])
const inSmoke = (s, p) => s.smokes.some((q) => d(q, p) < q.r)
export function concealedIntel(s, side) {
  return (s.armies?.[side]?.fieldNotes || [])
    .filter((q) => s.t - q.time < cfg.reportLife)
    .map(({ x, z, kind, time }) => ({ x, z, kind, time }))
}
function discover(s, w) {
  const side = 1 - w.side,
    a = s.armies[side]
  const pts = ends(w)
  for (const [k, p] of pts.entries()) {
    if (inSmoke(s, p)) continue
    const watcher = s.units.find(
      (u) =>
        u.side === side &&
        ready(u) &&
        u.link >= 0.38 &&
        d(u, p) < (['engineer', 'scout'].includes(u.role) ? cfg.scoutRange : cfg.footRange) &&
        !inSmoke(s, u) &&
        s.nav.los(u, p),
    )
    if (!watcher || s.staff[side].quiet) continue
    const notes = (a.fieldNotes ??= [])
    const known = notes.find((q) => q.work === w.id && q.end === k)
    if (known) {
      known.time = s.t
      continue
    }
    notes.push({ ...p, kind: w.kind, work: w.id, end: k, time: s.t })
    if (w.kind === 'trap') w.known[side] = true
    else (w.observedEnds ??= [])[k] = true
    armyLog(
      s,
      side,
      'discovery',
      watcher.name +
        '报告' +
        (w.kind === 'trap' ? '可疑陷阱' : '一处地道口') +
        ' · 推演图可查，工兵可前往排险',
    )
  }
}
function remove(s, w, reason) {
  w.status = 'destroyed'
  w.reason = reason
  w.hp = 0
  const tube = s.map.tunnels.find((t) => t.work === w.id)
  if (tube) tube.closed = true
  s.workRevision++
}
function expend(s, w, p, why) {
  remove(s, w, why)
  s.fx('explosion', p, p, w.side)
  const source = { id: 0, name: '简易陷阱', side: w.side, x: p.x, z: p.z }
  leave(s, source, 'noise')
  let friendly = false
  for (const u of s.units) {
    if (!live(u) || d(u, p) > cfg.trapRadius || !s.nav.los(u, p, true)) continue
    if (u.side === w.side) friendly = true
    u.suppression = Math.min(1, u.suppression + 0.46)
    const before = u.n
    s.hit(u, cfg.trapPower * (1 - (0.6 * d(u, p)) / cfg.trapRadius))
    if (u.side !== w.side && u.n < before) s.stats[w.side].kills += before - u.n
  }
  armyLog(
    s,
    w.side,
    friendly ? 'trapFriendly' : 'trapUsed',
    friendly ? '简易陷阱波及己方' : '简易陷阱已消耗，战果待核实',
  )
}
export function watchConcealed(s, w) {
  if (!s.armies || !['trap', 'tunnel'].includes(w.kind)) return false
  discover(s, w)
  if (w.kind === 'tunnel' || s.t < w.armedAt) return true
  const p = center(w)
  const present = s.units.filter((u) => live(u) && d(p, u) < 1.75 && s.nav.los(u, p, true))
  const previous = w.visitors || []
  w.visitors = present.map((u) => u.id)
  for (const u of present) {
    if (previous.includes(u.id)) continue
    if (u.role === 'engineer' && u.directive?.kind === 'sweep' && ready(u)) continue
    if (u.side === w.side && s.rng() >= cfg.trapFriendly) continue
    if (s.rng() < cfg.trapFault) {
      remove(s, w, '简易设备失效')
      armyLog(s, w.side, 'trapFault', '简易陷阱失效 · 建材不退还')
    } else expend(s, w, p, '已触发')
    break
  }
  return true
}
export function sweepConcealed(s, u) {
  if (!s.armies || u.role !== 'engineer' || !live(u)) return 0
  let count = 0
  for (const w of s.works) {
    if (w.side === u.side || w.status !== 'done' || !['trap', 'tunnel'].includes(w.kind)) continue
    const p = ends(w).find((p) => d(p, u) < cfg.sweepRadius && !inSmoke(s, p) && s.nav.los(u, p))
    if (!p) continue
    // Clearing one observed mouth never reveals the position of the other.
    const a = s.armies[u.side]
    a.fieldNotes = (a.fieldNotes || []).filter((q) => q.work !== w.id)
    if (w.kind === 'trap' && s.rng() < cfg.trapClearFault + u.suppression * 0.2) {
      expend(s, w, p, '排险失误')
      armyLog(s, u.side, 'sweepFailed', u.name + '排险失败 · 附近单位可能受损')
      break
    }
    remove(s, w, '工兵排险')
    count++
    const item = w.kind === 'trap' ? '陷阱' : '地道口'
    armyLog(s, u.side, 'cleared', u.name + '已处理一处' + item)
    armyLog(s, w.side, 'lostWork', item + '失效 · 功能中断')
  }
  return count
}
// Called only when a group physically reaches the far end. A guard in the
// dark does not obstruct route previews from across the map.
export function exitGuarded(s, u, end) {
  if (!s.armies || inSmoke(s, end)) return false
  return s.units.some(
    (v) =>
      v.side !== u.side &&
      ready(v) &&
      v.ammo > 0 &&
      !v.moving &&
      d(v, end) < cfg.entranceRadius &&
      !inSmoke(s, v) &&
      s.nav.los(v, end),
  )
}

// Conversion is a separate, interruptible part of the normal delivery task.
// The first crew has already been allocated when fitMount executes.
export function canFit(s, side, v) {
  const r = s.resources[side]
  return (
    irregular(s, side) &&
    v.role === 'apc' &&
    !['save', 'recover'].includes(s.armies[side].policy) &&
    s.reserveCrew[side] >= 2 &&
    r.parts >= cfg.mountParts + (v.side !== side || v.hp < 24 ? 2 : 1) + (v.mount ? cfg.mountRepair : 0) &&
    r.ammo >= cfg.mountAmmo + 1 &&
    (v.load || 0) - (v.mount ? cfg.mountLoad : 0) + cfg.mountLoad < 0.9
  )
}
export function fitMount(s, v, prepared) {
  if (v.mount) {
    v.load = Math.max(0, v.load - cfg.mountLoad)
    v.mount = null
    v.equipment = '车载机炮'
  }
  const side = v.side,
    r = s.resources[side]
  if (
    !prepared ||
    s.reserveCrew[side] < 1 ||
    r.parts < cfg.mountParts ||
    r.ammo < cfg.mountAmmo ||
    !irregular(s, side)
  )
    return false
  s.reserveCrew[side]--
  r.parts -= cfg.mountParts
  r.ammo -= cfg.mountAmmo
  v.mount = { fitted: s.t, crew: 1 }
  v.load += cfg.mountLoad
  v.name = '改装步战车'
  v.equipment = '车载机炮 / 加挂副枪'
  v.maxAmmo += cfg.mountAmmo
  v.ammo += cfg.mountAmmo
  armyLog(s, side, 'converted', '缴获车加挂副枪 · 加用 1 组乘员、1 备件、4 弹药，负重 +36%，再修多耗 1 备件')
  return true
}
export const mountAccuracy = (u) => (u.mount ? (u.moving ? cfg.mountMovingAim : cfg.mountBaseAim) : 1)
export function mountAccident(s, u, p) {
  if (!u.mount || !u.mag || !u.ammo) return false
  const side = u.side
  if (['save', 'recover'].includes(s.armies[side].policy)) return false
  u.ammo--
  u.mag--
  u.heat += 0.12
  u.nextFire += 0.5
  const risk = cfg.mountFailure + 0.14 * u.suppression + (u.moving ? 0.07 : 0)
  if (s.rng() < risk) {
    const friend = s.units.find(
      (v) => v !== u && v.side === side && live(v) && d(v, p) < 3.6 && s.nav.los(u, v, true),
    )
    const hit = friend || u
    s.hit(hit, friend ? cfg.mountShot : 12, u)
    u.nextFire += 2
    armyLog(
      s,
      side,
      'mountFault',
      friend ? '副枪偏转误击' + friend.name : '加挂组件失稳 · 车辆受损，恢复延迟',
    )
    return true
  }
  const target = s.units[u.lastShotTarget - 1]
  if (live(target) && target.side !== side && d(target, p) < 1.5 && s.nav.los(u, target)) {
    target.suppression = Math.min(1, target.suppression + 0.13)
    if (s.rng() < mountAccuracy(u) * 0.5) s.hit(target, foot(target) ? cfg.mountShot : 4, u, false, true)
  }
  if (!u.mount.fired) {
    armyLog(s, side, 'mountActive', '加挂武器启用 · 每次齐射多消耗 1 弹药，节约或恢复时停用')
    u.mount.fired = true
  }
  return false
}
