import { note } from './command.js'
import { blockade } from './services.js'
// The public state is a view for side 0. Ownership and connectivity are
// separate: a guard can cut a route without acquiring the facility.
import { event, mirror, cancel } from './atoms.js'
import { leave } from './traces.js'

const labels = ['通信', '补给', '退路']
const phases = ['清剿', '排爆', '恢复', '警戒', '接网']
const effects = ['中继已接通 · 延伸无线覆盖', '前送站开放 · 车辆就近装载', '接应点开放 · 伤员后送与重整']
const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const pt = ({ x, z }) => ({ x, z })
const live = (u) => u && u.n > 0 && !u.disabled && !u.wreck && !u.transit
const line = (u) =>
  live(u) && ['rifle', 'reserve', 'scout', 'mg', 'sniper', 'at', 'apc', 'engineer'].includes(u.role) && !u.carry
const free = (s, u) =>
  live(u) &&
  !(u.role === 'reserve' && s.network[u.side].policy.reserve === 'hold') &&
  !u.carry &&
  !u.servicing &&
  !u.service &&
  !u.towId &&
  !u.constructId &&
  (!u.directive || ['move', 'guard', 'seal', 'probe'].includes(u.directive.kind)) &&
  !(u.departure > s.t) &&
  u.fatigue < 0.94
