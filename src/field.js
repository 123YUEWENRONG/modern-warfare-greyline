import { wear } from './formations.js'
import { width as mapWidth, halfX as edgeX, halfZ as edgeZ } from './frontier.js'
import { memberFire, memberSight } from './individuals.js'
// Tactical actions share the fixed simulation clock. An animation can show a
// pending action, but only a completed action may change weapon or radio state.
import { begin, advance, cancel, event, cards } from './atoms.js'
import { strike } from './contact.js'
import { leave } from './traces.js'
import { finishSmoke } from './reactions.js'
import { weapons } from './doctrine.js'
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const clamp = (n, min = 0, max = 1) => Math.max(min, Math.min(max, n))
const vehicle = (u) => ['apc', 'tow', 'supply'].includes(u.role)
const valid = (u) => u && u.n && !u.wreck && !u.disabled && !u.transit
const pos = (u) => ({ x: u.x, z: u.z })
const firing = new Set(['single', 'short', 'long'])
const jobs = new Set(['melee', 'jam', 'barrel', 'reload', 'switchAmmo', 'setup', 'camo', 'smoke', ...firing])

const combatDrill = (u) =>
  (u.directive?.active && u.directive.kind === 'cover') ||
  u.drill?.mode === 'cover' ||
  u.drill?.mode === 'guard'
