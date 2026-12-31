import { trackBed, wagon } from './yard.js'
import * as T from 'three'
import { pitFloor, quarryFeature, rim } from './quarryArt.js'
import { industrial, apron, structure, wharf, buildChannel, apronGeometry } from './harbor.js'
const extent = 318
const { sin, cos, atan2, PI, hypot, floor, abs, min, max, sqrt } = Math,
  tau = PI * 2
function stream(seed) {
  return (low = 0, high = 1) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return low + ((high - low) * seed) / 4294967296
  }
}
function surface(w, h = w) {
  const cn = document.createElement('canvas')
  cn.width = w
  cn.height = h
  return cn.getContext('2d', { willReadFrequently: true })
}
function tex(ctx, repeat = true) {
  const t = new T.CanvasTexture(ctx.canvas)
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 4
  return t
}
// A periodic octave field. The low-frequency layers give the surface large, irregular patches,
// the high-frequency layers keep individual pebbles and mortar visible at close camera ranges.
function octave(ctx, amps, start = 4, edge = false) {
  const { width: w, height: h } = ctx.canvas,
    p = ctx.getImageData(0, 0, w, h),
    v = p.data,
    R = stream(43)
  let t = new Float32Array(w * h)
  for (let amp of amps) {
    let k = start,
      noise = new Float32Array(k * k)
    for (let i = 0; i < k * k; i++) noise[i] = R(-amp, amp)
    const scale = k / w
    for (let y = 0; y < h; y++) {
      let yf = y * scale,
        yn = floor(yf),
        a = yn * k,
        b = ((yn + 1) % k) * k,
        f = yf - yn
      for (let x = 0; x < w; x++) {
        let xf = x * scale,
          l = floor(xf),
          r = (l + 1) % k,
          u = xf - l
        t[x + y * w] +=
          (noise[a + l] * (1 - u) + noise[a + r] * u) * (1 - f) +
          (noise[b + l] * (1 - u) + noise[b + r] * u) * f
      }
    }
    start *= 2
  }
  for (let i = 0; i < t.length; i++) {
    let f = 1 + (t[i] + R(-12, 12)) * 0.008
    v[4 * i] *= f
    v[4 * i + 1] *= f
    v[4 * i + 2] *= f
    if (edge !== false) {
      const m = min(1, min(i % w, w - 1 - (i % w), floor(i / w), h - 1 - floor(i / w)) / (w * 0.113))
      const wet = 1 - 0.065 * edge
      v[4 * i] = v[4 * i] * m * wet + 59 * (1 - m)
      v[4 * i + 1] = v[4 * i + 1] * m * (wet + 0.015) + 66 * (1 - m)
      v[4 * i + 2] = v[4 * i + 2] * m * (wet + 0.04) + 61 * (1 - m)
    }
  }
  ctx.putImageData(p, 0, 0)
}
function paintMap(map, low) {
  const N = low ? 1792 : 3072,
    S = N / extent,
    R = stream(153 + map.stage),
    c = surface(N)
  c.translate(N / 2, N / 2)
  c.scale(S, S)
  const rect = (x, z, w, d, col) => {
    c.fillStyle = col
    c.fillRect(x - w * 0.5, z - d * 0.5, w, d)
  }
  const line = (x, z, X, Z, w, col) => {
    c.beginPath()
    c.moveTo(x, z)
    c.lineTo(X, Z)
    c.lineWidth = w
    c.strokeStyle = col
    c.stroke()
  }
  const stain = (x, z, w, d, col, rot = 0) => {
    c.save()
    c.translate(x, z)
    c.rotate(rot)
    c.scale(w, d)
    const g = c.createRadialGradient(0, 0, 0.1, 0, 0, 1)
    g.addColorStop(0, col)
    g.addColorStop(1, col.slice(0, 7) + '00')
    c.fillStyle = g
    c.fillRect(-1, -1, 2, 2)
    c.restore()
  }
  const patch = (x, z, w, d, col) => {
    c.beginPath()
    for (let i = 0; i < 22; i++) {
      let a = (i * tau) / 22,
        t = R(0.65, 1.28)
      c.lineTo(x + w * t * cos(a), z + d * t * sin(a))
    }
    c.closePath()
    c.fillStyle = col
    c.fill()
  }
  const pit = map.theater === 'quarry'
  if (pit) pitFloor({ c, rect, line, patch, stain }, map, R)
  else {
    rect(0, 0, extent, extent, '#807a59')
    for (let i = 0; i < 3200; i++)
      stain(
        R(-159, 159),
        R(-159, 159),
        R(1, 13),
        R(1, 7),
        ['#394941b0', '#8e754db0', '#958866cf', '#3e4c3bcc', '#b19d7bae'][i % 5],
        R(0, 3),
      )
    for (let s of [-1, 1]) {
      for (let [x, z, w, d, rot] of [
        [s * 43, 14, 25, 13, -0.04],
        [s * 37, -17, 16, 10, 0.1],
        [s * 52, 39, 42, 12, -0.05],
        [s * 32, -50, 58, 17, 0.02],
        [s * 39, 59, 60, 23, 0.14],
        [s * 14, -25, 12, 15, 0.05],
        [s * 72, -6, 16, 41, 0.04],
      ]) {
        c.save()
        c.translate(x, z)
        c.rotate(rot)
        rect(0, 0, w, d, '#93805d77')
        for (let i = -d * 0.5; i < d * 0.5; i += 0.42) {
          line(-w * 0.5 + R(-0.5, 0.5), i, w * 0.5 + R(-0.5, 0.5), i, 0.19, '#3c312875')
          line(-w * 0.5 + R(-0.5, 0.5), i + 0.14, w * 0.5 + R(-0.5, 0.5), i + 0.14, 0.115, '#cdc08f77')
        }
        c.restore()
      }
    }
  }
  const river = map.theater === 'river'
  if (river) apron({ rect, line, patch, stain }, R)
  for (const o of map.mud) stain(o.x, o.z, o.w * 0.65, o.d * 0.65, '#5d5042d8')
  for (const o of map.obstacles) {
    if (o.kind === 'house') {
      rect(o.x, o.z, o.w + 3.2, o.d + 3, '#998a6e8a')
      for (let i = 0; i < 50; i++)
        patch(o.x + R(-0.64, 0.64) * o.w, o.z + R(-0.65, 0.65) * o.d, R(0.1, 1.5), R(0.1, 0.7), '#534c413a')
    }
  }
  // Broken tarmac over rolled stone, irregular verge and storm gutters.
  if (!pit)
    for (const road of [...map.roads].sort((a, b) => (a.d > a.w ? -1 : 1) - (b.d > b.w ? -1 : 1))) {
      let a = road.d > road.w
      c.save()
      c.translate(road.x, road.z)
      if (a) c.rotate(PI * 0.5)
      const len = Math.max(road.d, road.w)
      c.beginPath()
      c.rect(-len / 2, -10, len, 20)
      c.clip()
      const r = min(road.w, road.d) / 2
      rect(0, 0, extent, 2 * r + 1.5, '#96836f')
      for (let j = 0; j < 650; j++)
        patch(R(-159, 159), (r + 0.7) * ((j % 2) * 2 - 1), R(0.1, 1.2), R(0.12, 0.8), '#93836dc4')
      rect(0, 0, extent, r * 2, '#5c605b')
      for (let side of [-1, 1]) {
        line(-159, side * (r - 0.08), 159, side * (r - 0.08), 0.16, '#323836b8')
        if (!a) line(-159, side * (r - 0.38), 159, side * (r - 0.38), 0.105, '#ceceaf9a')
        for (let j = 0; j < 380; j++) patch(R(-159, 159), side * r, R(0.2, 1.5), R(0.1, 0.57), '#8c7d6aab')
      }
      if (!a) for (let i = -145; i < 145; i += 5) if (abs(i) > 3) rect(i, 0, 2.5, 0.13, '#e7d9aeaa')
      for (let j = 0; j < 1000; j++) {
        const x = R(-159, 159),
          z = R(-r, r)
        if (j % 3 === 0) rect(x, z, R(0.1, 3.1), R(0.2, 1), '#43484860')
        else patch(x, z, R(0.12, 2), R(0.07, 0.65), j % 2 ? '#75837739' : '#4645445e')
      }
      for (let j = 0; j < 150; j++) {
        let x = R(-132, 132),
          z = R(-r, r),
          dx = R(-0.34, 0.34),
          dy = R(-0.22, 0.22)
        for (let l = 0; l < 8; l++) {
          let X = x + dx + R(-0.21, 0.21),
            Z = z + dy + R(-0.16, 0.16)
          line(x, z, X, Z, 0.055, '#282825a0')
          x = X
          z = Z
        }
      }
      c.restore()
    }
  if (map.rails) trackBed(map, rect, line, R)
  function tracks(x, z, X, Z, broad) {
    let dx = X - x,
      dz = Z - z,
      d = hypot(dx, dz)
    c.save()
    c.translate(x, z)
    c.rotate(atan2(dz, dx))
    rect(0.5 * d, 0, d, 3.2, broad ? '#9886724a' : '#352e2b10')
    for (const side of [-1, 1]) {
      const q = 1.02 * side
      rect(0.5 * d, q, d, broad ? 0.57 : 0.31, broad ? '#39332769' : '#2a27244f')
      for (let k = 0; k < d; k += 0.265)
        line(k, q - 0.19, k + 0.1, q + 0.19, R(0.05, 0.18), k % 2 < 1 ? '#251e1d5c' : '#3b32265c')
      line(0, q - 0.29, d, q - 0.29, 0.085, '#c1b29666')
    }
    c.restore()
  }
  if (!pit)
    for (let s of [-1, 1]) {
      tracks(-86, 1.53 * s, 86, 1.83 * s, false)
      if (river) {
        for (let z of [-27, 27]) {
          tracks(-95, z + 1.54 * s, 95, z + 1.8 * s, false)
          tracks(s * 43, z, s * 32, z * 0.76, true)
          tracks(s * 61, z, s * 42, z * 0.58, true)
        }
        tracks(42 * s, -91, 42 * s, 91, false)
        tracks(37 * s, 1.9, 12 * s, 7.1, true)
        continue
      }
      tracks(0.45 * s, -83, 0.25 * s, 86, false)
      tracks(37 * s, -0.8, 23 * s, -18, true)
      tracks(23 * s, -18, 5 * s, -25, true)
      tracks(52 * s, 22, 29 * s, 15, true)
      tracks(29 * s, 15, 15 * s, -1, true)
      tracks(62 * s, -10, 17 * s, 0.5, true)
      tracks(31 * s, 23, 13 * s, 26, true)
      tracks(13 * s, 26, 0, 19, true)
      tracks(41 * s, -1.9, 42 * s, 20, true)
    }
  for (let i = 0; i < 2200; i++)
    stain(R(-131, 131), R(-88, 88), R(0.25, 2), R(0.24, 0.81), i % 2 ? '#4a493b73' : '#89775666', R(0, 3))
  for (let i = 0; i < 32000; i++) {
    let x = R(-132, 132),
      z = R(-88, 88),
      s = R(0.05, 0.28)
    rect(x, z, s, 0.65 * s, i % 2 ? '#c1a48470' : '#41362c81')
  }
  for (let { x, z, w, d } of map.trenches) {
    rect(x, z, w + 1, d + 1, '#655643')
    for (let i = 0; i < 120; i++)
      patch(
        x + R(-0.54, 0.54) * w,
        z + R(-0.54, 0.54) * d,
        R(0.35, 0.8),
        R(0.15, 0.91),
        i % 2 ? '#42382aae' : '#99856bc1',
      )
    rect(x, z, w - 0.65, d - 0.65, '#2c2a22')
    rect(x, z, w - 1.2, d - 1.1, '#483c2e')
  }
  for (let { x, z, r } of map.craters) {
    stain(x, z, r * 2.1, r * 1.9, '#171918dd')
    for (let j = 0; j < 70; j++) {
      let a = R(0, tau),
        rr = r * R(0.4, 1.85)
      line(x, z, x + cos(a) * rr, z + sin(a) * rr, R(0.035, 0.25), '#16191689')
    }
    patch(x, z, r * 1.04, r, '#5c5343')
    patch(x, z, r * 0.8, r * 0.77, '#332e28')
    stain(x + 0.23, z + 0.17, r * 0.73, r * 0.75, '#0c1313df')
  }
  return {
    c,
    stain,
    patch,
    rect,
    line,
    finish: () => {
      // Churned dark topsoil left by traffic and recent rain.
      for (let i = 0; i < 30 + map.stage * 24; i++) {
        let x = R(-60, 60),
          z = (i % 2 ? 1 : -1) * R(2.2, 8),
          w = R(0.45, 2.4),
          d = R(0.27, 0.85)
        stain(x, z, w * 2, d * 2, '#302e29da')
        for (let j = 0; j < 7; j++)
          patch(x + R(-0.36, 0.36) * w, z + R(-0.27, 0.27) * d, w * 0.56, d * 0.58, '#35342ade')
        patch(x, z, w * 0.77, d * 0.83, '#60706bd1')
        for (let k = 0; k < 12; k++) {
          let X = x + R(-0.45, 0.3) * w,
            Z = z + R(-0.56, 0.56) * d
          line(X, Z, X + R(0.09, 0.29), Z, 0.072, '#adc5ca6d')
        }
      }
      octave(c, low ? [8, 11, 13, 10, 11, 15, 17] : [8, 11, 13, 10, 11, 15, 13, 18], 8, map.stage)
      return tex(c, false)
    },
  }
}
const colCache = new Map()
function tone(hex, v = 1) {
  if (!colCache.has(hex)) colCache.set(hex, new T.Color(hex))
  let c = colCache.get(hex)
  return [c.r * v, c.g * v, c.b * v]
}
function light(c, k = 1) {
  return typeof c === 'number' ? tone(c, k) : [c[0] * k, c[1] * k, c[2] * k]
}
function mix(a, b, k) {
  return a.map((v, i) => v + k * (b[i] - v))
}
class Batch {
  constructor() {
    this.p = []
    this.c = []
    this.uv = []
    this.i = []
  }
  face(a, b, c, d, col, scale = 1) {
    let j = this.p.length / 3
    let u = scale ? hypot(...a.map((e, k) => e - b[k])) / scale : 1
    let v = scale ? hypot(...a.map((e, k) => e - d[k])) / scale : 1
    this.p.push(...a, ...b, ...c, ...d)
    this.uv.push(0, 0, u, 0, u, v, 0, v)
    this.i.push(j, j + 1, j + 2, j, j + 2, j + 3)
    const rgb = light(col)
    this.c.push(...rgb, ...rgb, ...rgb, ...rgb)
  }
  box(x, y, z, w, h, d, col, a = 0) {
    let cs = cos(a),
      ss = sin(a)
    let pt = (i, k, t) => [
      x + 0.5 * (i * w * cs - k * d * ss),
      y + t * h,
      z + 0.5 * (i * w * ss + k * d * cs),
    ]
    let b = [pt(-1, -1, 0), pt(1, -1, 0), pt(1, 1, 0), pt(-1, 1, 0)]
    let t = [pt(-1, -1, 1), pt(1, -1, 1), pt(1, 1, 1), pt(-1, 1, 1)]
    for (let i = 0; i < 4; i++) {
      let j = (i + 1) % 4
      this.face(b[j], b[i], t[i], t[j], light(col, i % 2 ? 0.91 : 1))
    }
    this.face(t[3], t[2], t[1], t[0], light(col, 1.08))
  }
  rod(p, q, r, col, rs = r, n = 4) {
    const axis = new T.Vector3(...q).sub(new T.Vector3(...p)).normalize()
    const u = new T.Vector3(abs(axis.y) > 0.99 ? 1 : 0, abs(axis.y) > 0.99 ? 0 : 1, 0).cross(axis).normalize()
    const v = new T.Vector3().crossVectors(axis, u),
      unit = (i) =>
        u
          .clone()
          .multiplyScalar(cos((tau * i) / n))
          .addScaledVector(v, sin((tau * i) / n))
    let k = unit(0)
    for (let i = 0; i < n; i++) {
      const j = unit(i + 1)
      const pt = (source, dir, radius) => source.map((t, i) => t + dir.getComponent(i) * radius)
      this.face(pt(p, k, r), pt(p, j, r), pt(q, j, rs), pt(q, k, rs), col)
      k = j
    }
  }
  create(root, mat, cast = false, receive = true) {
    const geom = new T.BufferGeometry()
    geom.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
    geom.setAttribute('color', new T.Float32BufferAttribute(this.c, 3))
    geom.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    geom.setIndex(this.i)
    geom.computeVertexNormals()
    geom.computeBoundingSphere()
    const mesh = new T.Mesh(geom, mat)
    mesh.castShadow = cast
    mesh.receiveShadow = receive
    root.add(mesh)
    return mesh
  }
}
function granular() {
  const c = surface(128)
  c.fillStyle = '#e4e4e4'
  c.fillRect(0, 0, 128, 128)
  octave(c, [12, 14, 8, 17, 16, 22], 2)
  return tex(c)
}
function leafTexture() {
  const c = surface(256),
    R = stream(331)
  function branch(x, y, a, len, depth) {
    const X = x + len * cos(a),
      Y = y + len * sin(a)
    if (depth >= 1) {
      c.strokeStyle = '#797264'
      c.lineWidth = depth * 0.9
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(X, Y)
      c.stroke()
    }
    if (depth > 0) {
      for (let i = -1; i <= 1; i++) branch(X, Y, a + 0.54 * i + R(-0.3, 0.3), len * R(0.44, 0.89), depth - 1)
    } else {
      for (let j = 0; j < 6; j++) {
        let size = R(3.3, 8.9)
        c.fillStyle = ['#c8c9b8', '#dedad2', '#fffdf2', '#b1b7a8', '#eee9e1'][floor(R(0, 5))]
        c.save()
        c.translate(X + R(-19, 19), Y + R(-16, 16))
        c.rotate(R(0, tau))
        c.beginPath()
        c.moveTo(0, -size)
        c.lineTo(size * 0.47, 0)
        c.lineTo(0, size)
        c.lineTo(-size * 0.4, 0)
        c.fill()
        c.restore()
      }
    }
  }
  for (let i = -1; i <= 1; i++) branch(128, 256, -1.57 + i * 0.42, 63, 4)
  return tex(c, false)
}
function farmhouse(g, o, R, low) {
  const { x, z, w, d, h, style } = o,
    ruin = style === 2,
    store = style === 1
  const plaster = store ? 0xb3a992 : ruin ? 0x846958 : 0xb5ad97,
    brick = 0x975e43,
    wood = 0x624837,
    dark = 0x342e27
  g.box(x, 0.015, z, w, 0.29, d, 0x7c7970)
  g.box(x, 0.25, z, w - 0.5, 0.08, d - 0.5, dark)
  // Fitted brick piers, charred lintels, window reveals and fragments of render.
  for (let a = 0; a < 4; a++) {
    const ns = a % 2 === 0,
      sign = a >= 2 ? 1 : -1,
      L = ns ? w : d,
      D = ns ? d : w
    const box = (u, y, v, W, H, F, t) =>
      g.box(
        x + (ns ? u : sign * (D / 2 + v)),
        y,
        z + (ns ? sign * (D / 2 + v) : u),
        ns ? W : F,
        H,
        ns ? F : W,
        t,
      )
    let n = floor(L / (store ? 2.9 : 2)),
      step = L / n
    for (let j = 0; j < n; j++) {
      let mid = step * (j + 0.5) - L / 2,
        door = (j === 1 || (store && j === 2)) && a === 2
      let top = ruin ? R(0.6, h) : R() < 0.19 ? h * R(0.58, 0.93) : h
      let hole = door ? (store ? step - 1 : 1.22) : step * 0.48,
        base = door ? 0.32 : store ? 1.85 : 1.15,
        head = store ? 3.32 : 2.46
      let parts = [
        [-1, 0, top, 0],
        [1, 0, top, 0],
        [0, 0, min(top, base), 1],
        [0, head, top, 1],
      ]
      for (let [side, y, H, central] of parts) {
        if (H <= y + 0.015) continue
        let W = central ? hole : (step - hole) * 0.5,
          u = mid + side * (step + hole) * 0.25
        let bare = ruin || R() < 0.23
        box(u, y, -0.125, W, H - y, 0.25, bare ? 0x654432 : light(plaster, R(0.72, 1.03)))
        if (bare && !low) {
          for (let k = 0; k < floor((H - y) / 0.21); k++) {
            let bw = W / (W > 0.9 ? 3 : 2)
            for (let l = 0; l < floor(W / bw); l++)
              if (H - y - k * 0.21 > 0.51 || R() > 0.2) {
                const lft = u - W * 0.5 + l * bw,
                  rgt = lft + bw * 0.96,
                  bt = y + k * 0.21
                const pt = (i, Y) => [
                  x + (ns ? i : sign * (D / 2 + 0.027)),
                  Y,
                  z + (ns ? sign * (D / 2 + 0.027) : i),
                ]
                g.face(
                  pt(lft, bt),
                  pt(rgt, bt),
                  pt(rgt, bt + 0.185),
                  pt(lft, bt + 0.185),
                  light(brick, R(0.52, 1.2)),
                )
              }
          }
        } else if (!low) {
          for (let k = 0; k < 3; k++) {
            let ht = R(0.06, 0.38) * (H - y)
            box(
              u + R(-0.4, 0.4) * W,
              H - ht,
              0.003,
              R(0.04, 0.15) * W,
              ht,
              0.009,
              light(plaster, R(0.39, 0.76)),
            )
          }
        }
      }
      if (!door && top > head) {
        box(mid, base - 0.09, 0, hole + 0.17, 0.13, 0.38, 0xa8a290)
        for (let i of [-1, 0, 1]) box(mid + hole * 0.46 * i, base, -0.08, 0.058, head - base, 0.081, wood)
        box(mid, base + (head - base) * 0.66, -0.08, hole, 0.058, 0.09, wood)
        if (R() < 0.55) box(mid, base, -0.23, hole, head - base, 0.03, 0x29383b)
        if (R() < 0.27)
          for (let i = 0; i < 2; i++)
            box(mid, base + 0.16 + i * 0.27, 0.04, hole + 0.2, 0.18, 0.055, 0x655343)
      } else if (door && store && top > head) {
        for (let k = 0; k < 12; k++)
          box(mid, 0.3 + k * 0.25, -0.05, hole, 0.236, 0.077, k % 3 === 0 ? 0x5b6968 : 0x5c6361)
      }
      if (top < h - 0.2)
        for (let k = 0; k < 5; k++)
          box(mid + R(-0.48, 0.48) * step, top - 0.02, -0.03, R(0.13, 0.36), R(0.06, 0.37), 0.26, brick)
    }
    box(0, 0.055, -0.035, L + 0.12, 0.22, 0.37, 0x635e54)
    if (!ruin) box(0, h - 0.15, -0.035, L + 0.15, 0.16, 0.32, dark)
  }
  let rise = store ? 1.42 : 1.98,
    roof = store ? 0x6b7575 : 0x705749
  for (let side of [-1, 1]) {
    const point = (u, v, y = 0) => [x + u, h + rise * (1 - v) + y, z + side * (d * 0.5 + 0.39) * v]
    let n = Math.ceil(w / 0.85),
      pitch = (w + 0.67) / n
    for (let j = 0; j < n; j++) {
      let t = -0.5 * (w + 0.67) + j * pitch
      if (ruin && R() < 0.73) continue
      g.rod(point(t, 0.01, -0.1), point(t, 1, -0.1), 0.103, dark)
      if (ruin || R() < 0.24) continue
      let end = R() < 0.12 ? R(0.35, 0.9) : 1,
        start = R() < 0.13 ? 0.4 : 0
      let shade = light(R() < 0.13 ? 0x8d573e : roof, R(0.74, 1.09))
      g.face(point(t, start), point(t + pitch, start), point(t + pitch, end), point(t, end), shade)
      if (!low)
        for (let i = 0; i < 5; i++) {
          const u = t + (pitch * i) / 5
          g.face(
            point(u, start, 0.014),
            point(u + 0.023, start, 0.014),
            point(u + 0.023, end, 0.014),
            point(u, end, 0.014),
            light(shade, 1.28),
          )
        }
      if (!store && !low)
        for (let i = start; i < end - 0.1; i += 0.105)
          g.face(
            point(t, i, 0.014),
            point(t + pitch, i, 0.014),
            point(t + pitch, i + 0.013, 0.014),
            point(t, i + 0.013, 0.014),
            light(shade, 0.42),
          )
    }
  }
  if (!ruin) {
    for (let s of [-1, 1]) {
      let X = x + s * (w * 0.5 - 0.15)
      g.face(
        [X, h, z - d / 2],
        [X, h, z + d / 2],
        [X, h + rise, z + 0.03],
        [X, h + rise, z - 0.03],
        light(plaster, 0.68),
      )
    }
    g.box(x, h + rise - 0.04, z, w + 0.85, 0.1, 0.22, 0x463629)
    g.box(x + 0.25 * w, h - 1, z + 0.73, 0.75, rise + 1.7, 0.68, 0x7b4736)
    g.box(x + 0.25 * w, h + rise + 0.67, z + 0.73, 0.87, 0.17, 0.82, 0x464235)
    g.box(x + 0.25 * w, h + rise + 0.84, z + 0.73, 0.56, 0.04, 0.46, 0x222421)
  }
  for (let i = 0; i < 18; i++) {
    let p = [x + R(-0.37, 0.37) * w, 0.32, z + R(-0.45, 0.45) * d]
    g.rod(p, [p[0] + R(-1, 1), R(0.33, 1.28), p[2] + R(-1.1, 1.1)], R(0.06, 0.16), wood)
  }
}
// Grain handling and freight landmarks share their exact footprints with the simulation.
function depot(g, o, low) {
  const { x, z, w, d } = o
  g.box(x, 0, z, w, 0.38, d, 0x777065)
  if (z < 0) {
    for (const s of [-1, 1]) {
      let X = x + 2.6 * s,
        H = s === 1 ? 6.8 : 5.7,
        Z = z - 0.56,
        r = 2.38
      g.rod([X, 0.31, Z], [X, H, Z], r, 0x9ba29b, r, low ? 8 : 16)
      g.rod([X, H, Z], [X, H + 1.33, Z], r + 0.09, 0x61696a, 0.09, low ? 8 : 16)
      for (let j = 1; j < H; j += low ? 1.78 : 0.88)
        g.rod([X, j, Z], [X, j + 0.087, Z], r + 0.055, 0x434943, r + 0.055, low ? 8 : 16)
      for (let k of [-1, 1]) g.box(X + k * 0.31, 0.4, Z + r, 0.06, H, 0.079, 0x463f34)
      if (!low) for (let j = 0.6; j < H; j += 0.3) g.box(X, j, Z + r, 0.69, 0.048, 0.073, 0x72503b)
    }
    g.box(x, 0.3, z + 2.8, 10.7, 2.45, 1.8, 0x9e8b70)
    g.box(x, 2.75, z + 2.8, 10.95, 0.235, 2, 0x65584b)
    g.box(x, 0.36, z + 3.74, 2.6, 2.1, 0.058, 0x373632)
    g.box(x, 2.78, z + 2.51, 0.76, 5.41, 0.81, 0x655e54)
    g.box(x, 8.2, z + 2.51, 1.21, 0.82, 1.23, 0x785542)
    g.box(x, 8.95, z + 2.51, 1.46, 0.12, 1.36, 0x454a4a)
    for (let s of [-1, 1])
      g.rod([x, 8.6, z + 2.51], [x + 2.6 * s, s === 1 ? 8.03 : 6.97, z - 0.56], 0.25, 0x706f66)
  } else {
    for (let row = -1; row <= 1; row++)
      for (let tier = 0; tier <= (row === 1 ? 1 : 0); tier++) {
        const y = 0.38 + 2.31 * tier,
          Z = z + row * 2.22,
          C = [0x835138, 0x505f57, 0x7c8779, 0x344f5b][row + 1 + tier]
        g.box(x, y, Z, w - 0.31, 2.25, 2.16, C)
        if (!low)
          for (let j = 0; j < 23; j++) {
            const X = x - 3.66 + j * 0.33
            g.box(X, y + 0.07, Z, 0.065, 2.2, 2.23, light(C, 1.28))
          }
        for (let side of [-1, 1]) {
          g.box(x, y + 0.04, Z + side * 1.08, w - 0.2, 0.115, 0.1, light(C, 0.68))
          g.box(x, y + 2.13, Z + side * 1.08, w - 0.2, 0.115, 0.1, light(C, 0.68))
          for (let k of [-1, 1])
            g.box(x + side * (w * 0.5 - 0.11), y + 0.06, Z + k * 0.57, 0.083, 2.12, 0.06, 0x99998b)
        }
        g.box(x - 2.45, y + 1.64, Z - 1.115, 1.37, 0.21, 0.062, 0xd1c7ae)
      }
  }
}
function cottageLOD(g, o, R) {
  const { x, z, w, d, h, style } = o
  const c = light(style === 1 ? 0x6c7575 : 0x744f3b, R(0.77, 1.23))
  const breach = R() < 0.58 ? floor(R(0, 7)) : -1,
    chimney = R() < 0.5 ? -0.23 : 0.27
  if (style === 2) {
    g.box(x, 0, z, w, 0.34, d, 0x39332c)
    for (const s of [-1, 1]) {
      g.box(x + s * (w * 0.5 - 0.17), 0.06, z, 0.34, h * (s === 1 ? 0.73 : 1), d, 0x885c48)
      g.box(x, 0.07, z + s * (d * 0.5 - 0.16), w, h * (s !== 1 ? 0.43 : 0.83), 0.3, 0x825642)
    }
    for (let i = 0; i < 11; i++) {
      const X = x + w * R(-0.34, 0.34),
        Z = z + d * R(-0.34, 0.34)
      g.box(
        X,
        0.31,
        Z,
        w * R(0.14, 0.39),
        R(0.17, 0.66),
        0.41,
        light(i % 2 ? 0x513a2f : 0x795d53, R(0.8, 1.39)),
        R(-PI, PI),
      )
    }
    for (let i of [-0.24, 0.12, 0.26])
      g.rod([x + w * i, 1.99, z - d * 0.43], [x + w * (i + 0.1), 0.39, z + d * 0.26], 0.098, 0x614839)
    return
  }
  g.box(x, 0, z, w, h, d, light(0x998e7d, R(0.82, 1.21)))
  g.box(x, 0.04, z, w + 0.081, 0.58, d + 0.081, 0x736a5f)
  g.box(x, h - 0.06, z, w + 0.51, 0.12, d + 0.51, 0x443a32)
  g.box(x, h + 1.75, z, w + 0.62, 0.12, 0.24, 0x3e3931)
  for (const s of [-1, 1]) {
    const X = x + s * w * 0.5
    g.face([X, h, z - d * 0.5], [X, h, z + d * 0.5], [X, h + 1.8, z + 0.02], [X, h + 1.8, z - 0.02], 0x988975)
    const a = z + s * (d * 0.5 + 0.26),
      n = 7
    for (let j = 0; j < n; j++) {
      if (j === breach && s === 1) continue
      let x1 = x + (w + 0.5) * (j / n - 0.5),
        x2 = x1 + (w + 0.5) / n
      g.face(
        [x1, h, a],
        [x2, h, a],
        [x2, h + 1.83, z],
        [x1, h + 1.83, z],
        light(c, j % 2 === 0 ? 1.12 : 0.91),
      )
    }
    for (const k of [-1, 1]) {
      g.box(x + k * w * 0.29, 1, z + s * (d * 0.5 + 0.025), 1.29, 1.38, 0.1, 0x2a3030)
      g.box(X, 1, z + k * d * 0.23, 0.12, 1.3, 1.3, 0x332a22)
      g.box(x + k * w * 0.29, 0.92, z + s * (d * 0.5 + 0.11), 1.41, 0.11, 0.24, 0x69574a)
      g.box(x + k * w * 0.29, 1, z + s * (d * 0.5 + 0.08), 0.071, 1.4, 0.043, 0x807a6b)
      g.box(X, 0.92, z + k * d * 0.23, 0.26, 0.12, 1.42, 0x6d5945)
    }
    g.box(x, 0.12, z + s * d * 0.5, style === 1 ? 3.2 : 1.2, 2.5, 0.13, 0x423f39)
  }
  g.box(x + w * chimney, h - 1, z, 0.83, 3.5, 0.72, 0x74402f)
  g.box(x + w * chimney, h + 2.51, z, 0.96, 0.18, 0.83, 0x332e29)
}
function fort(g, o, R, low) {
  if (o.kind === 'wagon') return wagon(g, o, low)
  if (quarryFeature(g, o, R, low)) return
  if (industrial(o)) return structure(g, o, R, low)
  if (o.kind === 'house' && o.x > 26 && o.x < 35) return depot(g, o, low)
  if (low) {
    if (o.kind === 'house') return cottageLOD(g, o, R)
    const c = o.kind === 'bags' ? 0x97855d : o.kind === 'crate' ? 0x685c41 : o.style ? 0x665548 : 0x958d80
    g.box(o.x, 0, o.z, o.w, o.h, o.d, c)
    g.box(o.x, o.h - 0.19, o.z, o.w + 0.045, 0.09, o.d + 0.045, light(c, 0.66))
    return
  }

  let { x, z, w, d, h, kind, style } = o
  if (kind === 'house') return farmhouse(g, o, R, low)
  const vert = d > w,
    L = max(d, w),
    D = min(d, w)
  const box = (u, y, v, W, H, F, t, a = 0) =>
    g.box(x + (vert ? v : u), y, z + (vert ? u : v), vert ? F : W, H, vert ? W : F, t, a)
  if (kind === 'wall') {
    let n = Math.round(L / 2)
    for (let j = 0; j < n; j++) {
      let u = L * ((j + 0.5) / n - 0.5),
        W = L / n
      if (style) {
        for (let k = 0; k < 10; k++)
          box(
            u + W * ((k + 0.5) / 10 - 0.5),
            0.055,
            0,
            W * 0.095,
            h * R(0.72, 1.05),
            0.065,
            light(0x796856, R(0.62, 1.23)),
            R(-0.08, 0.08),
          )
        for (let y of [0.22, h - 0.31]) box(u, y, 0.075, W, 0.095, 0.12, 0x453933)
      } else {
        box(u, 0.01, 0, W - 0.02, h, D, light(0xaca696, R(0.83, 1.07)))
        box(u, h, -0.01, W - 0.02, 0.077, D + 0.05, 0xa29c8c)
        for (let k = 0; k < 6; k++)
          box(
            u + R(-0.42, 0.42) * W,
            0,
            0,
            R(0.09, 0.27),
            R(0.13, h * 0.6),
            D + 0.015,
            light(0x716e65, R(0.77, 1.12)),
          )
      }
    }
    for (let j = 0; j <= n; j++)
      box(L * (j / n - 0.5), 0, 0, 0.19, h + 0.13, D + 0.1, style ? 0x665344 : 0x77756c)
  } else if (kind === 'bags') {
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 6; k++)
        box(
          ((k - 2.5 + (j % 2) * 0.35) * L) / 6,
          0.21 * j,
          0,
          L * 0.165,
          0.207,
          0.78,
          light(0x948964, R(0.73, 1.18)),
          R(-0.14, 0.14),
        )
  } else {
    for (let a of [-0.25, 0.25])
      for (let b of [-0.25, 0.25])
        for (let y of [0, 0.49]) {
          let u = L * a,
            v = D * b,
            t = light(R() > 0.5 ? 0x685842 : 0x626342, R(0.77, 1.2))
          box(u, y, v, L * 0.47, 0.48, D * 0.46, t)
          for (let i of [-1, 1]) {
            box(u + i * L * 0.155, y, v, 0.049, 0.495, D * 0.475, 0x383e33)
            box(u, y + 0.16 + i * 0.145, v, L * 0.5, 0.06, D * 0.48, light(t, 1.34))
          }
        }
  }
}
function landscaping(g, cards, map, paint, R, low) {
  const { stain, patch, line, rect } = paint
  function spray(x, y, z, w, h, a, color, sway = 0) {
    let X = (cos(a) * w) / 2,
      Z = (sin(a) * w) / 2,
      dx = -sin(a) * sway,
      dz = cos(a) * sway
    cards.face(
      [x - X, y, z - Z],
      [x + X, y, z + Z],
      [x + X + dx, y + h, z + Z + dz],
      [x - X + dx, y + h, z - Z + dz],
      color,
      0,
    )
  }
  const river = map.theater === 'river'
  const pit = map.theater === 'quarry'
  const onHaulRoad = (x, z) =>
    map.roads.some((o) => abs(x - o.x) < o.w * 0.5 + 0.34 && abs(z - o.z) < o.d * 0.5 + 0.34)
  function tree(x, z, h, dead = false, far = false) {
    if (map.obstacles.some((o) => o.h > 2 && abs(x - o.x) < o.w * 0.5 + 1 && abs(z - o.z) < o.d * 0.5 + 1))
      return
    const bark = R() < 0.25 ? 0x726959 : 0x453b33
    const trunk = [x + R(-0.48, 0.48), h * 0.69, z + R(-0.48, 0.48)]
    const color = [0x616644, 0x82804c, 0x977338, 0x8c5a2a, 0x6f773c, 0x666a40][floor(R(0, 6))]
    g.rod([x, 0, z], trunk, h * 0.026, bark, 0.055, 5)
    stain(x, z, 2, 1.8, '#282e1ecc')
    line(x, z, x + trunk[1] * 0.65, z + trunk[1] * 0.43, 0.19, '#121e20a6')
    const n = low ? (far ? 3 : 6) : far ? 5 : 10
    for (let i = 0; i < n; i++) {
      let k = R(0.29, 0.98),
        p = mix([x, 0, z], trunk, k),
        a = i * 2.397 + R(-0.5, 0.5),
        r = h * (0.31 - 0.19 * k) * R(0.71, 1.31)
      let q = [p[0] + cos(a) * r, p[1] + h * R(0.09, 0.27), p[2] + sin(a) * r]
      g.rod(p, q, h * 0.012, bark, 0.015, 3)
      const X = q[0] + 0.65 * q[1],
        Z = q[2] + 0.43 * q[1]
      line(p[0] + 0.65 * p[1], p[2] + 0.43 * p[1], X, Z, 0.075, '#20222780')
      if (!far && !low)
        for (let j of [-1, 1]) {
          let t = [q[0] + cos(a + j) * r * 0.35, q[1] + h * R(0.04, 0.2), q[2] + sin(a + j) * r * 0.35]
          g.rod(mix(p, q, 0.61), t, 0.033, bark, 0.005, 3)
        }
      if (dead) continue
      let size = h * R(0.24, 0.43)
      for (let j = 0; j < (low ? 2 : 3); j++)
        spray(
          q[0],
          q[1] - size * 0.28,
          q[2],
          size * 1.21,
          size * 0.96,
          a + 2.09 * j,
          light(color, R(0.7, 1.4)),
          size * 0.32,
        )
      stain(X, Z, size * 0.76, size * 0.66, '#1621246e')
      for (let j = 0; j < 9; j++)
        patch(X + R(-0.46, 0.46) * size, Z + R(-0.46, 0.46) * size, R(0.11, 0.56), R(0.13, 0.47), '#1b272645')
    }
  }
  for (let s of [-1, 1]) {
    for (let j = 0; j < (low ? 14 : 30); j++) {
      const tx = s * R(89, 130),
        tz = R(-88, 88)
      if (
        !map.obstacles.some((o) => abs(o.x - tx) < o.w / 2 + 2 && abs(o.z - tz) < o.d / 2 + 2) &&
        !map.roads.some((o) => abs(o.x - tx) < o.w / 2 + 2 && abs(o.z - tz) < o.d / 2 + 2)
      )
        tree(tx, tz, R(2.8, 6.8), R() < 0.4)
    }
    if (map.rails) {
      for (let i = 0; i < 24; i++)
        tree(R(16, 100) * s, R(74, 86) * (i % 2 ? 1 : -1), R(3, 6), R() < 0.32, true)
      continue
    }
    if (pit) {
      // Windbreaks remain only around the old workshops, away from the active cuts.
      for (let i = 0; i < 8; i++) tree(s * R(54, 61), R(-22, 26), R(2.7, 4.7), R() < 0.7)
      for (let i = 0; i < (low ? 6 : 10); i++)
        tree(s * R(51, 80), R(54, 58) * (i % 2 ? 1 : -1), R(3, 6.4), R() < 0.65, true)
      continue
    }
    if (river) {
      for (let i = 0; i < (low ? 9 : 17); i++)
        tree(R(62, 88) * s, R(34, 63) * (i % 2 ? 1 : -1), R(3, 6), R() < 0.23, true)
      for (let i = 0; i < 10; i++) tree((64 + R(-0.64, 0.7)) * s, (i - 5) * 3.79, R(3, 5), R() < 0.69)
      for (let i = 0; i < (low ? 7 : 17); i++) tree(R(88, 99) * s, R(-69, 69), R(6, 10), R() < 0.1, true)
      continue
    }
    for (let [x, z, h] of [
      [-31, -6, 5.6],
      [-32, -13, 5],
      [-18, 10, 4.6],
      [-10, -18, 5.7],
      [-25, 5.4, 4.8],
      [6, 17, 4.6],
      [13, -21, 4.8],
      [27, -9, 4.6],
      [17, 29, 5],
      [31, 7, 6.2],
      [10, 22, 5.1],
      [24, -27, 5.7],
      [43, -24, 6.2],
      [54, -9, 7.8],
      [51, 18, 5.1],
      [14, -5, 4],
      [-9, 5, 3.5],
      [5, -6, 4.9],
      [32, -5, 5.9],
      [-26, -19, 4.3],
      [-4.3, 29, 4.4],
    ])
      tree(x * s, z * s, h, R() < 0.38)
    for (let i = 0; i < 9; i++) tree((-56 + i * 3.6) * s, (-22.7 + R(-0.6, 0.6)) * s, R(4, 7), R() < 0.11)
    for (let i = 0; i < 7; i++) tree((-53 + i * 3.4) * s, (-27.8 + R(-0.6, 0.6)) * s, R(3.8, 6), R() < 0.18)
    for (let i = 0; i < (low ? 12 : 25); i++) tree(R(-80, 80), R(49, 69) * s, R(5, 11), R() < 0.12, true)
    for (let i = 0; i < (low ? 9 : 17); i++) tree(R(79, 94) * s, R(-54, 54), R(5, 9), R() < 0.11, true)
  }
  for (let i = 0; i < (pit ? 72 : 230); i++) {
    let x = R(-130, 130),
      z = R(-88, 88)
    if (
      abs(z) < 4.2 ||
      (pit && onHaulRoad(x, z)) ||
      (river && (abs(x) < 60 || abs(abs(z) - 27) < 4.5)) ||
      abs(x) < 3.2 ||
      map.obstacles.some((o) => o.h > 2 && abs(x - o.x) < o.w * 0.5 + 0.84 && abs(z - o.z) < o.d * 0.5 + 0.84)
    )
      continue
    let h = R(0.42, 1.4)
    stain(x + 0.19, z + 0.13, h, h * 0.86, '#141f1db0')
    for (let j = 0; j < 4; j++)
      spray(x, 0, z, h * 1.56, h, j * 1.61, light(0x6d733e, R(0.67, 1.25)), h * 0.49)
  }
  for (let i = 0; i < (low ? 810 : 2430); i++) {
    let x = R(-131, 131),
      z = R(-87, 87)
    if (river && (abs(x) < 59 || abs(abs(z) - 27) < 4.6)) continue
    if (i < 550) z = (i % 2 ? 1 : -1) * R(3.75, 5.6)
    if (pit && (i % 3 || onHaulRoad(x, z))) continue
    if (abs(z) < 3.8 || abs(x) < 3) continue
    const shade = R() < 0.54 ? 0xa5975a : 0x747838
    for (let j = 0; j < 3; j++) {
      let h = R(0.083, 0.36)
      x += R(-0.15, 0.15)
      z += R(-0.18, 0.18)
      const a = R(0, tau),
        t = R(0.06, 0.19),
        X = x + t * cos(a),
        Z = z + t * sin(a)
      g.face(
        [x - 0.049, 0, z],
        [x + 0.06, 0, z + 0.025],
        [X, h, Z],
        [X - 0.014, h * 0.96, Z - 0.008],
        light(shade, R(0.59, 1.4)),
      )
      if (!low && i % 2 === 0)
        g.face(
          [x, 0, z - 0.038],
          [x, 0, z + 0.035],
          [x - 0.064, h * 0.91, z + 0.05],
          [x - 0.075, h * 0.95, z + 0.045],
          light(shade, R(0.64, 1.27)),
        )
    }
  }
}
function roadFurniture(g, paint, R) {
  const { stain, line } = paint
  for (let s of [-1, 1]) {
    let prev = null
    for (let j = 0; j < 11; j++) {
      let z = 4.45 * s,
        x = -79.2 + 15.2 * j + (s === 1 ? 1.3 : 7.1)
      let base = [x, 0, z],
        p = [x + R(-0.34, 0.34), R(5.9, 6.6), z + R(-0.27, 0.27)]
      if ((j === 2 && s === 1) || (j === 6 && s === -1)) p = [x - 3.1, 2.8, z + 2.5 * s]
      g.rod(base, p, 0.12, 0x594836, 0.084, 6)
      g.box(p[0], p[1] - 0.44, p[2], 0.12, 0.12, 1.82, 0x504337)
      line(x, z, p[0] + p[1] * 0.65, p[2] + p[1] * 0.43, 0.12, '#111919a3')
      stain(x, z, 0.57, 0.52, '#1d2626ce')
      for (let k of [-0.68, 0.68]) {
        g.box(p[0], p[1] - 0.33, p[2] + k, 0.13, 0.23, 0.14, 0x708a85)
        if (!prev) continue
        let q = [prev[0], prev[1] - 0.2, prev[2] + k]
        for (let t = 1; t <= 8; t++) {
          let a = mix(prev, p, t / 8)
          a[1] -= 0.2 + sin((t * PI) / 8) * 0.75
          a[2] += k
          g.rod(q, a, 0.017, 0x262a28, 0.017, 3)
          q = a
        }
      }
      prev = p
    }
    for (let j = 0; j < 18; j++) {
      let x = -60 + j * 7,
        z = s * 3.97
      if (abs(x) < 5 || R() < 0.21) continue
      g.box(x, 0, z, 0.14, 0.83, 0.19, 0xb5b1a2)
      g.box(x, 0.58, z, 0.155, 0.135, 0.2, 0x362e24)
      if (j % 3 === 0) g.box(x, 0.69, z, 0.16, 0.048, 0.205, 0xbb5625)
      line(x, z, x + 0.54, z + 0.35, 0.135, '#0c1a1c90')
    }
    const x = 4 * s,
      z = 4.47 * -s
    g.box(x, 0, z, 0.089, 2.32, 0.095, 0x5d615e)
    g.box(x, 1.82, z, 1.98, 0.49, 0.053, 0xdcdcc2)
    for (let d of [-1, 1]) {
      g.box(x, 1.861, z + 0.034 * d, 1.89, 0.405, 0.02, 0x284859)
      g.box(x, 2.04, z + 0.046 * d, 1.31, 0.052, 0.02, 0xdbdbcd)
      for (let v = 0; v < 7; v++)
        g.box(x - 0.56 + v * 0.18, 1.962, z + 0.046 * d, 0.12, 0.048, 0.02, 0xdbdbcd)
    }
  }
}
function traces(g, map, P, R, low) {
  const { line, stain } = P
  for (let { x, z, r } of map.craters) {
    for (let j = 0; j < (low ? 12 : 34); j++) {
      let a = R(0, tau),
        b = r * R(0.76, 1.34),
        u = x + b * cos(a),
        v = z + b * sin(a),
        w = R(0.12, 0.55)
      g.box(u, 0.01, v, w, R(0.04, 0.24), w * 0.63, light(0x635747, R(0.45, 1.2)), a)
    }
  }
  for (let { x, z, w, d } of map.trenches) {
    const L = max(w, d),
      F = min(w, d),
      vertical = d > w
    const plank = (u, v, y, W, D, H, c, a = 0) =>
      g.box(x + (vertical ? v : u), y, z + (vertical ? u : v), vertical ? D : W, H, vertical ? W : D, c, a)
    for (let s of [-1, 1]) {
      plank(0, s * (F * 0.5 - 0.26), 0.01, L, 0.23, 0.25, 0x5c4834)
      if (!low)
        for (let i = -L * 0.5; i < L * 0.5; i += 0.59) {
          plank(i, s * F * 0.5, 0.07, 0.63, 0.51, R(0.19, 0.52), light(0x6e5e4c, R(0.6, 1.1)), R(-0.24, 0.24))
          plank(i, s * (F * 0.5 - 0.51), 0.02, 0.078, 0.069, R(0.29, 0.51), 0x433425)
        }
    }
    if (!low)
      for (let i = -L * 0.5; i < L * 0.5; i += 0.39)
        plank(i, 0.03, 0.006, 0.31, 0.83, 0.018, light(0x594932, R(0.52, 0.95)), R(-0.15, 0.15))
  }
  for (const { x, z, w, d, kind, h } of map.obstacles) {
    if (kind === 'water') continue
    stain(x, z, w * 0.91 + 0.6, d * 0.91 + 0.6, '#141919df')
    if (low) {
      P.rect(x + h * 0.32, z + h * 0.215, w + h * 0.65, d + h * 0.43, '#1523297f')
    }
    if (kind !== 'house') continue
    for (let i = 0; i < (low ? 24 : 80); i++) {
      let X = x + R(-0.68, 0.68) * w,
        Z = z + R(-0.71, 0.71) * d
      if (abs(X - x) < 0.5 * w && abs(Z - z) < 0.5 * d) continue
      let W = R(0.15, 0.54)
      g.box(
        X,
        0.006,
        Z,
        W,
        R(0.05, 0.24),
        W * 0.58,
        light(i % 2 ? 0x946553 : 0x938779, R(0.66, 1.13)),
        R(0, PI),
      )
      stain(X + 0.06, Z + 0.08, W, W * 0.73, '#271e17e0')
    }
  }
}
// A single shared texture for persistent shell impacts. Debris is generated on impact.
function impactTexture() {
  const c = surface(192),
    R = stream(722)
  c.translate(96, 96)
  const hole = c.createRadialGradient(0, 0, 0, 0, 0, 88)
  for (const [at, color] of [
    [0, '#181918'],
    [0.33, '#2c2924'],
    [0.5, '#4a3d2d'],
    [0.61, '#30281fd5'],
    [1, '#27272400'],
  ])
    hole.addColorStop(at, color)
  c.fillStyle = hole
  c.fillRect(-96, -96, 192, 192)
  for (let j = 0; j < 180; j++) {
    c.rotate(R(0, tau))
    c.fillStyle = j % 2 ? '#241e187f' : '#534e4540'
    c.fillRect(18, 0, R(15, 72), R(0.3, 3.7))
  }
  octave(c, [11, 17, 21, 25, 32], 4)
  return tex(c, false)
}
export function buildTerrain(scene, map, quality = 1) {
  const low = quality === 0
  const root = new T.Group(),
    R = stream(1729 + map.stage),
    P = paintMap(map, low)
  const river = map.theater === 'river'
  const pit = map.theater === 'quarry'
  root.name = pit ? 'Quarry' : river ? 'Port' : 'Settlement'
  scene.add(root)
  const matter = new T.MeshLambertMaterial({ map: granular(), vertexColors: true, side: T.DoubleSide })
  const foliage = new T.MeshLambertMaterial({
    map: leafTexture(),
    vertexColors: true,
    side: T.DoubleSide,
    alphaTest: 0.34,
  })
  // The observer lens can be behind a tree or a roof. Only fade scenery
  // closer than the tracked ally, in a narrow aperture around that ally.
  // LOS, fog and the ordinary culling of enemy rigs are unchanged.
  const lens = { value: new T.Vector3(0, 0, -1) }
  for (const material of [matter, foliage]) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.watchLens = lens
      shader.fragmentShader =
        'uniform vec3 watchLens;\n' +
        shader.fragmentShader.replace(
          '#include <alphatest_fragment>',
          `#include <alphatest_fragment>
        if (watchLens.z > vViewPosition.z + 0.6) {
          vec2 screenDist = (watchLens.xy - vViewPosition.xy)*vec2(.83,1.);
          float fade = 1.0 - smoothstep(1.0, 2.7, length(screenDist));
          float dotMask = fract(dot(floor(gl_FragCoord.xy), vec2(.75487766,.56984029)));
          if (dotMask < fade) discard;
        }`,
        )
    }
  }
  {
    const g = new Batch(),
      cards = new Batch()
    landscaping(g, cards, map, P, R, low)
    traces(g, map, P, R, low)
    if (river) wharf(g, map, P, low)
    else if (pit) rim(g, R, low)
    else if (!map.rails) roadFurniture(g, P, R)
    g.create(root, matter, false)
    cards.create(root, foliage, false)
  }
  const fixed = new Batch(),
    pieces = []
  for (let o of map.obstacles) {
    if (o.kind === 'water') continue
    const start = fixed.i.length
    fort(fixed, o, stream(19371 + pieces.length * 1553 + map.stage), low)
    pieces.push({ o, start, end: fixed.i.length, dead: false })
  }
  const walls = fixed.create(root, matter, true)
  const flow = river ? buildChannel(root, matter.map, low) : null
  const ground = new T.Mesh(
    river ? apronGeometry(map, extent) : new T.PlaneGeometry(extent, extent),
    new T.MeshLambertMaterial({ map: P.finish() }),
  )
  // Blend a repeating high-frequency detail field into the unique low-frequency ground map.
  // This keeps gravel and weathering sharp during a close inspection.
  if (!low) {
    ground.material.onBeforeCompile = (shader) => {
      shader.uniforms.stones = { value: matter.map }
      shader.fragmentShader =
        'uniform sampler2D stones;\n' +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          '#include <map_fragment>\n diffuseColor.rgb *= (0.27 + texture2D(stones, vMapUv*68.0).rgb*0.91);',
        )
    }
  } else {
    for (const m of [ground.material, matter, foliage]) m.map.anisotropy = 1
  }
  ground.rotation.x = -PI / 2
  ground.receiveShadow = true
  root.add(ground)
  const outer = new T.Mesh(new T.PlaneGeometry(768, 768), new T.MeshLambertMaterial({ color: 0x3b423d }))
  outer.rotation.x = -PI / 2
  outer.position.y = river ? -1.6 : -0.06
  root.add(outer)
  // Rebuild the shared decal/debris meshes only when a shell changes terrain.
  // A long battle should not add one draw call per scattered brick or crater.
  const rubble = new Batch(),
    marks = new Batch()
  let seen = 0,
    debris = null,
    plates = null,
    impact = null
  function sync(craters = [], time = 0) {
    flow?.(time)
    const lastRubble = rubble.p.length,
      lastMarks = marks.p.length
    while (seen < craters.length) {
      const { x, z, r } = craters[seen++]
      if (river && abs(x) < 9.5 && !map.bridges.some((b) => abs(z - b.z) < b.d * 0.5)) continue
      if (map.craters.some((c) => c.x === x && c.z === z)) continue
      if (!impact)
        impact = new T.MeshLambertMaterial({ map: impactTexture(), transparent: true, depthWrite: false })
      const m = 1.8 * r
      marks.face(
        [x - m, 0.018, z + m],
        [x + m, 0.018, z + m],
        [x + m, 0.018, z - m],
        [x - m, 0.018, z - m],
        0xffffff,
        0,
      )
      const g = rubble
      for (let j = 0; j < (low ? 12 : 24); j++) {
        let a = R(0, tau),
          b = r * R(0.81, 1.32),
          u = x + b * cos(a),
          v = z + b * sin(a),
          w = R(0.12, 0.43)
        g.box(u, 0.015, v, w, R(0.04, 0.19), w * 0.63, light(0x645448, R(0.42, 1)), a)
      }
    }

    for (const piece of pieces)
      if (!piece.dead && piece.o.hp === 0) {
        piece.dead = true
        const index = walls.geometry.index
        index.array.fill(0, piece.start, piece.end)
        index.needsUpdate = true
        const g = rubble,
          { x, z, w, d, kind } = piece.o
        for (let i = 0; i < (kind === 'house' || industrial(piece.o) ? (low ? 42 : 140) : 22); i++) {
          const X = x + R(-0.64, 0.64) * w,
            Z = z + R(-0.64, 0.64) * d,
            W = R(0.18, 0.84)
          g.box(
            X,
            0.003,
            Z,
            W,
            R(0.07, 0.38),
            W * 0.52,
            light(i % 3 ? 0x61574b : 0x725345, R(0.5, 1.2)),
            R(0, PI),
          )
        }
      }
    if (lastRubble !== rubble.p.length) {
      if (debris) {
        root.remove(debris)
        debris.geometry.dispose()
      }
      debris = rubble.create(root, matter, false)
    }
    if (lastMarks !== marks.p.length) {
      if (plates) {
        root.remove(plates)
        plates.geometry.dispose()
      }
      plates = marks.create(root, impact, false)
      plates.renderOrder = -2
    }
  }
  function dispose() {
    scene.remove(root)
    const mats = new Set()
    root.traverse((n) => {
      if (n.geometry) n.geometry.dispose()
      if (n.material) mats.add(n.material)
    })
    mats.forEach((m) => {
      m.map?.dispose()
      m.dispose()
    })
  }
  sync()
  return { root, sync, dispose, lens }
}
