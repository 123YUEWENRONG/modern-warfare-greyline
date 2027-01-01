import { halfX as edgeX, halfZ as edgeZ } from './frontier.js'
// Only completed projects add links. They remain private to the owner.
// Building stock is independent of the campaign repair budget.
import { irregular, workScale, buildable, crewStock, watchConcealed, localRules } from './irregular.js'
import { armyLog } from './armies.js'
import { cancel, event, mirror } from './atoms.js'
import { leave } from './traces.js'

const type = (name, description, color, width, supplies, seconds, hp) =>
  Object.freeze({ name, description, color, width, supplies, seconds, hp, min: 3, max: 14 })
export const workTypes = Object.freeze({
  wall: type('沙袋墙', '抵挡穿过墙线的火力，人员可翻越。', '#eac18b', 0.85, 1.1, 0.86, 82),
  trench: type('堑壕', '壕内低姿通行，车辆减速，防护来自两侧。', '#97dab2', 2.2, 0.72, 1.32, 132),
  barrier: type('拒马', '封阻车辆，步兵可穿越。两端预留车辆绕行空间。', '#ed9377', 1.3, 1.25, 0.92, 95),
  wire: type('铁丝网', '双方步兵过网减速，可绕行。车辆不受阻，爆炸可破网。', '#e8b6df', 1.6, 0.7, 0.74, 44),
  tunnel: Object.freeze({
    ...type(
      '地道',
      '从第一端开挖，可穿山绕墙，禁穿水面。完工后用火力侦察选优先穿地道。',
      '#7ce9d5',
      2.4,
      1.05,
      1.38,
      110,
    ),
    min: 8,
    max: 36,
  }),
  trap: Object.freeze({
    ...type(
      '简易陷阱',
      '仅标线中央生效，完工后延迟启用。可能失效或误伤，工兵可排险。',
      '#f3a156',
      1.45,
      1.3,
      1.28,
      28,
    ),
    max: 6,
  }),
  net: type('防护网', '遮护网下单位，拦截 FPV 后损失耐久。', '#a6cbf8', 3.8, 1.45, 1.02, 72),
})
const point = (w, t = 0.5) => ({ x: w.x + (w.tx - w.x) * t, z: w.z + (w.tz - w.z) * t })
const len = (w) => Math.hypot(w.tx - w.x, w.tz - w.z)
const distance = (u, p) => Math.hypot(u.x - p.x, u.z - p.z)
const live = (u) => !!u?.n && !u.wreck && !u.disabled && !u.transit
const pending = (w) => !['done', 'cancelled', 'destroyed'].includes(w.status)
const refund = (w) => (w.progress > 0 ? Math.floor(w.cost * (1 - w.progress)) : w.cost)
const cost = (spec, length, scale) => Math.ceil(spec.supplies * length * scale.cost + 1)
const clamp = (value, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, value))
const cancelled = (w, orders) => pending(w) && orders.some((o) => o.cancel === w.id)
const active = (w) => !['destroyed', 'cancelled'].includes(w.status)
function closest(w, p) {
  const x = w.tx - w.x,
    z = w.tz - w.z
  return point(w, clamp(((p.x - w.x) * x + (p.z - w.z) * z) / (x * x + z * z || 1)))
}
const gap = (w, p) => distance(p, closest(w, p))
function crossing(a, b) {
  const dx = a.tx - a.x,
    dz = a.tz - a.z,
    ex = b.tx - b.x,
    ez = b.tz - b.z
  const den = dx * ez - dz * ex
  if (!den) return false
  const u = ((b.x - a.x) * ez - (b.z - a.z) * ex) / den
  const v = ((b.x - a.x) * dz - (b.z - a.z) * dx) / den
  return u >= 0 && u <= 1 && v >= 0 && v <= 1
}
function conflict(a, b) {
  if (!workTypes[b.kind]) return false
  if (a.kind === 'tunnel' || b.kind === 'tunnel')
    return [point(a, 0), point(a, 1)].some((p) =>
      [point(b, 0), point(b, 1)].some((q) => distance(p, q) < 2.5),
    )
  // A net can be erected above a wall or a trench.
  if ((a.kind === 'net') !== (b.kind === 'net') && ![a.kind, b.kind].includes('barrier')) return false
  const min =
    a.kind === 'barrier' && b.kind === 'barrier' ? 5 : (workTypes[a.kind].width + workTypes[b.kind].width) / 2
  return crossing(a, b) || Math.min(gap(a, b), gap(a, point(b, 1)), gap(b, a), gap(b, point(a, 1))) < min
}
export function initWorks(s) {
  s.works = []
  s.workSerial = 0
  s.material = [48, 48]
  if (s.armies) s.reserveCrew ??= crewStock(s)
  s.workRevision = 0
  s.nextWorks = [21, s.theater === 'quarry' || s.forces?.[1] === 'guard' ? 0 : 21]
  if (irregular(s, 1)) s.nextWorks[1] = 4
  s.nextCrewCheck = 0
}
export function remainingMaterial(s, side, orders = []) {
  let stock = s.material?.[side] ?? 48
  for (const w of s.works || []) if (w.side === side && cancelled(w, orders)) stock += refund(w)
  for (const o of orders)
    if (workTypes[o.kind] && Number.isFinite(len(o)))
      stock -= cost(workTypes[o.kind], len(o), workScale(s, side, o.kind))
  return stock
}
// Segment vs. a rectangular terrain footprint expanded by the construction
// envelope. Only public terrain and the order giver's own works are consulted.
function touches(w, b, r) {
  let near = 0,
    far = 1
  for (const [a, t, c, k] of [
    [w.x, w.tx, b.x, b.w * 0.5 + r],
    [w.z, w.tz, b.z, b.d * 0.5 + r],
  ]) {
    if (t === a) {
      if (Math.abs(a - c) > k) return false
      continue
    }
    const l = (c - k - a) / (t - a),
      h = (c + k - a) / (t - a)
    near = Math.max(near, Math.min(l, h))
    far = Math.min(far, Math.max(l, h))
    if (near > far) return false
  }
  return true
}
export function checkWork(s, side, order, allOrders = []) {
  const spec = workTypes[order?.kind],
    length = spec ? len(order) : 0
  const scale = workScale(s, side, order?.kind)
  const valid = spec && [order.x, order.z, order.tx, order.tz, length].every(Number.isFinite)
  const result = {
    ok: false,
    reason: '',
    cost: valid ? cost(spec, length, scale) : 0,
    seconds: valid ? Math.ceil(2 + spec.seconds * length * scale.time) : 0,
  }
  const fail = (reason) => ({ ...result, reason })
  if (!buildable(s, side, order?.kind)) return fail('此编制无法建造简易陷阱')
  if (!valid) return fail('请选择工事并在地图上划线')
  if (length < spec.min - 0.0001 || length > spec.max + 0.0001)
    return fail(spec.name + '长度应为 ' + spec.min + '–' + spec.max + ' 米')
  const r = spec.width * 0.5
  const width = order.kind === 'barrier' ? 4.4 : r + 0.1
  if (
    Math.max(Math.abs(order.x), Math.abs(order.tx)) > edgeX - width ||
    Math.max(Math.abs(order.z), Math.abs(order.tz)) > edgeZ - width
  )
    return fail('超出可建设区域')
  const digging = order.kind === 'tunnel'
  const ends = [point(order, 0), point(order, 1)]
  const clearance = (p) => (digging ? Math.min(...ends.map((q) => distance(p, q))) : gap(order, p))
  for (const p of s.bases || []) if (clearance(p) < 5 + r) return fail('保留基地出入口')
  for (const o of s.objectives || []) if (clearance(o) < 2.55 + r) return fail('保留节点作业区')
  if (s.map?.bridges?.some((o) => touches(order, o, r))) return fail('桥面不得施工')
  for (const o of s.map?.obstacles || []) {
    if (o.hp === 0) continue
    if (digging && o.kind !== 'water') {
      if (
        ends.some((p) => Math.abs(o.x - p.x) < o.w / 2 + r + 0.15 && Math.abs(o.z - p.z) < o.d / 2 + r + 0.15)
      )
        return fail('洞口需要开阔地面')
      continue
    }
    if (touches(order, o, r + 0.08)) return fail(o.kind === 'water' ? '水面不能施工' : '与地物重叠')
    // A continuous row of obstacles may not seal an exit against all vehicles.
    if (order.kind === 'barrier' && touches(order, o, width)) return fail('拒马旁需留出车辆通路')
  }
  if (!digging && order.kind !== 'net' && s.map?.trenches?.some((o) => touches(order, o, r)))
    return fail('已有固定战壕')
  for (const w of s.works || [])
    if (w.side === side && active(w) && !cancelled(w, allOrders) && conflict(order, w))
      return fail('与既有工事重叠')
  const rest = allOrders.filter((o) => o !== order)
  if (rest.some((o) => o.kind && conflict(order, o))) return fail('与待建工事重叠')
  if (remainingMaterial(s, side, rest) < result.cost) return fail('材料不足，缩短工事或撤单')
  return { ...result, ok: true }
}

