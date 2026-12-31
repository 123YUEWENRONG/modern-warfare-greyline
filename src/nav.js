import { halfX as edgeX, halfZ as edgeZ } from './frontier.js'
// Metric tactical routing. The simulation supplies a strategic destination for
// each formation. The graph is shared, but every side owns its own observation
// and traffic fields. No wall clock, view state or random stream is consulted.
const X = edgeX,
  Z = edgeZ,
  W = 2 * X + 1,
  H = 2 * Z + 1,
  N = W * H,
  tileCols = Math.ceil(W / 8),
  tileRows = Math.ceil(H / 8)
const clamp = (n, a, b) => Math.max(a, Math.min(n, b))
const sq = (n) => n * n
// Oriented segments use the same projection in the cost grid and in motion.
// Taking the axis-aligned bounding rectangle would block diagonal crossings.
function workGap(w, x, z) {
  const a = w.tx - w.x,
    b = w.tz - w.z
  const t = clamp(((x - w.x) * a + (z - w.z) * b) / (a * a + b * b || 1), 0, 1)
  return Math.sqrt(sq(x - w.x - t * a) + sq(z - w.z - t * b))
}
function crossesWork(w, a, b, r) {
  const dx = b.x - a.x,
    dz = b.z - a.z
  const vx = w.tx - w.x,
    vz = w.tz - w.z
  const den = dx * vz - dz * vx
  if (den) {
    const t = ((w.x - a.x) * vz - (w.z - a.z) * vx) / den
    const u = ((w.x - a.x) * dz - (w.z - a.z) * dx) / den
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true
  }
  if (workGap(w, a.x, a.z) <= r || workGap(w, b.x, b.z) <= r) return true
  const q = { x: a.x, z: a.z, tx: b.x, tz: b.z }
  return workGap(q, w.x, w.z) <= r || workGap(q, w.tx, w.tz) <= r
}
const receiving = (u) => Math.min(u.link ?? 1, u.radioQuality ?? 1) >= navigation.deconfliction.link
const cell = (x, z) => clamp(Math.round(x) + X, 0, W - 1) + W * clamp(Math.round(z) + Z, 0, H - 1)
const px = (i) => (i % W) - X,
  pz = (i) => Math.floor(i / W) - Z
const pt = (i) => ({ x: px(i), z: pz(i) })
const dist2 = (a, b) => sq(a.x - b.x) + sq(a.z - b.z)
const field = () => new Float32Array(N)
const dirs = [1, -1, W, -W, W + 1, W - 1, 1 - W, -1 - W]
const dx = [1, -1, 0, 0, 1, -1, 1, -1]
// Inflation keeps grid paths clear of corners. A trailer needs full use of
// the narrow port approaches. Every smoothed segment is checked independently.
const margin = (r) => (r >= 1.45 ? 0.04 : 0.23)
const carrier = (u) => u.towId != null
const vehicle = (u) => u.role === 'apc' || u.role === 'tow' || u.role === 'supply' || carrier(u)
const radius = (u) => {
  const r = navigation.width
  if (carrier(u)) return r.trailer
  if (vehicle(u)) return r.armor
  if (u.carry === 'stretcher') return r.stretcher
  return u.carry ? r.casualty : r.foot
}
const box = (o, f) => {
  const a = Math.max(-X, Math.ceil(o.x - o.w / 2)),
    b = Math.min(X, Math.floor(o.x + o.w / 2))
  const c = Math.max(-Z, Math.ceil(o.z - o.d / 2)),
    d = Math.min(Z, Math.floor(o.z + o.d / 2))
  for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) f(x + X + (z + Z) * W, x, z)
}
const disc = (o, r, f) =>
  box({ x: o.x, z: o.z, w: 2 * r, d: 2 * r }, (i, x, z) => {
    const t = (sq(x - o.x) + sq(z - o.z)) / (r * r)
    if (t <= 1) f(i, t)
  })
