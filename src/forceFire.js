// Fictional support cards. A card augments an ordinary mortar / drone request.
// It is quoted before approval and validated again at release. No target unit
// or opposing intelligence is consulted for selection or guidance.
import { armyLog } from './armies.js'
import { event } from './atoms.js'
import { leave } from './traces.js'
import { canFire, fired, sightRange } from './field.js'
import { inSector } from './command.js'
import { memberFire, memberShooter } from './individuals.js'
import { onLaunch } from './reactions.js'

export const fireCards = {
  longGun: {
    name: '远程炮兵',
    army: 'regular',
    tech: 2,
    cost: { shells: 2 },
    prep: 0.85,
    duration: 4.4,
    spread: 1.8,
    radius: 6.6,
    damage: 96,
    cadence: 1.1,
    safe: 'mortar',
  },
  rotor: {
    name: '直升机支援',
    army: 'regular',
    tech: 2,
    cost: { fuel: 2, shells: 1 },
    prep: 1,
    duration: 5.8,
    spread: 0.95,
    radius: 3.6,
    damage: 101,
    cadence: 1.25,
    safe: 'mortar',
    sensor: 10,
    jam: 0.29,
    screen: 0.48,
    intercept: 0.21,
  },
  barrage: {
    name: '火箭齐射',
    army: 'barrage',
    cost: { shells: 3 },
    prep: 0.35,
    duration: 3.7,
    salvo: 3,
    interval: 0.55,
    spread: 7.8,
    radius: 4.4,
    damage: 62,
    cadence: 0.86,
    safe: 'mortar',
  },
  scrap: {
    name: '简易火箭',
    army: 'irregular',
    cost: { shells: 1 },
    prep: 0.6,
    duration: 3.6,
    spread: 6.5,
    radius: 4.7,
    damage: 68,
    cadence: 1,
    safe: 'mortar',
    fail: 0.17,
    accident: 0.23,
  },
  rover: {
    name: '自爆地面无人机',
    army: 'irregular',
    cost: { drones: 1, parts: 1 },
    prep: 0.5,
    speed: 5.2,
    spread: 1.2,
    radius: 3.1,
    damage: 94,
    cadence: 1,
    safe: 'fpv',
    fail: 0.12,
    accident: 0.32,
    sensor: 6,
    jam: 0.68,
    screen: 0.51,
    intercept: 0.43,
  },
}
const costLabels = { shells: '炮弹', fuel: '燃料', drones: '机体', parts: '备件' }
const costText = (p) =>
  Object.entries(p.cost)
    .map(([k, n]) => n + ' ' + costLabels[k])
    .join(' + ')
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const point = ({ x, z }) => ({ x, z })
const stocked = (r, p) => Object.entries(p.cost).every(([k, n]) => r[k] >= n)
const active = (u) => u.n > 0 && !u.disabled && !u.wreck && !u.transit && !u.staging && !u.abandoned
const economize = (a) => a.policy === 'save' || a.policy === 'recover'
const ready = (a, r, p) => p.army === a.id && (!p.tech || a.tech >= p.tech) && stocked(r, p)
export function pilotAvailable(s, i) {
  const a = s.armies?.[i],
    r = s.resources[i]
  if (a?.id === 'irregular') return stocked(r, fireCards.rover)
  return r.drones > 0 || (a && !economize(a) && ready(a, r, fireCards.rotor))
}

// No added units or synthetic contacts. Multiple crews share one release
// clock, rotating launch duty between ready, connected teams.
export function mortarCrew(s, i, teams) {
  const crews = teams.filter((u) => u.role === 'mortar')
  if (s.armies?.[i]?.id === 'barrage')
    crews.sort(
      (a, b) => (a.lastShot ?? -1) - (b.lastShot ?? -1) || a.suppression - b.suppression || a.id - b.id,
    )
  return crews[0]
}
export function preferSalvo(s, i) {
  const a = s.armies?.[i]
  return (
    a?.id === 'barrage' &&
    !economize(a) &&
    (a.policy === 'push' || s.t < 95) &&
    stocked(s.resources[i], fireCards.barrage)
  )
}

