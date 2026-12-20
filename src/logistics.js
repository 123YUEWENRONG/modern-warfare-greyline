// The depot owns the reserve stock. A lorry takes a finite manifest on dispatch,
// then physically moves and unloads. A disabled vehicle retains its remaining cargo.
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const live = (u) => u.n && !u.disabled && !u.wreck
const demand = (u) => u.maxAmmo && u.ammo / u.maxAmmo <= 0.42
const lowFuel = (u) => u.role === 'apc' && u.fuel <= 2.3
const rounds = 64,
  litres = 4
function manifest(r, v) {
  const ammo = Math.min(rounds - v.supplyAmmo, r.ammo)
  const fuel = Math.min(litres - v.supplyFuel, Math.max(0, r.fuel - 2))
  v.supplyAmmo += ammo
  r.ammo -= ammo
  v.supplyFuel += fuel
  r.fuel -= fuel
}
function assign(s, v, target) {
  v.deliveryId = target?.id || null
  v.transfer = 0
  v.deliverySince = s.t
  if (target) s.log(v.side, v.name + '出发 · 前送补给至' + target.name)
}
export function hasSupply(s, u) {
  return s.units.some(
    (v) => v.side === u.side && v.role === 'supply' && live(v) && (v.supplyAmmo || s.resources[u.side].ammo),
  )
}
export function resupply(s, v, dt) {
  const side = v.side,
    base = s.bases[side],
    r = s.resources[side],
    st = s.stats[side],
    depot = range(v, base) < 6
  // A vehicle staged away from the depot is loaded before deployment.
  if (!v.staged) {
    v.staged = true
    const g = s.groupFor(v)
    if (g.start || g.route?.length) manifest(r, v)
  }
  const available = (u) =>
    u !== v &&
    u.side === side &&
    live(u) &&
    !u.carry &&
    !u.towId &&
    ((demand(u) && (v.supplyAmmo || r.ammo)) || (lowFuel(u) && (v.supplyFuel || r.fuel > 2)))
  let target = s.units[v.deliveryId - 1]
  if (target && (!available(target) || s.t - v.deliverySince > 56)) {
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
        (u.ammo === 0 ? 45 : 0) + (lowFuel(u) ? 18 : 0) + 25 * (1 - u.ammo / u.maxAmmo) - 0.35 * range(v, u)
      if (score > best) {
        target = u
        best = score
      }
    }
    if (target) assign(s, v, target)
  }
  if (!target) return false
  if (depot) manifest(r, v)
  v.targetId = null
  v.nextPlan = 0
  v.posture = 'idle'
  const load = (!v.supplyAmmo && demand(target) && r.ammo) || (!v.supplyFuel && lowFuel(target) && r.fuel > 2)
  const d = range(v, target)
  if (load || d > 5.4 || !s.nav.los(v, target, true)) {
    v.task = load ? 'reload' : 'deliver'
    v.state = load ? '回库装载' : '前送补给'
    v.reason = load ? '货厢见底 · 返回仓库' : '支援' + target.name + ' · 剩余 ' + Math.ceil(d) + ' 米'
    // Approach from behind. Narrow cover sometimes requires the runner to close a short final gap.
    const q = load ? base : s.nav.free({ x: target.x + (d > 10 ? (side ? 3 : -3) : 0), z: target.z }, 1.55)
    v.endpoint = q
    if (!v.servicing) s.nav.move(v, q, 4.6, dt)
    return true
  }
  v.task = 'unload'
  v.state = '卸载补给'
  v.reason = '交接弹药与燃料 · ' + target.name
  v.path = []
  v.endpoint = { x: v.x, z: v.z }
  v.transfer += dt / 1.8
  if (v.transfer < 1) return true
  const ammo = Math.min(v.supplyAmmo, Math.max(0, target.maxAmmo - target.ammo))
  const fuel = lowFuel(target) ? Math.min(v.supplyFuel, Math.floor(6 - target.fuel)) : 0
  v.supplyAmmo -= ammo
  target.ammo += ammo
  v.supplyFuel -= fuel
  if (fuel) target.fuel += fuel
  target.nextPlan = 0
  st.deliveries++
  st.deliveredAmmo += ammo
  st.deliveredFuel += fuel
  s.log(
    side,
    v.name + '抵达 · ' + target.name + (ammo ? ' 弹药 +' + ammo : '') + (fuel ? ' 燃料 +' + fuel : ''),
    1,
  )
  assign(s, v, null)
  v.checkDelivery = s.t + 0.2
  return true
}
