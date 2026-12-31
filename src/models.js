import { faction } from './formations.js'
import { tapeColors } from './factions.js'
// Original field equipment and articulated figures. Units are metres, local +Z is forward.
import * as T from 'three'
import { poseSquad } from './motion.js'
const V = (...a) => new T.Vector3(...a),
  Q = (x = 0, y = 0, z = 0) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z)),
  UP = V(0, 1, 0),
  FORWARD = V(0, 0, 1),
  TAU = 2 * Math.PI,
  clamp = (v, l = 0, h = 1) => Math.min(h, Math.max(l, v)),
  mix = (a, b, t) => a + (b - a) * t,
  { sin, cos, PI } = Math
const dark = 0x202522,
  black = 0x161b19,
  steel = 0x515955,
  web = 0x544f3e,
  rubber = 0x242422,
  cloth = [0x788263, 0x776b51],
  tape = tapeColors,
  plate = [0x535b40, 0x5a503f],
  trim = [0x76775a, 0x81795d]
function textiles() {
  // Four tiles: worn paint, two field patterns and soot-stained armour.
  const W = 128,
    H = W * 4,
    bytes = new Uint8Array(W * H * 4)
  let seed = 35533
  function rng() {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < 4; i++) {
    const pattern = new Uint8Array(W * W)
    if (i === 1 || i === 2)
      for (let k = 0; k < 245; k++) {
        let x = Math.floor(rng() * W),
          y = Math.floor(rng() * W),
          j = 1 + Math.floor(rng() * 4)
        for (let m = 0; m < (k < 100 ? 6 : 3); m++) {
          let r = k < 100 ? 4 : 2
          for (let a = -r; a <= r; a++)
            for (let b = -r; b <= r; b++)
              if (i === 2 || a * a + b * b < r * r) pattern[((y + b) & 127) * 128 + ((x + a) & 127)] = j
          x += Math.floor(rng() * 9) - 4
          y += Math.floor(rng() * 5) - 2
        }
      }
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) {
        const p = (i * W * W + y * W + x) * 4,
          k = pattern[y * W + x],
          c = [
            [207, 212, 206],
            [148, 151, 123],
            [102, 101, 91],
            [235, 219, 181],
            [245, 239, 226],
          ][k]
        let dirt = 5 * sin(0.16 * x) * cos(0.1 * y) + 6 * sin(x * 0.45 + y * 0.39) + rng() * 27 - 12
        if (i === 0) dirt += 13 + (rng() > 0.983 ? 36 : 0)
        if (i === 3) dirt += 38 * sin(0.11 * x + cos(y * 0.13)) * cos(0.12 * y) + rng() * 65 - 30
        for (let e = 0; e < 3; e++) bytes[p + e] = clamp(c[e] + dirt, 24, 255)
        bytes[p + 3] = 255
      }
  }
  const tex = new T.DataTexture(bytes, W, H)
  tex.colorSpace = T.SRGBColorSpace
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}
// Pack each rigid subassembly once. Per-frame skeleton updates only change instance transforms.
class Kit {
  constructor() {
    this.pos = []
    this.norm = []
    this.uv = []
    this.idx = []
    this.col = []
    this.tile = 0
  }
  add(g, c, x, y, z, rx = 0, ry = 0, rz = 0) {
    const base = this.pos.length / 3,
      rgb = new T.Color(c),
      a = g.attributes,
      tile = this.tile,
      q = Q(rx, ry, rz),
      p = V(),
      n = V(),
      off = (base * 0.171) % 0.4
    for (let i = 0; i < a.position.count; i++) {
      p.fromBufferAttribute(a.position, i).applyQuaternion(q)
      n.fromBufferAttribute(a.normal, i).applyQuaternion(q)
      this.pos.push(x + p.x, y + p.y, z + p.z)
      this.norm.push(n.x, n.y, n.z)
      this.uv.push(0.04 + off + a.uv.getX(i) * 0.55, (tile + 0.075 + off * 0.5 + a.uv.getY(i) * 0.65) * 0.25)
      this.col.push(rgb.r, rgb.g, rgb.b)
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i))
    else for (let i = 0; i < a.position.count; i++) this.idx.push(base + i)
    return this
  }
  b(c, x, y, z, w, h, l, ...r) {
    return this.add(new T.BoxGeometry(w, h, l), c, x, y, z, ...r)
  }
  s(c, x, y, z, w, h, l, ...r) {
    return this.add(new T.SphereGeometry(1, 8, 6).scale(w / 2, h / 2, l / 2), c, x, y, z, ...r)
  }
  cy(c, x, y, z, r, h, ...rot) {
    return this.add(new T.CylinderGeometry(r, r, h, 10), c, x, y, z, ...rot)
  }
  beam(c, x, y, z, a, b, d, r) {
    const p = V(a - x, b - y, d - z),
      g = new T.CylinderGeometry(r, r, p.length(), 6)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(UP, p.normalize()))
    return this.add(g, c, (x + a) / 2, (y + b) / 2, (z + d) / 2)
  }
  shape(c, x, y, z, rings, scaleZ = 1, num = 9) {
    const g = new T.LatheGeometry(
      rings.map(([a, b]) => new T.Vector2(a, b)),
      num,
    )
    return this.add(g.scale(1, 1, scaleZ), c, x, y, z)
  }
  done() {
    const g = new T.BufferGeometry()
    for (const [k, v, s] of [
      ['position', this.pos, 3],
      ['normal', this.norm, 3],
      ['uv', this.uv, 2],
      ['color', this.col, 3],
    ])
      g.setAttribute(k, new T.Float32BufferAttribute(v, s))
    g.setIndex(this.idx)
    return g
  }
}
function rig(part, s, role = 'rifle', lowDetail = false, corp, trade, kit, lead) {
  let a = new Kit(),
    body = corp ? faction(corp).cloth : cloth[s],
    straps = trim[s],
    p = plate[s],
    patch = tape[s]
  a.tile = s + 1
  if (part === 'antenna') {
    a.b(0x343735, 0, 0.5, 0, 0.021, 1, 0.021)
  } else if (part === 'body') {
    a.shape(
      body,
      0,
      0,
      0,
      [
        [0.04, -0.12],
        [0.17, -0.075],
        [0.18, 0],
        [0.16, 0.14],
        [0.216, 0.39],
        [0.21, 0.48],
        [0.09, 0.55],
        [0.06, 0.53],
      ],
      0.78,
    )
    a.tile = 0
    a.b(web, 0, 0.05, 0, 0.37, 0.087, 0.275)
    a.b(p, 0, 0.308, 0.008, 0.36, 0.35, 0.315)
    a.cy(0x3f3829, 0, 0.535, 0.04, 0.082, 0.19)
    for (let i of [-1, 1]) {
      a.b(straps, i * 0.119, 0.456, 0, 0.066, 0.074, 0.347)
      a.b(plate[1 - s], i * 0.204, 0.082, 0, 0.08, 0.174, 0.125)
      for (let j = 0; j < 2; j++)
        a.b(j ? straps : p, i * (0.043 + j * 0.085), 0.243, 0.183, 0.074, 0.155, 0.078)
      a.b(p, i * 0.136, 0.507, 0, 0.09, 0.046, 0.248)
    }
    a.b(straps, 0, 0.349, 0.165, 0.323, 0.015, 0.032)
    a.b(black, 0, 0.42, 0.166, 0.111, 0.057, 0.037)
    if (role !== 'patient') {
      const tools = role === 'medic' || role === 'engineer' || role === 'loot'
      const compact = kit === 'light' && !tools && !['mortar', 'at', 'fpv'].includes(role)
      const l = tools ? 0.255 : compact ? 0.081 : 0.168
      const packY = compact ? 0.237 : 0.302
      const packH = compact ? 0.272 : 0.445
      a.tile = s + 1
      a.b(body, 0, packY, -0.132 - l * 0.5, compact ? 0.29 : 0.352, packH, l)
      a.tile = 0
      a.b(p, 0, packY + 0.087, -0.122 - l, compact ? 0.27 : 0.315, compact ? 0.08 : 0.15, 0.11)
      for (let i of [-1, 1]) {
        a.b(web, i * 0.106, packY, -0.172 - l, 0.032, packH, 0.034)
        if (!lowDetail) a.b(steel, i * 0.106, packY, -0.188 - l, 0.044, 0.03, 0.016)
      }
      if (kit === 'plate') {
        // Broad detachable shoulder panels and ceramic plate carriers.
        a.b(0x323934, 0, 0.384, 0.183, 0.33, 0.131, 0.053, -0.16)
        for (const i of [-1, 1]) {
          a.b(0x414841, i * 0.211, 0.431, -0.009, 0.139, 0.18, 0.236, 0, 0, i * 0.34)
          a.b(0x252a28, i * 0.15, 0.528, -0.01, 0.106, 0.036, 0.302)
        }
        a.b(0xb6ad82, 0, 0.42, 0.216, 0.096, 0.02, 0.012)
      }
      if (kit === 'ammo') {
        // A load frame remains even after the last ammunition brick leaves.
        for (const i of [-1, 1]) a.b(dark, i * 0.166, 0.31, -l - 0.199, 0.04, 0.506, 0.047)
        a.b(steel, 0, 0.556, -l - 0.198, 0.375, 0.026, 0.048)
      }
      if (trade === 'grenadier')
        for (const i of [-1, 0, 1]) {
          a.cy(0x43412e, i * 0.082, 0.219, 0.223, 0.037, 0.123)
          a.cy(0xd6a346, i * 0.082, 0.286, 0.223, 0.033, 0.036)
        }
      if (trade === 'assault') {
        for (const i of [-1, 1]) {
          a.b(0x474636, i * 0.124, 0.065, 0.17, 0.092, 0.136, 0.082, 0.14)
          a.b(steel, i * 0.124, 0.132, 0.17, 0.08, 0.03, 0.07)
        }
      }
      if (role === 'mg' || role === 'sniper') {
        // Folded shooting mat, two retention bands.
        a.cy(role === 'mg' ? 0x646342 : 0x857859, 0, 0.536, -0.265, 0.079, 0.439, 0, 0, PI / 2)
        for (const i of [-1, 1]) a.cy(web, i * 0.113, 0.536, -0.265, 0.081, 0.037, 0, 0, PI / 2)
      }
      if (role === 'medic') {
        a.b(0xe3ddc2, 0, 0.273, -0.202 - l, 0.184, 0.184, 0.024)
        a.b(0xb53325, 0, 0.273, -0.217 - l, 0.046, 0.15, 0.018)
        a.b(0xb53325, 0, 0.273, -0.217 - l, 0.15, 0.046, 0.018)
      }
      if (trade === 'signaller' && lead) {
        a.b(0x363d36, 0, 0.406, -0.176 - l, 0.319, 0.367, 0.133)
        a.b(dark, 0, 0.53, -0.253 - l, 0.203, 0.088, 0.033)
        a.b(0x8cbc9a, 0.037, 0.543, -0.274 - l, 0.094, 0.05, 0.015)
        a.cy(steel, -0.118, 0.596, -0.172 - l, 0.035, 0.092)
        a.cy(black, 0.078, 0.602, -0.172 - l, 0.026, 0.052)
      } else if (role === 'scout' || role === 'fpv' || role === 'mortar') {
        a.b(dark, 0.156, 0.429, -0.264, 0.1, 0.179, 0.082)
        a.beam(black, 0.16, 0.5, -0.26, 0.177, 1.085, -0.34, 0.008)
      }
      if (role === 'at' || role === 'mortar') {
        a.cy(p, -0.18, 0.43, -0.303, 0.063, 1.02, -0.12, 0, -0.07)
        a.cy(black, -0.15, 0.923, -0.36, 0.068, 0.089, -0.12, 0, -0.07)
        a.cy(0xd2b053, -0.162, 0.755, -0.344, 0.065, 0.05, -0.12, 0, -0.07)
      }
      if (role === 'fpv')
        for (let i of [-1, 1]) {
          a.b(dark, 0, 0.305, -0.38, 0.035, 0.44, 0.047, 0, 0, i * 0.76)
          for (let j of [-1, 1])
            a.b(black, i * 0.15, 0.305 + j * 0.155, -0.415, 0.159, 0.018, 0.022, 0, 0, -0.21)
        }
      if (role === 'engineer' || role === 'tow') {
        a.b(steel, 0.16, 0.45, -0.423, 0.032, 0.67, 0.032, 0, 0, 0.11)
        a.b(steel, 0.138, 0.699, -0.429, 0.16, 0.077, 0.064)
        a.b(0xc78135, 0, 0.136, -0.411, 0.296, 0.047, 0.022)
      }
      if (role === 'loot') a.b(0x998664, 0, 0.14, -0.43, 0.51, 0.197, 0.173)
    }
  } else if (part === 'head') {
    a.tile = 0
    a.s(0xa27c5b, 0, -0.014, 0.037, 0.205, 0.263, 0.229)
    a.s(0x4b4a3b, 0, -0.064, 0.068, 0.212, 0.159, 0.195)
    a.b(dark, 0, 0.008, 0.124, 0.201, 0.059, 0.067)
    a.b(0x576e6a, 0, 0.022, 0.158, 0.174, 0.019, 0.01)
    a.beam(black, 0.104, -0.019, -0.008, 0.05, -0.046, 0.169, 0.007)
    a.tile = s + 1
    a.shape(
      body,
      0,
      0,
      0.015,
      [
        [0.13, 0.022],
        [0.138, 0.082],
        [0.108, 0.136],
        [0.065, 0.16],
        [0, 0.167],
      ],
      1.09,
      12,
    )
    a.tile = 0
    a.cy(p, 0, 0.044, 0.014, 0.142, 0.025)
    a.b(black, 0, 0.096, 0.149, 0.068, 0.074, 0.023)
    a.b(patch, 0, 0.153, -0.008, 0.061, 0.024, 0.173)
    a.b(dark, 0, 0.064, -0.109, 0.123, 0.086, 0.063)
    a.b(steel, 0, 0.084, 0.156, 0.027, 0.022, 0.025)
    for (let i of [-1, 1]) a.s(dark, i * 0.117, -0.012, 0.002, 0.068, 0.132, 0.108)
  } else if (part === 'boot') {
    a.tile = 0
    a.b(0x514836, 0, 0.029, -0.014, 0.121, 0.152, 0.138)
    a.s(0x473f33, 0, -0.004, 0.085, 0.145, 0.108, 0.211)
    a.b(black, 0, -0.046, 0.031, 0.125, 0.037, 0.247)
    a.cy(black, 0, -0.046, 0.123, 0.064, 0.037)
  } else if (part === 'hand') {
    a.tile = 0
    a.s(web, 0, 0, 0, 0.096, 0.085, 0.142)
    if (!lowDetail) {
      a.b(dark, 0, 0.032, 0.018, 0.069, 0.019, 0.054)
      for (let j = 0; j < 3; j++) a.b(straps, 0, 0.018, 0.047 - 0.023 * j, 0.093, 0.021, 0.014)
    }
  } else if (part === 'rifle') {
    a.tile = 0
    const strip = role.endsWith('Open')
    const bare = role.endsWith('Bare')
    role = role.replace(/(Open|Bare)$/, '')
    const len =
      role === 'sniper'
        ? 0.495
        : role === 'mg'
          ? 0.402
          : trade === 'assault' || corp === 'coast'
            ? 0.083
            : corp === 'guard'
              ? 0.34
              : corp === 'ridge'
                ? 0.255
                : 0.225
    if (trade === 'grenadier') {
      a.cy(0x605b40, 0, -0.066, 0.25, 0.059, 0.38, PI / 2)
      a.cy(black, 0, -0.066, 0.43, 0.061, 0.04, PI / 2)
    }
    if (trade === 'assault') {
      a.b(0x8f7b59, 0, 0, 0.217, 0.079, 0.089, 0.21)
      a.b(black, 0, 0.085, -0.032, 0.073, 0.069, 0.094)
      a.b(0x5f8589, 0, 0.091, 0.018, 0.05, 0.044, 0.012)
      a.cy(dark, 0, -0.07, 0.19, 0.026, 0.125, -0.09)
    }
    if (role === 'sniper' || role === 'mg') {
      for (const i of [-1, 1]) a.beam(steel, i * 0.033, -0.018, 0.29, i * 0.039, -0.068, 0.578, 0.014)
      if (role === 'sniper') {
        a.cy(0x544a36, 0, 0.085, 0.083, 0.048, 0.09, PI / 2)
        a.cy(0x4a5657, 0, 0.085, 0.131, 0.04, 0.01, PI / 2)
        a.cy(dark, 0, 0, 0.82, 0.031, 0.188, PI / 2)
      }
    }
    if (corp === 'guard') a.b(0x81573e, 0, 0.01, -0.298, 0.076, 0.104, 0.226)
    if (corp === 'ridge') a.cy(dark, 0, 0.09, 0.03, 0.043, 0.203, PI / 2)
    a.b(dark, 0, 0.01, -0.16, 0.053, 0.091, 0.526)
    a.b(black, 0, 0, 0.205, 0.063, 0.076, 0.252)
    a.b(black, 0, -0.077, -0.094, 0.044, 0.126, 0.057, -0.21)
    if (!strip)
      a.b(steel, 0, -0.087, 0.034, role === 'mg' ? 0.167 : 0.045, 0.161, role === 'mg' ? 0.165 : 0.089, -0.18)
    if (!bare) {
      a.cy(black, 0, 0, 0.33 + len * 0.5, 0.015, len, PI / 2)
      a.cy(dark, 0, 0, 0.33 + len, 0.026, 0.12, PI / 2)
    }
    a.cy(black, 0, 0.085, -0.046, 0.029, role === 'sniper' ? 0.282 : 0.124, PI / 2)
  } else {
    // Sleeves and trouser legs are tapered along the local bone, y=0..1.
    const leg = part === 'thigh' || part === 'calf',
      r = leg ? 0.086 : 0.065
    a.shape(
      body,
      0,
      0,
      0,
      [
        [0, -0.092],
        [r * 0.88, -0.04],
        [r * 1.15, 0.13],
        [r, 0.32],
        [r * 1.05, 0.55],
        [r * 0.89, 0.65],
        [r, 0.76],
        [r * 0.77, 0.955],
        [0, 1.11],
      ],
      1.05,
      lowDetail ? 5 : 8,
    )
    a.tile = 0
    if (part === 'upper') a.cy(patch, 0, 0.49, 0, 0.073, 0.23)
    if (part === 'calf') a.s(p, 0, 0.053, 0.06, 0.132, 0.405, 0.112)
    if (part === 'thigh') a.cy(web, 0, 0.51, 0, 0.094, 0.077)
  }
  return a.done()
}
// Armoured carrier, radio-command and recovery variants share an eight-wheel chassis.
// The hull, wheels and turret use separate transforms so the crew can scan while moving.
function wheel(s, wreck) {
  const a = new Kit(),
    hub = wreck ? 0x4a3e34 : trim[s]
  a.tile = 3
  a.cy(0x292925, 0, 0, 0, 0.497, 0.367, 0, 0, PI / 2)
  a.cy(0x33332f, 0, 0, 0, 0.441, 0.412, 0, 0, PI / 2)
  a.cy(hub, 0, 0, 0, 0.291, 0.436, 0, 0, PI / 2)
  a.cy(rubber, 0, 0, 0, 0.222, 0.442, 0, 0, PI / 2)
  a.cy(steel, 0, 0, 0, 0.132, 0.482, 0, 0, PI / 2)
  for (let j = 0; j < 16; j++) {
    const u = (TAU * j) / 16
    a.b(j % 2 ? 0x39372e : 0x37332b, 0, 0.489 * cos(u), 0.489 * sin(u), 0.39, 0.046, 0.119, u, 0, 0.03)
    if (j % 2) a.b(hub, 0, 0.173 * cos(u), 0.173 * sin(u), 0.476, 0.047, 0.044, u)
  }
  return a.done()
}
function turret(s, wreck) {
  const a = new Kit(),
    armor = wreck ? 0x5c504a : cloth[s],
    edge = wreck ? 0x413934 : trim[s]
  a.tile = wreck ? 3 : 0
  a.cy(dark, 0, 1.793, 0, 0.916, 0.144)
  a.add(new T.CylinderGeometry(0.686, 0.898, 0.416, 9), armor, 0, 2.056, 0)
  a.cy(edge, 0, 2.269, 0, 0.695, 0.05)
  a.cy(black, 0.229, 2.302, -0.111, 0.35, 0.072)
  if (!wreck) {
    a.cy(armor, 0.229, 2.342, -0.111, 0.307, 0.071)
    a.b(tape[s], 0.222, 2.387, -0.107, 0.127, 0.024, 0.54)
    a.b(edge, 0.394, 2.39, -0.11, 0.075, 0.052, 0.237)
  } else a.cy(0x41362d, 0.22, 2.525, -0.409, 0.323, 0.06, 1.16)
  a.b(black, -0.246, 2.385, 0.137, 0.305, 0.23, 0.319)
  a.b(edge, -0.246, 2.449, 0.177, 0.368, 0.092, 0.406)
  a.b(0x3d504c, -0.246, 2.367, 0.302, 0.224, 0.093, 0.03)
  a.b(armor, 0, 2.068, 0.698, 0.514, 0.352, 0.46)
  a.cy(edge, 0, 2.087, 1.192, 0.132, 0.875, PI / 2)
  a.cy(black, 0, 2.085, 2.004, 0.069, 1.869, PI / 2)
  a.cy(dark, 0, 2.085, 2.861, 0.099, 0.283, PI / 2)
  a.cy(black, 0, 2.085, 3.012, 0.056, 0.014, PI / 2)
  a.cy(dark, 0.216, 2.046, 1.189, 0.036, 0.716, PI / 2)
  for (let i of [-1, 1]) {
    a.b(armor, 0.616 * i, 2.14, -0.352, 0.339, 0.31, 0.579, 0, -i * 0.535)
    for (let k = 0; k < 3; k++)
      a.beam(steel, 0.647 * i, 1.977, 0.139 * k + 0.138, 0.79 * i, 2.312, 0.168 * k + 0.186, 0.059)
    if (!wreck) a.beam(black, 0.531 * i, 2.241, -0.391, i * 0.547, 3.615, -0.721, 0.013)
  }
  return a.done()
}
// A fictional tracked heavy-unit silhouette for visual recognition. It
// deliberately uses the existing APC simulation role; these are only art.
function heavyHull(s, wreck) {
  const a = new Kit(), color = wreck ? 0x55493e : cloth[s], border = wreck ? dark : trim[s]
  a.tile = wreck ? 3 : 0
  a.b(dark, 0, .54, 0, 2.48, .67, 5.62)
  a.b(color, 0, 1.14, -.19, 2.86, .75, 4.89)
  a.b(color, 0, 1.19, 2.31, 2.46, .61, 1.13, .31)
  a.b(border, 0, 1.59, -.4, 2.54, .14, 3.87)
  a.b(dark, 0, 1.48, 2.34, 1.74, .07, .56, .31)
  for (const i of [-1, 1]) {
    a.b(border, i * 1.46, 1.26, -.26, .128, .35, 4.48)
    for (let k=0;k<5;k++) {
      a.b(color, i*1.51, 1.17, -2.01+k*.84, .09, .38, .77,0,0,.12*i)
    }
    a.b(wreck ? dark : tape[s], i*1.565, 1.19, -.14, .025,.16,.46)
    a.b(dark, i*1.05, 1.32, 2.84, .34,.23,.15)
    a.b(wreck ? dark : 0xdcd4ad, i*1.05, 1.34, 2.925, .21,.12,.028)
  }
  return a.done()
}
function heavyTrack(wreck) {
  const a = new Kit(), c = wreck ? 0x493f39 : 0x302f2d
  a.tile = wreck ? 3 : 0
  a.b(c, 0, .52, 0, .49, .82, 4.8)
  for (let i=0;i<2;i++) {
    const y=i?.99:.06
    for (let k=0;k<17;k++) a.b(i ? 0x49483e : c,0,y,-2.44+.305*k,.53,.065,.25)
  }
  for (const sign of [-1,1]) {
    a.cy(c,0,.52,sign*2.37,.49,.49,0,0,PI/2)
    for(let k=0;k<7;k++) {
      const angle=(k-3)*PI/7
      a.b(0x414139,0,.52+.47*sin(angle),sign*(2.37+.47*cos(angle)),.53,.06,.22,sign*(angle+PI/2))
    }
  }
  return a.done()
}
function heavyTurret(s, wreck) {
  const a = new Kit(), c = wreck ? 0x5b4b42 : cloth[s], border = wreck ? dark : trim[s]
  a.tile = wreck ? 3 : 0
  a.cy(dark,0,1.69,-.15,.84,.13)
  a.add(new T.CylinderGeometry(.87,1.15,.55,8),c,0,2.01,-.15,0,PI/8)
  for(const sign of [-1,1]) a.b(border,sign*.79,2.05,-.23,.22,.27,.78,0,-.33*sign)
  a.b(border,0,2.21,-.16,1.38,.09,1.32)
  a.b(c,0,2.04,.81,.58,.39,.39)
  // Long stylized outline distinguishes the heavy unit at normal zoom.
  a.cy(border,0,2.05,1.99,.11,2.11,PI/2)
  a.b(wreck?dark:tape[s],0,2.264,-.18,.57,.019,.21)
  return a.done()
}
// The cargo carrier has an exposed bed, three axles, a folding tail lift
// and a separate load so stock changes are visible without the HUD.
function supplyTruck(s, wreck) {
  const a = new Kit(),
    paint = wreck ? 0x59483c : [0x65765d, 0x776b4d][s],
    edge = wreck ? 0x453c38 : trim[s],
    glass = wreck ? black : 0x384c50,
    signal = wreck ? dark : 0xf2b551
  a.tile = wreck ? 3 : 0
  a.b(dark, 0, 0.65, 0, 1.69, 0.44, 5.56)
  a.b(steel, 0, 0.67, 2.97, 2.32, 0.29, 0.21)
  a.b(steel, 0, 0.73, -3.07, 2.33, 0.16, 0.13)
  a.b(paint, 0, 1.442, 1.65, 2.23, 1.0, 1.81)
  a.b(paint, 0, 1.252, 2.66, 2.1, 0.58, 0.68)
  a.b(edge, 0, 1.542, 2.72, 2.16, 0.08, 0.62, 0.067)
  a.b(black, 0, 1.197, 3.014, 1.31, 0.49, 0.058)
  for (let i = 0; i < 5; i++) a.b(steel, 0, 1.016 + 0.096 * i, 3.041, 1.21, 0.048, 0.061)
  a.b(glass, 0, 2.124, 1.51, 2.143, 0.735, 1.426)
  a.b(glass, 0, 2.145, 2.243, 2.122, 0.672, 0.227, -0.315)
  a.b(edge, 0, 2.488, 1.571, 2.29, 0.13, 1.72)
  a.b(paint, 0, 2.552, 1.571, 2.09, 0.045, 1.612)
  a.b(wreck ? dark : tape[s], 0, 2.58, 1.618, 1.235, 0.019, 0.223)
  a.b(edge, 0, 2.157, 2.336, 0.078, 0.703, 0.096, -0.315)
  a.b(paint, 0, 1.045, -1.187, 2.45, 0.194, 3.737)
  a.b(edge, 0, 1.338, -3.041, 2.42, 0.495, 0.081)
  a.b(edge, 0, 1.799, 0.634, 2.324, 1.368, 0.074)
  for (const i of [-1, 1]) {
    a.b(edge, i * 1.071, 2.153, 2.294, 0.101, 0.713, 0.146, -0.315)
    a.b(edge, i * 1.071, 2.153, 0.864, 0.101, 0.713, 0.16)
    a.b(edge, i * 1.071, 2.153, 1.366, 0.075, 0.713, 0.076)
    a.b(edge, i * 1.122, 1.415, 1.449, 0.067, 0.822, 1.193)
    a.b(dark, i * 1.166, 1.723, 1.032, 0.054, 0.052, 0.23)
    a.b(black, i * 0.876, 1.22, 3.018, 0.33, 0.267, 0.074)
    a.b(wreck ? rubber : 0xeddfb9, i * 0.876, 1.22, 3.06, 0.255, 0.174, 0.047)
    a.b(signal, i * 1.005, 1.43, 2.998, 0.117, 0.085, 0.045)
    a.b(steel, i * 1.176, 0.761, 1.025, 0.267, 0.122, 0.676)
    for (const z of [-2.167, -0.911, 2.12]) {
      a.b(paint, i * 1.172, 1.041, z, 0.385, 0.088, 1.024)
      a.b(black, i * 1.115, 0.633, z - 0.555, 0.413, 0.752, 0.062)
    }
    a.b(wreck ? dark : 0xad4131, i * 1.002, 0.924, -3.075, 0.271, 0.136, 0.056)
    a.b(paint, i * 1.171, 1.411, -1.204, 0.096, 0.626, 3.533)
    a.b(edge, i * 1.178, 1.769, -1.204, 0.108, 0.107, 3.643)
    for (let k = 0; k < 5; k++) {
      const z = -2.938 + 0.86 * k
      a.b(steel, i * 1.236, 1.41, z, 0.07, 0.699, 0.073)
      a.b(signal, i * 1.278, 1.52, z, 0.036, 0.149, 0.079)
    }
    if (!wreck) {
      a.b(tape[s], i * 1.23, 1.382, -1.232, 0.032, 0.133, 3.489)
      a.beam(steel, i * 1.023, 2.244, 2.11, i * 1.313, 2.248, 2.257, 0.022)
      a.b(dark, i * 1.327, 2.26, 2.263, 0.157, 0.268, 0.046, 0, 0.27 * i)
      a.b(signal, i * 0.871, 2.61, 1.165, 0.126, 0.156, 0.199)
      a.b(tape[s], i * 1.168, 1.503, 1.515, 0.029, 0.069, 0.655)
    }
  }
  if (!wreck) {
    a.cy(black, -1.187, 1.599, 0.793, 0.074, 0.75)
    a.cy(steel, -1.187, 2.271, 0.793, 0.047, 0.75)
    a.beam(steel, -1.187, 2.65, 0.793, -1.187, 2.737, 0.644, 0.048)
  }
  return a.done()
}
function cargo(fuel) {
  const a = new Kit()
  if (fuel) {
    a.b(0x97512f, 0, 0.41, 0, 0.428, 0.805, 0.297)
    a.b(0xe5ac55, 0, 0.596, 0, 0.435, 0.115, 0.302)
    a.b(steel, 0, 0.884, 0, 0.221, 0.048, 0.085)
    for (let i of [-1, 1]) a.b(steel, i * 0.104, 0.839, 0, 0.041, 0.103, 0.083)
    a.cy(dark, 0.154, 0.819, 0, 0.057, 0.056)
  } else {
    a.b(0x8f794c, 0, 0.32, 0, 1.025, 0.591, 0.738)
    a.b(0xb0925f, 0, 0.638, 0, 1.056, 0.065, 0.761)
    for (let i of [-1, 1]) {
      a.b(0x3e422f, i * 0.316, 0.35, 0, 0.079, 0.681, 0.792)
      a.b(steel, 0, 0.43, i * 0.388, 0.229, 0.083, 0.043)
      a.b(0x514839, 0, 0.21, i * 0.372, 0.984, 0.053, 0.033)
    }
    a.b(0xd5ba89, 0, 0.683, 0, 0.308, 0.022, 0.19)
  }
  return a.done()
}

