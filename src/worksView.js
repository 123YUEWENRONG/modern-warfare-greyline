import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Pin a work site to the ordered segment, not the formation currently building
// it. Small independently visible bays let the fog hide the unobserved end.
export function buildWorks(scene, quality = 0) {
  const root = new T.Group()
  root.name = 'FieldWorks'
  scene.add(root)
  const sites = new Map()
  const box = new T.BoxGeometry()
  const bag = new RoundedBoxGeometry(1, 1, 1, 1, 0.16)
  const earth = new T.DodecahedronGeometry(0.61, 0)
  const metal = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 })
  const pen = new T.Object3D()
  function mesh(geo, parts) {
    const m = new T.InstancedMesh(geo, metal, parts.length)
    const color = new T.Color()
    for (const [i, part] of parts.entries()) {
      const [x, y, z, dx, dy, dz, paint, ax = 0, ay = 0, az = 0] = part
      pen.position.set(x, y, z)
      pen.scale.set(dx, dy, dz)
      pen.rotation.set(ax, ay, az)
      pen.updateMatrix()
      m.setMatrixAt(i, pen.matrix)
      m.setColorAt(i, color.set(paint))
    }
    m.castShadow = quality > 0
    m.receiveShadow = true
    return m
  }
  function create(w) {
    const dx = w.tx - w.x,
      dz = w.tz - w.z
    const length = Math.hypot(dx, dz)
    const body = new T.Group()
    const count = Math.ceil(length / 2.2)
    const width = length / count
    const bays = []
    body.name = 'FieldWork ' + w.id
    body.position.set(w.x, 0, w.z)
    body.rotation.y = -Math.atan2(dz, dx)
    for (let k = 0; k < count; k++) {
      const x = (k + 0.5) * width
      const blocks = [],
        soil = [],
        bags = []
      const b = (...p) => blocks.push(p)
      const m = new T.Group()
      let seed = w.id * 101 + k * 231
      const variation = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5
      if (w.kind === 'tunnel') {
        if (k === 0 || k === count - 1) {
          const end = k ? length : 0
          b(end, 0.05, 0, 2.8, 0.12, 2.3, 0x201d18)
          for (const side of [-1, 1]) {
            b(end, 0.34, 1.17 * side, 3, 0.68, 0.21, 0x756248)
            b(end, 0.91, 1.02 * side, 0.24, 1.82, 0.24, 0x674f38)
            b(end, 0.85, 1.02 * side, 0.25, 0.2, 0.25, 0xffbd43)
          }
          for (let i = 0; i < 5; i++) b(end + (i - 2) * 0.44, 0.13, 0, 0.105, 0.06, 1.84, 0x9c8158)
          b(end, 1.84, 0, 0.35, 0.24, 2.76, 0x816a53)
          b(end, 1.73, 0, 0.38, 0.15, 0.43, 0xffd573)
        }
      } else if (w.kind === 'trap') {
        if (k === Math.floor(count / 2)) {
          const mid = length / 2
          b(mid, 0.11, 0, 0.82, 0.22, 0.78, 0x564e35)
          b(mid, 0.23, 0, 0.59, 0.08, 0.47, 0x343c33)
          for (const f of [-1, 1]) b(mid + 0.31 * f, 0.25, 0, 0.08, 0.08, 0.65, 0xffb442)
          b(mid, 0.29, 0, 0.15, 0.08, 0.15, 0xd8552d)
        }
      } else if (w.kind === 'wall') {
        const n = Math.max(2, Math.round(width / 0.62)),
          step = width / n
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < n; i++) {
            const shift = j % 2 ? 0.15 : 0
            bags.push([
              x - width / 2 + step * (i + 0.5) + shift,
              0.135 + 0.255 * j,
              0.055 * variation(),
              step + 0.035,
              0.29,
              0.79 - j * 0.045,
              [0xb4a075, 0x9d916e, 0xb5a57d, 0x948662][(i + j + k) % 4],
              0.085 * variation(),
              0.16 * variation(),
              0.058 * variation(),
            ])
          }
        b(x, 0.02, 0, width, 0.037, 0.84, 0x5a513d)
      } else if (w.kind === 'trench') {
        b(x, 0.023, 0, width + 0.01, 0.035, 1.84, 0x382e22)
        for (let i = 0; i < 6; i++)
          b(
            x + width * ((i + 0.5) / 6 - 0.5),
            0.051,
            0,
            width / 6 - 0.025,
            0.043,
            0.93,
            i % 3 ? 0x665343 : 0x75624e,
            0,
            variation() * 0.044,
          )
        for (const side of [-1, 1]) {
          for (let j = 0; j < 3; j++)
            b(x, 0.072 + 0.125 * j, 0.66 * side, width + 0.012, 0.122, 0.105, j === 1 ? 0x7d6648 : 0x665238)
          b(x, 0.252, 0.566 * side, 0.14, 0.504, 0.12, 0x443627, 0, 0, 0.04 * variation())
          for (let i = 0; i < 5; i++)
            soil.push([
              x + width * ((i + 0.5) / 5 - 0.5),
              0.12,
              0.915 * side,
              width * 0.43,
              0.57 + 0.14 * variation(),
              0.68,
              i % 2 ? 0x695639 : 0x7d6140,
              variation() * 0.23,
              variation() * 0.42,
              variation() * 0.25,
            ])
        }
      } else if (w.kind === 'wire') {
        // A helical strand across weathered posts. Each bay is rendered
        // independently so a single glimpse cannot reveal the whole line.
        for (const end of k ? [1] : [-1, 1]) {
          const px = x + end * width * 0.5
          b(px, 0.51, 0, 0.09, 1.02, 0.09, 0x564430, 0.08 * variation())
          b(px, 0.9, 0, 0.102, 0.102, 0.102, 0xefcc88)
        }
        for (const h of [0.24, 0.78]) b(x, h, 0, width, 0.035, 0.035, 0x5e625e)
        const turns = Math.max(2, Math.round(width / 0.6))
        const n = turns * (quality ? 10 : 7)
        const step = width / n,
          angle = (2 * Math.PI * turns) / n
        const radius = 0.46
        const chord = 2 * radius * Math.sin(angle / 2)
        for (let j = 0; j < n; j++) {
          const a = (j + 0.5) * angle
          // Rotate the local X axis along the next chord of the helix.
          b(
            x - width / 2 + (j + 0.5) * step,
            0.5 + radius * Math.cos(a) * Math.cos(angle / 2),
            radius * Math.sin(a) * Math.cos(angle / 2),
            Math.hypot(step, chord) + 0.02,
            0.041,
            0.041,
            j % 2 ? 0x646866 : 0xaba997,
            a + Math.PI / 2,
            0,
            Math.atan2(chord, step),
          )
        }
      } else if (w.kind === 'barrier') {
        // Riveted, weathered steel crosses, with independent flange profiles.
        for (const z of [-0.79, 0.79]) {
          b(x, 0.666, 0, 0.15, 1.96, 0.16, 0x504738, 0, 0, z)
          for (const side of [-1, 1]) {
            b(x, 0.666, side * 0.09, 0.224, 2, 0.036, 0x645a49, 0, 0, z)
            b(
              x + Math.sin(z) * 0.79,
              0.666 - Math.cos(z) * 0.79,
              side * 0.119,
              0.207,
              0.123,
              0.018,
              0x965937,
              0,
              0,
              z,
            )
          }
        }
        b(x, 0.65, 0, 0.175, 0.19, 1.4, 0x453c34, 0.19)
        b(x, 0.65, 0, 0.35, 0.33, 0.37, 0x6c6555)
        for (const side of [-1, 1]) b(x, 0.65, 0.69 * side, 0.31, 0.31, 0.039, 0x655343, 0.19)
      } else {
        // Posts and a dipped lattice. The net stays open from overhead so the
        // commander can still distinguish protected troops and nearby rubble.
        for (const side of [-1, 1]) {
          b(x, 2.58, side * 1.86, width + 0.02, 0.048, 0.072, 0x515647)
          for (const end of k === 0 ? [-1, 1] : [1]) {
            const px = x + (end * width) / 2
            b(px, 1.3, side * 1.86, 0.112, 2.61, 0.11, 0x6c654b)
            b(px, 0.21, side * 1.86, 0.165, 0.42, 0.17, 0x413929)
            b(px, 2.43, side * 1.86, 0.14, 0.079, 0.15, 0xb7ad83)
          }
        }
        const strands = quality === 0 ? 5 : 8
        for (let n = 0; n < strands; n++) {
          const u = x + width * ((n + 0.5) / strands - 0.5)
          for (const side of [-1, 1]) b(u, 2.43, side * 0.93, 0.033, 0.034, 1.89, 0x5d6e50, side * -0.155)
        }
        for (let n = 0; n <= 2 * strands; n++) {
          const z = (n / strands - 1) * 1.86
          b(x, 2.29 + 0.156 * Math.abs(z), z, width + 0.02, 0.032, 0.03, 0x889065)
        }
      }
      if (blocks.length) m.add(mesh(box, blocks))
      if (soil.length) m.add(mesh(earth, soil))
      if (bags.length) m.add(mesh(bag, bags))
      // A pair of yellow stakes marks each still-unbuilt section for its owner.
      const pegs = mesh(box, [
        [x - width * 0.45, 0.22, 0, 0.067, 0.44, 0.067, 0x846746],
        [x - width * 0.45, 0.46, 0, 0.08, 0.11, 0.08, 0xf4c047],
        [x, 0.32, 0, width * 0.93, 0.048, 0.038, 0xf3bc46],
      ])
      body.add(m, pegs)
      bays.push({
        m,
        pegs,
        p:
          w.kind === 'tunnel'
            ? k
              ? { x: w.tx, z: w.tz }
              : w
            : { x: w.x + (dx * (k + 0.5)) / count, z: w.z + (dz * (k + 0.5)) / count },
        fraction: (k + 0.5) / count,
      })
    }
    root.add(body)
    sites.set(w.id, { body, bays })
    return bays
  }
  function remove(id) {
    const entry = sites.get(id)
    if (!entry) return
    root.remove(entry.body)
    entry.body.traverse((m) => {
      if (m.isInstancedMesh) m.dispose()
    })
    sites.delete(id)
  }
  return {
    sync(s, visible = () => true) {
      for (const w of s.works || []) {
        if (['destroyed', 'cancelled'].includes(w.status)) {
          remove(w.id)
          continue
        }
        if (w.side && w.progress === 0) continue
        const bays = sites.get(w.id)?.bays || create(w)
        for (const part of bays) {
          const built =
            w.kind === 'tunnel'
              ? part === bays[0]
                ? w.progress > 0
                : w.progress === 1
              : part.fraction <= w.progress
          const identified =
            !s.armies ||
            !w.side ||
            (w.kind === 'tunnel'
              ? w.observedEnds?.[part === bays[0] ? 0 : 1]
              : w.kind !== 'trap' || w.known[0])
          part.m.visible = !!identified && built && (!w.side || visible(part.p))
          part.pegs.visible = !built && !w.side
        }
      }
    },
    dispose() {
      for (const id of sites.keys()) remove(id)
      root.removeFromParent()
      for (const resource of [box, bag, earth, metal]) resource.dispose()
    },
  }
}
