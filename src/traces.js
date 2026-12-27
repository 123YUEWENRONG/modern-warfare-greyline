import { halfX as edgeX, halfZ as edgeZ } from './frontier.js'
// Ground truth stays here. Neither map overlays nor requests receive a trace's
// owner, true position, birth time or authenticity. A clue is a fallible
// observation, never a new unit contact or permission to engage a target.
import { event } from './atoms.js'

// label, lifetime, observation radius, starting confidence, channel, field interpretation
const catalog = {
  foot: ['足迹', 32, 8, 0.53, 'eye', '步兵活动'],
  snow: ['雪地足迹', 62, 13, 0.65, 'eye', '步兵活动'],
  rut: ['泥泞车辙', 56, 15, 0.65, 'eye', '车辆通行'],
  casing: ['弹壳', 55, 7, 0.57, 'eye', '旧射击位'],
  smoke: ['烟幕', 13, 30, 0.51, 'eye', '可能转移'],
  body: ['遗体', 116, 16, 0.56, 'eye', '曾有交战'],
  drag: ['伤员拖痕', 40, 10, 0.58, 'eye', '可能后送'],
  wreck: ['残骸', 150, 23, 0.58, 'eye', '车辆损毁'],
  radio: ['无线电噪声', 5, 35, 0.48, 'radio', '电台活动'],
  net: ['伪装网', 52, 10, 0.62, 'eye', '隐蔽阵位'],
  antenna: ['天线', 39, 23, 0.67, 'eye', '通信节点'],
  fpv: ['FPV 残骸', 64, 11, 0.6, 'eye', '无人机活动'],
  marker: ['排雷标记', 87, 15, 0.59, 'eye', '工程作业'],
  prisoner: ['俘虏移交记录', 68, 7, 0.63, 'eye', '可能转运'],
  document: ['缴获文件', 58, 6, 0.67, 'eye', '有过搜查'],
  noise: ['动作声', 3, 19, 0.42, 'ear', '附近活动'],
}
export const traceNames = Object.fromEntries(Object.entries(catalog).map(([k, v]) => [k, v[0]]))
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const limit = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
const mobile = (u) => ['supply', 'tow', 'apc'].includes(u.role)
const alive = (u) => u.n > 0 && !u.disabled && !u.wreck && !u.transit
const fmt = (n) => Math.round(n * 100) + '%'
const mayHide = new Set(['foot', 'snow', 'rut', 'drag', 'casing'])
const lifetime = { radio: 8, noise: 6, smoke: 10 }
const throttle = {
  radio: 6,
  noise: 3,
  foot: 3,
  snow: 2,
  rut: 1.6,
  drag: 1.7,
  casing: 1,
  net: 14,
  antenna: 12,
  decoy: 28,
}
const chain = (id) => '迹' + id
// A separate deterministic stream keeps sampling independent of combat rolls.
function sample(s, id, observer, channel) {
  let x =
    (s.seed || 1) ^
    Math.imul(id, 0x9e3779b1) ^
    Math.imul(observer, 0x632be5ab) ^
    Math.imul(channel, 0x4e6d5f53)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
export function initTraces(s) {
  s.traces = []
  s.clues = [[], []]
  s.traceSerial = 0
  s.dismissedClues = [new Map(), new Map()]
  s.closedSites = [[], []]
  for (const u of s.units || []) {
    u.clues = []
    u.traceClock = {}
    u.traceRead = new Map()
    u.traceCorrections = []
    u.pendingCordon = null
    u.lastTrail = null
    u.nextSweep = 0
    u.traceWork = null
    if (u.wreck) leave(s, u, 'wreck')
  }
}
export function leave(s, u, kind, point = u) {
  if (!s.traces || !s.dismissedClues) initTraces(s)
  if (!u || !point || !Number.isFinite(point.x + point.z)) return null
  // The team that placed a cordon knows the exact work site. The other
  // side can only interpret a marker by finding it with its own observers.
  if (kind === 'marker' && point.sealedUntil > s.t) {
    const closure = { x: point.x, z: point.z, end: point.sealedUntil, uid: u.id }
    if (reception(s, u) >= 0.38) {
      s.closedSites[u.side].push(closure)
      if (s.nav) s.nav.nextHeat = -1
    } else u.pendingCordon = closure
  }
  const fake = kind === 'decoy'
  const evidence = fake ? (u.role === 'hq' ? 'antenna' : s.weather?.snow ? 'snow' : 'foot') : kind
  const spec = catalog[evidence]
  if (!spec) return null
  const clocks = (u.traceClock ??= {})
  if (s.t < clocks[kind]) return null
  if (throttle[kind]) clocks[kind] = s.t + throttle[kind]
  const wet = s.weather?.wet || 0
  const decay = mayHide.has(evidence) ? 1 - wet * 0.32 : 1
  const t = {
    id: ++s.traceSerial,
    side: u.side,
    kind: evidence,
    born: s.t,
    end: s.t + spec[1] * decay,
    x: point.x,
    z: point.z,
    fake,
    signal: kind === 'noise' ? limit(u.action?.noise ?? 0.6, 0.25, 1) : 1,
  }
  // Nearby, repeated emissions from one kind of activity do not form a
  // stack of evidence. Keep long-lived objects separate from moving tracks.
  if (throttle[kind] && !fake) {
    for (let i = s.traces.length - 1; i >= 0; i--) {
      const a = s.traces[i]
      if (a.born < s.t - 7) break
      if (!a.fake && a.side === u.side && a.kind === kind && distance(a, point) < 2.3) {
        a.end = Math.max(t.end, a.end)
        return a
      }
    }
  }
  s.traces.push(t)
  if (s.traces.length > 300) {
    const j = s.traces.findIndex((q) => mayHide.has(q.kind) || q.kind === 'noise')
    s.traces.splice(j < 0 ? 0 : j, 1)
  }
  return t
}

// Dwell time is paid in the hide / camouflage posture. Moving or taking
// fire interrupts the work. Covering the ground cannot erase an old report.
function conceal(s, u) {
  const hidden = u.action?.id === 'hide' || u.action?.id === 'camo'
  const safe = hidden && !u.moving && !u.firing && !u.carry && u.suppression < 0.35 && u.fatigue < 0.85
  if (!safe) {
    if (u.traceWork && s.t - u.traceWork.start > 0.7)
      event(
        s,
        u,
        'interrupt',
        '隐蔽作业中止',
        u.suppression >= 0.35 ? '受压制' : '离开隐蔽姿态',
        '保留现场痕迹',
        chain(u.traceWork.id),
      )
    u.traceWork = null
    return
  }
  if (!u.traceWork && !(u.nextSweep > s.t)) {
    const own = s.traces.find(
      (t) =>
        !t.fake &&
        t.side === u.side &&
        (mayHide.has(t.kind) || (t.kind === 'antenna' && u.action.id === 'camo')) &&
        distance(t, u) < 3,
    )
    const forge = ['scout', 'engineer', 'hq'].includes(u.role) && !(u.traceClock?.decoy > s.t)
    if (own || forge) u.traceWork = { id: own?.id || 0, start: s.t, forge }
  }
  const work = u.traceWork
  if (!work || s.t - work.start < 1.15) return
  u.traceWork = null
  u.nextSweep = s.t + 8
  const t = s.traces.find((a) => a.id === work.id)
  if (t && distance(t, u) < 3) {
    t.end = s.t
    event(
      s,
      u,
      'trace',
      '清除' + traceNames[t.kind],
      '停止活动，整理周边',
      '后续搜索不再可见，旧报告继续衰减',
      chain(t.id),
    )
  }
  if (work.forge) {
    const decoy = leave(s, u, 'decoy')
    if (decoy)
      event(
        s,
        u,
        'counter',
        '布设假' + traceNames[decoy.kind],
        '隐蔽作业',
        '可误导搜索，近距复核可识破',
        chain(decoy.id),
      )
  }
  u.fatigue = limit(u.fatigue + 0.005)
}
function recordActivity(s, u) {
  const a = u.action
  if (u.pendingCordon) {
    if (u.pendingCordon.end <= s.t) u.pendingCordon = null
    else if (reception(s, u) >= 0.38) {
      s.closedSites[u.side].push(u.pendingCordon)
      u.pendingCordon = null
      s.nav.nextHeat = -1
    }
  }
  if (
    a?.noise >= 0.4 ||
    a?.id === 'reload' ||
    a?.id === 'jam' ||
    a?.id === 'barrel' ||
    a?.id === 'switchAmmo'
  )
    leave(s, u, 'noise')
  if (u.role === 'hq') {
    if (u.camouflaged) leave(s, u, 'net')
    else if (u.deployed) leave(s, u, 'antenna')
  }
  if (u.moving) {
    let kind
    if (mobile(u)) {
      const muddy =
        s.weather?.wet > 0.45 ||
        s.map?.mud?.some((m) => Math.abs(m.x - u.x) <= m.w / 2 && Math.abs(m.z - u.z) <= m.d / 2)
      if (muddy || u.towId != null) kind = 'rut'
    } else if (u.carry === 'drag' || u.carry === 'rope') kind = 'drag'
    else kind = s.weather?.snow ? 'snow' : 'foot'
    if (kind && (!u.lastTrail || u.lastTrail.kind !== kind || distance(u.lastTrail, u) > 4.5)) {
      const trail = leave(s, u, kind)
      if (trail) u.lastTrail = { x: u.x, z: u.z, kind }
    }
  }
  conceal(s, u)
}
function read(s, u, t) {
  const [, life, radius, power, sensor] = catalog[t.kind]
  let range = Math.min(radius, u.sight ?? radius) * t.signal
  const d2 = (u.x - t.x) ** 2 + (u.z - t.z) ** 2
  if (d2 > range * range) return null
  const ew = s.command?.[u.side]?.ew
  if (sensor === 'radio' && (!['hq', 'scout', 'fpv', 'engineer'].includes(u.role) || u.link < 0.24))
    return null
  const line =
    s.nav.los(u, t, t.kind === 'smoke' || sensor !== 'eye') ||
    (u.peeking && u.peekOrigin && s.nav.los(u.peekOrigin, t))
  if (!line) {
    if (sensor === 'eye') return null
    range *= 0.44
  }
  if (sensor === 'radio' && ew) range *= 0.48
  const strain = (u.suppression ?? 0) * 0.35 + (u.fatigue ?? 0) * 0.18 + (s.weather?.wet || 0) * 0.08
  const skill = limit((u.training || 1) - strain + (u.role === 'scout' ? 0.16 : 0), 0.12, 1.15)
  range *= limit(0.62 + 0.42 * skill, 0.36, 1)
  if (d2 > range * range) return null
  const far = Math.sqrt(d2) / range
  const q = limit(
    power +
      skill * 0.25 -
      0.11 -
      far * 0.19 -
      0.21 * limit((s.t - t.born) / life) -
      (ew && sensor === 'radio' ? 0.15 : 0),
    0.14,
    0.83,
  )
  const close = sensor === 'eye' && d2 < 10 && skill > 0.62
  const bad = (t.fake && !close) || (!close && sample(s, t.id, u.id, 1) < (0.68 - q) * 0.37)
  const reject = t.fake && close
  const alternative = {
    foot: 'drag',
    snow: 'drag',
    rut: 'drag',
    drag: 'foot',
    casing: 'marker',
    noise: 'radio',
    radio: 'noise',
    net: 'marker',
    antenna: 'net',
    document: 'prisoner',
    prisoner: 'document',
    marker: 'casing',
    wreck: 'fpv',
    fpv: 'wreck',
  }
  const kind = bad && !t.fake ? alternative[t.kind] || t.kind : t.kind
  const error = 1.1 + (1 - q) * (sensor === 'eye' ? 5 : 12) + (bad ? 1.5 : 0)
  const angle = sample(s, t.id, u.id, 2) * Math.PI * 2
  const offset = (0.22 + 0.64 * sample(s, t.id, u.id, 3)) * error
  // No link to the emitter. Error is spatial, not a delayed exact track.
  const x = limit(t.x + Math.cos(angle) * offset, -edgeX, edgeX)
  const z = limit(t.z + Math.sin(angle) * offset, -edgeZ, edgeZ)
  return { id: t.id, kind, time: s.t, confidence: q, initial: q, x, z, error, source: u.name, close, reject }
}
function age(s, list) {
  let end = 0
  for (const c of list) {
    const span = lifetime[c.kind] || 23
    c.confidence = c.initial * (1 - (s.t - c.time) / span)
    if (c.confidence > 0.09) list[end++] = c
  }
  list.length = end
}
function remember(list, c, max) {
  const i = list.findIndex((e) => e.id === c.id)
  if (i >= 0) {
    if (list[i].close && !c.close) return false
    if (list[i].kind === c.kind && list[i].confidence >= c.confidence - 0.08 && !c.close) return false
    list.splice(i, 1)
  }
  if (c.reject) return i >= 0
  list.unshift(c)
  if (list.length > max) list.length = max
  return true
}
function reception(s, u) {
  return limit(
    Math.min(
      u.radioQuality ?? 1,
      (u.link ?? 0) * (0.68 + 0.32 * (u.morale ?? 1)) -
        0.11 * Number(!!s.command[u.side].ew) -
        (u.suppression ?? 0) * 0.14,
    ),
  )
}
function share(s, u, c) {
  const side = u.side,
    list = s.clues[side]
  const cmd = s.command[side]
  const link = reception(s, u)
  if (link < 0.38) return false
  const dismissed = s.dismissedClues[side]
  if (dismissed.has(c.id)) return true
  if (c.reject) dismissed.set(c.id, s.t + 155)
  const report = {
    ...c,
    initial: c.initial * (0.68 + 0.32 * link),
    confidence: c.confidence * (0.68 + 0.32 * link),
  }
  const prev = list.find((a) => a.id === report.id)
  if (!remember(list, report, 20)) {
    if (c.reject)
      event(s, u, 'trace', '识破假迹', '近距复核' + traceNames[c.kind], '未录入协同网', chain(c.id))
    return true
  }
  const key = chain(c.id)
  if (c.reject || (prev && prev.kind !== c.kind)) {
    event(
      s,
      u,
      'trace',
      c.reject ? '识破假迹' : '纠正痕迹误判',
      '近距复核' + traceNames[prev.kind],
      c.reject ? '撤回可疑线索' : '改判为' + traceNames[c.kind],
      key,
    )
    if (c.reject) return true
  }
  // Only corroborate an already reported area. No target ID, location,
  // report time or visual-confirmation flag can be created by this layer.
  const known = s.intel?.[side]?.find(
    (e) =>
      !e.disabled &&
      s.t - e.time > 1.3 &&
      s.t - e.time < 13 &&
      e.confidence < 0.55 &&
      distance(e, c) < c.error + 3 &&
      !(e.nextClue > s.t),
  )
  let result = '推测' + catalog[c.kind][5] + '，待复核'
  if (known && !prev) {
    const baseline = known.initial ?? known.confidence
    const bonus = Math.max(0, Math.min(0.06 * report.confidence, 0.55 - known.confidence, 1 - baseline))
    known.initial = baseline + bonus
    known.confidence += bonus
    known.nextClue = s.t + 5
    result = '区域置信度 +' + fmt(bonus) + '，不刷新目击'
  }
  if (!prev && (known || !(cmd.nextTraceLog > s.t))) {
    cmd.nextTraceLog = s.t + 2.8
    event(
      s,
      u,
      'trace',
      '发现' + traceNames[c.kind],
      '估计位置 ' +
        Math.round(report.x) +
        ' / ' +
        Math.round(report.z) +
        '　±' +
        Math.ceil(c.error) +
        ' 米 · 可信 ' +
        fmt(report.confidence),
      result,
      key,
    )
  }
  return true
}
function observe(s, u) {
  const clues = (u.clues ??= [])
  const connected = reception(s, u) >= 0.38
  const dismissed = s.dismissedClues[u.side]
  if (connected && dismissed.size) {
    for (let i = clues.length - 1; i >= 0; i--) if (dismissed.has(clues[i].id)) clues.splice(i, 1)
  }
  age(s, clues)
  // Every observer makes one new reading per scan. Per-observer receipts
  // avoid pumping repeated evidence from the same object as it ages.
  const receipt = (u.traceRead ??= new Map())
  let best
  for (const t of s.traces) {
    if (t.side === u.side || t.end <= s.t || (connected && dismissed.has(t.id))) continue
    const prev = receipt.get(t.id)
    if (prev && (prev.close || distance(t, u) > 3.15)) continue
    const c = read(s, u, t)
    if (!c || (prev && !c.close)) continue
    if (!best || +c.close > +best.close || (c.close === best.close && c.confidence > best.confidence))
      best = c
  }
  if (best) {
    receipt.set(best.id, { close: best.close, until: s.t + 155 })
    remember(clues, best, 6)
    // A false clue can be corrected even after a link outage.
    if (best.reject) (u.traceCorrections ??= []).unshift(best)
  }
  // Never store a rejected observation in the local search queue.
  const corrections = (u.traceCorrections ??= [])
  while (corrections.length && corrections.at(-1).time < s.t - 23) corrections.pop()
  if (corrections.length && share(s, u, corrections[0])) {
    corrections.shift()
    return
  }
  for (const c of clues) {
    if (c.sent) continue
    if (share(s, u, c)) c.sent = true
    break
  }
  if (receipt.size > 128) for (const [id, e] of receipt) if (e.until < s.t) receipt.delete(id)
}
export function updateTraces(s) {
  if (!s.traces || !s.dismissedClues) initTraces(s)
  if (s.tick !== 1 && s.tick % 5) return
  s.traces = s.traces.filter((t) => t.end > s.t)
  for (const side of [0, 1]) {
    age(s, s.clues[side])
    const d = s.dismissedClues[side]
    for (const [id, end] of d) if (end <= s.t) d.delete(id)
    const closed = s.closedSites[side]
    if (closed.some((c) => c.end <= s.t)) {
      s.closedSites[side] = closed.filter((c) => c.end > s.t)
      s.nav.nextHeat = -1
    }
  }
  for (const u of s.units) if (alive(u)) recordActivity(s, u)
  for (const u of s.units) if (alive(u)) observe(s, u)
}