function vehicle(s, role, wreck) {
  const a = new Kit(),
    armor = wreck ? 0x52443b : [0x647052, 0x766f56][s],
    edge = wreck ? 0x423a32 : trim[s]
  a.tile = wreck ? 3 : 0
  // Folded sheet steel built from cross sections; sloping nose and cut front corners.
  const rows = [
    [0.358, 0.989, -2.671, 2.524, 0.136],
    [0.903, 1.374, -3.123, 3.281, 0.361],
    [1.174, 1.402, -3.117, 3.238, 0.264],
    [1.721, 1.123, -2.948, 1.852, 0.144],
  ]
  const levels = rows.map(([y, r, b, f, k]) => [
    [-r + k, y, b],
    [r - k, y, b],
    [r, y, b + k],
    [r, y, f - k],
    [r - k, y, f],
    [-r + k, y, f],
    [-r, y, f - k],
    [-r, y, b + k],
  ])
  const face = (c, a0, b0, c0, d0) => {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([...a0, ...b0, ...c0, ...d0], 3))
    g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.computeVertexNormals()
    a.add(g, c, 0, 0, 0)
  }
  for (let j = 1; j < levels.length; j++)
    for (let k = 0; k < 8; k++) {
      let l = (k + 1) % 8,
        b = levels[j - 1],
        t = levels[j]
      face(j === 1 ? 0x424138 : j === 2 ? edge : armor, b[k], t[k], t[l], b[l])
    }
  a.b(armor, 0, 1.664, -0.553, 2.204, 0.122, 4.776)
  a.b(dark, 0, 0.583, 0, 2.108, 0.652, 5.23)
  a.b(armor, 0, 1.309, 2.987, 2.042, 0.081, 0.446, 0.377)
  a.b(edge, 0, 1.423, 2.817, 2.062, 0.118, 0.078, 0.377)
  a.b(dark, 0, 1.025, 3.261, 1.635, 0.116, 0.093)
  for (let i of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      let z = -2.025 + k * 1.35
      a.b(armor, i * 1.347, 1.094, z, 0.206, 0.15, 1.312)
      a.b(edge, i * 1.299, 1.397, z, 0.062, 0.296, 1.263, 0, 0, i * 0.409)
      a.b(armor, i * 1.35, 1.422, z, 0.047, 0.257, 1.191, 0, 0, i * 0.409)
      a.b(steel, i * 1.376, 1.466, z + 0.415, 0.048, 0.091, 0.081)
      if (k === 1 || k === 2) continue
      a.b(0x3a3934, i * 1.244, 1.587, z, 0.101, 0.158, 0.846, 0, 0, i * 0.409)
      a.b(edge, i * 1.288, 1.62, z, 0.043, 0.083, 0.754, 0, 0, i * 0.409)
    }
    // Ballistic vision blocks, shields, headlamps, tow lugs and rear doors.
    const glass = wreck ? black : 0x303c3b
    a.b(black, i * 0.496, 1.596, 2.19, 0.828, 0.204, 0.345, 0.378)
    a.b(glass, i * 0.496, 1.645, 2.294, 0.731, 0.168, 0.211, 0.378)
    a.b(edge, i * 0.496, 1.786, 2.097, 0.893, 0.081, 0.442, 0.011)
    a.b(armor, i * 0.496, 1.565, 2.46, 0.851, 0.052, 0.08, 0.378)
    a.cy(black, i * 0.932, 1.336, 3.016, 0.134, 0.197, 1.273)
    a.cy(wreck ? rubber : 0xe7d5a5, i * 0.932, 1.369, 3.119, 0.089, 0.054, 1.273)
    a.beam(steel, i * 0.807, 1.391, 2.965, i * 1.05, 1.391, 2.965, 0.023)
    a.b(black, i * 0.561, 1.067, -3.092, 1.049, 1.098, 0.046)
    a.b(armor, i * 0.561, 1.075, -3.137, 1.007, 1.041, 0.056)
    a.b(black, i * 0.581, 1.345, -3.185, 0.441, 0.195, 0.054)
    a.b(edge, i * 0.581, 1.409, -3.203, 0.472, 0.094, 0.163)
    a.b(dark, i * 0.812, 0.897, 3.296, 0.216, 0.102, 0.102)
    a.cy(steel, i * 0.812, 0.871, 3.327, 0.064, 0.258, 0, 0, PI / 2)
    a.b(wreck ? rubber : 0xa34931, i * 1.129, 1.082, -3.089, 0.179, 0.109, 0.042)
    a.cy(steel, i * 0.743, 1.875, -2.643, 0.038, 0.49)
    a.b(edge, i * 0.998, 1.772, -0.755, 0.073, 0.081, 3.403)
    if (!wreck) {
      a.b(tape[s], i * 1.39, 1.382, -0.668, 0.035, 0.336, 0.18, 0, 0, i * 0.409)
      a.b(tape[s], i * 1.39, 1.382, -0.403, 0.035, 0.336, 0.064, 0, 0, i * 0.409)
      a.beam(dark, i * 0.743, 1.875, -2.643, i * 0.754, 3.831, -3.12, 0.012)
      a.beam(black, i * 1.126, 1.68, 1.726, i * 1.503, 2.108, 1.745, 0.021)
      a.b(steel, i * 1.499, 2.134, 1.747, 0.125, 0.244, 0.04, 0, 0.16 * i)
      a.beam(edge, i * 1.103, 1.817, -2.771, i * 1.103, 1.817, 1.235, 0.017)
      for (let j of [-2.755, -0.715, 1.226]) a.cy(edge, i * 1.103, 1.757, j, 0.022, 0.143)
    }
  }
  if (role === 'hq' && !wreck) {
    a.b(armor, 0, 2.133, -0.581, 2.268, 1.151, 3.801)
    for (let i of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        let z = -1.731 + j * 1.152
        a.b(black, i * 1.141, 2.317, z, 0.046, 0.35, 0.79)
        a.b(steel, i * 1.154, 2.519, z, 0.123, 0.079, 0.88)
        a.b(edge, i * 1.179, 2.326, z, 0.043, 0.371, 0.055)
      }
      a.b(tape[s], 1.164 * i, 1.953, -0.581, 0.033, 0.113, 3.802)
      a.b(edge, i * 1.041, 2.736, -0.571, 0.067, 0.088, 3.632)
      a.b(steel, i * 0.971, 1.771, -2.811, 0.237, 0.097, 0.298)
      for (let j = 0; j < 4; j++) a.b(dark, i * 0.721, 2.736, -1.552 + j * 0.137, 0.329, 0.074, 0.059)
    }
    a.b(edge, 0, 2.161, -2.522, 1.06, 1.011, 0.122)
    a.b(black, 0, 2.383, -2.59, 0.668, 0.259, 0.047)
    a.cy(armor, 0, 3.005, -1.812, 0.153, 0.812)
    a.cy(steel, 0.01, 3.104, 0.513, 0.12, 0.841)
    a.cy(0xc5bda8, 0, 3.475, 0.569, 0.496, 0.125, 1.055)
    a.b(tape[s], 0, 2.724, -0.528, 1.32, 0.051, 0.252)
    a.b(tape[s], 0, 2.724, -0.528, 0.252, 0.051, 1.32)
  } else if (role === 'tow' && !wreck) {
    a.b(armor, 0, 2.046, 1.033, 2.29, 0.75, 1.77)
    for (let i of [-1, 1]) {
      a.b(0x222c28, i * 0.56, 2.103, 1.921, 1.015, 0.422, 0.035)
      a.b(0x303833, i * 1.15, 2.103, 1.131, 0.04, 0.399, 1.313)
      a.cy(0xf8bb50, i * 0.905, 2.511, 0.38, 0.101, 0.196)
      a.b(0x98703c, i * 0.34, 2.175, -0.907, 0.174, 0.21, 1.727, 0.34)
      a.b(edge, i * 0.34, 2.475, -2.437, 0.173, 0.19, 1.571)
      a.beam(dark, i * 0.34, 2.541, -3.13, i * 0.34, 0.956, -3.268, 0.023)
      a.beam(edge, i * 0.34, 0.956, -3.268, i * 0.34, 0.91, -3.472, 0.06)
      a.b(steel, i * 0.727, 1.926, -1.119, 0.481, 0.438, 1.249)
      a.b(edge, i * 0.727, 2.166, -1.119, 0.519, 0.061, 1.281)
      a.b(black, i * 0.727, 2.212, -1.119, 0.085, 0.046, 0.233)
      a.beam(dark, i * 0.354, 1.883, -1.353, i * 0.354, 2.543, -2.363, 0.074)
      a.b(steel, i * 0.979, 2.471, 1.056, 0.077, 0.086, 1.632)
    }
    a.cy(black, 0, 1.975, -1.533, 0.295, 1.172, 0, 0, PI / 2)
    a.b(tape[s], 0, 2.446, 1.114, 1.085, 0.036, 0.262)
  } else {
    a.b(steel, 0, 1.733, -1.883, 1.247, 0.123, 1.451)
    for (let i = 0; i < 8; i++) a.b(black, 0, 1.812, -2.499 + i * 0.179, 1.104, 0.048, 0.088)
    for (let i of [-1, 1]) {
      a.cy(edge, 0.561 * i, 1.742, 1.461, 0.316, 0.083)
      a.b(black, 0.561 * i, 1.813, 1.503, 0.227, 0.071, 0.041)
      a.b(armor, 0.864 * i, 1.799, -1.882, 0.336, 0.144, 1.284)
      if (!wreck) {
        a.tile = 1 + s
        a.cy(0x878460, 0.998 * i, 1.943, -1.752, 0.151, 0.895, PI / 2)
        a.tile = 0
        for (let j of [-1, 1]) a.cy(web, 0.998 * i, 1.943, -1.752 + j * 0.292, 0.158, 0.056, PI / 2)
      } else {
        a.b(black, 0.614 * i, 1.743, 1.042, 0.714, 0.041, 0.351, 0, i * 0.91)
        a.b(armor, 0.77 * i, 1.833, 1.361, 0.592, 0.079, 0.607, 0.525, i * 0.44)
      }
    }
  }
  return a.done()
}
function accessory(part) {
  let a = new Kit()
  if (part === 'mast') {
    a.cy(steel, 0, 1.72, 0, 0.058, 3.44)
    a.b(dark, 0, 3.32, 0, 1.68, 0.082, 0.094)
    for (const i of [-1, 0, 1]) a.b(steel, i * 0.72, 3.5, 0, 0.048, 1.085, 0.048)
    for (const i of [-1, 1]) a.beam(black, 0, 2.41, 0, i, -0.445, 2.735, 0.015)
  } else if (part === 'net') {
    // Catenary ropes and irregular overlapping patches follow the roof edge.
    const rise = (x, z) => 3.965 - 0.31 * (x / 2) ** 2 - 0.23 * (z / 3) ** 2
    for (const x of [-2, 2])
      for (const z of [-3, 3]) {
        a.cy(web, x, 1.73, z, 0.038, 3.46)
        a.beam(web, x, 3.44, z, x * 1.29, 0.01, z * 1.17, 0.017)
      }
    for (let j = 0; j <= 10; j++) {
      const z = j * 0.6 - 3
      for (let i = 0; i <= 8; i++) {
        const x = i * 0.5 - 2
        if (i < 8) a.beam(dark, x, rise(x, z), z, x + 0.5, rise(x + 0.5, z), z, 0.027)
        if (j < 10) a.beam(dark, x, rise(x, z), z, x, rise(x, z + 0.6), z + 0.6, 0.026)
        if (i < 8 && j < 10) {
          const k = Math.abs(sin(i * 22 + j * 43 + 2))
          const px = x + 0.25,
            pz = z + 0.3
          a.b(
            [0x444d39, 0x73744d, 0x656a43, 0x53583f][(i * 31 + j * 7 + Math.floor(k * 4)) % 4],
            px,
            rise(px, pz) + 0.025,
            pz,
            0.44 + 0.14 * k,
            0.052,
            0.4 + 0.27 * k,
            pz * 0.044,
            0.12 * sin(i + j),
            -px * 0.16,
          )
        }
      }
    }
  } else if (part === 'mag' || part === 'boxmag') {
    const box = part === 'boxmag'
    a.b(steel, 0, 0, 0, box ? 0.16 : 0.052, 0.17, box ? 0.16 : 0.094, -0.18)
    a.b(0xb69b67, 0, 0.082, 0, box ? 0.16 : 0.05, 0.021, box ? 0.16 : 0.095)
  } else if (part === 'canister') {
    a.cy(0x878455, 0, 0, 0, 0.05, 0.14)
    a.cy(0xf2ddab, 0, 0.028, 0, 0.051, 0.034)
    a.cy(dark, 0, 0.087, 0, 0.029, 0.037)
  } else if (part === 'barrel') {
    a.cy(black, 0, 0, 0, 0.022, 0.607, PI / 2)
    a.cy(steel, 0, 0, 0.245, 0.039, 0.122, PI / 2)
    a.b(steel, 0, 0.045, -0.135, 0.025, 0.082, 0.034)
  } else if (part === 'probe') {
    a.b(0xdb983b, 0, 0, 0, 0.066, 0.061, 0.178)
    a.cy(dark, 0, 0, 0.166, 0.018, 0.21, PI / 2)
  } else if (part === 'clearance') {
    a.b(web, 0, 0.052, 0, 0.27, 0.093, 0.194)
    a.b(0xe3b758, 0, 0.104, 0, 0.052, 0.016, 0.19)
    a.b(0xc04835, -0.082, 0.104, 0, 0.044, 0.016, 0.19)
  } else if (part === 'stretcher') {
    a.b(0x6c694d, 0, 0, 0, 0.57, 0.032, 1.87)
    for (let i of [-1, 1]) {
      a.cy(steel, i * 0.289, 0, 0, 0.025, 2.645, PI / 2)
      a.b(dark, 0, 0.04, i * 0.516, 0.551, 0.036, 0.072)
    }
  } else if (part === 'mortar') {
    a.cy(steel, 0, 0.048, 0, 0.307, 0.091)
    a.beam(0x414635, 0, 0.096, 0, 0, 0.935, 0.414, 0.068)
    a.cy(dark, 0, 0.93, 0.41, 0.084, 0.066, 0.458)
    for (let i of [-1, 1]) a.beam(0x565335, 0.286 * i, 0.024, 0.479, 0, 0.686, 0.293, 0.019)
    a.b(dark, 0.122, 0.711, 0.309, 0.176, 0.085, 0.102)
  } else if (part === 'launcher') {
    a.cy(0x56593e, 0, 0, 0, 0.079, 1.243, PI / 2)
    for (let i of [-1, 1]) a.cy(black, 0, 0, i * 0.573, 0.092, 0.09, PI / 2)
    a.cy(0xd6b364, 0, 0, -0.326, 0.082, 0.055, PI / 2)
    a.b(dark, 0, -0.084, 0.201, 0.052, 0.156, 0.085)
    a.b(steel, -0.089, 0.044, 0.159, 0.061, 0.081, 0.138)
  } else if (part === 'viewer') {
    for (let i of [-1, 1]) a.cy(dark, 0.058 * i, 0, 0, 0.049, 0.17, PI / 2)
    a.b(black, 0, 0, 0, 0.092, 0.069, 0.101)
    for (let i of [-1, 1]) a.cy(0x56848a, 0.058 * i, 0, 0.087, 0.038, 0.009, PI / 2)
  } else if (part === 'brick') {
    a.b(0x6a5838, 0, 0, 0, 0.305, 0.149, 0.171)
    a.b(0xb59962, 0, 0.071, 0, 0.315, 0.035, 0.177)
    for (const i of [-1, 1]) a.b(0x34362e, i * 0.098, 0, 0, 0.039, 0.183, 0.181)
    a.b(0xedc676, 0, 0, -0.091, 0.105, 0.064, 0.015)
  } else if (part === 'plate') {
    a.b(0x403c35, 0, 0, 0, 0.293, 0.285, 0.072)
    for (const i of [-1, 1]) a.b(0x77765c, 0, i * 0.074, -0.038, 0.269, 0.041, 0.019)
    a.b(0xb5b28c, 0, 0, -0.043, 0.107, 0.023, 0.012)
  } else if (part === 'radio') {
    a.b(dark, 0, 0, 0, 0.323, 0.042, 0.161)
    a.b(0x758f86, 0, 0.023, 0, 0.167, 0.015, 0.117)
    for (let i of [-1, 1]) {
      a.cy(black, 0.124 * i, 0.041, -0.02, 0.021, 0.041)
      a.beam(black, 0.137 * i, 0.018, 0.059, 0.137 * i, 0.168, 0.148, 0.007)
    }
  } else if (part === 'bandage') {
    a.cy(0xc8b99d, 0, 0.5, 0, 0.098, 0.11)
    a.b(0x863933, 0, 0.501, 0.091, 0.083, 0.081, 0.021)
  } else if (part === 'dressing') {
    a.b(0xdacfb6, 0, -0.037, 0, 0.133, 0.034, 0.106)
    a.cy(0xe2d8bf, 0, -0.013, 0.047, 0.039, 0.112, 0, 0, PI / 2)
  } else if (part === 'lineEnd') {
    a.b(0xb08c4c, 0, 0, 0, 0.116, 0.134, 0.212)
    for (const i of [-1, 1]) a.b(0x28291c, 0, 0, i * 0.066, 0.127, 0.144, 0.028)
  } else if (part === 'rope') a.cy(0xae9364, 0, 0.5, 0, 0.017, 1)
  else if (part === 'spade') {
    // The socket sits on the blade. Both hands use the same shaft transform.
    a.cy(0x8c693e, 0, 0.43, 0, 0.018, 0.62)
    a.cy(dark, 0, 0.163, 0, 0.025, 0.134)
    a.b(steel, 0, 0.082, 0, 0.15, 0.16, 0.024)
    a.b(0x363a33, 0, 0.012, 0.003, 0.127, 0.024, 0.028)
    for (const i of [-1, 1]) a.beam(steel, 0.031 * i, 0.684, 0, 0.06 * i, 0.765, 0, 0.011)
    a.b(black, 0, 0.765, 0, 0.158, 0.03, 0.032)
  } else if (part === 'tool') {
    a.b(steel, 0, 0, 0, 0.037, 0.284, 0.026)
    a.b(steel, 0, 0.144, 0, 0.119, 0.048, 0.047)
  } else if (part === 'bag') {
    a.b(0x62583d, 0, 0.154, 0, 0.382, 0.247, 0.274)
    a.b(0xbead76, 0, 0.251, 0, 0.398, 0.054, 0.287)
    a.b(black, 0, 0.297, 0, 0.157, 0.063, 0.038)
  } else if (part === 'stain') {
    a.cy(0x662822, 0, 0.024, 0, 0.331, 0.014)
    for (let i = 1; i < 5; i++) a.cy(0x63261f, 0.321 * sin(i * 5), 0.025, 0.457 * cos(i), 0.118 / i, 0.012)
  }
  return a.done()
}
// Two bone IK with a local-space pole target. Independent solutions for knees and elbows.
function joint(a, b, pole, len) {
  let v = b.clone().sub(a),
    h = v.length() * 0.5
  v.normalize()
  pole.addScaledVector(v, -v.dot(pole)).normalize()
  return a
    .clone()
    .lerp(b, 0.5)
    .addScaledVector(pole, Math.sqrt(Math.max(0.001, len * len - h * h)))
}
const ONE = V(1, 1, 1)
export function buildModels(scene, quality = 1) {
  const shadowPixels = new Uint8Array(32 * 32 * 4)
  for (let i = 0; i < 1024; i++) {
    const x = ((i % 32) - 15.5) / 16,
      y = (Math.floor(i / 32) - 15.5) / 16
    shadowPixels.fill(255, i * 4, i * 4 + 3)
    shadowPixels[4 * i + 3] = 255 * Math.pow(clamp(1 - x * x - y * y), 1.57)
  }
  const ao = new T.DataTexture(shadowPixels, 32, 32)
  ao.magFilter = T.LinearFilter
  ao.needsUpdate = true
  const texture = textiles(),
    mat = new T.MeshStandardMaterial({
      map: texture,
      vertexColors: true,
      roughness: 0.88,
      color: new T.Color(1.11, 1.11, 1.11),
    }),
    shadowMat = new T.MeshBasicMaterial({
      color: 0x130f0d,
      transparent: true,
      map: ao,
      opacity: 0.56,
      depthWrite: false,
    }),
    group = new T.Group(),
    batches = new Map(),
    anim = new Map(),
    squads = new Map(),
    falls = new Map(),
    tmp = new T.Matrix4()
  scene.add(group)
  group.name = 'Field personnel • equipment'
  function draw(key, make, p, q, scale = ONE, cap = 256) {
    let m = batches.get(key)
    if (!m) {
      const g = make()
      m = new T.InstancedMesh(g, key === 'occlusion' ? shadowMat : mat, cap)
      m.name = key
      m.frustumCulled = false
      m.receiveShadow = true
      m.castShadow = key !== 'occlusion' && key !== 'stain'
      m.count = 0
      m.instanceMatrix.setUsage(T.DynamicDrawUsage)
      batches.set(key, m)
      group.add(m)
    }
    if (m.count >= m.instanceMatrix.count) return
    m.setMatrixAt(m.count++, tmp.compose(p, q, scale))
  }
  function shadow(p, q, w, d) {
    draw(
      'occlusion',
      () => new T.CircleGeometry(1, 14).rotateX(-PI / 2),
      V(p.x, 0.028, p.z),
      q,
      V(w, 1, d),
      256,
    )
  }
  function cable(a, b) {
    let vec = b.clone().sub(a)
    draw(
      'rope',
      () => accessory('rope'),
      a,
      new T.Quaternion().setFromUnitVectors(UP, vec.clone().normalize()),
      V(1, vec.length(), 1),
    )
  }
  function figure(s, role, pos, yaw, opt) {
    const { time, step, walk, low, prone, shoot, job, carry, patient, dead, extra } = opt
    const {
      grip = 0,
      motionId = null,
      progress = 0,
      workId = null,
      high = 0,
      crawlPhase = 0,
      peek = 0,
      duck = 0,
      gaze = 0,
      twist = 0,
      lean = 0,
      aim = 0,
      recoil = 0,
      run = 0,
      weight = 0,
      feet,
      bob: pairBob = 0,
    } = opt.motion || {}
    const {
      support: weightShift = 0,
      shoulder = 0,
      drive: push = 0,
      brake = 0,
      rest = 0,
      look = 0,
      settle = 0,
      tuck = 0,
      cradle = 0,
      brace = 0,
      glass = 0,
      kneel = 0,
      plant = 0,
      holdHeight = 0.5,
      fold = 0.5,
      sharing = false,
      strafe = 0,
      reverse = 0,
      pivot = 0,
      signal = 0,
      freeArm = 0,
      stagger = 0,
      limp = 0,
      soreSide = 1,
      strain = 0,
      breath = 0,
      litterHeight = 1,
    } = opt.motion || {}
    const facing = Q(0, yaw)
    const at = (p) => p.clone().applyQuaternion(facing).add(pos)
    function part(name, p, q = Q(), roleKey = '', scale = ONE) {
      const sideDependent = ['body', 'head', 'upper', 'fore', 'thigh', 'calf'].includes(name)
      const key =
        name +
        (sideDependent
          ? s + (opt.corp || '')
          : name === 'rifle'
            ? (opt.corp || '') + (opt.trade || '')
            : '') +
        roleKey +
        (name === 'body' && opt.kit && opt.kit !== 'standard' ? opt.kit : '') +
        (name === 'body' && opt.trade
          ? opt.trade + (opt.trade === 'signaller' && opt.lead ? 'Lead' : '')
          : '')
      draw(
        key,
        () => rig(name, s, roleKey, quality === 0, opt.corp, opt.trade, opt.kit, opt.lead),
        at(p),
        facing.clone().multiply(q),
        scale,
        name === 'body' ? 128 : 256,
      )
    }
    function link(name, a, b) {
      const seg = b.clone().sub(a)
      part(
        name,
        a,
        new T.Quaternion().setFromUnitVectors(UP, seg.clone().normalize()),
        '',
        V(1, seg.length(), 1),
      )
    }
    const heavy = !!carry,
      drag = carry === 'drag' || carry === 'rope',
      stretcher = carry === 'stretcher'
    const medic = job && !patient && !carry && workId === 'treat'
    const ropeWork = job && !patient && !carry && opt.lineWork
    const unpack = job && opt.motion?.litter && !opt.carry
    const working = job && !patient && !carry,
      action = working ? sin(time * (workId === 'disarm' ? 4.1 : workId === 'inspect' ? 2.6 : ropeWork ? 5.6 : medic ? 3.4 : 7.3)) : 0
    const throwing = ropeWork ? 1 - clamp(opt.line?.tension ?? 1) : 0
    const tension = ropeWork ? 1 - throwing : 0
    const litterY = mix(0.058, 0.624, litterHeight) + pairBob
    const digging = working && workId === 'dig'
    const scoop = digging ? 0.5 + 0.5 * cos(time * 4.2) : 0
    const smoke = motionId === 'smoke' && grip > 0
    // The hands stay on the same two rifle sockets throughout. Coil first,
    // then drive the stock past the shoulder in the last third of the swing.
    const striking = motionId === 'melee' && grip > 0
    const swing = striking ? clamp((progress - 0.44) / 0.54) : 0
    const drive = swing * swing * (3 - 2 * swing)
    const load = striking ? grip * (1 - drive) : 0
    const thrust = drive * grip
    const changing = motionId === 'reload' || motionId === 'switchAmmo'
    const reach = clamp(Math.sin(PI * progress) * 1.48) * grip
    const throwPhase = clamp((progress - 0.26) * 1.64)
    const firingGrip = grip > 0 && !smoke && !striking
    const bendDown = workId === 'disarm' || workId === 'treat'
    const support = !!opt.lead && !grip && !working && !carry && !patient && walk < 0.12 && prone < 0.34
    const mortar = support && role === 'mortar' && (!shoot || opt.indirect)
    const drone = support && role === 'fpv' && (!shoot || opt.indirect)
    const optics = !patient && !heavy && !working && !shoot && !grip ? glass : 0
    const scout = optics > 0.025
    const exchange = motionId === 'handoff' && grip > 0
    const launcher = role === 'at' && opt.heavyShot && shoot && !carry
    const operating = mortar || drone || launcher
    const crouch = clamp(Math.max(working ? 1 : 0, mortar ? 0.93 : 0, drag ? 0.71 : 0, low, 0.97 * kneel))
    const fall = opt.fall ?? 1
    const down = patient ? fall : prone
    const stridePhase = TAU * step + prone * Math.atan2(sin(TAU * (crawlPhase - step)), cos(TAU * (crawlPhase - step)))
    const shift = sin(stridePhase) * walk
    const breathWave = sin(breath) * (0.01 + 0.024 * strain) * (1 - 0.65 * aim)
    const favour = limp * (1 - down) * (1 - grip) * +( !heavy && !working && !patient )
    const weakStep = clamp(soreSide * weightShift) * favour
    const sway =
      ((0.035 + 0.012 * weight) * weightShift +
        0.027 * rest +
        (0.009 + 0.018 * (1 - walk)) * sin(1.83 * time) +
        0.082 * peek +
        0.093 * lean + 0.047 * strafe - 0.039 * stagger -
        soreSide * (0.037 * favour + 0.024 * weakStep)) *
      (1 - down)
    const bob =
      -(0.04 + 0.029 * run + 0.013 * weight - 0.018 * crouch) * Math.abs(cos(stridePhase)) * walk -
      (0.011 + 0.006 * weight - breathWave) * (1 - down) -
      0.061 * weakStep -
      0.062 * run -
      0.038 * weight -
      0.07 * duck +
      pairBob -
      (heavy ? 0 : 0.048 * brake + 0.009 * clamp(settle, -3, 3))
    let hips = V(
      sway,
      mix(
        0.902 + bob - crouch * 0.343 - (heavy ? 0.078 : 0),
        0.205 + 0.107 * high + 0.017 * walk * cos(stridePhase * 2),
        prone,
      ),
      -0.099 * crouch,
    )
    let pitch = mix(
      0.078 + 0.14 * walk + 0.364 * crouch + (heavy ? 0.172 : 0) + action * 0.118,
      1.453 - 0.224 * high,
      prone,
    )
    pitch += (0.076 * run + 0.053 * weight + 0.174 * duck - 0.054 * recoil + 0.029 * shift) * (1 - down)
    const freeBody = patient || heavy || working ? 0 : 1 - down
    pitch += freeBody * (0.106 * push + 0.068 * run + 0.034 * brake + 0.018 * settle -
      0.19 * reverse - 0.076 * Math.abs(strafe) + 0.11 * favour - 0.135 * Math.abs(stagger) -
      1.3 * breathWave)
    hips.z += freeBody * (0.036 * push - 0.052 * brake - 0.062 * reverse - 0.068 * Math.abs(stagger))
    const anchor = freeBody * (1 - grip)
    pitch += anchor * (0.151 * tuck - 0.121 * kneel + 0.076 * brace - 0.09 * optics) + 0.24 * plant
    hips.z += anchor * (0.06 * brace - 0.055 * tuck) + 0.075 * plant
    hips.y -= anchor * (0.043 * kneel + 0.02 * tuck) + 0.064 * plant
    if (striking) {
      hips.z += 0.16 * thrust - 0.063 * load
      hips.x += 0.054 * thrust
      pitch += 0.18 * thrust - 0.19 * load
    } else pitch += grip * (smoke ? -0.28 + 0.36 * throwPhase : 0.13) + (working && bendDown ? 0.29 : 0)
    // Counter-rotate pelvis and shoulders. The centre of gravity stays between
    // the planted boots while the head and weapon clear the side of cover.
    let bend = -0.34 * peek - lean + 0.046 * shift + 0.021 * sin(1.57 * time) * (1 - aim)
    let tilt = twist + (1 - 0.71 * aim) * (0.128 * shift + 0.029 * sin(time * 1.22))
    tilt += freeBody * (1 - aim) * (0.151 * shoulder + 0.086 * look)
    bend += freeBody * (0.058 * weightShift + 0.043 * rest)
    tilt += anchor * (0.136 * cradle + 0.264 * tuck - 0.082 * brace) - 0.14 * plant
    bend += anchor * (-0.13 * tuck + 0.1 * kneel + 0.047 * brace)
    if (exchange) tilt += grip * (sharing ? 0.63 * (1 - clamp(progress * 2)) : -0.28 * progress)
    if (medic) {
      hips.y -= 0.044
      pitch += 0.135 + 0.043 * action
      tilt -= 0.074 * action
    }
    if (working && !medic && !ropeWork && !unpack && !digging) {
      hips.y -= 0.062
      pitch += 0.196
    }
    if (ropeWork) {
      pitch -= 0.126 + 0.146 * action * tension
      tilt += 0.21 * action * tension - 0.55 * throwing
      hips.z += 0.096 * action * tension
    }
    if (stretcher || unpack) {
      const down = unpack ? 1 : 1 - litterHeight
      pitch += (unpack ? 0.36 : 0.22) * down
      hips.y -= (unpack ? 0.197 : 0.125) * down
      hips.z -= 0.134 * down
    }
    tilt += freeBody * (0.21 * stagger - 0.094 * strafe * (1 - aim) + 0.114 * pivot * (1 - aim))
    bend += freeBody * (0.154 * stagger - 0.109 * strafe + 0.13 * favour * soreSide)
    if (smoke) tilt += grip * 0.58 * (throwPhase * 2 - 1)
    if (striking) {
      tilt += 0.49 * load - 0.63 * thrust
      bend += 0.11 * thrust - 0.14 * load
    }
    if (digging) {
      pitch += 0.27 - 0.36 * scoop
      tilt -= 0.32 * scoop
      hips.z += 0.049 * (1 - scoop)
    }
    if (prone > 0) tilt += 0.08 * shift * prone
    const conscious = patient === 'floor' && !dead && fall > 0.98
    const effort = conscious ? 1 + (opt.stable ? -0.54 : 0) : 0
    const pulse = effort ? effort * sin(2.72 * time + opt.phase) : 0
    if (patient) {
      hips = V()
      pitch = 1.565
      bend = 0
      tilt = PI
      if (patient === 'back') {
        pitch = 0.276
        tilt = 0.046
      }
      if (patient === 'shoulder') {
        pitch = 0.17
        tilt = 0.24
        bend = -1.768
      }
      if (patient === 'drag' || patient === 'rope') pitch = 1.198
      if (patient === 'floor') {
        pitch = mix(-0.12, 1.565, fall) - 0.034 * pulse
        bend = (opt.roll || 0.19) * sin(PI * fall) + 0.045 * pulse
        hips.y += 0.007 * pulse
      }
      if (dead) tilt += 0.304
    }
    const body = patient ? Q(pitch, tilt, bend) : Q(0, tilt, bend).multiply(Q(pitch)),
      local = (x, y, z) => V(x, y, z).applyQuaternion(body).add(hips)
    part('body', hips, body, patient ? 'patient' : extra ? 'loot' : mortar || launcher ? 'rifle' : role)
    let neck = body
      .clone()
      .multiply(
        Q(
          patient ? 0.136 : -pitch * (0.66 + 0.22 * aim) + 0.038 * sin(time * 2.46) + 0.113 * duck,
          shoot ? 0 : gaze,
          patient ? 0.236 : -bend * 0.51 - 0.119 * aim,
        ),
      )
    if (drone) neck.multiply(Q(0.307))
    if (conscious) neck.multiply(Q(0.055 * pulse, 0.23 * effort * sin(time * 0.8 + opt.phase)))
    if (signal) neck.multiply(Q(0.08 * signal, -0.49 * signal))
    if (stagger) neck.multiply(Q(0.31 * Math.abs(stagger), 0.29 * stagger))
    if (anchor) neck.multiply(Q(tuck * 0.25 - brace * 0.056, -0.17 * tuck, -0.09 * kneel))
    if (striking) neck.multiply(Q(0.03, -0.78 * tilt))
    if (firingGrip || working) neck.multiply(Q(working ? 0.45 : grip * 0.57))
    part(
      'head',
      local(0.063 * aim, 0.65 - 0.052 * aim - 0.021 * duck, 0.024 + 0.059 * aim + 0.016 * recoil),
      neck,
    )
    if (!patient || dead || patient === 'floor')
      shadow(at(hips), facing, down > 0.5 ? 0.512 : 0.483, down > 0.5 ? 1.144 : 0.553)
    // Feet use accumulated distance instead of wall-clock time to prevent walking in place.
    for (let sign of [-1, 1]) {
      const leg = patient
        ? local(0.109 * sign, -0.026, 0)
        : V(0.109 * sign, -0.026, 0)
            .applyQuaternion(Q(pitch * 0.22, -0.14 * shift - 0.12 * shoulder + 0.15 * strafe + 0.17 * pivot, 0))
            .add(hips)
      const contact = feet?.[sign > 0 ? 1 : 0]
      const cycle = (stridePhase / TAU + (sign < 0 ? 0.5 : 0)) % 1
      let stride = cycle < 0.5 ? 1 - 4 * cycle : -cos(TAU * (cycle - 0.5))
      const lift = cycle < 0.5 ? 0 : sin(TAU * (cycle - 0.5))
      const foot = V(
        sign * (0.158 + 0.028 * crouch),
        0.083 + lift * 0.162 * walk,
        mix(sign * (0.135 + 0.265 * crouch), stride * (heavy ? 0.261 : 0.345), walk),
      )
      if (contact) foot.set(contact.side, 0.083 + contact.lift, contact.front)
      // One shin laid back and one heel planted, not a symmetrical squat.
      const kneeLoad = medic || ropeWork || (working && bendDown) ? 1 : kneel * anchor
      const backKnee = sign > 0 ? 0 : kneeLoad
      if (kneeLoad > 0.01)
        foot.lerp(V(sign * 0.192, sign > 0 ? 0.083 : 0.127, sign > 0 ? 0.372 : -0.557), kneeLoad)
      if (prone > 0)
        foot.lerp(
          V(
            sign * (0.222 + 0.107 * Math.max(0, stride) * walk),
            0.084 + high * lift * walk * 0.091,
            -0.751 + 0.124 * walk + (0.038 + (0.141 + 0.052 * high) * walk) * stride,
          ),
          prone,
        )
      if (patient) {
        foot.set(0.156 * sign, 0.0, -0.826)
        if (patient === 'floor')
          foot.set(
            sign * mix(0.153, 0.241, fall),
            mix(0.085 - pos.y, 0.012, fall),
            mix(-0.11, -0.815, fall) + sign * 0.052 + (sign < 0 ? 0.139 * effort + 0.025 * pulse : 0),
          )
        if (patient === 'shoulder') foot.set(-0.461, -0.539, 0.343 + sign * 0.114)
        if (patient === 'back') foot.set(0.284 * sign, -0.503, 0.261)
        if (patient === 'drag' || patient === 'rope') foot.y = -0.282
      }
      // Raise the heel when pitching over the toe. The original boot
      // pivot was the ankle, so the toes disappeared under the ground
      // during a prone transition and the rear foot clipped on kneeling.
      const toePitch = patient ? -0.978 * fall :
        prone * 1.26 + (1 - prone) * ((contact?.pitch || 0) + backKnee * 0.91)
      if (!patient)
        foot.y = Math.max(foot.y, 0.065 * cos(toePitch) + (toePitch > 0 ? 0.182 : -0.093) * sin(toePitch))
      const knee = joint(
        leg,
        foot,
        patient === 'shoulder'
          ? V(-1, 0, 0.25)
          : patient === 'back'
            ? V(sign * 0.34, 0, 1)
            : V(
                (0.14 + 0.14 * crouch + prone) * sign + 0.52 * strafe + 0.28 * pivot,
                patient ? 0.92 : -0.21 * prone,
                patient ? mix(-1, 0.03, fall) : 1 - prone,
              ),
        0.428,
      )
      if (backKnee > 0.01) knee.lerp(V(-0.203, 0.097, -0.129), backKnee)
      link('thigh', leg, knee)
      link('calf', knee, foot)
      if (patient && sign === 1 && !dead && (patient !== 'floor' || opt.stable)) {
        const bone = knee.clone().sub(leg).normalize()
        draw(
          'bandage',
          () => accessory('bandage'),
          at(leg),
          facing.clone().multiply(new T.Quaternion().setFromUnitVectors(UP, bone)),
          V(1, 0.441, 1),
        )
      }
      part(
        'boot',
        foot,
        Q(
          toePitch,
          sign * 0.082 + (contact?.turn || 0),
        ),
      )
    }
    const free = patient || heavy || working || operating
    const viewer = local(0.063 * aim, 0.65 - 0.052 * aim, 0.024 + 0.059 * aim).add(
        V(0, 0, 0.247).applyQuaternion(neck),
      ),
      controller = local(0, 0.232, 0.414)
    if (scout) viewer.lerp(local(0, 0.342, 0.302), 1 - optics)
    const tube = local(0.209, 0.549, 0.122)
    if (mortar) draw('mortar', () => accessory('mortar'), at(V(0, 0, 0.561)), facing)
    if (launcher) draw('launcher', () => accessory('launcher'), at(tube), facing)
    const base =
      ['medic', 'engineer', 'loot'].includes(role) || extra ? 0.255 : opt.kit === 'light' ? 0.081 : 0.168
    if (opt.trade === 'signaller' && opt.lead && !patient) {
      const sway = 0.074 * shoulder + 0.025 * sin(6.4 * time)
      link(
        'antenna',
        local(-0.118, 0.624, -base - 0.172),
        local(-0.158 + sway, 1.311, -base - 0.273 - 0.075 * run),
      )
    }
    const packed = (name, p) => draw(name, () => accessory(name), at(p), facing.clone().multiply(body))
    if (opt.kit === 'plate' && opt.plate && !patient) packed('plate', local(0, 0.292, -base - 0.239))
    if (opt.kit === 'ammo' && !patient) {
      const retained = Math.max(0, opt.bricks - +(exchange && sharing && progress > 0.08))
      for (let j = 0; j < retained; j++) packed('brick', local(0, 0.189 + j * 0.203, -base - 0.299))
    }
    if (drone) draw('radio', () => accessory('radio'), at(controller), facing.clone().multiply(Q(-0.31)))
    if (scout) draw('viewer', () => accessory('viewer'), at(viewer), facing.clone().multiply(neck))
    // Rifle stock follows the shoulder. Each wrist IK target follows the weapon,
    // including during recoil, scanning and alternating prone elbow strokes.
    // Carry is anchored near the receiver. For aimed fire pivot around the
    // buttplate instead, letting barrel climb spring back about the shoulder.
    const loose = (1 - aim) * (1 - prone)
    const across = Math.max(cradle * (0.69 + 0.31 * fold), tuck) * (1 - prone) * (1 - recoil) * (1 - signal) * (1 - freeArm)
    const elevated = (holdHeight - 0.5) * (role === 'mg' ? 0.52 : 1.1)
    const slung = free || exchange
    const resting = 0.23 + 0.27 * walk - 0.22 * elevated + 0.055 * shift
    const fire = clamp(Math.max(aim * (1 - tuck) + brace * 0.23, recoil))
    const gunrot = slung
      ? body.clone().multiply(Q(1.103, 0, -0.125))
      : Q(
          0,
          tilt - 0.07 * (1 - fire) + 0.081 * shift * loose - across * (0.92 + 0.24 * fold + 0.23 * tuck),
          -0.082 + 0.53 * bend - 0.036 * shift - across * 0.31 + 0.28 * tuck,
        ).multiply(
          Q(
            mix(
              mix(mix(resting, -0.077 - 0.88 * elevated - 0.32 * tuck, across), 0.03, prone),
              -0.014,
              fire,
            ) -
              0.105 * recoil +
              0.037 * duck + 0.22 * signal + 0.09 * Math.abs(stagger) +
              0.014 * sin(3.8 * time) * loose,
          ),
        )
    const weapon = slung
      ? local(0.259, 0.247, -0.102)
      : local(0.135, 0.477, 0.044)
          .add(
            V(
              (0.055 * weightShift + 0.039 * shoulder) * loose,
              mix(-0.103 - 0.086 * walk - 0.023 * crouch + 0.121 * elevated, 0.013, fire) -
                0.035 * run -
                loose * (0.037 * shoulder + 0.043 * brake) -
                0.033 * duck +
                0.012 * shift +
                0.008 * sin(time * 3.2),
              -0.045 * walk + 0.04 * prone,
            ).applyQuaternion(Q(0, tilt, bend)),
          )
          .addScaledVector(FORWARD.clone().applyQuaternion(gunrot), 0.386 - 0.035 * recoil)
    if (!slung && across > 0.002) {
      // Sweep the muzzle to the outside, ahead of chest pouches.
      weapon.lerp(
        local(
          0.015,
          0.319 + elevated * 0.095 + 0.039 * shoulder + 0.073 * tuck,
          0.318 - 0.025 * tuck + 0.022 * weightShift,
        ),
        across,
      )
    }
    if (scout) {
      weapon.lerp(local(0.259, 0.247, -0.102), optics)
      gunrot.slerp(body.clone().multiply(Q(1.103, 0, -0.125)), optics)
    }
    if (freeArm) {
      // Keep the stock under the strong-side elbow. The rifle has its
      // own smaller counter-swing and its socket still owns that hand.
      const pump = cos(stridePhase)
      weapon.lerp(local(0.336, 0.193 + 0.067*pump, 0.257 + 0.097*pump), freeArm)
      gunrot.slerp(Q(0.49 - 0.132*pump, 0.039, 0.164), freeArm)
    }
    // Bring the weapon into a work cradle. Keep the off-hand target and
    // detachable equipment in the same grip space throughout the movement.
    if (striking) {
      // Absolute axes relative to the hips. The torso turns independently
      // of the rifle so both elbows can fold and then extend into the blow.
      const cock = clamp(progress / 0.44)
      const centre = V(
        mix(0.14 + 0.08 * cock, -0.19, drive),
        mix(0.33 + 0.12 * cock, 0.54, drive),
        mix(0.334 - 0.071 * cock, 0.548, drive),
      )
      weapon.lerp(centre.add(hips), grip)
      gunrot.slerp(
        Q(-0.26 + 0.16 * drive, mix(-0.72 - 0.61 * cock, -2.56, drive), -0.41 + 0.59 * drive),
        grip,
      )
    } else if (grip && !exchange) {
      weapon.lerp(local(0.072, 0.322, 0.347), grip)
      gunrot.slerp(Q(motionId === 'barrel' ? 0.146 : -0.2, -0.63, -0.666), grip)
    }
    const detached = changing && progress > 0.16 && progress < 0.84 && grip > 0.35
    const barrelOff = motionId === 'barrel' && progress > 0.19 && progress < 0.81 && grip > 0.35
    const kitRole = ['sniper', 'mg'].includes(role) ? role : 'rifle'
    if (!patient) part('rifle', weapon, gunrot, kitRole + (detached ? 'Open' : barrelOff ? 'Bare' : ''))
    const held = (part, hand, q = Q()) =>
      draw(part, () => accessory(part), at(hand), facing.clone().multiply(q))
    let spade, blade, lineHand, guide
    if (digging) {
      blade = V(-0.119 - 0.249 * scoop, 0.016 + 0.431 * scoop, 0.711 + 0.055 * sin(time * 4.2))
      const top = V(0.147, 0.641 + 0.18 * scoop, 0.361)
      spade = new T.Quaternion().setFromUnitVectors(UP, top.sub(blade).normalize())
      held('spade', blade, spade)
    }
    const share = exchange && clamp((progress - 0.12) * 2.1)
    const reachOut = sharing ? share : 1 - clamp((progress - 0.76) * 4.1)
    const pass = exchange
      ? V(sharing ? 0.213 * (1 - share) : 0, hips.y + 0.207 + 0.066 * reachOut, 0.292 + 0.34 * reachOut)
      : null
    if (exchange && opt.partner != null) {
      // Solve the hand sockets first. The transfer mesh is drawn after
      // both actors so that a hidden partner never reveals his location.
      parcels.set(opt.id, { partner: opt.partner, p: at(pass), progress, sharing, facing })
    }
    const socket = (x, y, z) => V(x, y, z).applyQuaternion(gunrot).add(weapon)
    for (let sign of [-1, 1]) {
      const shoulder = local(sign * 0.204, 0.438, 0.028)
      // Shift support hand toward the receiver when pressing cheek to stock.
      const gripZ = sign === 1 ? -0.111 : 0.194 - (striking ? 0 : 0.064 * fire)
      let hand = V(0, -0.036, gripZ).applyQuaternion(gunrot).add(weapon)
      if (mortar) hand = V(0.114 * sign, 0.841 + 0.105 * sin(3 * time + sign), 0.81)
      if (launcher) hand = tube.clone().add(V(sign === 1 ? 0 : -0.041, -0.089, sign === 1 ? 0.178 : 0.374))
      if (drone) hand = controller.clone().add(V(0.15 * sign, 0, -0.033))
      if (scout) hand.lerp(viewer.clone().add(V(sign * 0.087, -0.037, 0.006).applyQuaternion(neck)), optics)
      if (exchange) hand = pass.clone().add(V(0.167 * sign, -0.026, 0))
      if (!free && prone > 0)
        hand.lerp(V(0.23 * sign, 0.145, 0.647 - 0.18 * sign * shift), prone * walk * (sign < 0 ? 1 : 0.24))
      if (sign < 0 && !free && plant > 0.002) hand.lerp(V(-0.212, 0.064, 0.542), plant)
      if (signal && sign === -1 && !free && !grip && !scout)
        hand.lerp(local(-0.354, 0.727 - 0.163 * sin(PI * signal), 0.201), signal)
      if (sign === -1 && freeArm) {
        const travel = -cos(stridePhase)
        hand.lerp(shoulder.clone().add(V(-0.113, -0.351 + 0.123*travel, 0.079 + 0.312*travel)),freeArm)
      }
      if (digging) {
        hand = V(0, sign === 1 ? 0.76 : 0.415, 0)
          .applyQuaternion(spade)
          .add(blade)
      } else if (unpack) {
        const lower = clamp(progress / 0.45)
        hand = V(0.286 * sign, mix(0.405, 0.058, lower), mix(0.156, 0, lower))
      } else if (medic) {
        // One palm maintains pressure as the other reaches for a
        // dressing. The hands converge, then tighten the wrap.
        const fold = clamp((progress - 0.18) / 0.24)
        const wrap = clamp((progress - 0.44) / 0.5)
        hand = V(0.049 * sign, 0.345 - 0.017 * action, 0.552 + 0.016 * action)
        if (sign === 1) {
          hand.lerp(V(0.421, 0.269 + 0.15 * sin(fold * PI), 0.374), 1 - fold)
          hand.x += 0.116 * sin(wrap * TAU)
          hand.y += 0.071 * sin(wrap * PI) + 0.051
          if (progress > 0.12) held('dressing', hand, Q(0, wrap * PI))
        }
      } else if (ropeWork) {
        // Pull hand over hand. Before the line is taut, the casting
        // arm follows the throw while the other hand controls slack.
        const extend = 0.5 + 0.5 * sign * action
        hand = V(sign * 0.083, 0.677 - 0.098 * extend, 0.278 + 0.244 * extend)
        if (sign === 1) {
          hand.lerp(V(0.313, 1.116, -0.121), throwing)
          lineHand = at(hand)
        } else if (opt.line) guide = at(hand)
      } else if (working) {
        const precise = workId === 'disarm'
        hand = V(
          (precise ? 0.115 : 0.173) * sign,
          (bendDown ? 0.239 : 0.31) + sign * action * (precise ? 0.031 : 0.064),
          0.455 + (workId === 'inspect' ? 0.124 * action : 0.04 * action),
        )
        if (precise && sign === 1) held('probe', hand, Q(0.45, -0.37, 0))
      } else if (grip > 0 && !patient && !heavy) {
        if (smoke) {
          if (sign === 1) {
            const t = throwPhase
            const swing = V(0.35, 0.16 + 0.43 * sin(t * PI), -0.281 + 0.842 * t).add(shoulder)
            hand.lerp(swing, grip)
            if (progress < 0.76) held('canister', hand, Q(t * 2.7))
          } else hand.lerp(socket(-0.052, 0, 0.101), grip)
        } else if (sign === -1) {
          if (changing) {
            // Release, pull straight down to clear the receiver, stow
            // at the belt and seat the fresh magazine before letting go.
            const pull = clamp((progress-0.16)/0.116) * clamp((0.84-progress)/0.116)
            const stow = clamp((progress-0.266)/0.153) * clamp((0.742-progress)/0.173)
            const dest = socket(-0.046, -0.101-0.124*pull, 0.035).lerp(
              local(-0.279 + clamp((progress-0.4)*7.6)*0.097, 0.121, 0.213), stow)
            hand.lerp(dest, grip * clamp(progress/0.153)*clamp((1-progress)/0.146))
            if (detached) held(role === 'mg' ? 'boxmag' : 'mag', hand.clone().add(V(0.041, 0.014, 0)), gunrot)
          } else if (motionId === 'jam') {
            hand.lerp(socket(-0.027, 0.07, 0.14 - 0.223 * Math.abs(sin(TAU * progress))), reach)
          } else if (motionId === 'barrel') {
            hand.lerp(socket(-0.115 - 0.085 * reach, 0.042, 0.21 + 0.14 * sin(TAU * progress)), reach)
            if (barrelOff) held('barrel', hand, gunrot)
          }
        }
      }
      if (heavy) {
        if (stretcher) hand = V(0.286 * sign, litterY, 0)
        else if (drag) hand = V(0.145 * sign, 0.459, -0.251)
        else if (carry === 'shoulder') hand = V(0.362 * sign, hips.y + 0.186, 0.274)
        else hand = V(0.271 * sign, hips.y - 0.031, -0.131)
      }
      if (patient) {
        hand = V(sign * 0.271, 0.137, -0.108)
        if (patient === 'floor')
          hand = V(
            sign * mix(0.218, 0.509, fall),
            mix(0.19, 0.011, fall) + 0.141 * sin(PI * fall) + (sign < 0 ? 0.12 * effort + 0.049 * pulse : 0),
            mix(-0.31, 0.327 + sign * 0.218, fall) + 0.043 * pulse,
          )
        if (patient === 'shoulder') hand = V(0.427, -0.466, 0.264 + sign * 0.126)
        if (patient === 'back') hand = V(0.149 * sign, 0.374, 0.592)
      }
      const elbow = joint(
        shoulder,
        hand,
        patient
          ? V(0.423 * sign, -0.559, 0.008)
          : V(
              sign * (0.553 + 0.237 * aim + 0.568 * prone + 0.24 * shoulder.x * shift),
              -1,
              -0.54 - 0.27 * walk,
            ),
        0.295,
      )
      link('upper', shoulder, elbow)
      link('fore', elbow, hand)
      part('hand', hand, sign < 0 && signal ? Q(-1.31 * signal, -0.31, -0.58 * signal) : sign < 0 && freeArm ? Q(0.83 * freeArm, -0.17 + 0.25 * shoulder.x, -0.42) : !free && !grip && !scout ? gunrot : Q())
      if (working && !digging && sign === 1 && (workId === 'construct' || workId === 'repair'))
        draw('tool', () => accessory('tool'), at(hand), facing.clone().multiply(Q(action * 0.394)))
    }
    if (patient) return
    if (lineHand && opt.line && tension > 0) {
      const landing = V(opt.line.x, 0.29, opt.line.z)
      const head = lineHand.clone().lerp(landing, tension)
      head.y += 0.62 * sin(PI * tension)
      const slack = 0.21 * throwing + 0.022 * (1 - action)
      cable(guide, lineHand)
      let prev = lineHand
      for (let j = 1; j <= 4; j++) {
        const next = lineHand.clone().lerp(head, j / 4)
        next.y = Math.max(0.035, next.y - slack * sin(PI * j / 4))
        cable(prev, next)
        prev = next
      }
      draw('lineEnd', () => accessory('lineEnd'), head, facing)
    }
    if (working && (workId === 'disarm' || workId === 'inspect')) held('clearance', V(0.021, 0, 0.643))
    if (working && !ropeWork && !unpack) draw('bag', () => accessory('bag'), at(V(0.508, 0, 0.343)), facing)
    if (carry && (!stretcher || opt.lead)) {
      let origin = local(0, 0.189, -0.392),
        kind = carry
      if (drag) {
        origin = V(0.038, 0.37, carry === 'drag' ? -1.046 : -2.102)
        for (let sign of [-1, 1])
          cable(at(V(0.145 * sign, 0.459, -0.251)), at(origin.clone().add(V(sign * 0.13, 0.166, 0.446))))
      }
      if (carry === 'shoulder') origin = local(-0.236, 0.605, -0.148)
      if (stretcher) {
        origin = V(0, litterY, -1.184)
        draw('stretcher', () => accessory('stretcher'), at(origin), facing)
        origin.y += 0.169
      }
      figure(s, 'patient', at(origin), yaw, { time, walk: 0, step: 0, low: 0, prone: 0, patient: kind })
    }
  }
  function loads(u, root, rot, visible) {
    const place = (x, y, z) => V(x, y, z).applyQuaternion(rot).add(root)
    // Empty spaces appear in the bed as supplies are handed out.
    const unloading = u.task === 'unload' && visible.has(u.deliveryId)
    const progress = unloading ? clamp(u.transfer || 0) : 0
    const boxes = Math.ceil((u.supplyAmmo ?? 64) / 8)
    for (let i = 0; i < boxes; i++) {
      const dropping = unloading && i === boxes - 1
      const x = i % 2 ? -0.551 : 0.551,
        z = 0.128 - Math.floor(i / 2) * 0.856
      const phase = clamp((progress - 0.12) * 1.48)
      const height = clamp(progress * 5) - clamp((progress - 0.76) * 4.16) * 2.49
      const p = dropping ? place(x, 1.143 + 0.74 * height, mix(z, -3.64, phase)) : place(x, 1.143, z)
      draw('loadcase', () => cargo(false), p, rot, ONE, 48)
    }
    for (let i = 0; i < (u.supplyFuel ?? 4); i++) {
      draw('fuelcan', () => cargo(true), place((i - 1.5) * 0.512, 1.149, -2.818), rot, ONE, 24)
    }
    if (unloading && boxes > 0) {
      const p = place(0, 1.067 + 0.74 * (clamp(progress * 5) - clamp((progress - 0.76) * 4.16) * 2.49), -3.62)
      draw('lift', () => new Kit().b(steel, 0, 0, 0, 2.245, 0.139, 1.072).done(), p, rot)
      for (let i of [-1, 1]) {
        const a = place(i * 0.96, 0.74, -3.02),
          b = V(i * 0.96, 0, 0.32)
            .applyQuaternion(rot)
            .add(p)
        cable(a, b)
      }
    }
  }
  function vehiclePose(u, sim, dt, visible) {
    const wreck = !!(u.wreck || (u.role === 'hq' && u.hp <= 0)),
      truck = u.role === 'supply',
      heavyUnit = u.role === 'apc' && u.variant === 'tank'
    const s = u.side,
      t = sim.t,
      yaw = u.yaw || 0,
      blend = 1 - Math.exp(-Math.max(0, dt) * 15)
    let a = anim.get(u.id)
    if (!a || t < a.stamp || t - a.stamp > 1 || Math.hypot(u.x - a.x, u.z - a.z) > 5) {
      a = { x: u.x, z: u.z, yaw, hull: yaw, travel: 0, walk: 0 }
      anim.set(u.id, a)
    }
    a.stamp = t
    const dx = (u.x - a.x) * blend,
      dz = (u.z - a.z) * blend
    a.x += dx
    a.z += dz
    a.yaw += Math.atan2(sin(yaw - a.yaw), cos(yaw - a.yaw)) * blend
    const travel = Math.hypot(dx, dz)
    a.walk = mix(a.walk, u.moving && travel > 0.00015 ? 1 : 0, blend * 0.75)
    const root = V(a.x, 0, a.z)
    a.travel += travel
    let facing = a.hull
    if (!wreck && (u.moving || u.towedBy != null) && travel > 0.001) facing = Math.atan2(dx, dz)
    a.hull += Math.atan2(sin(facing - a.hull), cos(facing - a.hull)) * blend * 0.506
    const rot = Q(
      wreck ? 0.054 : a.walk * 0.014 * cos(t * 6),
      a.hull,
      wreck ? -0.104 : u.disabled ? 0.053 : 0,
    )
    draw(
      'vehicle' + u.role + (heavyUnit ? 'Tank' : '') + s + wreck,
      () => heavyUnit ? heavyHull(s, wreck) : truck ? supplyTruck(s, wreck) : vehicle(s, u.role, wreck),
      root,
      rot,
      ONE,
      16,
    )
    shadow(root, Q(0, a.hull), 1.993, 3.933)
    for (const j of [-1, 1]) {
      if (heavyUnit) {
        draw('trackTank' + wreck, () => heavyTrack(wreck), V(j*1.47,0,0).applyQuaternion(rot).add(root), rot, ONE, 32)
      }
      const axles = heavyUnit ? [-1.92,-.96,0,.96,1.92] : truck ? [-2.167, -0.911, 2.12] : [-2.054, -0.688, 0.678, 2.044]
      for (let k = 0; k < axles.length; k++) {
        if (wreck && j === 1 && k === 1) continue
        const offset = V(j * (heavyUnit ? 1.71 : truck ? 1.11 : 1.194), 0.504, axles[k])
          .applyQuaternion(rot)
          .add(root)
        const spin = rot.clone().multiply(Q(a.travel / 0.497, 0, wreck ? 0.086 * cos(13 * k) : 0))
        draw('wheel' + (heavyUnit ? 'Tank' : '') + s + wreck, () => wheel(s, wreck), offset, spin, heavyUnit ? V(.53,.68,.68) : ONE)
      }
    }
    if (u.role === 'hq' && !wreck) {
      const id = u.action?.id,
        stage = clamp(u.action?.progress || 0)
      const rise =
        id === 'setup' ? stage : id === 'relocate' ? 1 - stage : u.deployed === false || u.moving ? 0 : 1
      const place = (x, y, z) => V(x, y, z).applyQuaternion(rot).add(root)
      draw('commandMast', () => accessory('mast'), place(0, 3.15, -1.81), rot, V(1, 0.16 + 0.84 * rise, 1), 8)
      const drape = id === 'camo' ? stage : u.camouflaged ? 1 : 0
      if (drape > 0 && rise > 0.66)
        draw(
          'net',
          () => accessory('net'),
          place(0, 0, 0),
          rot,
          V(0.32 + drape * 0.68, 1, 0.27 + drape * 0.73),
          8,
        )
    }
    if (truck && !wreck) loads(u, root, rot, visible)
    if (u.role === 'apc') {
      const base = V(0, 0, 0.112).applyQuaternion(rot).add(root)
      draw(
        'turret' + (heavyUnit ? 'Tank' : '') + s + wreck,
        () => heavyUnit ? heavyTurret(s, wreck) : turret(s, wreck),
        base,
        rot.clone().multiply(Q(wreck ? 0.091 : 0, a.yaw - a.hull, wreck ? 0.167 : 0)),
        ONE,
        16,
      )
    }
    if (u.towId != null && visible.has(u.towId)) {
      const target = sim.units.find((v) => v.id === u.towId)
      if (target)
        for (let j of [-1, 1]) {
          const p = V(0.543 * j, 0.901, -2.826)
            .applyQuaternion(rot)
            .add(root)
          const q = V(0.691 * j, 0.931, 0).add(V(target.x, 0, target.z))
          cable(p, q)
        }
    }
  }
  // Cull the whole batch including shadows, casualties, linked equipment
  // and cable endpoints. Hidden poses are discarded to avoid interpolating
  // from old intelligence when a contact appears again.
  const parcels = new Map()
  function sync(sim, dt, visible = () => true, personVisible = () => true) {
    const t = sim.t
    parcels.clear()
    for (const m of batches.values()) m.count = 0
    const present = new Set(), lifting = new Set()
    for (const u of sim.units) {
      if (visible(u)) present.add(u.id)
      else {
        anim.delete(u.id)
        squads.delete(u.id)
      }
    }
    // Only align actors that are already visible. Hidden units never move a
    // rendered squad's formation, even if their attack has already started.
    const opponents = new Map()
    for (const u of sim.units) {
      const strike = u.action?.id === 'melee' ? u.action : u.lastAction
      if (strike?.id !== 'melee' || !present.has(u.id) || !present.has(strike.targetId) || !u.n) continue
      if (strike !== u.action && (strike.outcome !== 'done' || t - strike.ended > 0.51)) continue
      const target = sim.units[strike.targetId - 1]
      if (!target?.n || target.side === u.side || Math.hypot(u.x - target.x, u.z - target.z) > 2.35) continue
      opponents.set(u.id, target)
      if (!opponents.has(target.id)) opponents.set(target.id, u)
    }
    // Capture the lost member's last pose before the squad is resized.
    for (const c of sim.casualties) {
      if (c.at == null || c.evacuated || c.carrierId != null || !visible(c)) {
        falls.delete(c.id)
        continue
      }
      if (t - c.at >= 0.95 || falls.has(c.id)) continue
      const u = sim.units[c.source - 1]
      const actors = squads.get(c.source)
      const a = c.memberId != null ? actors?.byId?.get(c.memberId) : actors?.members[u?.n]
      if (a && Math.hypot(c.x - a.x, c.z - a.z) < 2.8) {
        falls.set(c.id, { x: a.x, z: a.z, yaw: a.yaw + PI, low: a.stance, prone: a.prone, side: a.soreSide })
      }
    }
    for (const u of sim.units) {
      if (!present.has(u.id)) continue
      if (['apc', 'tow', 'hq', 'supply'].includes(u.role)) {
        vehiclePose(u, sim, dt, present)
        continue
      }
      if (!u.n) continue
      const rescue = u.service?.kind === 'wound' && !u.carry &&
        (u.job === 'rope' || (u.job === 'load' && u.service.mode === 'stretcher' && u.n >= 2))
      const patient = rescue && sim.casualties.find(c => c.id === u.assistId &&
        c.side === u.side && !c.dead && !c.evacuated && c.carrierId == null && visible(c))
      const loading = u.job === 'load' && patient
      const members = poseSquad(squads, sim, u, dt, opponents.get(u.id), loading, visible)
      // Do not draw a cable to an unseen casualty or infer a second
      // bearer's position from a stretcher spanning the fog boundary.
      const shown = (a) => a && (!u.side || a.memberId == null || personVisible(u, a))
      const both = (u.carry === 'stretcher' || loading) && shown(members[0]) && shown(members[1])
      const raise = both && loading && u.work >= 0.48
      if (raise) lifting.add(patient.id)
      const line = patient && u.job === 'rope' && u.service.line?.id === patient.id ? u.service.line : null
      for (let i = 0; i < members.length; i++) {
        const a = members[i]
        // A seen team centre does not reveal its second file behind a wall.
        // Don't blend from a hidden pose when that individual reappears.
        if (!shown(a)) {
          squads.get(u.id).byId.delete(a.memberId)
          continue
        }
        figure(u.side, u.role, V(a.x, 0, a.z), a.yaw, {
          time: a.clock,
          id: u.id,
          partner: i === 0 ? (u.handoff?.targetId ?? u.receiving) : null,
          kit: u.kit,
          // Enemy kit silhouettes are public, exact remaining stock is not.
          plate: u.side ? true : (a.plate ?? u.plates > i),
          bricks: Math.ceil(((u.side ? 2 : Math.ceil((u.spareAmmo || 0) / 2)) - i) / u.n),
          corp: u.corps,
          trade: u.trade,
          step: a.phase,
          walk: a.walk,
          low: a.stance,
          prone: a.prone,
          shoot: a.shoot,
          job: a.job || (a.carry === 'stretcher' && !both),
          carry: a.litter ? ((raise || (both && a.carry)) ? 'stretcher' : null) : a.carry,
          line: i === 0 ? line : null,
          lineWork: i === 0 && u.job === 'rope',
          lead: i === 0,
          extra: i === 0 && u.cargo > 0,
          motion: a,
          indirect: t - (u.lastShot ?? -10) > 1,
          heavyShot:
            u.role === 'at' &&
            ['apc', 'tow', 'supply'].includes(sim.units[(u.lastShotTarget ?? u.targetId) - 1]?.role),
        })
      }
    }
    for (let c of sim.casualties) {
      if (c.evacuated || c.carrierId != null || lifting.has(c.id) || !visible(c)) continue
      const f = falls.get(c.id)
      const r = f ? clamp((t - c.at) / 0.95) : 1
      const k = r * r * (3 - 2 * r)
      const fall = f ? mix(f.prone, 1, clamp(k * 1.35)) : 1
      const phase = typeof c.id === 'number' ? c.id * 3.533 : 1.31 * c.x
      let yaw = phase
      const pos = V(c.x, 0.181, c.z)
      if (f) {
        // Retain the original orientation when the fall finishes. A
        // wounded person cannot spin about the hips on hitting the ground.
        yaw = f.yaw + k * (0.23 * f.side + 0.17 * sin(phase))
        pos.x = mix(f.x, c.x, k)
        pos.z = mix(f.z, c.z, k)
        pos.y = mix(0.85 - 0.33 * f.low, 0.181, fall)
      }
      if (k > 0.65) draw('stain', () => accessory('stain'), V(c.x, 0, c.z), Q(0, yaw))
      figure(c.side, 'patient', pos, yaw, {
        time: t,
        step: 0,
        walk: 0,
        low: 0,
        prone: 0,
        patient: 'floor',
        phase,
        stable: !!(c.stable || c.compress),
        roll: f && f.side * (0.22 + 0.093 * sin(phase)),
        fall,
        dead: c.dead,
      })
    }
    for (const { partner, p, progress, sharing, facing } of parcels.values()) {
      if (!sharing || progress < 0.08) continue
      const receiver = parcels.get(partner)
      const f = clamp((progress - 0.55) / 0.21)
      if (receiver) {
        p.lerp(receiver.p, f)
        p.y += 0.22 * sin(PI * f)
      } else if (f > 0) continue
      draw('brick', () => accessory('brick'), p, facing)
    }
    for (let m of batches.values()) {
      m.visible = m.count > 0
      if (m.visible) {
        m.instanceMatrix.clearUpdateRanges()
        m.instanceMatrix.addUpdateRange(0, m.count * 16)
        m.instanceMatrix.needsUpdate = true
      }
    }
  }
  function dispose() {
    group.removeFromParent()
    for (let m of batches.values()) {
      m.geometry.dispose()
      m.dispose()
    }
    mat.dispose()
    texture.dispose()
    shadowMat.dispose()
    ao.dispose()
    batches.clear()
    reset()
  }
  function reset() {
    anim.clear()
    squads.clear()
    falls.clear()
  }
  return { sync, dispose, reset }
}