// An empty string selects the standard 3.1 carrier, null declines the request.
export function selectProgram(s, i, type, high, cluster, preferred) {
  const a = s.armies?.[i]
  if (!a) return ''
  const r = s.resources[i]
  const pilot = type === 'fpv'
  if (economize(a) && !preferred && (!high || a.policy === 'recover')) return null
  if (a.id === 'irregular') {
    const id = pilot ? 'rover' : 'scrap'
    return ready(a, r, fireCards[id]) ? id : null
  }
  // The regular SOP preserves a first load for the workshop. A commander
  // can override that choice with the push policy, at the same inventory cost.
  if (
    a.id === 'regular' &&
    a.policy === 'auto' &&
    !pilot &&
    !high &&
    a.tech < fireCards.longGun.tech &&
    s.t < 135 &&
    r.shells <= 3
  )
    return null
  if (!economize(a)) {
    const id = pilot ? 'rotor' : a.id === 'barrage' ? 'barrage' : 'longGun'
    if (
      (high || cluster || a.policy === 'push' || a.id === 'regular' || (a.id === 'barrage' && s.t < 95)) &&
      ready(a, r, fireCards[id])
    )
      return id
  }
  return pilot && !r.drones ? null : ''
}

export function quoteProgram(id) {
  if (!id) return null
  const spec = fireCards[id]
  return {
    program: id,
    programName: spec.name,
    quote: spec.name + ' · ' + costText(spec),
    prep: spec.prep,
    safe: spec.safe,
  }
}

export function recheckProgram(s, q) {
  if (!q.program) return null
  const a = s.armies[q.side],
    spec = fireCards[q.program]
  if (a.id !== spec.army || (spec.tech && a.tech < spec.tech)) return '整备设施离线'
  if (economize(a) && a.id !== 'irregular') return '改为节用，重新核对授权'
  if (!stocked(s.resources[q.side], spec)) return costText(spec) + ' · 库存不足'
  return null
}

export function cancelProgram(s, q, why) {
  if (q.program) armyLog(s, q.side, 'fireAbort', q.programName + '暂缓 · ' + why + '，保留库存')
}

function lose(s, flight, location, why, accident = false) {
  const { origin: u, program, chain } = flight
  flight.failed = true
  flight.t = s.t
  const name = fireCards[program].name
  const reason = why + (accident ? ' · 就地自毁，波及范围内双方单位' : ' · 已消耗库存')
  event(s, u, 'fail', name + '失效', why, reason, chain)
  armyLog(s, u.side, 'fireLoss', name + ' · ' + reason)
  if (accident) s.blast(location, u, program)
  else s.fx('hit', location, location, u.side)
  if (program === 'rover') leave(s, u, 'fpv', location)
}

// Navigation is evaluated from the operator's perspective. The destination
// is the last approved report, never the hidden live position of the target.
function groundPath(s, u, p) {
  const route = s.nav.plan(u, p, 0.29, 'steady')
  if (!route.length || distance(route.at(-1), p) > 1.75) return null
  let from = u,
    total = 0
  const path = [{ ...point(u), length: 0 }]
  for (const v of route) {
    total += distance(from, v)
    path.push({ ...point(v), length: total })
    from = v
  }
  return path
}
export function travelPoint(path, fraction) {
  const length = path.at(-1).length * Math.max(0, Math.min(1, fraction))
  let i = 1
  while (i < path.length - 1 && path[i].length < length) i++
  const a = path[i - 1],
    b = path[i],
    t = (length - a.length) / Math.max(0.00001, b.length - a.length)
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
}

// Called only after the ordinary approval, link, staffing and safety gates.
export function launchProgram(s, u, q, pointOfAim, report, corrected) {
  const id = q.program,
    spec = fireCards[id],
    side = q.side,
    stock = s.resources[side]
  const spread = spec.spread * (1.6 - report.confidence) * (corrected ? 0.62 : 1)
  const targets = []
  for (let j = 0; j < (spec.salvo || 1); j++) {
    const p = {
      x: pointOfAim.x + (s.rng() - 0.5) * spread * 2,
      z: pointOfAim.z + (s.rng() - 0.5) * spread * 2,
    }
    const path = id === 'rover' ? groundPath(s, u, p) : null
    if (id === 'rover' && !path) {
      cancelProgram(s, q, '地面通路不连通')
      event(s, u, 'reject', spec.name, '地面通路不连通', '等待重新选路，保留库存', q.chain)
      return false
    }
    const duration = path ? Math.max(1, path.at(-1).length / spec.speed) : spec.duration
    const start = s.t + j * (spec.interval || 0)
    targets.push({
      p: path ? point(path.at(-1)) : p,
      aim: point(pointOfAim),
      origin: u,
      program: id,
      type: id,
      path,
      start,
      duration,
      t: start + duration,
      chain: q.chain,
    })
  }
  for (const [key, n] of Object.entries(spec.cost)) stock[key] -= n
  onLaunch(s, u, q, targets[0], corrected)
  armyLog(s, side, id, spec.name + ' · ' + costText(spec) + (corrected ? ' · 观察修正' : ' · 最后有效报告'))
  if (spec.fail && s.rng() < spec.fail) {
    lose(s, targets[0], u, '器材故障', s.rng() < spec.accident)
    return true
  }
  for (const flight of targets) {
    s.impacts.push(flight)
    const source = id === 'rotor' ? s.bases[side] : u
    s.fx(q.type, source, flight.p, side)
    Object.assign(s.effects.at(-1), { program: id, flight })
  }
  return true
}