const name = (w) => workTypes[w.kind].name
const crew = (s, id) => (id ? s.units.find((u) => u.id === id) : null)
const vehicle = (u) => ['apc', 'tow', 'supply'].includes(u.role)
function note(s, w, kind, title, why, result, u) {
  const org = u || crew(s, w.builderId) || s.units.find((v) => v.side === w.side && v.role === 'engineer')
  const item = event(
    s,
    { id: org?.id || 0, name: org?.name || '工事调度', side: w.side, ...point(w) },
    kind,
    name(w) + ' · ' + title,
    why,
    result,
    'work-' + w.id,
  )
  item.atom = 'construct'
}
function release(s, w, reason) {
  const u = crew(s, w.workerId)
  if (u?.constructId === w.id) {
    if (u.action?.id === 'construct') {
      if (reason) cancel(s, u, reason)
      else mirror(s, u, null)
    }
    u.constructId = null
    u.constructKind = null
    if (u.job === 'construct') {
      u.job = null
      u.work = 0
    }
    u.nextPlan = 0
    if (!u.nodeJob && !u.service) {
      u.endpoint = null
      u.task = ''
      u.path = []
      s.nav?.route?.delete(u)
    }
  }
  w.workerId = null
  w.worker = ''
}
function pause(s, w, why, delay = 3) {
  const u = crew(s, w.workerId)
  release(s, w, why)
  if (w.status !== 'paused' || w.reason !== why)
    note(s, w, 'interrupt', '暂缓施工', why, '保存进度，等待重新派工', u)
  w.status = 'paused'
  w.reason = why
  w.retry = s.t + delay
}
// Only confirmed orders spend materials. The queue is a sequence of deltas,
// so re-opening the planner cannot duplicate jobs or collect a refund twice.
export function submitWorks(s, side, orders = []) {
  if (!Array.isArray(orders) || !s.works) return
  for (const o of orders) {
    if (!o) continue
    if (o.cancel != null) {
      const w = s.works.find((v) => v.id === o.cancel && v.side === side && pending(v))
      if (!w) continue
      const amount = refund(w)
      s.material[side] += amount
      note(s, w, 'interrupt', '工单撤销', '收到撤单', '退还未用建材 ' + amount)
      release(s, w, '收到撤单')
      w.status = 'cancelled'
      w.reason = '已撤销'
      continue
    }
    const result = checkWork(s, side, o)
    if (!result.ok) {
      const co = s.units.find((v) => v.side === side && v.role === 'hq') || { side, id: 0, name: '工事调度' }
      event(s, co, 'reject', '施工申请退回', result.reason, '保留建材')
      s.log?.(side, '施工申请退回 · ' + result.reason, 1)
      continue
    }
    const { kind, x, z, tx, tz } = o
    const w = {
      id: ++s.workSerial,
      kind,
      x,
      z,
      tx,
      tz,
      side,
      progress: 0,
      workerId: null,
      worker: '',
      hp: workTypes[kind].hp,
      cost: result.cost,
      seconds: result.seconds,
      status: 'queued',
      reason: '等待工兵派工',
      placed: s.t,
      retry: 0,
      known: [!side, !!side],
    }
    s.material[side] -= w.cost
    s.works.push(w)
    note(s, w, 'team', '已排入工单', '预扣建材 ' + w.cost, '预计施工 ' + w.seconds + ' 秒')
    s.log?.(side, '计划构筑' + name(w) + ' · 建材 −' + w.cost + '，余 ' + s.material[side])
  }
  s.nextCrewCheck = 0
}
function threat(s, u, p) {
  return (
    u.suppression > 0.52 ||
    u.morale < 0.23 ||
    u.fatigue > 0.94 ||
    u.seen?.some((id) => {
      const t = s.units[id - 1]
      return live(t) && t.side !== u.side && (distance(t, p) < 9 || distance(t, u) < 8) && s.nav.los(u, t)
    })
  )
}
const committed = (s, u) =>
  !!u.directive ||
  u.carry ||
  u.service ||
  u.towId ||
  u.nodeJob ||
  u.servicing ||
  u.departure > s.t ||
  s.orders[u.side].mission === 'withdraw'