// Minkowski-expanded boxes are exact for the square clearance envelope used here.
function intersects(a, b, o, r) {
  return crosses(a.x, a.z, b.x - a.x, b.z - a.z, o, r)
}
function crosses(ax, az, v, w, o, r) {
  const x = ax - o.x,
    h = o.w / 2 + r
  if ((x < -h && x + v < -h) || (x > h && x + v > h)) return false
  const z = az - o.z,
    k = o.d / 2 + r
  if ((z < -k && z + w < -k) || (z > k && z + w > k)) return false
  if (!v || !w) return true
  const x0 = (-h - x) / v,
    x1 = (h - x) / v,
    z0 = (-k - z) / w,
    z1 = (k - z) / w
  return Math.max(Math.min(x0, x1), Math.min(z0, z1)) <= Math.min(Math.max(x0, x1), Math.max(z0, z1))
}
const gap = (x, z, o) => Math.max(Math.abs(x - o.x) - o.w / 2, Math.abs(z - o.z) - o.d / 2)
function inSmoke(a, b, o) {
  const vx = b.x - a.x,
    vz = b.z - a.z
  const t = clamp(((o.x - a.x) * vx + (o.z - a.z) * vz) / (vx * vx + vz * vz || 1), 0, 1)
  return sq(a.x + t * vx - o.x) + sq(a.z + t * vz - o.z) < sq((o.r || 4) * 0.88)
}
// Flat, road, mud, trench, crater, rubble. Cost is relative to walking on
// open ground. Pace also acts during execution, independently of re-planning.
export const navigation = {
  width: { foot: 0.33, casualty: 0.48, stretcher: 0.72, armor: 1.46, trailer: 1.69 },
  pace: { foot: [1, 1, 0.73, 0.9, 0.82, 0.81], armor: [0.93, 1, 0.65, 0.53, 0.57, 0.6] },
  terrain: { foot: [1, 0.94, 1.49, 1.02, 1.24, 1.3], armor: [1.03, 0.79, 1.95, 2.6, 2.08, 1.85] },
  encumbrance: [0, 0, 0.45, 0, 0.26, 0.34],
  risk: { assault: 0.45, steady: 1.18, smoke: 0.8, flank: 1.12, auto: 0.87 },
  wire: { radius: 0.8, pace: 0.3, detour: 2.6, risk: 0.4 },
  visibility: { minConfidence: 0.13, refresh: 0.7, obscuration: 0.79 },
  caution: { carrying: 0.65, suppression: 0.62, weakLink: 0.23, conserve: 0.27 },
  recheck: { blocked: 1.2, route: 3.8, stagger: 0.29 },
  deconfliction: { link: 0.38, mortar: 7.4, fpv: 3.8 },
}

// Reusable indexed min heap. Strict comparisons preserve deterministic ties.
class Frontier {
  constructor() {
    this.ids = new Int32Array(N)
    this.pos = new Int32Array(N)
    this.rank = new Float64Array(N)
  }
  clear() {
    this.n = 0
    this.pos.fill(-1)
  }
  set(i, id) {
    this.ids[i] = id
    this.pos[id] = i
  }
  add(id, rank) {
    this.rank[id] = rank
    let i = this.pos[id] === -1 ? this.n++ : this.pos[id]
    while (i > 0) {
      const p = (i - 1) >> 1,
        j = this.ids[p]
      if (this.rank[j] <= rank) break
      this.set(i, j)
      i = p
    }
    this.set(i, id)
  }
  pop() {
    const root = this.ids[0],
      last = this.ids[--this.n],
      rank = this.rank[last]
    let i = 0
    for (let j = 1; j < this.n; j = 2 * i + 1) {
      if (j + 1 < this.n && this.rank[this.ids[j + 1]] < this.rank[this.ids[j]]) j++
      if (this.rank[this.ids[j]] >= rank) break
      this.set(i, this.ids[j])
      i = j
    }
    if (this.n) this.set(i, last)
    this.pos[root] = -2
    return root
  }
}