export const locked = (u) => jobs.has(u.action?.id)
export const signature = (u) => {
  const hull = vehicle(u) ? 1.2 : 1 - 0.15 * (u.cover || 0)
  const conspicuous = (u.camouflaged ? 0.64 : 1) * clamp(u.action?.exposure ?? 1, 0.5, 1.3)
  return (
    hull *
    (u.manual ||
    (u.directive?.active &&
      (['probe', 'feint', 'jam'].includes(u.directive.kind) ||
        (u.directive.kind === 'supply' && u.directive.urgent)))
      ? 1.18
      : u.directive?.active && u.directive.kind === 'silent'
        ? 0.73
        : 1) *
    clamp(conspicuous + (u.firing ? 0.18 : 0), 0.46, 1.24)
  )
}
export function sightRange(s, u) {
  const sky = 1 - 0.09 * (s.weather?.wet || 0) - 0.06 * (s.weather?.snow || 0)
  return (
    u.sight *
    (u.directive?.active && u.directive.kind === 'probe' ? 1.13 : 1) *
    sky *
    (s.stage === 2 ? 0.88 : 1) *
    (1 - 0.33 * u.suppression) *
    (u.role === 'scout' && s.groupFor(u).mission === 'recon' ? 1.15 : 1) *
    (u.peeking ? 1.08 : 1)
  )
}
export function kit(u) {
  u.magCap = Math.min(u.maxAmmo, { apc: 5, mg: 8, at: 3, sniper: 4 }[u.role] || 6)
  u.mag = Math.min(u.magCap, u.ammo)
  u.heat = 0
  u.jammed = false
  u.ammoType = '通用'
  u.retryWork = 0
  u.prepUntil = 0
  u.deployed = false
  u.camouflaged = false
  u.droneWarningUntil = -1
  u.evasionUntil = -1
  u.nextLook = 1 + (u.id % 7) * 0.36
  u.action = null
}
function work(s, u, id, reason, opt = {}) {
  if (u.action) {
    if (u.action.passive || locked(u)) return false
    // A natural transition out of a stride, distinct from forced cancellation.
    if (!u.action.fire && id !== 'duck' && id !== 'evade' && id !== 'smoke') return false
    if (u.action.id === 'peek') cancel(s, u, reason)
    else u.action = null
  }
  const ok = begin(s, u, id, { reason, chain: u.drill?.chain, ...opt })
  if (!ok) u.retryWork = s.t + 0.75
  return ok
}
export function canFire(u) {
  return !!(
    valid(u) &&
    u.mag > 0 &&
    u.ammo > 0 &&
    !u.carry &&
    !u.towId &&
    !u.servicing &&
    !u.jammed &&
    (!u.action || (u.action.fire && u.action.hands < 2 && !locked(u)))
  )
}
export function tickAction(s, u, dt) {
  u.mag = Math.min(u.mag, u.ammo)
  u.heat = Math.max(0, u.heat - dt * (u.role === 'mg' ? 0.023 : 0.05))
  const a = advance(s, u, dt)
  if (!a) return
  const id = a.id
  if (id === 'peek') {
    u.peeking = false
    u.peekOrigin = null
    u.nextLook = s.t + 2 + (u.id % 4)
    if (a.outcome === 'done' || u.suppression > 0.5)
      begin(s, u, 'duck', { reason: '结束观察 · 收回剪影', chain: a.chain })
  }
  if (a.outcome !== 'done') {
    u.retryWork = s.t + 0.65
    u.nextPlan = 0
    if (id === 'smoke') s.command[u.side].smokeReady = s.t + 1
    if (firing.has(id)) u.nextFire = s.t + 0.52
    if (
      a.fallback &&
      ['duck', 'rest', 'lowCrawl', 'hide', 'guard', 'reverse', 'walk', 'highCrawl'].includes(a.fallback)
    ) {
      if (!u.action) begin(s, u, a.fallback, { reason: a.reason, chain: a.chain })
    }
    return
  }
  switch (id) {
    case 'melee':
      strike(s, u, a)
      break
    case 'reload':
      u.mag = Math.min(u.magCap, u.ammo)
      u.reloadAt = null
      u.reloadDeadline = 0
      u.nextPlan = 0
      break
    case 'barrel':
      u.heat = 0.03
      u.barrels = (u.barrels || 0) + 1
      break
    case 'jam':
      u.jammed = false
      u.heat *= 0.55
      break
    case 'switchAmmo':
      u.ammoType = a.desired
      u.ammoLock = s.t + 5
      break
    case 'setup':
      u.deployed = true
      u.setupAt = pos(u)
      leave(s, u, 'radio')
      break
    case 'camo':
      u.camouflaged = true
      break
    case 'smoke':
      finishSmoke(s, u, a)
      break
    default:
      if (firing.has(id)) {
        if (a.feint) {
          if (!completeFeint(s, u, a)) {
            u.nextFire = s.t + 0.5
            event(s, u, 'interrupt', '佯攻射击', '射界、交战规则或任务已改变', '保留弹药', a.chain)
          }
          return
        }
        const t = s.units[a.targetId - 1]
        const roe = s.orders[u.side].roe
        const validShot =
          canFire(u) &&
          valid(t) &&
          t.side !== u.side &&
          u.suppression < 0.86 &&
          ((s.nav.los(u, t) && dist(u, t) <= weapons[s.weapon(u, t)][0]) ||
            memberSight(s, u, t, weapons[s.weapon(u, t)][0])) &&
          (u.seen.includes(t.id) ||
            (u.link > 0.48 &&
              s.intel[u.side].some((e) => e.id === t.id && e.confidence > 0.67 && s.t - e.time < 1.25))) &&
          !(roe === 'return' && s.t - u.lastHit > 9 && dist(u, t) > 9) &&
          (s.weapon(u, t) !== 'at' || s.safe(u.side, t, 'fpv'))
        if (!validShot || !s.shot(u, t, a)) {
          u.nextFire = s.t + 0.42
          event(
            s,
            u,
            'interrupt',
            cards[id].name,
            validShot ? '友军穿过射界' : '失去射界或目标条件改变',
            '停止射击 · 保留弹药',
            a.chain,
          )
        } else {
          u.state = cards[id].name
          u.reason =
            (u.observer && u.observer !== u.name ? u.observer + '引导' : '目视接触') + ' · 敌' + t.name
        }
      }
  }
}
// Magazine, heat and total ammunition are different stocks. Loading only
// reclassifies rounds already held by the unit. A delivery cannot clear a jam.
export function arm(s, u, target, ready) {
  if (
    !u.maxAmmo ||
    !u.ammo ||
    u.firing ||
    locked(u) ||
    u.carry ||
    u.servicing ||
    s.t < u.retryWork ||
    u.action?.passive
  )
    return
  if (u.action && !u.action.fire) return
  if (u.jammed) {
    work(s, u, 'jam', '武器卡壳 · 暂停射击', { chain: u.faultChain })
    return
  }
  if (u.role === 'mg' && u.heat >= 1) {
    work(s, u, 'barrel', '持续射击导致过热')
    return
  }
  if (
    !u.mag ||
    (u.mag === 1 &&
      u.ammo > 2 &&
      u.cover > 0.42 &&
      !u.seen.length &&
      !u.moving &&
      s.t - u.lastHit > 4 &&
      u.task === 'baseFire')
  ) {
    if (!vehicle(u) && u.cover < 0.29 && u.seen.length && u.task !== 'retreat' && u.task !== 'delay') {
      if (!u.reloadDeadline) {
        u.reloadDeadline = s.t + 2.2
        u.reloadAt = s.nav.seek(u, u, s.units[u.seen[0] - 1], 3.5)
        event(s, u, 'action', '寻找换弹掩体', '弹匣耗尽', '暂缓射击 · 就近隐蔽', u.drill?.chain)
      }
      if (u.reloadAt && s.t < u.reloadDeadline && dist(u, u.reloadAt) > 0.64) return
    }
    u.reloadAt = null
    u.reloadDeadline = 0
    work(s, u, 'reload', u.cover >= 0.29 ? '掩体后更换弹匣' : '弹匣耗尽 · 低姿换弹', { chain: u.faultChain })
    return
  }
  if (!ready || !valid(target) || !canFire(u)) return
  if (['at', 'apc'].includes(u.role)) {
    const desired = vehicle(target) ? '穿甲' : '通用'
    if (desired !== u.ammoType && s.t >= (u.ammoLock || 0)) {
      work(s, u, 'switchAmmo', '目标类型变化 · ' + desired, { desired })
      return
    }
  }
  const precision =
    u.role === 'sniper' ||
    u.role === 'apc' ||
    u.role === 'at' ||
    u.ammo < 3 ||
    u.mag < 2 ||
    s.orders[u.side].roe === 'careful' ||
    u.tier !== '正常'
  const mode =
    precision || u.suppression > 0.78
      ? 'single'
      : u.suppression <= 0.68 && (u.role === 'mg' || (combatDrill(u) && u.mag >= 3))
        ? 'long'
        : 'short'
  work(s, u, mode, combatDrill(u) ? '保持掩护射界' : u.observer ? '接收目标报告' : '目视接敌', {
    targetId: target.id,
    chain: u.drill?.chain || 'fire-' + u.id + '-' + s.tick,
  })
}
export function fired(s, u, t, shot) {
  const mode = shot.id
  const spend = Math.min(u.mag, u.ammo, mode === 'long' ? 2 : 1)
  if (u.directive?.active && ['move', 'probe'].includes(u.directive.kind)) u.directive.rounds += spend
  if (u.directive?.kind === 'feint' && u.directive.active) {
    const stats = s.staff[u.side].pressureStats
    if (!u.directive.rounds && spend) stats.chains++
    stats.rounds += spend
    u.directive.rounds += spend
  }
  u.mag -= spend
  u.ammo -= spend
  u.lastShotTarget = t.id
  u.heat += mode === 'long' ? 0.36 : mode === 'short' ? 0.17 : 0.09
  leave(s, u, 'casing')
  if (!vehicle(u) && u.ammo) {
    const surface = s.nav.surface[(edgeZ + Math.round(u.z)) * (mapWidth + 1) + edgeX + Math.round(u.x)]
    const risk = wear(u, s.weather.wet, surface === 2) * (u.improvised ? 1.55 : 1)
    // Volley zero is a real shot. Keep the wear stream separate from hit rolls.
    const index = u.wearIndex ?? 0
    u.wearIndex = index + 1
    let h = Math.imul(u.id * 137 + s.seed + index * 991, 2654435761)
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
    const sample = ((h ^ (h >>> 15)) >>> 0) / 4294967296
    if (sample < risk) {
      if (s.stats?.[u.side]) s.stats[u.side].jams = (s.stats[u.side].jams || 0) + 1
      u.jammed = true
      u.faultChain = shot.chain
      u.nextPlan = 0
      event(
        s,
        u,
        'fail',
        '武器卡壳',
        surface === 2 ? '泥泞与磨损' : u.heat > 0.6 ? '积热与磨损' : '供弹异常',
        '停止射击 · 等待排障',
        shot.chain,
      )
      s.log(u.side, u.name + ' · 卡壳，准备排障')
    } else u.faultChain = null
  }
}
export function applyDrill(s, u, task, mark, pace, avoid) {
  const a = u.drill,
    explicit = task === 'route' || s.groupFor(u).mission === 'hold'
  if (task === 'retreat' && !['withdraw', 'evade', 'cover'].includes(a?.mode)) return null
  if (
    !a ||
    a.until < s.t ||
    a.mode === 'normal' ||
    !['advance', 'baseFire', 'scout', 'flank', 'secure', 'overwatch', 'route', 'retreat'].includes(task)
  )
    return null
  // A drill adds local movement, never replaces a commander's route or a
  // technical task. A reported danger can temporarily divert the group.
  if (explicit && a.mode !== 'evade' && a.mode !== 'bound') return null
  if (u.tier === '自保' && a.mode !== 'evade') return null
  const point = a.point && Number.isFinite(a.point.x + a.point.z) ? a.point : null
  const nearby = point && dist(point, u) <= 17
  const urgent = task === 'secure' || s.t > s.limit * 0.71 || u.pressForward
  switch (a.mode) {
    case 'cover':
    case 'guard':
      if (urgent && !u.seen.length) return null
      if (!nearby && !u.seen.length && a.mode === 'cover') return null
      mark = nearby ? point : u
      avoid = nearby ? 1.5 : 0
      break
    case 'withdraw':
      if (!point) return null
      mark = point
      avoid = 2
      pace = 1.13
      break
    case 'hide':
      if (urgent || (!u.seen.length && s.t - u.lastHit > 5)) return null
      mark = u
      avoid = 0
      break
    case 'evade':
      if (point) {
        mark = point
        avoid = 1
      }
      pace = 1.26
      break
    case 'bound':
      pace *= 1.09
      break
    case 'flank':
    case 'search':
      if (!nearby || urgent || dist(point, u) < 1.3) return null
      mark = point
      avoid = 1.4
      break
    default:
      return null
  }
  return { mark, pace, avoid, state: a.name, why: a.reason }
}
function nearCorner(s, u) {
  if (!(u.seen.length || s.t - u.lastContact < 6 || u.drill?.mode === 'search')) return false
  return s.map.obstacles.some(
    (o) =>
      o.hp &&
      o.h > 1.05 &&
      Math.abs(Math.abs(u.x - o.x) - o.w / 2) < 1.9 &&
      Math.abs(Math.abs(u.z - o.z) - o.d / 2) < 1.9,
  )
}
export function posture(s, u, move) {
  const mode = u.drill?.mode
  if (u.role === 'hq') {
    if (u.servicing || u.task === 'delay') return
    if (move && dist(u, u.endpoint) > 1.1) {
      if (u.deployed || u.camouflaged) {
        u.deployed = u.camouflaged = false
        event(s, u, 'degrade', '指挥节点收拢', '接到转移指令', '转用移动中继 · 共享范围下降', u.drill?.chain)
        leave(s, u, 'radio')
      }
      if (!u.action && s.t >= u.retryWork) work(s, u, 'relocate', '移动中继')
    } else if (s.t >= u.retryWork) {
      if (u.action?.id === 'relocate') cancel(s, u, '抵达架设位置')
      if (!u.deployed && !u.action) work(s, u, 'setup', '恢复通信覆盖')
      else if (!u.camouflaged && !u.action) work(s, u, 'camo', '节点静止 · 降低被发现概率')
    }
    return
  }
  if (vehicle(u) || u.firing || u.action?.passive || locked(u) || u.task === 'delay') return
  const urgent = u.droneWarningUntil > s.t
  if (urgent && u.action?.id !== 'evade' && u.evasionUntil <= s.t) {
    if (u.action) cancel(s, u, '发现低空威胁')
    if (work(s, u, 'evade', '低空威胁 · 分散隐蔽', { chain: u.warnChain })) u.evasionUntil = s.t + 2.4
  }
  if (u.action || s.t < u.retryWork) return
  if (u.resting && !move) {
    begin(s, u, 'rest', { reason: '体力过低' })
    return
  }
  let id
  if (move) {
    const trench =
      s.nav.inTrench?.(u) ||
      s.map.trenches.some((o) => Math.abs(o.x - u.x) <= o.w * 0.5 && Math.abs(o.z - u.z) <= o.d * 0.5)
    if (u.suppression > 0.68) id = 'lowCrawl'
    else if (trench) id = 'trench'
    else if (
      (u.task === 'seek' ||
        u.task === 'rally' ||
        u.task === 'retreat' ||
        u.reloadAt ||
        mode === 'withdraw') &&
      (u.seen.length || s.t - u.lastHit < 5)
    )
      id = 'reverse'
    else if (nearCorner(s, u)) id = 'slice'
    else if (u.suppression > 0.4 || u.load > 0.78) id = 'highCrawl'
    else if (mode === 'bound' || (u.style === 'assault' && s.t - u.lastContact < 6 && u.fatigue < 0.58))
      id = 'bound'
    else return
  } else {
    if (u.cover > 0.27 && s.t >= u.nextLook && u.suppression < 0.48 && u.tier !== '自保') {
      const side = Math.floor((s.tick + u.id * 11) / 47) % 2 ? 1 : -1
      const point = { x: u.x + 0.75 * side * Math.cos(u.yaw), z: u.z - 0.75 * side * Math.sin(u.yaw) }
      if (s.nav.clear(u, point, 0.16)) {
        if (begin(s, u, 'peek', { reason: '掩体侧向观察', point, chain: u.drill?.chain })) {
          u.peekOrigin = point
          u.peeking = true
        }
        u.nextLook = s.t + 4
        return
      }
      u.nextLook = s.t + 1
    }
    if (mode === 'hide') id = 'hide'
    else if (combatDrill(u) || u.task === 'overwatch') id = 'guard'
    else return
  }
  if (!begin(s, u, id, { reason: u.drill?.reason || u.reason, chain: u.drill?.chain })) {
    const fallback = cards[id]?.fallback
    if (
      fallback &&
      ['walk', 'highCrawl', 'duck', 'guard', 'lowCrawl', 'hide'].includes(fallback) &&
      fallback !== id
    )
      begin(s, u, fallback, { reason: '动作降级' })
    u.retryWork = s.t + 0.7
  }
}
export function motionFactor(s, u) {
  const speed = u.action?.speed ?? 1
  const wet = (s.weather?.wet || 0) * 0.042 + (s.weather?.snow || 0) * 0.05
  // An unburdened team builds up speed between contacts. Keep the
  // timing of crawling, bounding, reversing, and weapon work unchanged.
  const stride =
    !vehicle(u) &&
    u.role !== 'hq' &&
    !u.firing &&
    !u.carry &&
    !u.servicing &&
    (!u.action || u.action.id === 'walk')
  const strideTime = Math.min(s.t - (u.lastShot ?? -99), s.t - u.lastHit)
  const transfer = stride
    ? 1 +
      0.36 *
        clamp((strideTime - 0.5) / 1.25) *
        clamp(1 - 1.45 * u.suppression) *
        clamp(1 - 0.92 * u.fatigue) *
        clamp(1 - Math.max(0, u.load - 0.38))
    : 1
  return speed * transfer * (1 - wet) * (u.role === 'hq' && u.action?.id !== 'relocate' ? 0 : 1)
}