function vulnerable(s, f, where, defenders) {
  const { origin, program, chain } = f,
    side = 1 - origin.side,
    p = fireCards[program]
  const witness = defenders.find((v) => v.link > 0.35)
  const c = s.staff[side]
  const jam =
    witness &&
    c.ew &&
    s.units.some((v) => v.side === side && v.role === 'hq' && active(v) && v.deployed && v.hp > 40) &&
    s.bandwidth(side)
  if (jam) {
    event(s, witness, 'counter', '电子防护', '本地观察来袭', '占用 1 格带宽', chain)
    if (s.rng() < p.jam) {
      armyLog(s, side, 'intercept', '电子防护阻断' + p.name)
      lose(s, f, where, '引导中断')
      return
    }
  }
  const rover = program === 'rover'
  // The transient contact exists only for this local reaction. It is never
  // added to the other side's sight list, blackboard or roster.
  const contact = { ...point(where), id: null, role: 'fpv', n: 1, side: origin.side }
  let shooter
  const guard = defenders.find(
    (v) =>
      (rover ? ['engineer', 'rifle', 'mg', 'apc'] : ['mg', 'apc']).includes(v.role) &&
      inSector(v, where) &&
      s.orders[side].roe !== 'return' &&
      v.nextFire <= s.t &&
      !v.firing &&
      !v.manual &&
      !v.service &&
      !v.transit &&
      canFire(v) &&
      (shooter = memberShooter(s, v, contact)),
  )
  if (!guard) return
  fired(s, guard, contact, { id: 'single', chain })
  memberFire(s, guard, contact, 1)
  guard.nextFire = s.t + 2
  guard.lastShot = s.t
  guard.flash = s.t + 0.32
  s.stats[side].shots++
  s.fx('shot', { ...point(shooter), id: guard.id }, where, side)
  const success = s.rng() < p.intercept
  event(
    s,
    guard,
    'counter',
    '本地防护',
    p.name + '进入视野',
    success ? '成功拦截' : '拦截未中，消耗 1 份备弹',
    chain,
  )
  if (success) {
    armyLog(s, side, 'intercept', guard.name + '拦截' + p.name)
    lose(s, f, where, '来袭载具损失')
  }
}

export function advanceProgram(s, f) {
  if (!f.program || f.failed || f.start > s.t) return
  const spec = fireCards[f.program]
  if (!spec.sensor) return
  const rover = f.program === 'rover'
  const where = rover ? travelPoint(f.path, (s.t - f.start) / f.duration) : f.p
  if (rover) {
    if (f.prev && !s.nav.clear(f.prev, where, 0.29, f.origin.side)) {
      lose(s, f, f.prev, '前路被阻')
      return
    }
    f.prev = where
  } else if (f.t - s.t > 1.55) return
  if (!f.warned) {
    const defenders = s.units.filter(
      (v) =>
        active(v) &&
        v.side !== f.origin.side &&
        v.suppression < 0.75 &&
        distance(v, where) < Math.min(sightRange(s, v), spec.sensor) &&
        s.nav.los(v, where),
    )
    if (defenders.length) {
      f.warned = true
      for (const v of defenders) {
        v.droneWarningUntil = Math.max(v.droneWarningUntil || 0, Math.min(s.t + 2.4, f.t + 0.2))
        v.warnChain = 'def-' + f.chain
        v.nextPlan = 0
      }
      event(s, defenders[0], 'counter', '本地预警', spec.name + '进入视野', '分散并尝试拦截', f.chain)
      vulnerable(s, f, where, defenders)
    }
  }
  if (f.failed || f.t > s.t) return
  const smoke = s.smokes.some((q) => distance(q, where) < q.r)
  if (!active(f.origin) || f.origin.link < 0.25 || (smoke && s.rng() < spec.screen)) {
    lose(s, f, where, smoke ? '烟幕遮断' : '操作组失联')
    return
  }
  if (rover) leave(s, f.origin, 'fpv', where)
}