export class Nav {
  constructor(sim) {
    this.sim = sim
    this.geometry = []
    this.nextHeat = -1
    this.revision = 0
    this.clearance = field()
    this.protection = field()
    this.surface = new Uint8Array(N)
    this.obscured = field()
    this.heat = [field(), field()]
    this.evidence = [field(), field()]
    this.traffic = [field(), field()]
    this.sectors = [[], []]
    this.route = new WeakMap()
    this.open = new Frontier()
    this.g = new Float64Array(N)
    this.parent = new Int32Array(N)
    this.update()
  }
  update() {
    const s = this.sim,
      t = s.t || 0
    const wrecks = (s.units || []).filter((u) => vehicle(u) && (u.disabled || u.wreck) && u.towedBy == null)
    const signature =
      (s.map.obstacles || []).map((o) => (o.hp !== 0 ? '1' : '0')).join('') +
      '|' +
      wrecks.map((u) => [u.id, u.x, u.z].join()).join('|') +
      '|' +
      (s.craters?.length || 0) +
      '|' +
      (s.workRevision || 0)
    if (signature !== this.signature) {
      this.signature = signature
      this.rebuild(wrecks)
      this.revision++
      this.nextHeat = -1
    }
    // Stage cost fields refresh at a bounded rate, never once per path.
    if (t + 1e-6 < this.nextHeat) return
    this.nextHeat = t + navigation.visibility.refresh
    this.obscured.fill(0)
    for (const o of s.smokes || [])
      if (!(o.end <= t))
        disc(o, o.r || 4, (i, f) => {
          this.obscured[i] = Math.max(this.obscured[i], 1 - 0.6 * f)
        })
    for (let side = 0; side <= 1; side++) {
      const threat = this.heat[side],
        traffic = this.traffic[side]
      traffic.fill(0)
      threat.fill(0)
      // Only assessed, transmitted locations influence routes. A collection
      // of uncertain clues cannot stack up to a confirmed contact. Friendly
      // work-site closures are a separate navigation constraint.
      const evidence = this.evidence[side]
      evidence.fill(0)
      for (const c of s.clues?.[side] || []) {
        if (c.reject || c.confidence < 0.19 || !Number.isFinite(c.x + c.z + c.confidence)) continue
        const weight = Math.min(0.2, 0.25 * c.confidence)
        disc(c, clamp((c.error || 3) + 3, 4, 11), (i, d) => {
          evidence[i] = Math.max(evidence[i], weight * (1 - d))
        })
      }
      for (const c of s.closedSites?.[side] || []) {
        if (c.end > t)
          disc(c, 4.6, (i, d) => {
            evidence[i] = Math.max(evidence[i], 9 * (1 - d))
          })
      }
      for (const u of s.units || []) {
        if (u.side !== side || !u.n || u.disabled || u.transit) continue
        disc(u, vehicle(u) ? 4.2 : 2.9, (i, d) => {
          traffic[i] += 1 - d
        })
      }
      // A shared sighting is a rough cone of exposure, not an omniscient
      // enemy coordinate. Recheck sectors against tall cover and smoke.
      const sectors = this.sectors[side]
      sectors.length = 0
      for (const contact of s.intel?.[side] || []) {
        const c = contact.confidence ?? 0.7
        if (
          contact.disabled ||
          c < navigation.visibility.minConfidence ||
          !Number.isFinite(contact.x) ||
          !Number.isFinite(contact.z)
        )
          continue
        const k = cell(Math.round(contact.x / 6) * 6, Math.round(contact.z / 6) * 6)
        const old = sectors.find((f) => f.k === k)
        if (old) {
          old.c = Math.max(old.c, c)
          continue
        }
        sectors.push({ x: contact.x, z: contact.z, c, k })
      }
      for (const f of sectors) {
        for (let z = Math.max(-Z, Math.round(f.z) - 30); z <= Math.min(Z, Math.round(f.z) + 30); z += 3) {
          for (let x = Math.max(-X, Math.round(f.x) - 30); x <= Math.min(X, Math.round(f.x) + 30); x += 3) {
            const d2 = sq(x - f.x) + sq(z - f.z)
            if (d2 > 900) continue
            const risk = f.c * (1 - Math.sqrt(d2) / 37) * (this.los(f, { x, z }) ? 1 : 0.18)
            for (let q = 0; q < 3 && z + q <= Z; q++)
              for (let p = 0; p < 3 && x + p <= X; p++) {
                const i = cell(x + p, z + q)
                threat[i] = Math.max(threat[i], risk)
              }
          }
        }
      }
    }
  }
  rebuild(wrecks) {
    const m = this.sim.map
    this.geometry = (m.obstacles || []).filter((o) => o.hp !== 0)
    for (const o of wrecks)
      this.geometry.push({ x: o.x, z: o.z, w: 3.12, d: 3.12, h: 1.5, kind: 'wreck', id: o.id })
    this.blind = this.geometry.filter((o) => o.kind !== 'water' && o.h > 1.6)
    // Tile neighbourhoods cover a six-metre segment and a two-metre
    // clearance envelope. Long LOS queries still use the complete list.
    this.nearby = Array.from({ length: tileCols * tileRows }, (_, i) => {
      const x = (i % tileCols) * 8 - X + 4,
        z = Math.floor(i / tileCols) * 8 - Z + 4
      return this.geometry.filter((o) => gap(x, z, o) <= 12.01)
    })
    // Sight checks occur far more often than geometry changes. Restrict each
    // short query to the height-qualified neighbourhood of its observer.
    this.rayTiles = this.nearby.map((items) => items.filter((o) => o.kind !== 'water' && o.h > 1.6))
    this.surface.fill(0)
    this.protection.fill(0)
    for (let i = 0; i < N; i++) this.clearance[i] = Math.min(X - Math.abs(px(i)), Z - Math.abs(pz(i)), 8)
    for (const o of m.roads || []) box(o, (i) => (this.surface[i] = 1))
    for (const o of m.mud || []) box(o, (i) => (this.surface[i] = 2))
    for (const o of m.trenches || [])
      box(o, (i) => {
        this.surface[i] = 3
        this.protection[i] = 0.77
      })
    for (const o of [...(m.craters || []), ...(this.sim.craters || [])])
      disc(o, o.r || 1.65, (i, f) => {
        this.surface[i] = 4
        this.protection[i] = Math.max(this.protection[i], 0.57 - 0.2 * f)
      })
    for (const o of m.obstacles || [])
      if (o.hp === 0)
        box(o, (i) => {
          this.surface[i] = 5
          this.protection[i] = 0.34
        })
    for (const o of this.geometry)
      box({ x: o.x, z: o.z, w: o.w + 10, d: o.d + 10 }, (i, x, z) => {
        this.clearance[i] = Math.min(this.clearance[i], gap(x, z, o))
      })
    // Side-specific path fields change on a report. Physical barriers and
    // completed cover also affect units that walk up to them without a radio.
    this.works = (this.sim.works || []).filter((w) => w.status === 'done')
    this.barriers = this.works.filter((w) => w.kind === 'barrier')
    this.trenches = this.works.filter((w) => w.kind === 'trench')
    this.wires = this.works.filter((w) => w.kind === 'wire')
    this.walls = this.works.filter((w) => w.kind === 'wall')
    this.routesBySide = [0, 1, null].map((side) => {
      const barriers = this.barriers.filter((w) => side == null || w.side === side || w.known?.[side])
      const clearance = barriers.length ? this.clearance.slice() : this.clearance
      const surface = this.trenches.length ? this.surface.slice() : this.surface
      const stamp = (w, visit) =>
        box(
          {
            x: (w.x + w.tx) * 0.5,
            z: (w.z + w.tz) * 0.5,
            w: Math.abs(w.tx - w.x) + 10,
            d: Math.abs(w.tz - w.z) + 10,
          },
          (i, x, z) => visit(i, workGap(w, x, z)),
        )
      for (const w of barriers)
        stamp(w, (i, r) => {
          clearance[i] = Math.min(clearance[i], r - 0.65)
        })
      for (const w of this.trenches)
        if (side == null || w.side === side || w.known?.[side])
          stamp(w, (i, r) => {
            if (r <= 1.1) surface[i] = 3
          })
      // Do not add unreported enemy wire to planning fields. Keep the
      // underlying terrain intact for vehicles and the actual crossing.
      const wires = this.wires.filter((w) => w.side === side || w.known?.[side])
      const wire = wires.length ? new Uint8Array(N) : null
      for (const w of wires)
        stamp(w, (i, r) => {
          if (r <= navigation.wire.radius + 0.2) wire[i] = 1
        })
      return { barriers, clearance, surface, wire, wires }
    })
    // A riverbank constrains movement but offers no hard cover or occlusion.
    this.shelter = this.protection.slice()
    for (const o of this.geometry) {
      if (o.kind === 'water') continue
      box({ x: o.x, z: o.z, w: o.w + 7, d: o.d + 7 }, (i, x, z) => {
        const g = gap(x, z, o)
        if (g > 0) this.shelter[i] = Math.max(this.shelter[i], 0.82 - 0.23 * Math.max(0, g - 0.6))
      })
    }
  }
  los(a, b, ignoreSmoke = false) {
    if (a.transit || b.transit) return false
    const x = a.x,
      z = a.z,
      v = b.x - x,
      w = b.z - z
    const blind =
      Math.abs(v) <= 8 && Math.abs(w) <= 8 && Math.abs(x) <= X && Math.abs(z) <= Z
        ? this.rayTiles[((x + X) >> 3) + tileCols * ((z + Z) >> 3)]
        : this.blind
    for (let i = 0; i < blind.length; i++) if (crosses(x, z, v, w, blind[i], 0)) return false
    if (!ignoreSmoke && v * v + w * w > 5)
      for (const o of this.sim.smokes || []) {
        if (!(o.end <= this.sim.t) && inSmoke(a, b, o)) return false
      }
    return true
  }
  local(x, z) {
    return Math.abs(x) <= X && Math.abs(z) <= Z
      ? this.nearby[((x + X) >> 3) + tileCols * ((z + Z) >> 3)]
      : this.geometry
  }
  inTrench(p) {
    return this.trenches.some((w) => workGap(w, p.x, p.z) <= 1.1)
  }
  clear(a, b, r = 0.33, side) {
    if (r >= 1.4) {
      for (const w of this.routesBySide[side ?? 2].barriers) if (crossesWork(w, a, b, r + 0.65)) return false
    }
    if (Math.abs(b.x) > X - r || Math.abs(b.z) > Z - r) return false
    const x = a.x,
      z = a.z,
      v = b.x - x,
      w = b.z - z
    const nearby = Math.abs(v) <= 6 && Math.abs(w) <= 6 && r <= 2 ? this.local(x, z) : this.geometry
    for (const o of nearby) if (crosses(x, z, v, w, o, r)) return false
    return true
  }
  cover(p, threat) {
    const i = cell(p.x, p.z)
    let score = this.protection[i]
    for (const w of this.walls) {
      const g = workGap(w, p.x, p.z)
      if (g <= 2.75 && (!threat || crossesWork(w, p, threat, 0.45)))
        score = Math.max(score, 0.81 - Math.max(0, g - 0.8) * 0.17)
    }
    if (this.inTrench(p)) score = Math.max(score, 0.77)
    for (const o of this.local(p.x, p.z)) {
      if (o.kind === 'water') continue
      const g = gap(p.x, p.z, o)
      if (g < 0 || g > 3.65) continue
      const align = !threat
        ? 0.85
        : intersects(p, threat, o, 0.03)
          ? 1
          : intersects(p, threat, o, 0.65)
            ? 0.58
            : 0.14
      const solid = o.h >= 1.6 ? 0.94 : o.kind === 'wreck' ? 0.88 : o.kind === 'crate' ? 0.59 : 0.8
      score = Math.max(score, solid * align * (1 - 0.25 * Math.max(0, g - 0.85)))
    }
    return Math.min(1, score + 0.1 * this.obscured[i])
  }
  // Project a deployment, destination or casualty location onto legal ground.
  free(p, r = 0.5, side) {
    const clearance = r >= 1.4 ? this.routesBySide[side ?? 2].clearance : this.clearance
    const q = { x: clamp(p.x, r - X, X - r), z: clamp(p.z, r - Z, Z - r) }
    if (this.clear(q, q, r, side)) return q
    // Snap to the nearest clear cell. Expand only when projecting deep into a
    // structure or river. A ball inside the searched box proves optimality.
    let d = Infinity,
      best = q
    for (let span = 2; ; span *= 2) {
      const left = Math.max(-X, Math.ceil(q.x - span)),
        right = Math.min(X, Math.floor(q.x + span))
      const top = Math.max(-Z, Math.ceil(q.z - span)),
        bottom = Math.min(Z, Math.floor(q.z + span))
      for (let z = top; z <= bottom; z++) {
        const dz = sq(z - q.z)
        if (dz > d) continue
        for (let x = left, i = cell(left, z); x <= right; x++, i++) {
          if (clearance[i] <= r) continue
          const v = sq(x - q.x) + dz
          if (v < d || (v === d && (z < best.z || (z === best.z && x < best.x)))) {
            d = v
            best = { x, z }
          }
        }
      }
      if (d <= sq(span) || (left === -X && right === X && top === -Z && bottom === Z)) break
    }
    return best
  }
  seek(u, goal, threat, range = 5) {
    const r = radius(u) + 0.03
    const clearance = vehicle(u) ? this.routesBySide[u.side ?? 2].clearance : this.clearance
    let score = -Infinity,
      best
    const occ = this.traffic[u.side] || this.traffic[0],
      heat = this.heat[u.side] || this.heat[0]
    const evidence = receiving(u) ? this.evidence[u.side ?? 0] : null
    const span = Math.max(1, range)
    disc(goal, span, (i, t) => {
      if (clearance[i] < r) return
      const p = pt(i),
        walk = Math.sqrt(dist2(u, p))
      const clear = walk > span * 2 || this.clear(u, p, r, u.side)
      const stopping = !!threat && (u.suppression || 0) > 0.45
      const exposed = threat && this.los(p, threat)
      const gain =
        this.cover(p, threat) * (stopping ? 1.7 : 1) +
        (exposed ? (stopping ? -0.27 : 0.1) : 0) -
        0.12 * occ[i] -
        0.16 * Math.max(heat[i], evidence?.[i] || 0) -
        0.34 * Math.sqrt(t) -
        0.035 * walk -
        (clear ? 0 : 0.55)
      if (gain > score) {
        score = gain
        best = p
      }
    })
    return best || this.free(goal, r, u.side)
  }
  cost(x, z, side = 0) {
    const i = cell(x, z)
    if (this.clearance[i] <= 0.33) return 1
    const open = 1 - this.shelter[i]
    const risk = Math.max(this.heat[side][i] * (1 - 0.8 * this.obscured[i]), this.evidence[side][i])
    return clamp(
      0.07 +
        open * 0.23 +
        risk * 0.54 +
        0.09 * this.traffic[side][i] +
        (this.surface[i] === 2 ? 0.13 : 0) +
        (this.routesBySide[side].wire?.[i] ? navigation.wire.risk : 0),
      0,
      0.97,
    )
  }
  anchor(p, r, requireLine = true, side) {
    const clearance = r >= 1.4 ? this.routesBySide[side ?? 2].clearance : this.clearance
    const inset = r + margin(r)
    let best = -1,
      d = Infinity
    for (const size of [2, 6, 16]) {
      box({ x: p.x, z: p.z, w: size * 2, d: size * 2 }, (i, x, z) => {
        if (clearance[i] <= inset) return
        const v = sq(x - p.x) + sq(z - p.z)
        if (v >= d || (requireLine && !this.clear(p, { x, z }, r, side))) return
        d = v
        best = i
      })
      if (best >= 0) break
    }
    return best
  }
  // Route through a sequence of traversable cells. Costs include time, exposure,
  // movement profile, changes of heading and formation spacing. No unsafe straight
  // fallback when a destroyed vehicle blocks the only exit.
  plan(u, goal, r = radius(u), previewStyle) {
    const end = this.free(goal, r + 0.02, u.side)
    if (dist2(u, end) < 11 && this.clear(u, end, r, u.side)) return [end]
    const start = this.anchor(u, r, true, u.side),
      last = this.anchor(end, r, true, u.side)
    if (start < 0 || last < 0) return []
    const side = u.side === 1 ? 1 : 0,
      order = this.sim.orders?.[side],
      style = previewStyle || this.sim.groupFor?.(u)?.style || order?.style || 'auto'
    const armor = vehicle(u),
      evac = !!u.carry,
      load = clamp(u.load || 0, 0, 1)
    const steer = armor ? (carrier(u) ? 0.75 : 0.43) : evac ? 0.24 : 0.07
    const k = navigation.caution,
      awareness = clamp(u.link ?? 1, 0, 1)
    const caution =
      (navigation.risk[style] ?? navigation.risk.auto) +
      (u.suppression || 0) * k.suppression +
      (evac ? k.carrying : 0) +
      (awareness < 0.5 ? k.weakLink : 0) +
      (order?.roe === 'careful' ? k.conserve : 0)
    const terrain = armor
      ? navigation.terrain.armor
      : navigation.terrain.foot.map((c, i) => c + navigation.encumbrance[i] * load)
    const heat = this.heat[side],
      evidence = receiving(u) ? this.evidence[side] : null,
      traffic = this.traffic[side]
    const { open, g, parent } = this
    const fields = this.routesBySide[side]
    const clearance = armor ? fields.clearance : this.clearance
    const inset = r + margin(r)
    const destX = px(last),
      destZ = pz(last)
    let closest = start,
      near = Infinity
    open.clear()
    open.add(start, 0)
    g[start] = 0
    parent[start] = -1
    while (open.n) {
      const i = open.pop()
      if (i === last) {
        closest = i
        break
      }
      const d = sq(destX - px(i)) + sq(destZ - pz(i))
      if (d < near) {
        closest = i
        near = d
      }
      for (let k = 0; k < 8; k++) {
        const j = i + dirs[k]
        if (open.pos[j] === -2 || clearance[j] <= inset) continue
        if (k >= 4 && (clearance[i + dx[k]] <= inset || clearance[j - dx[k]] <= inset)) continue
        const openSky = 1 - this.shelter[j]
        const risk = Math.max(heat[j], evidence?.[j] || 0) * (0.23 + 0.77 * awareness)
        const narrow = armor ? Math.max(0, r + 1.25 - clearance[j]) * 0.32 : 0
        const exposure = (armor ? 0.09 : 0.31) * openSky + risk * (0.72 + openSky * 1.45)
        const soft = exposure * caution * (1 - navigation.visibility.obscuration * this.obscured[j])
        const crowd = traffic[j] * (evac ? 0.18 : 0.33)
        const turn = parent[i] >= 0 && i - parent[i] !== dirs[k] ? steer : 0
        const wire = !armor && fields.wire?.[j] ? navigation.wire.detour : 0
        const total =
          g[i] +
          (terrain[fields.surface[j]] + soft + narrow + crowd + wire) * (k >= 4 ? Math.SQRT2 : 1) +
          turn
        if (open.pos[j] !== -1 && total >= g[j]) continue
        g[j] = total
        parent[j] = i
        const ax = Math.abs(px(j) - destX),
          az = Math.abs(pz(j) - destZ)
        const octile = Math.max(ax, az) + 0.4142 * Math.min(ax, az)
        open.add(j, total + octile * (armor ? 0.88 : 1.23))
      }
    }
    // String-pull only over short, collision-free spans. Keep the chain of cover
    // selected by the route planner rather than jumping to a distant visible goal.
    const raw = []
    for (let i = closest; i !== -1; i = parent[i]) raw.push(pt(i))
    raw.reverse()
    if (closest === last) raw.push(end)
    const route = []
    let cursor = u
    for (let i = 0; i < raw.length; ) {
      let j = Math.min(raw.length - 1, i + (armor ? 5 : 3))
      // Preserve detours around known wire during path smoothing. Keep
      // the next adjacent cell as a fallback when crossing is unavoidable.
      while (
        j >= i &&
        (!this.clear(cursor, raw[j], r, u.side) ||
          (!armor &&
            j > i &&
            fields.wires.some((w) => crossesWork(w, cursor, raw[j], navigation.wire.radius))))
      )
        j--
      if (j < i) break
      cursor = raw[j]
      if (!route.length || dist2(route.at(-1), cursor) > 0.0001) route.push(cursor)
      i = j + 1
    }
    return route
  }
  move(u, goal, speed, dt = 0.1) {
    if (!goal || !Number.isFinite(goal.x + goal.z) || speed <= 0) return false
    const t = this.sim.t || 0,
      r = radius(u)
    const v = vehicle(u)
    // A driver can see a roadblock at close range even after radio loss.
    // Only a connected crew can publish that observation to all squads.
    if (v)
      for (const w of this.barriers) {
        if (w.known?.[u.side] || w.side === u.side || workGap(w, u.x, u.z) > 5) continue
        if (receiving(u) && w.known) {
          w.known[u.side] = true
          this.sim.workRevision++
          this.update()
        }
      }
    const old = this.route.get(u)
    const cordons = receiving(u) ? this.sim.closedSites?.[u.side]?.length || 0 : 0
    const mode =
      (this.sim.groupFor?.(u)?.style || this.sim.orders?.[u.side]?.style || 'auto') +
      (u.link < 0.48 ? '?' : '') +
      (u.suppression > 0.55 ? '!' : '')
    let reason = ''
    if (!old) reason = '初始路线'
    else if (r !== old.r) reason = '通行宽度变化'
    else if (cordons !== old.cordons) reason = '排险封锁通报变化'
    else if (old.revision !== this.revision) reason = '地形或残骸变化'
    else if (dist2(goal, old.goal) > 2.25) reason = '目标调整'
    else if (mode !== old.mode) reason = '通信或行动姿态变化'
    else if (!u.path?.length) {
      if (dist2(goal, old.goal) > 0.01 || dist2(u, old.end) > 0.16) reason = '末端接近'
      else if (!old.failed) return true
      else if (t >= old.next) reason = '复查通路'
      else return false
    } else if (!this.clear(u, u.path[0], r)) reason = '路线受阻'
    else if (t >= old.next && u.path.length > 1) reason = '复核火力与拥堵'
    if (reason) {
      // A new wreck or changing a carry posture may overlap the old position.
      // Move towards the closest legal edge without teleporting through walls.
      if (!this.clear(u, u, r)) {
        const q = this.free(u, r + 0.03)
        const v = Math.min(1, (dt * speed) / Math.max(0.001, Math.sqrt(dist2(u, q))))
        u.x += (q.x - u.x) * v
        u.z += (q.z - u.z) * v
        u.replan = '退出受阻区域'
        u.path = []
        this.route.delete(u)
        return false
      }
      u.path = this.plan(u, goal, r)
      const end = u.path.at(-1) || { x: u.x, z: u.z }
      const failed = !u.path.length || dist2(end, this.free(goal, r + 0.02)) > 0.16
      this.route.set(u, {
        revision: this.revision,
        cordons,
        goal: { x: goal.x, z: goal.z },
        end,
        failed,
        mode,
        r,
        next:
          t +
          (failed
            ? navigation.recheck.blocked
            : navigation.recheck.route + ((Number(u.id) || 0) % 8) * navigation.recheck.stagger),
      })
      u.replan = failed ? '无安全通路 · 就近待机' : reason
    }
    while (u.path?.length > 1 && dist2(u, u.path[0]) < sq(v ? 0.66 : 0.43) && this.clear(u, u.path[1], r))
      u.path.shift()
    const p = u.path?.[0]
    if (!p) return false
    const d = Math.sqrt(dist2(p, u))
    if (d < 0.055) {
      u.path.shift()
      return !u.path.length && !this.route.get(u).failed
    }
    let sx = (p.x - u.x) / d,
      sz = (p.z - u.z) / d
    // Lateral avoidance of other formation centres. Keep positive progress
    // towards the current waypoint, yield to armour and loaded carriers first.
    let bias = 0,
      yielding = 1
    for (const other of this.sim.units || []) {
      if (other === u || other.transit || !other.n || other.disabled || other.wreck) continue
      const ex = other.x - u.x,
        ez = other.z - u.z
      const safe = (v ? 1.62 : 1.04) + (vehicle(other) ? 1.62 : 1.04)
      if (Math.abs(ex) > safe || Math.abs(ez) > safe) continue
      const along = ex * sx + ez * sz,
        cross = ez * sx - ex * sz
      if (along < -0.55) continue
      const weight = Math.max(0, 1 - Math.sqrt(ex * ex + ez * ez) / safe)
      const side = cross === 0 ? (u.id > other.id ? 1 : -1) : -Math.sign(cross)
      bias += weight * side * (v ? 0.72 : 1.34)
      if (along > 0 && (vehicle(other) || other.carry || u.id > other.id))
        yielding = Math.min(yielding, 1 - weight * 0.47)
    }
    const surf = this.routesBySide[2].surface[cell(u.x, u.z)]
    let pace = (v ? navigation.pace.armor : navigation.pace.foot)[surf]
    if (!v && this.walls.some((w) => workGap(w, u.x, u.z) < 0.55)) pace *= 0.65
    // Slowing is physical, independent of who built the obstacle or who
    // has received a report. A strand takes effect only after completion.
    if (!v && this.wires.some((w) => w.status === 'done' && workGap(w, u.x, u.z) <= navigation.wire.radius)) {
      pace *= navigation.wire.pace
      u.replan = '铁丝网 · 减速通过'
    } else if (u.replan === '铁丝网 · 减速通过') u.replan = '已离网 · 恢复机动'
    const inertia =
      v && Number.isFinite(u.yaw)
        ? Math.max(0.51, 0.75 + 0.25 * (sx * Math.sin(u.yaw) + sz * Math.cos(u.yaw)))
        : 1
    const stride = Math.min(d, dt * speed * pace * inertia * yielding)
    bias = clamp(bias, -0.8, 0.8) * Math.min(1, d * 0.6, Math.sqrt(dist2(goal, u)) * 0.4)
    let next = { x: u.x + sx * stride, z: u.z + sz * stride }
    if (bias) {
      const gain = stride / Math.hypot(1, bias)
      const q = { x: u.x + gain * (sx - sz * bias), z: u.z + gain * (sz + sx * bias) }
      if (this.clear(u, q, r) && this.clear(q, p, r)) next = q
    }
    if (v && this.barriers.length && !this.clear(u, next, r)) {
      u.replan = '拒马阻挡 · 复查通路'
      this.route.delete(u)
      return false
    }
    // A cordon is known only to the team that reported it. Units inside can
    // always move out. Reject shortcuts across the centre of a closed site.
    if (cordons) {
      for (const c of this.sim.closedSites[u.side]) {
        if (c.end <= t || dist2(c, next) >= sq(2.8) || dist2(c, next) >= dist2(c, u)) continue
        u.replan = '排险作业点封锁 · 等待绕行'
        const route = this.route.get(u)
        if (route) route.next = Math.min(route.next, t + 0.8)
        return false
      }
    }
    // Fire coordination uses the announced aim, never the random impact or
    // the opposing team's orders. An isolated formation may miss the warning.
    const rule = navigation.deconfliction
    if ((u.link ?? 1) >= rule.link)
      for (const a of this.sim.impacts || []) {
        if (!a.aim || a.origin.side !== u.side || a.t <= t) continue
        const near = dist2(a.aim, next)
        if (near < sq(rule[a.type]) && near < dist2(a.aim, u)) {
          u.replan = '避让友军火力 · 暂缓通过'
          return false
        }
      }
    if (u.replan === '避让友军火力 · 暂缓通过') u.replan = '火力窗口结束 · 继续机动'
    u.x = next.x
    u.z = next.z
    if (dist2(next, p) < 0.0001) {
      u.path.shift()
      return !u.path.length && !this.route.get(u).failed
    }
    return false
  }
}