function allowed(s, u, w) {
  if (!live(u) || u.side !== w.side || u.constructId || committed(s, u) || u.action?.passive) return false
  if (!s.orders[u.side].forward && distance(s.bases[u.side], w) > 20) return false
  if (['tunnel', 'trap'].includes(w.kind) && u.role !== 'engineer') return false
  if (u.role !== 'engineer' && !(u.role === 'rifle' && s.t - w.placed >= 9 && distance(u, w) < 22))
    return false
  const g = s.groupFor?.(u)
  if (g?.route?.length > (u.wayIndex || 0) || g?.mission === 'withdraw') return false
  return !u.firing && u.link >= 0.25 && u.load < 0.86 && u.fatigue < 0.86 && !threat(s, u, w)
}
// Enemy commanders only use their own live crews and known terrain. These
// optional defensive works have the same time, stock and risk as player jobs.
function planLocalDefense(s) {
  const side = 1
  const local = irregular(s, side)
  if (
    s.armies &&
    (s.command[side].link < 0.31 ||
      s.band[side] < 1 ||
      s.queue.some((q) => q.side === side && q.patch?.construction))
  )
    return
  const request = (p) => (s.armies ? s.order({ construction: [p] }, side) : submitWorks(s, side, [p]))
  if (
    s.t < s.nextWorks[side] ||
    s.orders[side].mission === 'withdraw' ||
    s.works.some((w) => w.side === side && pending(w))
  )
    return
  s.nextWorks[side] = s.t + 34
  if (s.works.filter((w) => w.side === side).length >= (local ? 4 : 2)) return
  const u = s.units.find(
    (v) =>
      v.side === side &&
      v.role === 'engineer' &&
      live(v) &&
      !committed(s, v) &&
      v.link > 0.32 &&
      !threat(s, v, v),
  )
  if (!u) return
  // Probe a protected shortcut from a safe approach. The crew must
  // still reach the first end and can be interrupted like every other job.
  if (!s.works.some((w) => w.side === side && w.kind === 'tunnel') && s.command[side].link > 0.38) {
    const main = s.staff[side].operations?.main
    const goal = s.objectives.find((o) => o.code === main) || s.objectives[0]
    const tries = []
    for (const dz of [0, -7, 7, -13, 13])
      for (const dx of [0, -5, 5])
        for (const dist of [21, 15, 27]) {
          const w = {
            kind: 'tunnel',
            x: u.x + dx,
            z: u.z + dz,
            tx: u.x + dx - dist,
            tz: u.z + dz + Math.sign(goal.z - u.z) * 7,
          }
          if (!checkWork(s, side, w).ok) continue
          const hide = !s.nav.clear(w, point(w, 1), 0.45)
          if (!hide && s.t < 45 && !local) continue
          const score = distance(w, u) + distance(point(w, 1), goal) + dist * 0.21 - (hide ? 11 : 0)
          tries.push({ w, score })
        }
    if (tries.length) {
      request(tries.sort((a, b) => a.score - b.score)[0].w)
      return
    }
  }
  const a =
    local && !s.works.some((w) => w.side === side && w.kind === 'trap' && active(w))
      ? 'trap'
      : s.works.some((w) => w.side === side)
        ? 'net'
        : 'wall'
  for (const [dx, dz] of [
    [-2, 0],
    [-4, 3],
    [-1, -4],
    [2, 0],
    [1, 5],
  ]) {
    const p = { kind: a, x: u.x + dx, tx: u.x + dx, z: u.z + dz - 3, tz: u.z + dz + 3 }
    if (checkWork(s, side, p).ok) {
      request(p)
      return
    }
  }
}
function observeWork(s, w) {
  const other = 1 - w.side
  if (w.kind === 'tunnel' || w.known[other]) return
  for (const u of s.units) {
    if (u.side !== other || !live(u)) continue
    const p = closest(w, u)
    if (distance(u, p) > Math.min(u.sight || 14, 18) || !s.nav.los(u, p) || u.link < 0.3) continue
    w.known[other] = true
    s.workRevision++
    event(s, u, 'trace', '发现' + name(w), '现场观察', '更新本方通行图')
    return
  }
}
export function updateWorks(s) {
  if (!s.works) return
  planLocalDefense(s)
  if (!s.works.length || s.nextCrewCheck > s.t) return
  s.nextCrewCheck = s.t + 0.55
  for (const w of s.works) {
    if (w.status === 'done') {
      if (!watchConcealed(s, w)) observeWork(s, w)
      continue
    }
    if (!pending(w) || !w.workerId) continue
    const u = crew(s, w.workerId)
    if (!live(u)) pause(s, w, '原施工分队失能')
    else if (committed(s, u) || u.constructId !== w.id) pause(s, w, '分队接到其他任务')
    else if (!s.orders[u.side].forward && distance(s.bases[u.side], w) > 20) pause(s, w, '前出授权已撤销')
    else if (threat(s, u, w.kind === 'tunnel' ? w : point(w, w.progress))) pause(s, w, '遭遇威胁或体力不足')
    else if (s.t - w.lastAdvance > 12) pause(s, w, '通路受阻或持续接敌', 7)
  }
  for (const side of [0, 1]) {
    if (s.works.some((w) => w.side === side && w.workerId)) continue
    for (const w of s.works) {
      if (w.side !== side || !pending(w) || w.retry > s.t) continue
      const score = (u) => distance(u, w) + (u.role === 'engineer' ? 0 : 26) + u.fatigue * 8
      const u = s.units.filter((v) => allowed(s, v, w)).sort((a, b) => score(a) - score(b))[0]
      if (!u) {
        w.reason =
          s.orders[side].mission === 'withdraw'
            ? '全线撤退中'
            : !s.orders[side].forward && distance(s.bases[side], w) > 20
              ? '未授权前出'
              : '等待空闲、可通信且安全的施工组'
        continue
      }
      w.workerId = w.builderId = u.id
      w.worker = u.name
      w.lastAdvance = s.t
      w.gap = Infinity
      w.status = 'moving'
      w.reason = '前往施工点'
      u.constructId = w.id
      u.constructKind = w.kind
      note(s, w, 'team', w.progress ? '恢复派工' : '施工派工', u.name, w.reason, u)
      break
    }
  }
}
export function runWork(s, u, dt) {
  if (!u.constructId) return false
  const w = s.works.find((w) => w.id === u.constructId && w.workerId === u.id)
  if (!w || !pending(w)) {
    u.constructId = null
    return false
  }
  const p = w.kind === 'tunnel' ? point(w, 0) : point(w, w.progress)
  if (!live(u) || committed(s, u) || threat(s, u, p) || u.load > 0.94 || u.link < 0.16) {
    pause(s, w, committed(s, u) ? '分队接到其他任务' : u.link < 0.16 ? '失去联络' : '受压制或体力负重超限')
    return false
  }
  const d = distance(u, p)
  if (d < w.gap - 0.3) {
    w.lastAdvance = s.t
    w.gap = d
  }
  if (u.action && u.action.id !== 'construct') cancel(s, u, '转入工事作业')
  u.endpoint = p
  u.task = 'construct'
  u.targetId = null
  u.firing = false
  if (d > 1.55 || !s.nav.clear(u, p, 0.15)) {
    // Keep both hands occupied when stepping along the same work face.
    // An approach march before the first segment does not reserve tools.
    if (u.action?.id === 'construct') {
      u.action.pose = 'walk'
      u.action.speed = 1
    } else u.job = null
    u.state = '接近工地'
    u.posture = 'walk'
    w.reason = u.reason = name(w) + ' · 距作业面 ' + Math.ceil(d) + ' 米'
    w.status = 'moving'
    s.nav.move(u, p, 2.35 * (1 - u.load * 0.22 - u.fatigue * 0.28), dt)
    return true
  }
  // A hidden opposing structure only becomes a conflict at the site.
  if (s.works.some((v) => v !== w && v.status === 'done' && conflict(w, v))) {
    pause(s, w, '现场发现重叠工事，请撤单调整', 12)
    return false
  }
  if (w.kind === 'barrier' && s.units.some((v) => vehicle(v) && gap(w, v) < 2.5)) {
    pause(s, w, '施工区有车辆或残骸', 5)
    return false
  }
  const rate =
    (u.role === 'engineer' ? 1 : 0.63) *
    (1 - 0.16 * (s.weather?.wet || 0) - 0.12 * (s.weather?.snow || 0)) *
    (1 - 0.29 * u.fatigue - 0.25 * u.suppression) *
    clamp(u.training, 0.65, 1.18)
  if (!w.started) {
    w.started = true
    note(s, w, 'action', '现场开工', u.name + ' · 双手占用', '沿标线逐段构筑', u)
  }
  w.lastAdvance = s.t
  w.status = 'building'
  w.progress = clamp(w.progress + (dt * rate) / w.seconds)
  w.reason = u.reason = '预计还需 ' + Math.ceil(((1 - w.progress) * w.seconds) / rate) + ' 秒'
  u.job = 'construct'
  u.state = '构筑' + name(w)
  u.work = w.progress
  u.posture = 'crouch'
  u.yaw = Math.atan2(w.tx - w.x, w.tz - w.z)
  u.fatigue = clamp(u.fatigue + dt * 0.013)
  const a = mirror(s, u, 'construct', w.progress, u.state)
  if (a) {
    a.chain = 'work-' + w.id
    a.duration = w.seconds / rate
    a.pose = 'crouch'
    a.speed = 0
  }
  leave(s, u, 'noise')
  if (w.progress < 1) return true
  w.status = 'done'
  if (w.kind === 'tunnel') {
    const id = 1 + s.map.tunnels.filter((t) => t.side === w.side).length
    s.map.tunnels.push({ side: w.side, id, work: w.id, a: point(w, 0), b: point(w, 1) })
    leave(s, u, 'noise', point(w, 1))
  }
  if (w.kind === 'trap') {
    w.armedAt = s.t + localRules.trapDelay
    armyLog(s, w.side, 'trapBuilt', '简易陷阱完工 · ' + localRules.trapDelay + ' 秒后启用，慎防误伤')
  }
  if (w.kind === 'tunnel' && s.armies)
    armyLog(s, w.side, 'tunnelBuilt', '地道已通 · 一次一队，出口遇阻会退回')
  w.reason = '已投入使用'
  s.workRevision++
  leave(s, u, w.kind === 'net' ? 'net' : 'foot', p)
  note(s, w, 'success', '构筑完成', u.name, workTypes[w.kind].description, u)
  s.log?.(u.side, u.name + ' · ' + name(w) + '构筑完成', 1)
  release(s, w)
  return true
}
function breakWork(s, w, damage, why) {
  w.hp = Math.max(0, w.hp - damage)
  if (w.hp === 0) {
    note(s, w, 'fail', '工事损毁', why, '保护与通行效果失效')
    release(s, w, '工事损毁')
    w.status = 'destroyed'
    const tube = s.map.tunnels?.find((t) => t.work === w.id)
    if (tube) tube.closed = true
    w.reason = why
    s.workRevision++
    s.log?.(w.side, name(w) + '损毁 · ' + why, 1)
  }
}
export function damageWorks(s, p, radius, damage) {
  for (const w of s.works || []) {
    if (!active(w) || w.progress <= 0) continue
    const d =
      w.kind === 'tunnel'
        ? Math.min(distance(p, w), w.status === 'done' ? distance(p, point(w, 1)) : Infinity)
        : gap({ ...w, tx: point(w, w.progress).x, tz: point(w, w.progress).z }, p)
    if (d < radius) breakWork(s, w, damage * (1 - d / radius), '受爆炸波及')
  }
}
export function netDefense(s, a) {
  if (a.type !== 'fpv') return false
  for (const w of s.works || []) {
    if (w.kind !== 'net' || w.status !== 'done' || gap(w, a.p) > workTypes.net.width / 2) continue
    leave(s, a.origin, 'fpv', a.p)
    s.fx('hit', a.p, a.p, a.origin.side)
    note(s, w, 'counter', '拦截 FPV', '网下飞行器触网', '防护网耐久 −40')
    event(s, a.origin, 'fail', 'FPV 未能命中', '末段引导中断', '机体损失', a.chain)
    breakWork(s, w, 40, '防护网破损')
    return true
  }
  return false
}