const guard = (u) => line(u) && u.role !== 'apc' && u.suppression < 0.73 && u.morale > 0.17
const byCode = (s, code) => s.objectives.find((o) => o.code === code)
export const defaultPolicy = (sequence = 'ABC', doctrine = 'maneuver') => ({
  sequence,
  doctrine,
  modes: { A: 'take', B: 'take', C: 'take' },
  sop: 'auto',
  reserve: 'auto',
})
function reviewed(p, base) {
  const a = structuredClone(base)
  if (!p) return a
  if (typeof p.sequence === 'string' && [...p.sequence].sort().join('') === 'ABC') a.sequence = p.sequence
  if (['maneuver', 'fortify', 'fire', 'preserve'].includes(p.doctrine)) a.doctrine = p.doctrine
  if (['auto', 'safe', 'field'].includes(p.sop)) a.sop = p.sop
  for (const key of 'ABC') if (['take', 'block', 'drop'].includes(p.modes?.[key])) a.modes[key] = p.modes[key]
  if (!Object.values(a.modes).includes('take')) a.modes[a.sequence[0]] = 'take'
  if (['hold', 'auto', 'A', 'B', 'C'].includes(p.reserve)) a.reserve = p.reserve
  if (a.modes[a.reserve] === 'drop') a.reserve = 'hold'
  return a
}
export function initNodes(s, policy) {
  s.junctions = Object.fromEntries(
    ['AB', 'AC', 'BC'].map((key) => {
      const [a, b] = [...key].map((code) => s.objectives['ABC'.indexOf(code)])
      return [key, s.nav.free({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, 0.6)]
    }),
  )
  s.network = [0, 1].map((side) => ({
    policy: reviewed(side ? null : policy, defaultPolicy(side ? 'ABC' : s.prioritySequence, s.doctrine[side])),
    posts: {},
    routes: [],
    cuts: {},
    online: [],
    relay: null,
    depot: null,
    exit: null,
  }))
  for (const [i, o] of s.objectives.entries())
    Object.assign(o, {
      owner: s.mode === 'field' ? null : 1,
      label: labels[i],
      status: '待清剿',
      reason: '等待分队进入作业区',
      stage: 0,
      worker: '',
      online: false,
      blocked: false,
      cutBy: null,
      operation: null,
      broken: false,
      contested: false,
      spares: 1,
      point: s.nav.free(o, 0.49),
    })
  s.prioritySequence = s.network[0].policy.sequence
  s.doctrine[0] = s.network[0].policy.doctrine
  rebuild(s)
  if (s.mode === 'field') for (const o of s.objectives) Object.assign(o,{label:'地标',status:'地标',reason:'仅供定位，不提供比赛收益'})
}
function record(s, o, side, kind, title, reason, result, u = null) {
  const origin = u || { id: 0, name: o.name, side, ...pt(o) }
  const e = event(
    s,
    origin,
    kind,
    o.code + ' · ' + title,
    reason,
    result,
    o.operation?.chain || 'node-' + o.code + '-' + s.tick,
  )
  Object.assign(e, pt(o), { node: o.code })
}
function release(s, o, why) {
  const j = o.operation,
    u = s.units[j?.workerId - 1]
  if (u && u.nodeJob === o.code) {
    if (u.action?.passive) {
      if (why) cancel(s, u, why)
      else mirror(s, u, null)
    }
    Object.assign(u, { nodeJob: null, job: null, work: 0, nextPlan: 0, endpoint: null })
  }
  if (j) j.workerId = null
}
function stop(s, o, why) {
  if (!o.operation) return
  const j = o.operation
  record(s, o, j.side, 'interrupt', phases[j.stage] + '中止', why, '解除派工，重新评估')
  release(s, o, why)
  o.operation = null
}
function pause(s, o, why) {
  const j = o.operation
  if (j.reason !== why && s.t >= (j.nextNote || 0)) {
    record(s, o, j.side, 'interrupt', phases[j.stage] + '受阻', why, '保留已完成工序', s.units[j.workerId - 1])
    j.nextNote = s.t + 5
  }
  j.reason = why
  j.paused = true
}
// Physical segment control is resolved by the world. The affected side
// receives a lost-link event only; no opponent ID or position is transmitted.
export function crossing(s, a, b) {
  return s.junctions[[a.code, b.code].sort().join('')]
}
export function checkCrossings(s) {
  for (const [side, net] of s.network.entries()) {
    if (net.lastCrossing === s.tick) continue
    net.lastCrossing = s.tick
    for (const key of ['AB', 'AC', 'BC']) {
      if (![...key].every((code) => net.online.includes(code))) {
        delete net.cuts[key]
        continue
      }
      const p = crossing(s, byCode(s, key[0]), byCode(s, key[1]))
      const nearby = s.units.filter(
        (v) =>
          line(v) && v.ammo > 0 && d(v, p) <= 5 && v.suppression < 0.55 && v.morale > 0.32 && s.nav.los(v, p),
      )
      const held =
        !nearby.some((u) => u.side === side) &&
        nearby.some((u) => {
          const order = u.directive
          if (
            u.link < 0.28 ||
            !order?.active ||
            order.returning ||
            !['probe', 'ambush', 'move', 'guard'].includes(order.kind)
          )
            return false
          const mark = order.kind === 'ambush' ? order.route[0] : order.point
          return mark && d(mark, p) < 6
        })
      const track = (net.cuts[key] ??= { held: 0, cut: false, ...p })
      track.held = Math.max(0, Math.min(4, track.held + (held ? 0.5 : -1)))
      const cut = track.held === 4 || (track.cut && track.held > 0)
      if (cut !== track.cut) {
        track.cut = cut
        note(
          s,
          side,
          '保障',
          key + ' 联络路' + (cut ? '中断' : '恢复'),
          cut ? '通路持续受阻，原因待侦察' : '中段已能通行',
          cut ? '邻站协同减弱，考虑换线或警戒' : '恢复邻站协同',
        )
      }
    }
  }
}
function rebuild(s) {
  for (const [side, net] of s.network.entries()) {
    const list = s.objectives.filter(
      (o) => o.owner === side && !o.broken && !o.contested && o.cutBy === null && !o.operation,
    )
    net.online = list.map((o) => o.code)
    net.routes = []
    for (const [i, o] of list.entries())
      for (const v of list.slice(i + 1)) if (!net.cuts[o.code + v.code]?.cut) net.routes.push(o.code + v.code)
    net.relay = list.find((o) => o.code === 'A') || null
    net.depot = list.find((o) => o.code === 'B') || null
    net.exit = list.find((o) => o.code === 'C') || null
  }
  for (const o of s.objectives) {
    const j = o.operation?.side === 0 ? o.operation : null
    o.online = s.network[0].online.includes(o.code)
    o.taken = o.owner === 0
    o.blocked = o.cutBy === 0
    // No opposing work orders, movements or technician names reach the HUD.
    const mode = s.network[0].policy.modes[o.code]
    o.worker = s.units[j?.workerId - 1]?.name || ''
    o.stage = j?.stage ?? (o.taken ? (o.broken ? 2 : 5) : 0)
    o.status = o.blocked
      ? '封锁'
      : mode === 'drop'
        ? '放弃'
        : mode === 'block'
          ? '布防'
          : o.online
            ? '联网'
            : j
              ? phases[j.stage]
              : o.taken
                ? o.broken
                  ? '待修'
                  : '断联'
                : o.friendly
                  ? '清剿'
                  : '待命'
    o.reason = o.blocked
      ? '警戒分队在位 · 对方通路已断'
      : mode === 'drop'
        ? '已撤下自动任务和节点值守'
        : mode === 'block'
          ? '等待分队抵达，压制解除后建立警戒'
          : o.online
            ? effects['ABC'.indexOf(o.code)] + (s.network[0].routes.length ? ' · 邻站协同' : '')
            : j?.reason ||
              (o.taken
                ? o.broken
                  ? '设施受损，等待现场修复'
                  : '遭到反击，链路中断'
                : o.friendly
                  ? '清理核心障碍，建立安全区'
                  : '等待分队进入作业区')
  }
}
// Radio benefit follows the connected facilities, not the entire battlefield.
export function relayGain(s, u) {
  const n = s.network[u.side]
  const b = s.staff[u.side]
  const extra = b.posts.some((p) => d(p, u) < 20 && s.nav.los(p, u, true)) ? 0.17 : 0
  if (!n.relay) return extra
  const k = b.previous ? b.cover : 1
  for (const code of n.online) {
    if (code !== 'A' && n.cuts['A' + code]?.cut) continue
    const p = byCode(s, code)
    if (d(u, p) <= (24 + (n.online.length - 1) * 4) * (0.48 + 0.52 * k))
      return extra + (0.105 + (n.online.length - 1) * 0.025) * k * (s.nav.los(p, u, true) ? 1 : 0.68)
  }
  return extra
}
export function serviceBase(s, u, channel) {
  const home = s.bases[u.side],
    station = s.network?.[u.side]?.[channel]
  const b = s.staff?.[u.side],
    t = u.directive
  if (
    channel === 'exit' &&
    (t?.station === 'home' || b?.beds.length >= 2 || (b?.previous && b.capacity <= 0.08))
  )
    return home
  if (channel === 'depot' && b?.previous && b.risk > 0.84 && !b.escort && !t?.urgent) return home
  return station && ((channel === 'exit' && t?.station === 'C') || d(u, station) < d(u, home)) ? station : home
}
export function nextNode(s, side, policy = null) {
  const plan = policy ?? s.network[side].policy
  const seq = policy || side ? plan.sequence : s.prioritySequence
  const sites = [...seq].map((c) => byCode(s, c)).filter((o) => plan.modes[o.code] === 'take')
  return (
    sites.find((o) => (side ? o.owner !== 1 : !o.taken)) ||
    sites.find((o) => o.broken) ||
    sites[0] ||
    s.objective
  )
}
// Both the unsent planner and delivered orders must project the same objective
// when priorities change. Previewing never moves a unit or consumes a waypoint.
export function retargetGroups(s, side, groups, previous, plan, initial = false, onChange = null) {
  const target = nextNode(s, side, plan)
  const reprioritized =
    initial ||
    previous.sequence !== plan.sequence ||
    [...plan.sequence].some((k) => plan.modes[k] !== previous.modes[k])
  for (const g of groups) {
    const assigned = s.objectives.find((o) => d(g.goal, o) < 6)
    const mode = assigned && plan.modes[assigned.code]
    const skip = mode === 'drop'
    if (skip || (g.auto && g.mission === 'take' && (reprioritized || mode === 'block'))) {
      g.goal = pt(target)
      if (skip) {
        g.auto = true
        g.mission = 'take'
        g.route = []
        g.delay = 0
      }
      onChange?.(g, skip)
    }
  }
  return target
}
export function setPolicy(s, side, p, initial = false) {
  const n = s.network[side],
    previous = n.policy
  const plan = (n.policy = reviewed(p, previous))
  s.doctrine[side] = plan.doctrine
  if (!side) s.prioritySequence = plan.sequence
  const orders = s.orders[side]
  if (plan.reserve !== 'auto' || previous.reserve !== 'auto') {
    orders.reserve = !!byCode(s, plan.reserve)
    s.command[side].reserveOverride = plan.reserve !== 'auto'
    if (plan.reserve === 'auto') s.command[side].reserveTip = false
  }
  for (const o of s.objectives) {
    const mode = plan.modes[o.code]
    if (mode !== 'take' && o.operation?.side === side) stop(s, o, '指挥官变更节点任务')
    if (mode !== 'block' && o.cutBy === side) o.cutBy = null
    if (mode !== 'take' && o.owner === side) {
      o.owner = null
      record(s, o, side, 'degrade', '撤销值守', mode === 'drop' ? '主动放弃' : '改为警戒封锁', '停止本站服务')
    }
    if (mode !== 'block') delete n.posts[o.code]
  }
  rebuild(s)
  const target = retargetGroups(s, side, s.plans[side].groups, previous, plan, initial, (g, skip) => {
    for (const id of g.ids) {
      const u = s.units[id - 1]
      if (skip) {
        s.resetRoute(u)
        u.departure = 0
      }
      u.nextPlan = 0
      u.endpoint = null
    }
  })
  if (orders.mission === 'take') orders.goal = pt(target)
  for (const u of s.units)
    if (u.side === side) {
      u.nextPlan = 0
      u.postGoal = null
    }
  if (!initial) {
    const names = { take: '夺取', block: '封锁', drop: '放弃' }
    const detail = [...plan.sequence].map((k) => k + ' ' + names[plan.modes[k]]).join(' · ')
    s.log(side, '节点重排 · ' + detail, 1)
    record(s, target, side, 'team', '重排节点', detail, '重算预备队和路线')
  }
  assignPosts(s, side)
}
function assignPosts(s, side) {
  const n = s.network[side],
    p = n.policy
  const units = s.units.filter((u) => u.side === side && live(u))
  const reserve = units.find((u) => u.role === 'reserve')
  const used = new Set()
  const targets = new Map()
  if (s.orders[side].mission !== 'withdraw') {
    if (reserve && byCode(s, p.reserve)) {
      targets.set(reserve, byCode(s, p.reserve))
      used.add(reserve)
    }
    for (const code of p.sequence) {
      if (p.modes[code] !== 'block') continue
      const site = byCode(s, code)
      const candidates = units.filter(
        (u) =>
          !used.has(u) &&
          ['rifle', 'reserve', 'mg', 'scout'].includes(u.role) &&
          free(s, u) &&
          !u.nodeJob &&
          (u.role !== 'reserve' || s.orders[side].reserve) &&
          s.groupFor(u).auto,
      )
      const shift = s.staff[side].shifts[code],
        relief = units.find((u) => u.id === shift?.id)
      const first =
        relief && d(relief, site) < 9
          ? relief
          : targets.get(reserve) === site
            ? reserve
            : candidates.find(
                (u) =>
                  u.id === n.posts[code] &&
                  u.suppression < 0.55 &&
                  u.fatigue < 0.75 &&
                  u.ammo > 1 &&
                  !(s.staff[side][code]?.since < s.t - 50),
              ) ||
              candidates.sort(
                (a, b) =>
                  d(a, site) +
                  a.fatigue * 25 +
                  (a.id === n.posts[code] ? 45 : 0) -
                  (d(b, site) + b.fatigue * 25 + (b.id === n.posts[code] ? 45 : 0)),
              )[0]
      if (first) {
        n.posts[code] = first.id
        used.add(first)
        targets.set(first, site)
      }
    }
  }
  for (const u of units) {
    const site = targets.get(u)
    if (u.postGoal?.code !== site?.code) {
      u.postGoal = site ? { ...pt(site), code: site.code } : null
      u.nextPlan = 0
      u.endpoint = null
    }
  }
}
export function controlPolicy(s, side) {
  if (s.mode === 'field') return
  assignPosts(s, side)
}
function advance(s, o, j, u) {
  const phase = phases[j.stage]
  if (j.stage === 0) {
    o.owner = null
    s.command[1 - j.side].assess = 0
  } else if (j.stage === 1) leave(s, u, 'marker', o)
  else if (j.stage === 2) {
    if (o.spares > 0) o.spares--
    else if (s.resources[j.side].parts > 0) s.resources[j.side].parts--
    o.broken = false
  } else if (j.stage === 4) {
    o.owner = j.side
    s.command[1 - j.side].assess = 0
    leave(s, u, 'radio', o)
  }
  const result = j.stage === 4 ? effects['ABC'.indexOf(o.code)] : '转入' + phases[j.stage + 1]
  record(s, o, j.side, 'success', phase + '完成', u.name + '现场确认', result, u)
  if (j.stage === 4)
    note(
      s,
      j.side,
      '保障',
      o.code + ' · ' + o.name + ' 接网完成',
      u.name + '现场确认',
      result,
      u,
      j.chain,
      true,
    )
  s.log(j.side, o.code + ' ' + o.name + ' · ' + phase + '完成，' + result, j.stage === 4 ? 1 : 0)
  release(s, o)
  j.stage++
  j.elapsed = 0
  j.since = s.t
  j.reason = '等待' + phases[j.stage] + '分队'
  j.paused = false
  if (j.stage === 5) o.operation = null
  rebuild(s)
}
function choose(s, o, j, near) {
  const side = j.side,
    p = s.network[side].policy
  const tech = j.stage === 1 || j.stage === 2
  const available = (u) =>
    u.side === side &&
    free(s, u) &&
    !u.nodeJob &&
    u.suppression < 0.59 &&
    u.morale > 0.15 &&
    !u.action?.passive &&
    (!u.action || u.action.hands < 2) &&
    u.role !== 'apc'
  const local = near.filter((u) => available(u) && guard(u)).sort((a, b) => d(a, o) - d(b, o))
  const engineers = s.units.filter(
    (u) =>
      u.role === 'engineer' &&
      available(u) &&
      (d(u, o) < 9 ||
        (s.orders[side].forward && u.link >= 0.3 && s.groupFor(u).route?.length <= (u.wayIndex || 0))),
  )
  const specialist = engineers.sort((a, b) => d(a, o) - d(b, o))[0]
  if (!tech) return local[0]
  if (p.sop === 'safe') return specialist
  if (specialist && (d(specialist, o) < 9 || (p.sop === 'auto' && s.t - j.since < 11))) return specialist
  return local[0] || specialist
}
function staff(s, o, j, near) {
  const net = s.network[j.side]
  let u = s.units[j.workerId - 1]
  if (
    u &&
    (!free(s, u) ||
      u.nodeJob !== o.code ||
      u.suppression > 0.65 ||
      u.morale < 0.16 ||
      (net.policy.sop === 'safe' && [1, 2].includes(j.stage) && u.role !== 'engineer') ||
      (u.role === 'engineer' &&
        d(u, o) > 9 &&
        (!s.orders[j.side].forward || (net.policy.sop === 'auto' && s.t - j.since > 11))))
  ) {
    pause(s, o, '执行组失能、受压或改令')
    release(s, o, j.reason)
    u = null
  }
  if (!u) {
    u = choose(s, o, j, near)
    if (!u)
      return pause(
        s,
        o,
        net.policy.sop === 'safe' && [1, 2].includes(j.stage)
          ? '安全规程 · 等待工兵，检查前出授权'
          : '暂无可用分队 · 等待接替',
      )
    j.workerId = u.id
    u.nodeJob = o.code
    const field = [1, 2].includes(j.stage) && u.role !== 'engineer'
    record(
      s,
      o,
      j.side,
      field ? 'degrade' : 'team',
      phases[j.stage] + '派工',
      field ? '就地抢通 · 非专业人员耗时增加' : '确认可用分队',
      u.name + '接手',
      u,
    )
  }
  if (j.stage === 4 && u.link < 0.29 && !net.relay) {
    if (net.policy.sop === 'safe' || s.t - j.since < 4) return pause(s, o, '链路不足 · 中继恢复后接网')
    j.manual = true
  }
  if (j.stage === 3 && u.suppression > 0.38) return pause(s, o, '警戒分队受压 · 等待轮换')
  j.paused = false
  j.reason =
    d(u, o.point) > 3.5 ? '分队正在接近节点' : j.manual ? '弱链路 · 架设临时中继' : phases[j.stage] + '作业中'
}
function assess(s, o) {
  const near = [[], []],
    power = [0, 0],
    core = [false, false]
  for (const u of s.units) {
    if (!line(u) || d(u, o) > 9) continue
    near[u.side].push(u)
    power[u.side] += (u.role === 'apc' ? 2.4 : u.n) * (1 - 0.6 * u.suppression) * (0.6 + 0.4 * u.morale)
    if (d(u, o) < 4.4 && u.suppression < 0.76) core[u.side] = true
  }
  o.friendly = power[0]
  o.enemy = power[1]
  o.contested = o.owner != null && core[1 - o.owner]
  const before = o.cutBy
  o.cutBy = null
  for (const side of [0, 1]) {
    if (s.network[side].policy.modes[o.code] !== 'block' || s.orders[side].mission === 'withdraw') continue
    const watch = blockade(
      s,
      o,
      side,
      near,
      power,
      (u) =>
        guard(u) &&
        free(s, u) &&
        u.ammo > 0 &&
        u.link >= 0.24 &&
        u.suppression < 0.53 &&
        !u.service &&
        !u.nodeJob &&
        !u.constructId &&
        s.nav.los(u, o.point, true),
    )
    if (watch && power[side] > power[1 - side] * 0.7) {
      o.cutBy = side
      if (side !== before) record(s, o, side, 'success', '节点封锁', '警戒分队建立观察', '对方节点离线', watch)
      break
    }
  }
  if (before !== null && o.cutBy !== before)
    record(s, o, before, 'interrupt', '封锁解除', '观察哨失去条件', '重新派队')
  const canEnter = (side) =>
    s.network[side].policy.modes[o.code] === 'take' &&
    s.orders[side].mission !== 'withdraw' &&
    (o.owner !== side || o.broken || o.operation?.side === side) &&
    near[side].some(guard) &&
    power[side] > power[1 - side] + 0.08 &&
    !core[1 - side] &&
    (s.network[side].policy.sop !== 'safe' || near[1 - side].length === 0)
  let j = o.operation
  const side = canEnter(0) ? 0 : canEnter(1) ? 1 : null
  if (j && side !== j.side) {
    if (
      side !== null ||
      s.orders[j.side].mission === 'withdraw' ||
      (!near[j.side].length && s.t - j.last > 6)
    ) {
      stop(s, o, side !== null ? '对方反攻夺回作业区' : '作业分队撤出')
      j = null
    } else {
      pause(s, o, '作业区未清 · 等待重新警戒')
      release(s, o, '敌方反击')
      return
    }
  }
  if (side === null) return
  if (!j) {
    const stage = o.broken && o.owner === side ? 2 : 0
    j = o.operation = {
      side,
      stage,
      since: s.t,
      elapsed: 0,
      last: s.t,
      chain: 'node-' + side + o.code + '-' + s.tick,
      reason: '',
    }
    record(s, o, side, 'team', phases[stage] + '启动', '前沿分队到场', '核实节点安全', near[side].find(guard))
  }
  j.last = s.t
  staff(s, o, j, near[side])
}
export function updateNodes(s) {
  if (s.mode === 'field') return
  if (s.tick % 5 !== 0 && s.tick !== 1) return
  for (const code of s.prioritySequence) assess(s, byCode(s, code))
  checkCrossings(s)
  rebuild(s)
}
export function runNodeWork(s, u, dt) {
  if (!u.nodeJob) return false
  const o = byCode(s, u.nodeJob),
    j = o?.operation
  if (
    j?.workerId !== u.id ||
    j.paused ||
    !free(s, u) ||
    u.suppression > 0.65 ||
    s.orders[u.side].mission === 'withdraw'
  )
    return false
  const action = ['guard', 'disarm', 'repair', 'guard', 'setup'][j.stage]
  const phase = phases[j.stage]
  if (u.action && !u.action.passive) cancel(s, u, '接手节点作业')
  u.task = 'nodeWork'
  u.nextPlan = 0
  u.reason = o.code + ' · ' + o.name + ' · ' + j.reason
  u.endpoint = o.point
  if (d(u, o.point) > 3.5 || !s.nav.los(u, o.point, true)) {
    u.state = '接近' + phase + '点'
    s.nav.move(u, o.point, 1.98 * (1 - 0.35 * u.fatigue), dt)
    return true
  }
  u.job = action
  u.state = '节点' + phase
  const tech = [1, 2].includes(j.stage),
    net = s.network[u.side]
  const slow = tech && u.role !== 'engineer' ? 1.76 : 1
  const salvaged = j.stage === 2 && !o.spares && !s.resources[u.side].parts
  const duration = [1.6, 2.1, 2.6, 1.65, 1.15][j.stage] * slow * (salvaged ? 2 : 1) * (j.manual ? 2 : 1)
  const help = net.online.length > 0 ? 1.12 : 1
  const rate =
    help *
    (0.78 + 0.22 * u.training) *
    (1 - u.suppression * 0.5 - u.fatigue * 0.21) *
    (s.doctrine[u.side] === 'fortify' ? 1.1 : 1)
  j.elapsed += dt * rate
  u.work = Math.min(1, j.elapsed / duration)
  const a = mirror(s, u, action, u.work, u.reason)
  if (a) {
    a.chain = j.chain
    a.duration = duration / rate
  }
  u.posture = tech ? 'crouch' : 'low'
  u.fatigue = Math.min(1, u.fatigue + 0.003 * dt)
  if (j.elapsed >= duration) advance(s, o, j, u)
  return true
}
export function damageNodes(s, p, radius) {
  if (s.mode === 'field') return
  for (const o of s.objectives) {
    if (d(p, o) > radius * 0.6 || o.broken || o.owner === null) continue
    o.broken = true
    if (o.operation) stop(s, o, '设备再次受损')
    record(s, o, o.owner, 'fail', '节点受损', '设施遭受打击', '暂停服务，等待维修')
    s.log(o.owner, o.code + ' · ' + o.name + '受损，等待工兵恢复', 2)
  }
  rebuild(s)
}