// A demonstration uses a normal, interruptible burst. It cannot invent a
// contact or hit an unseen unit. Its effects are ammunition, sound and exposure.
function validFeint(s, u) {
  const task = u.directive
  return (
    task?.active &&
    task.kind === 'feint' &&
    !task.returning &&
    canFire(u) &&
    !u.firing &&
    !u.seen.length &&
    u.suppression < 0.44 &&
    u.fatigue < 0.82 &&
    u.tier !== '自保' &&
    s.orders[u.side].roe === 'free' &&
    s.t >= u.nextFire &&
    s.t >= u.cool &&
    task.rounds < 2 &&
    dist(u, task.point) < 15
  )
}
function clean(s, u, p) {
  if (!s.nav.los(u, p)) return false
  const x = p.x - u.x,
    z = p.z - u.z
  return !s.units.some((v) => {
    if (v === u || v.side !== u.side || !valid(v)) return false
    const k = Math.min(1, Math.max(0, ((v.x - u.x) * x + (v.z - u.z) * z) / (x * x + z * z || 1)))
    return Math.hypot(v.x - u.x - x * k, v.z - u.z - z * k) < 1.5
  })
}
export function feintFire(s, u) {
  if (u.directive?.kind !== 'feint' || !validFeint(s, u) || s.t < u.retryWork) return false
  const t = u.directive,
    p = t.point
  const dir = dist(u, p) < 3 ? (u.side ? -1 : 1) : 0
  const aim = dir ? { x: u.x + dir * 7, z: u.z } : pos(p)
  if (Math.abs(aim.x) > edgeX - 1 || !clean(s, u, aim)) return false
  return work(s, u, 'short', '佯攻牵制 · 检查射界', { feint: true, point: aim, chain: t.chain })
}
function completeFeint(s, u, a) {
  const p = a.point
  if (!validFeint(s, u) || a.chain !== u.directive.chain || !clean(s, u, p)) return false
  const shooter = u.members?.length
    ? u.members.find((m) => m.hp > 0 && m.ammo > 0 && m.suppression < 0.6 && s.nav.los(m, p))
    : u
  if (!shooter) return false
  u.shooterId = shooter.id
  u.yaw = Math.atan2(p.x - u.x, p.z - u.z)
  u.flash = s.t + 0.44
  u.firing = true
  u.nextFire = s.t + 2.6
  u.lastBurst = a.id
  s.fx('shot', { ...pos(shooter), id: u.id }, p, u.side)
  Object.assign(s.effects.at(-1), { burst: a.id, uid: u.id, memberId: shooter.id })
  fired(s, u, p, a)
  memberFire(s, u, p, 1)
  s.stats[u.side].shots++
  leave(s, u, 'noise')
  event(s, u, 'success', '佯攻实弹牵制', '未发现可确认目标 · 对空地射击', '弹药 −1 · 暴露射位', a.chain)
  return true
}
