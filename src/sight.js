import { weapons } from './doctrine.js'
import { sightRange } from './field.js'
import { halfX, halfZ } from './frontier.js'

// This estimate is local to a single friendly formation. Don't use nav.los:
// it includes smoke that has not yet been observed from the friendly side.
// Only cartographic geometry and smoke already shown by World are eligible.
const previews = new WeakMap()
const cyan = '#89f2e7',
  gold = '#ffd486',
  orange = '#ff9564'

function sample(b, unit, origin, facing) {
  const { s, world } = b
  const { x, z } = origin
  const sight = sightRange(s, unit)
  const gun = unit.role === 'at' ? 'at' : s.weapon(unit, { role: 'rifle' })
  const range = unit.maxAmmo && unit.ammo ? weapons[gun][0] : 0
  const radius = Math.max(sight, range)
  const full = !facing || Math.hypot(facing.x - x, facing.z - z) < 0.01
  const mid = full ? 0 : Math.atan2(facing.z - z, facing.x - x)
  const half = full ? Math.PI : Math.PI / 4
  const key = [unit.id, x, z, sight, range, full, mid, s.tick, world.fog].join('/')
  const last = previews.get(b)
  if (last?.key === key) return last

  // Sample both sides of each skyline corner so even narrow gaps are legible.
  const angles = []
  const count = full ? 180 : 46
  for (let n = 0; n <= count; n++) angles.push(mid + half * ((2 * n) / count - 1))
  const addCorner = (a) => {
    const delta = Math.atan2(Math.sin(a - mid), Math.cos(a - mid))
    if (Math.abs(delta) < half - 0.0003) angles.push(mid + delta - 0.0003, mid + delta + 0.0003)
  }
  const walls = []
  for (const o of s.map.obstacles) {
    if (
      o.kind === 'water' ||
      o.h <= 1.6 ||
      Math.abs(o.x - x) > o.w / 2 + radius ||
      Math.abs(o.z - z) > o.d / 2 + radius
    )
      continue
    // Out of observation, use the original map, not remote damage state.
    if (o.hp === 0 && (!world.fog || world.inSight(o))) continue
    const a = o.x - x - o.w / 2,
      c = o.z - z - o.d / 2
    walls.push({ a, b: a + o.w, c, d: c + o.d })
    for (const dx of [a, a + o.w]) for (const dz of [c, c + o.d]) addCorner(Math.atan2(dz, dx))
  }
  const smoke = []
  for (const o of s.smokes) {
    if (o.end <= s.t || (world.fog && !world.visibleCue(o))) continue
    const dx = o.x - x,
      dz = o.z - z,
      r = 0.88 * (o.r || 4)
    const distance = Math.hypot(dx, dz)
    if (distance > radius + r) continue
    smoke.push({ dx, dz, r })
    if (distance > r) {
      const angle = Math.atan2(dz, dx),
        offset = Math.asin(r / distance)
      addCorner(angle - offset)
      addCorner(angle + offset)
    }
  }
  // Exact segment-box / segment-disc intercepts. Water and low cover do not
  // mask sight. Like Nav.los, smoke has a short close-contact exception.
  function ray(angle) {
    const dx = Math.cos(angle),
      dz = Math.sin(angle)
    const boundary = Math.min(
      dx ? (Math.sign(dx) * halfX - x) / dx : Infinity,
      dz ? (Math.sign(dz) * halfZ - z) / dz : Infinity,
      radius,
    )
    let reach = boundary
    for (const box of walls) {
      if ((!dx && (box.a > 0 || box.b < 0)) || (!dz && (box.c > 0 || box.d < 0))) continue
      const ax = dx ? (dx > 0 ? box.a : box.b) / dx : -Infinity
      const az = dz ? (dz > 0 ? box.c : box.d) / dz : -Infinity
      const near = Math.max(ax, az, 0)
      if (near >= reach) continue
      const bx = dx ? (dx > 0 ? box.b : box.a) / dx : Infinity
      const bz = dz ? (dz > 0 ? box.d : box.c) / dz : Infinity
      if (near <= Math.min(bx, bz)) reach = near
    }
    for (const o of smoke) {
      const along = o.dx * dx + o.dz * dz
      const inside = o.r ** 2 - (o.dx * dz - o.dz * dx) ** 2
      if (inside <= 0) continue
      const depth = Math.sqrt(inside)
      if (along + depth > 0) reach = Math.min(reach, Math.max(Math.sqrt(5), along - depth))
    }
    return { dx, dz, reach, boundary, blocked: reach < boundary - 0.01 }
  }
  const rays = angles.sort((a, b) => a - b).map(ray)
  const center = full ? null : ray(mid)
  const result = { key, full, rays, sight, range, blockedAt: center?.blocked ? center.reach : null }
  previews.set(b, result)
  return result
}

// Project the ground basis once. This keeps the edges aligned during pan,
// rotation, zoom and on high-DPI displays without projecting every sample.
export function drawSight(b, unit, anchor = null, facing = null) {
  if (!unit || unit.side !== 0 || !unit.n || unit.disabled || unit.transit || unit.wreck) return null
  const p = anchor || unit
  if (Math.abs(p.x) > halfX || Math.abs(p.z) > halfZ) return null
  const { world: w, ctx: c } = b
  const { rays, full, sight, range, blockedAt } = sample(b, unit, p, facing)
  const start = w.project(p),
    x = w.project({ x: p.x + 1, z: p.z }),
    z = w.project({ x: p.x, z: p.z + 1 })
  const dots = (d, limit = 'reach') =>
    rays.map((r) => {
      const k = Math.min(d, r[limit])
      return {
        x: start.x + k * (r.dx * (x.x - start.x) + r.dz * (z.x - start.x)),
        y: start.y + k * (r.dx * (x.y - start.y) + r.dz * (z.y - start.y)),
      }
    })
  c.save()
  c.lineJoin = 'round'
  const trace = (points, color, width, dash = [], fill = null) => {
    c.beginPath()
    c.moveTo(points[0].x, points[0].y)
    for (let i = 1; i < points.length; i++) c.lineTo(points[i].x, points[i].y)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    c.strokeStyle = color
    c.lineWidth = width
    c.setLineDash(dash)
    c.stroke()
  }
  const visual = dots(sight)
  const border = dots(Math.max(sight, range), 'boundary')
  if (!full) trace([border[0], start, border.at(-1)], '#fff0b9ba', 1, [6, 4])
  trace(border, '#deeee960', 1, [2, 5])
  trace(full ? visual : [start, ...visual, start], cyan + 'cc', 1.4, [], cyan + (full ? '16' : '20'))
  if (range) trace(dots(range), gold, 1.65, [6, 4])
  const line = range > sight ? dots(range) : visual
  c.beginPath()
  for (let i = 1; i < rays.length; i++) {
    if (!rays[i - 1].blocked || !rays[i].blocked) continue
    c.moveTo(line[i - 1].x, line[i - 1].y)
    c.lineTo(line[i].x, line[i].y)
  }
  c.setLineDash([])
  c.strokeStyle = orange
  c.lineWidth = 2.4
  c.stroke()
  c.restore()
  return { sight, range, blockedAt }
}
