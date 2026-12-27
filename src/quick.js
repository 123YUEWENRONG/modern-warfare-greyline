// All field tools compose ordinary orders. No renderer changes the simulation.
import { actions, allowed, subjects, living, commandCost, distance, point } from './command.js'
import { checkWork, remainingMaterial, workTypes } from './works.js'
import { halfX, halfZ } from './frontier.js'
import { corners } from './planner.js'

export const tools = {
  move: ['机动', 'maneuver'],
  pair: ['掩护跃进', 'army'],
  cover: ['压制', 'fire'],
  ambush: ['伏击', 'scope'],
  probe: ['侦察', 'eye'],
  smoke: ['封烟', 'fog'],
  guard: ['警戒', 'preserve'],
  retreat: ['撤离', 'left'],
  release: ['归队', 'reset'],
  feint: ['佯攻', 'flag'],
  escort: ['护卫', 'preserve'],
  evacuate: ['后送', 'add'],
  repair: ['抢修', 'settings'],
  sweep: ['排险', 'scope'],
  relay: ['中继', 'radio'],
  supply: ['送补', 'supply'],
  stop: ['停车', 'pause'],
  focus: ['狙击', 'scope'],
  drone: ['锁定', 'scope'],
  jam: ['干扰', 'signal'],
  silent: ['静默', 'fog'],
  relocate: ['转移', 'radio'],
  tow: ['牵引', 'maneuver'],
  rally: ['休整', 'clock'],
  adjust: ['修正', 'scope'],
  decoy: ['假迹', 'pin'],
  diversion: ['烟诱', 'fog'],
  build: ['构筑', 'fortify'],
}
const first = {
  engineer: ['build', 'repair', 'sweep', 'relay', 'smoke'],
  sniper: ['focus', 'ambush', 'move', 'smoke'],
  medic: ['evacuate', 'smoke', 'move'],
  mg: ['cover', 'ambush', 'move', 'pair'],
  scout: ['probe', 'move', 'smoke', 'ambush'],
  hq: ['relocate', 'silent', 'jam'],
  fpv: ['drone', 'move'],
  mortar: ['adjust', 'move'],
  supply: ['supply', 'move', 'stop'],
  tow: ['tow', 'move'],
}
export const hasTarget = (d) =>
  ['contact', 'patient', 'delivery', 'ally', 'repair', 'tow'].includes(actions[d.kind]?.aim)
export function shortcuts(u) {
  const core = first[u.role] || ['move', 'pair', 'cover', 'smoke', 'ambush', 'build']
  return [...new Set([...core, 'retreat', 'build', ...Object.keys(tools)])].filter((k) => {
    if (k === 'build') return true
    if (k === 'pair') return actions.cover.roles.includes(u.role)
    if (k === 'release' && !u.directive) return false
    return actions[k].roles.includes(u.role)
  })
}
export const validPoint = (p) => !!p && Math.abs(p.x) <= halfX && Math.abs(p.z) <= halfZ
export const draft = (uid, kind) => ({
  uid,
  kind,
  route: [],
  station: 'auto',
  seconds: 45,
  angle: 90,
  approach: kind === 'probe' ? 'cover' : '',
  ...(kind === 'build' ? { work: 'trench' } : {}),
})
export const pendingWorks = (s) =>
  s.queue.flatMap((q) => (q.side === 0 ? q.patch.construction || q.patch.plan?.works || [] : []))
export const busyPartner = (s, u) =>
  u.directive || s.queue.some((q) => q.side === u.side && q.patch.directive?.uid === u.id)
export function choices(s, u, d) {
  if (d.kind === 'pair')
    return s.units.filter(
      (v) =>
        v.side === u.side &&
        v !== u &&
        living(v) &&
        actions.cover.roles.includes(v.role) &&
        v.ammo &&
        !busyPartner(s, v) &&
        v.link >= 0.23 &&
        !allowed(s, v, { kind: 'cover', route: [v, { x: v.x > 0 ? v.x - 2 : v.x + 2, z: v.z }] }),
    )
  return subjects(s, u, d.kind)
}
export function applyStroke(d, path) {
  let end = path.at(-1)
  if (!end) return
  const mode = actions[d.kind]?.aim
  if (mode === 'arc' || d.kind === 'build')
    d.route =
      path.length > 1
        ? [point(path[0]), point(end)]
        : d.route.length === 1
          ? [d.route[0], point(end)]
          : [point(end)]
  else if (mode === 'path' || d.kind === 'pair' || d.kind === 'supply') {
    if (path.length > 1) d.route = corners(path, 8).map(point)
    else if (d.route.length < 8) d.route.push(point(end))
    else d.route[7] = point(end)
  } else d.route = [point(end)]
}
export function quoteWork(s, d) {
  const [a, b] = d.route,
    spec = workTypes[d.work],
    pending = pendingWorks(s)
  const stock = remainingMaterial(s, 0, pending)
  if (!b) return { why: (a ? '再点终点' : '拖线或点两端') + ' · ' + spec.min + '–' + spec.max + ' 米', stock }
  const work = { kind: d.work, ...point(a), tx: b.x, tz: b.z }
  const result = checkWork(s, 0, work, pending)
  return { work, ...result, why: result.reason, stock, meters: distance(a, b) }
}
// A coordinated bound requires two independent radio transmissions. It may
// lose its cover after confirmation or be rejected at either destination.
export function preview(s, u, d) {
  if (!u || u.side || !living(u) || d.uid !== u.id) return { why: '原分队已不可用' }
  if (d.kind === 'build') return quoteWork(s, d)
  const pair = d.kind === 'pair'
  const main = pair ? { ...d, kind: 'move', wait: 3 } : d
  const directives = [main]
  let why = ''
  if (pair) {
    const v = choices(s, u, d).find((v) => v.id === d.subject)
    if (!v) why = d.subject ? '掩护队已不可用，重新选择' : '先点一支友军担任掩护'
    else {
      const aim = d.route.at(-1)
      const cover = { ...draft(v.id, 'cover'), route: [point(v), ...(aim ? [aim] : [])] }
      directives.unshift(cover)
      delete main.subject
      if (!aim) why = '点目的地或画出跃进路线'
      else if (distance(aim, v) < 1) why = '射向离掩护队太近'
      else if (s.units.filter((t) => t.side === 0 && t.directive && t !== u).length + 2 > s.limits.count)
        why = '需同时指挥两队，当前名额不足'
      else why = allowed(s, v, cover)
    }
  }
  const aim = actions[d.kind]?.aim
  if (!why && hasTarget(d) && d.subject == null)
    why = choices(s, u, d).length ? '点选标记对象' : '附近没有符合条件的目标'
  if (!why && aim === 'arc' && d.route.length < 2)
    why = d.route.length ? '再点射向 · 90°' : '从阵位拖向射界，或分两次点'
  if (!why && aim === 'path' && !d.route.length) why = '点目标或画路线 · 最多 8 点'
  if (!why && aim === 'point' && !d.route.length) why = '在地面指定位置'
  if (!why && aim === 'fire' && !d.route.length)
    why = d.subject ? '点申请位置 6 米内修正' : '没有待修正的申请'
  if (!why) why = allowed(s, u, main)
  const prices = pair ? [commandCost({ kind: 'cover' }), commandCost(main)] : [commandCost(main)]
  const cost = prices.reduce((n, p) => n + p.cost, 0),
    slots = prices.reduce((n, p) => n + p.slots, 0)
  return {
    why,
    cost,
    slots,
    directives,
    delayed: s.band[0] < slots || s.staff[0].attention < cost || s.command[0].link < 0.23 || u.link < 0.23,
  }
}
