import { current, nextLeg, note } from './command.js'
import { serviceBase } from './nodes.js'
// The depot owns the reserve stock. A lorry takes a finite manifest on dispatch,
// then physically moves and unloads. A disabled vehicle retains its remaining cargo.
import { unsafeHandoff } from './contact.js'
import { event } from './atoms.js'
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const live = (u) => u.n && !u.disabled && !u.wreck && !u.transit
// A truck can hear a nearby runner directly, even with the relay offline.
// Distant requests need both ends of the radio link.
const linked = (s, a, b) =>
  ((a.radioQuality ?? a.link) >= 0.3 && (b.radioQuality ?? b.link) >= 0.3) ||
  (range(a, b) <= 12 && s.nav.los(a, b, true))
const demand = (u) => u.maxAmmo && u.ammo / u.maxAmmo <= 0.42
const lowFuel = (u) => u.role === 'apc' && u.fuel <= 2.3
import { profile } from './armies.js'
const litres = 4
function manifest(r, v, rounds) {
  const ammo = Math.min(Math.max(0, rounds - v.supplyAmmo), r.ammo)
  const fuel = Math.min(litres - v.supplyFuel, Math.max(0, r.fuel - 2))
  v.supplyAmmo += ammo
  r.ammo -= ammo
  v.supplyFuel += fuel
  r.fuel -= fuel
}
function assign(s, v, target) {
  v.deliveryId = target?.id || null
  v.waitForSafety = false
  v.transfer = 0
  v.deliverySince = s.t
  v.deliveryChain = target ? '补给 · ' + v.id + '/' + target.id + ' @' + s.tick : null
  if (target) {
    event(
      s,
      v,
      'team',
      '补给受理',
      target.name + ' · ' + (demand(target) ? '缺弹' : lowFuel(target) ? '缺油' : '优先补充'),
      '前送补给',
      v.deliveryChain,
    )
    s.log(v.side, v.name + '出发 · 前送补给至' + target.name)
  }
}
export function hasSupply(s, u) {
  return s.units.some(
    (v) =>
      v.side === u.side &&
      v.role === 'supply' &&
      live(v) &&
      current(s, v)?.kind !== 'stop' &&
      linked(s, v, u) &&
      (v.supplyAmmo || s.resources[u.side].ammo),
  )
}
export function resupply(s, v, dt) {
  const side = v.side,
    rounds = s.armies ? profile(s.armies[side].id).haul : 64,
    base = serviceBase(s, v, 'depot'),
    r = s.resources[side],
    st = s.stats[side],
    depot = range(v, base) < 6
  const b = s.staff[side],
    task = current(s, v)
  if (task && task.kind !== 'supply') return false
  const preferred = task && s.units[task.subject - 1]
  // A vehicle staged away from the depot is loaded before deployment.
  if (!v.staged) {
    v.staged = true
    const g = s.groupFor(v)
    if (g.start || g.route?.length) manifest(r, v, rounds)
  }
  const available = (u) =>
    u !== v &&
    u.side === side &&
    live(u) &&
    !u.carry &&
    !u.towId &&
    linked(s, v, u) &&
    (((demand(u) || (u === preferred && u.ammo < u.maxAmmo)) && (v.supplyAmmo || r.ammo)) ||
      (lowFuel(u) && (v.supplyFuel || r.fuel > 2)))
  let target = s.units[v.deliveryId - 1]
  if (target && available(preferred || v) && preferred !== target) {
    assign(s, v, null)
    target = null
  }
  if (target && (!available(target) || s.t - v.deliverySince > 56)) {
    const reason = !linked(s, v, target) ? '通信中断' : s.t - v.deliverySince > 56 ? '接应超时' : '需求已失效'
    event(s, v, 'interrupt', '终止前送', reason, '保留余货，重新调度', v.deliveryChain)
    if (available(target)) target.nextDispatch = s.t + 8
    assign(s, v, null)
    target = null
  }
  if (!target && s.t >= (v.checkDelivery || 0)) {
    v.checkDelivery = s.t + 0.8
    let best = -Infinity
    for (const u of s.units) {
      if (
        !available(u) ||
        u.nextDispatch > s.t ||
        s.units.some((w) => w.side === side && live(w) && w.deliveryId === u.id)
      )
        continue
      const score =
        (u === preferred ? 250 : 0) +
        (u.ammo === 0 ? 45 : 0) +
        (lowFuel(u) ? 18 : 0) +
        25 * (1 - u.ammo / u.maxAmmo) -
        0.35 * range(v, u)
      if (score > best) {
        target = u
        best = score
      }
    }
    if (target) assign(s, v, target)
  }
  // Staging a dispatch can replenish the manifest at a forward station
  // before another team reaches the automatic resupply threshold.
  if (!target) {
    const forward = s.network[side].depot
    if (
      !preferred ||
      !forward ||
      (b.risk > 0.84 && !task.urgent && !b.escort) ||
      !((v.supplyAmmo < rounds && r.ammo) || (v.supplyFuel < litres && r.fuel > 2))
    )
      return false
    if (range(v, forward) >= 6) {
      v.task = 'reload'
      v.state = '前送站装载途中'
      v.reason = '优先备货 · 等待接应'
      v.endpoint = forward
      if (!v.servicing) s.nav.move(v, forward, 4.6, dt)
      return true
    }
  }
  if (depot && ((v.supplyAmmo < rounds && r.ammo) || (v.supplyFuel < litres && r.fuel > 2))) {
    if (v.loadAt !== base.code) {
      v.loading = 0
      v.loadAt = base.code
    }
    v.loading = (v.loading || 0) + dt
    v.task = 'reload'
    v.state = '装载中'
    v.reason = (base.code ? '前送站' : '基地') + ' · 清点有限库存'
    if (v.loading < (base.code ? 0.55 : 1.3)) return true
    v.loading = 0
    const before = v.supplyAmmo + v.supplyFuel
    manifest(r, v, rounds)
    if (!base.code) v.forwardLoad = false
    if (base.code && v.supplyAmmo + v.supplyFuel > before) {
      b.loads++
      v.forwardLoad = true
      note(
        s,
        side,
        '完成',
        '补给站装载',
        '从库存转入 ' + (v.supplyAmmo + v.supplyFuel - before) + ' 份',
        '待前送交接',
        v,
      )
    }
  } else v.loading = 0
  if (!target) {
    task.finished = '已在补给站装载，受援分队暂无缺口'
    return true
  }
  v.targetId = null
  v.nextPlan = 0
  v.posture = 'idle'
  const load =
    (!v.supplyAmmo && (demand(target) || (target === preferred && target.ammo < target.maxAmmo)) && r.ammo) ||
    (!v.supplyFuel && lowFuel(target) && r.fuel > 2)
  const d = range(v, target)
  const waypoint = !load && nextLeg(s, v, 'supply', 2.5)
  const hazard = s.hazards.find((h) => !h.clear && range(h, v) < h.r)
  if (hazard && !hazard.known.includes(side)) hazard.known.push(side)
  if (hazard && !task?.urgent && !b.escort) {
    if (!v.delayedAt) v.delayedAt = s.t
    if (s.t - v.delayedAt < 4) {
      v.state = '路障检查'
      v.reason = '发现破损路段，等待安全窗口'
      return true
    }
  } else v.delayedAt = null
  if (!b.escort && v.seen.length && v.suppression > 0.5 && s.t > (v.lossUntil || 0) && v.supplyAmmo >= 4) {
    v.lossUntil = s.t + 15
    v.supplyAmmo -= 4
    note(s, side, '中断', '补给车遭截击', '无护卫且受压', '损失车载弹药 4', v)
  }
  if (waypoint || load || d > 5.4 || !s.nav.los(v, target, true)) {
    v.task = load ? 'reload' : 'deliver'
    v.state = load ? '回库装载' : '前送补给'
    v.reason = load ? '货厢见底 · 返回仓库' : '支援' + target.name + ' · 剩余 ' + Math.ceil(d) + ' 米'
    // Approach from behind. Narrow cover sometimes requires the runner to close a short final gap.
    const q =
      waypoint ||
      (load ? base : s.nav.free({ x: target.x + (d > 10 ? (side ? 3 : -3) : 0), z: target.z }, 1.55))
    v.endpoint = q
    if (!v.servicing)
      s.nav.move(
        v,
        q,
        (s.network?.[side]?.depot && s.network[side].routes.some((key) => key.includes('B')) ? 5.1 : 4.6) *
          (task?.urgent ? 1.12 : 1) *
          (hazard ? 0.65 : 1),
        dt,
      )
    return true
  }
  // Only hand over stock in a safe window. Dispatch is still allowed so
  // the truck can stage nearby without silently refilling a team in melee.
  if (unsafeHandoff(s, target) || unsafeHandoff(s, v)) {
    if (!v.waitForSafety)
      event(
        s,
        v,
        'interrupt',
        '交接暂缓',
        target.name + '附近仍在交火',
        '保留车载库存 · 等待安全窗口',
        v.deliveryChain,
      )
    v.waitForSafety = true
    v.task = 'standby'
    v.state = '暂缓交接'
    v.reason = target.name + ' · 等待脱离接触'
    v.transfer = 0
    return true
  }
  v.waitForSafety = false
  v.task = 'unload'
  v.state = '卸载补给'
  v.reason = '交接弹药与燃料 · ' + target.name
  v.path = []
  v.endpoint = { x: v.x, z: v.z }
  v.transfer += dt / (s.network?.[side]?.depot ? 1.28 : 1.8)
  if (v.transfer < 1) return true
  const ammo = Math.min(v.supplyAmmo, Math.max(0, target.maxAmmo - target.ammo))
  const fuel = lowFuel(target) ? Math.min(v.supplyFuel, Math.floor(6 - target.fuel)) : 0
  v.supplyAmmo -= ammo
  target.ammo += ammo
  v.supplyFuel -= fuel
  if (fuel) target.fuel += fuel
  target.nextPlan = 0
  if (!ammo && !fuel) {
    assign(s, v, null)
    return true
  }
  if (v.forwardLoad) b.arrivals++
  if (task?.subject === target.id) task.finished = '指定分队已收到补给'
  st.deliveries++
  st.deliveredAmmo += ammo
  st.deliveredFuel += fuel
  s.log(
    side,
    v.name + '抵达 · ' + target.name + (ammo ? ' 弹药 +' + ammo : '') + (fuel ? ' 燃料 +' + fuel : ''),
    1,
  )
  event(s, v, 'success', '前送交接', target.name, '弹药 +' + ammo + ' · 燃料 +' + fuel, v.deliveryChain)
  assign(s, v, null)
  v.checkDelivery = s.t + 0.2
  return true
}
