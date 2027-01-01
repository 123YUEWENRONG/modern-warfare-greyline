// The dockland has its own loading apron, bridge construction, rail yard and
// river surface. Structures are batched into the same destructible geometry
// as the existing village, so destruction and navigation share footprints.
import * as T from 'three'
const { abs, sin, PI, floor } = Math
const tar = 0x444a45,
  red = 0x8e4931,
  yellow = 0xbe7934,
  iron = 0x464b49,
  ink = 0x252c2f,
  slate = 0x707b78
const primer = 0x665444,
  stone = 0x827f75,
  pale = 0xbeb49c
const kinds = new Set(['factory', 'tank', 'containers', 'crane'])
const sign = (x) => (x < 0 ? -1 : 1)
export const industrial = (o) => kinds.has(o.kind)
export function apron(p, R) {
  const { rect, line, patch, stain } = p
  // Cracked concrete with alternating aggregate, bloom around slab joints, oil
  // on turning circles, faded yellow hatch zones and wheel ruts at the quays.
  for (const s of [-1, 1]) {
    rect(35 * s, 0, 51, 141, '#706e65')
    for (let z = -74; z < 75; z += 4.6)
      for (let x = 9.5; x < 61; x += 5.6) {
        rect(
          (x + 2.8) * s,
          z,
          5.53,
          4.53,
          ['#807d7470', '#a3a59f60', '#a2a1944a', '#655f5b59'][floor(R(0, 4))],
        )
        line(s * x, z - 2.3, s * (x + 5.6), z - 2.3, 0.052, '#24271f6f')
        line(s * x, z - 2.3, s * x, z + 2.3, 0.065, '#2f333371')
        for (let j = 0; j < 4; j++)
          patch((x + R(0, 5.5)) * s, z + R(-2.3, 2.3), R(0.1, 2.2), R(0.1, 0.8), '#35353847')
        if (R() < 0.54) {
          let a = x + R(0, 2),
            b = z + R(-2, 2)
          for (let i = 0; i < 8; i++) {
            let e = a + R(0, 0.68),
              f = b + R(-0.57, 0.55)
            line(s * a, b, s * e, f, 0.054, '#21272d90')
            a = e
            b = f
          }
        }
      }
    for (let i = 0; i < 170; i++) {
      let x = R(10, 69) * s,
        z = R(-69, 69)
      stain(x, z, R(0.4, 4), R(0.6, 3), i % 2 ? '#1f2827a6' : '#a8ada582', R(-2, 2))
    }
    for (let z of [-14, 14, -38, 38]) {
      line(s * 11, z - 5.9, s * 39, z - 5.9, 0.13, '#ddbc6e9b')
      line(s * 11, z + 5.9, s * 39, z + 5.9, 0.13, '#ddbc6e88')
      for (let i = 0; i < 8; i++)
        line(s * (11.1 + i * 0.4), z - 5.9, s * (11.8 + i * 0.4), z - 4.8, 0.15, '#dca14d98')
    }
    // Parallel railway tracks, rail crossings and points. Embed all sleepers in
    // the ground to keep the mobile mesh budget near that of the village.
    for (let track of [49.3, 53.8]) {
      const x = track * s
      rect(x, 0, 3.28, 154, '#493e32c0')
      for (let i = 0; i < 510; i++) {
        let h = R(0.09, 0.44)
        patch(x + R(-1.7, 1.7), R(-75, 75), h, h * 0.6, i % 3 ? '#8a806ea9' : '#3e3835ce')
      }
      for (let z = -76; z < 76; z += 0.69) rect(x, z, 2.78, R(0.16, 0.25), z % 2 ? '#302d28cf' : '#453429bc')
      for (let side of [-1, 1]) line(x + 0.76 * side, -75, x + 0.76 * side, 75, 0.2, '#443b30')
    }
  }
}
function silo(g, o, low) {
  const { x, z, h, w, d } = o,
    n = low ? 10 : 18
  g.box(x, 0, z, w, 0.4, d, stone)
  for (const s of [-1, 1]) {
    const X = x + s * 2.78,
      Z = z - 0.45,
      r = 2.48
    g.rod([X, 0.33, Z], [X, h, Z], r, 0x998d76, r, n)
    for (const y of [h * 0.45, h - 0.3]) g.rod([X, y, Z], [X, y + 0.27, Z], r + 0.05, red, r + 0.05, n)
    g.rod([X, h, Z], [X, h + 0.3, Z], r + 0.09, 0x7d8077, 0.015, n)
    g.box(X, h + 0.28, Z, 0.6, 0.32, 0.6, tar)
    for (let k of [-1, 1]) g.box(X + 0.28 * k, 0.42, Z + 2.62, 0.07, h + 0.23, 0.08, iron)
    if (!low) for (let y = 0.56; y < h + 0.6; y += 0.35) g.box(X, y, Z + 2.61, 0.61, 0.057, 0.068, slate)
    g.rod([X, 1, Z + 2.38], [X, 1, Z + 3.86], 0.23, red, 0.23, 7)
  }
  g.rod([x - 5.8, 1, z + 3.31], [x + 5.8, 1, z + 3.31], 0.24, 0x867461, 0.24, 8)
}
// Two service lines from the machine hall feed the north pumping station.
// Mount them on the roof inside its collision footprint.
function pumps(g, o, low) {
  const { x, z, h, w, d } = o
  for (const a of [-1, 1]) {
    let X = x + a * w * 0.3,
      Z = z + d * 0.32,
      Y = h + 1.43
    const r = 0.34,
      s = low ? 6 : 10
    g.rod([X, h - 0.4, Z], [X, Y, Z], r, seaPaint, r, s)
    g.rod([X, Y, Z], [x + a * 1.27, Y, Z], r, seaPaint, r, s)
    g.rod([X, h + 0.84, Z], [X, h + 1, Z], r + 0.08, iron, r + 0.08, s)
    for (let j of [1.97, 2.81, 4.86]) {
      let t = x + j * a
      g.rod([t, Y, Z], [t + 0.16 * a, Y, Z], r + 0.06, yellow, r + 0.06, s)
      g.box(t, h + 0.32, Z, 0.11, 1.06, 0.2, iron)
    }
    g.rod([x + a * 1.37, h - 0.51, Z], [x + a * 1.37, Y + 0.19, Z], 0.54, 0x68746c, 0.54, s)
    g.rod([x + a * 1.37, Y + 0.19, Z], [x + a * 1.37, Y + 0.38, Z], 0.58, 0x9f4735, 0.58, s)
    g.box(x + a * 1.37, Y + 0.36, Z, 0.8, 0.073, 0.8, red)
  }
}
const seaPaint = 0x446969
function warehouse(g, o, R, low) {
  const { x, z, h, w, d, style } = o,
    skin = style ? 0x756551 : 0x727b7a
  g.box(x, 0, z, w, 0.68, d, 0x726f69)
  g.box(x, 0.63, z, w - 0.06, h - 0.55, d - 0.06, skin)
  for (const s of [-1, 1]) {
    const Z = z + (s * d) / 2,
      X = x + (s * w) / 2
    g.box(x, h - 0.35, Z, w + 0.13, 0.47, 0.19, tar)
    g.box(x, h - 0.35, Z + s * 0.1, w, 0.1, 0.054, red)
    g.box(X, h - 0.35, z, 0.19, 0.47, d, iron)
    const n = Math.round(w / 3)
    for (let j = 0; j < n; j++) {
      let a = x - w / 2 + ((j + 0.5) * w) / n
      const door = j === 1 || j === n - 2
      g.box(a, 0.08, Z, w / n - 0.32, door ? 3.4 : 0.64, 0.08, door ? 0x43443e : stone)
      g.box(a + w / (2 * n) - 0.1, 0.09, Z, 0.16, h, 0.22, 0x56534c)
      if (door) {
        for (let k = 0; k < (low ? 3 : 10); k++)
          g.box(a, 0.2 + k * (low ? 1 : 0.33), Z + 0.058 * s, w / n - 0.42, 0.052, 0.065, slate)
        g.box(a, 3.39, Z + s * 0.33, w / n, 0.15, 1.12, iron)
        if (!low)
          for (let k of [-1, 1]) g.box(a + (k * w) / (2.36 * n), 0.41, Z + s * 0.27, 0.14, 1.1, 0.175, yellow)
      } else {
        g.box(a, 2.11, Z, w / n - 0.4, 1.23, 0.095, ink)
        if (!low)
          for (let q of [-0.286, 0, 0.286]) {
            g.box(
              a + (q * w) / n,
              2.2,
              Z + s * 0.054,
              (w / n) * 0.25,
              1.04,
              0.04,
              R() < 0.26 ? 0x293031 : 0x4b5756,
            )
            g.box(a, 2.71, Z, w / n - 0.47, 0.063, 0.19, iron)
          }
      }
    }
    for (let j = 0; j < 4; j++) {
      const b = z + (j - 1.5) * d * 0.25
      g.box(X, 2.2, b, 0.095, 1.3, d / 4 - 0.34, ink)
      g.box(X, 2.82, b, 0.18, 0.053, d / 4 - 0.29, slate)
    }
  }
  // Split clerestory steel roof. Some glazing has blown out.
  for (let ridge of [-1, 1]) {
    const a = z + ridge * d * 0.25,
      D = d * 0.25
    for (let s of [-1, 1]) {
      const b = a + D * s
      const count = low ? 4 : 19
      for (let i = 0; i < count; i++) {
        const X = x + w * (i / count - 0.5),
          Y = X + w / count
        g.face(
          [X, h, b],
          [Y, h, b],
          [Y, h + 0.86, a],
          [X, h + 0.86, a],
          R() < 0.07 ? 0x623e32 : R() < 0.5 ? 0x585f61 : 0x676d69,
        )
        if (!low) g.rod([X, h, b], [X, h + 0.86, a], 0.037, 0x424d4c)
      }
      const X = x + s * w * 0.5
      g.face([X, h, a - D], [X, h, a + D], [X, h + 0.86, a + 0.02], [X, h + 0.86, a - 0.02], skin)
    }
    g.box(x, h + 0.78, a, w, 0.11, 0.19, iron)
  }
  if (x > 0 && z < 0) pumps(g, o, low)
  if (style) {
    let X = x + w * 0.28,
      Z = z - 2
    for (let i = 0; i < 5; i++)
      g.rod(
        [X, h + 0.4 + 1.31 * i, Z],
        [X, h + 1.71 + 1.31 * i, Z],
        0.82 - 0.06 * i,
        i % 2 ? 0x9b917d : red,
        0.76 - 0.06 * i,
        low ? 7 : 11,
      )
    g.rod([X, h + 6.88, Z], [X, h + 7.05, Z], 0.61, ink, 0.6, 10)
  }
  for (const s of [-1, 1]) {
    g.box(x + s * 3, h + 0.24, z, 1.64, 0.72, 1.02, 0x8b8a80)
    g.box(x + s * 3, h + 0.98, z, 1.48, 0.062, 0.83, ink)
  }
}
// Outer docks can have more rows than the four paint variants.
const containerPaint = [0x914d39, 0x415c68, 0x9c753f, 0x576350]
function boxes(g, o, low) {
  const { x, z, w, d, h, style = 0 } = o,
    rows = Math.round(d / 2.5)
  for (let row = 0; row < rows; row++)
    for (let tier = 0; tier < (row === 0 && h > 3 ? 2 : 1); tier++) {
      let y = 2.3 * tier,
        Z = z + (row - (rows - 1) * 0.5) * 2.51,
        C = containerPaint[(row + tier * 2 + style) % containerPaint.length]
      g.box(x, y, Z, w - 0.12, 2.27, 2.38, C)
      if (!low)
        for (let j = 0; j < 20; j++)
          g.box(
            x + w * ((j + 0.5) / 20 - 0.5),
            y + 0.07,
            Z,
            0.046,
            2.13,
            2.46,
            C === 0x415c68 ? 0x587487 : primer,
          )
      for (let s of [-1, 1]) {
        g.box(x, y + 0.12, Z + s * 1.18, w, 0.18, 0.15, iron)
        g.box(x, y + 2.17, Z + s * 1.18, w, 0.14, 0.15, C)
        for (let k of [-1, 1])
          g.box(x + s * (w * 0.5 - 0.063), y + 0.1, Z + k * 0.58, 0.088, 2.18, 0.085, 0x9d9c91)
        if (!low) g.box(x - 1.9, y + 1.57, Z + s * 1.21, 1.87, 0.29, 0.077, 0xd6c5a0)
      }
    }
}
// Four-legged travelling gantry, overhead jib truss, counterweight, winch and cable.
function crane(g, o, low) {
  const { x, z, w, h } = o,
    s = -sign(x),
    m = sign(z)
  g.box(x, 0, z, w, 0.26, w, tar)
  for (let i of [-1, 1]) {
    for (let j of [-1, 1]) {
      let a = [x + 1.77 * i, 0.22, z + 1.77 * j],
        b = [x + 1.3 * i, h, z + 1.3 * j]
      g.box(a[0], 0.12, a[2], 0.91, 0.64, 0.91, iron)
      g.rod(a, b, 0.37, red, 0.26)
      if (!low) g.rod(a, [x - 1.28 * i, h, b[2]], 0.11, red, 0.09)
    }
    g.box(x, h - 0.76, z + 1.4 * i, 3.5, 0.65, 0.43, yellow)
  }
  g.box(x, h, z, 4.2, 0.4, 4.3, iron)
  g.rod([x, h + 0.36, z], [x, h + 1.4, z], 1.27, red, 1.16, 10)
  g.box(x - s * 0.5, h + 1.37, z, 4.9, 0.54, 2.57, red)
  g.box(x - s * 2, h + 1.89, z, 2.3, 1.41, 2.52, 0x726f69)
  g.box(x + s * 0.86, h + 1.88, z + m, 1.38, 1.57, 1.31, yellow)
  g.box(x + s * 0.86, h + 2.47, z + m, 1.44, 0.75, 1.36, 0x203235)
  g.box(x + s * 0.86, h + 3.35, z + m, 1.63, 0.155, 1.54, iron)
  const axisX = x + s * 1.1,
    length = 8.2
  const n = low ? 5 : 9,
    point = (i, b, t) => [axisX + (length * s * i) / n, h + 2.5 + (i / n) * 3.95 + t, z + b * 0.58]
  for (const k of [-1, 1]) {
    const t = [x - 0.6 * s, h + 5.95, z + k * 0.48]
    g.rod([x - 1.8 * s, h + 2.2, z + k * 0.67], t, 0.15, red)
    g.rod([x + 0.41 * s, h + 1.85, z + k * 0.87], t, 0.125, red)
    g.rod(t, point(n, k, 1), 0.038, ink)
    g.rod(point(0, k, 0), point(n, k, 0), 0.12, yellow)
    g.rod(point(0, k, 1), point(n, k, 1), 0.12, red)
    for (let j = 0; j < n; j++) g.rod(point(j, k, j % 2), point(j + 1, k, (j + 1) % 2), 0.086, red)
    if (k === 1 && !low) for (let j = 0; j <= n; j++) g.rod(point(j, -1, 1), point(j, 1, 1), 0.073, yellow)
  }
  const tip = axisX + s * length
  g.rod([tip, h + 7.1, z], [tip, 1.94, z], 0.038, ink)
  g.box(tip, 1.64, z, 0.42, 0.42, 0.45, yellow)
}
export function structure(g, o, R, low) {
  if (o.kind === 'factory') warehouse(g, o, R, low)
  if (o.kind === 'crane') crane(g, o, low)
  if (o.kind === 'containers') boxes(g, o, low)
  if (o.kind === 'tank') silo(g, o, low)
}

// The three walkable strips form the tops of actual bridge decks. Splitting the
// ground this way keeps the river below the roadway without a stencil pass.
export function apronGeometry(map, extent) {
  const p = [],
    uv = [],
    index = []
  function strip(l, r, a, b) {
    const j = p.length / 3
    for (const [x, z] of [
      [l, b],
      [r, b],
      [r, a],
      [l, a],
    ]) {
      p.push(x, -z, 0)
      uv.push(0.5 + x / extent, 0.5 - z / extent)
    }
    index.push(j, j + 1, j + 2, j, j + 2, j + 3)
  }
  const edge = extent * 0.5
  strip(-edge, -9.5, -edge, edge)
  strip(9.5, edge, -edge, edge)
  for (const { z, w, d } of map.bridges) strip(-w * 0.5, w * 0.5, z - d * 0.5, z + d * 0.5)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

// A pair of offset animated ripple fields modulates the silty water. Fixed
// darkening at the waterline and under bridge girders gives them depth, even
// when dynamic shadows are disabled on a phone.
export function buildChannel(root, texture, low) {
  const time = { value: 0 }
  const material = new T.MeshLambertMaterial({ map: texture, color: 0x70969a })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.channelTime = time
    shader.fragmentShader =
      'uniform float channelTime;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
   vec2 river = (vMapUv-0.5)*vec2(19.,210.);
   float edge = 9.5-abs(river.x);
   float sill = min(min(abs(river.y)-6.5,abs(abs(river.y)-27.)-5.),abs(abs(river.y)-65.)-4.5);
   vec2 ripple = river * vec2(.109,.306);
   vec2 flow = vec2(.037,-.127)*channelTime;
   float a = texture2D(map,ripple+flow).r;
   float b = texture2D(map,ripple.yx*vec2(1.1,-.69)+flow.yx*vec2(.71,-.39)).g;
   float rough = .64*a + .36*b;
   float light = .25 + rough*.61 + .82*smoothstep(.87,1.,rough);
   light *= (.47+.53*smoothstep(-.4,3.6,sill))*(.5+.5*smoothstep(-.1,2.9,edge));
   light += (1. - smoothstep(.0,.51,edge)) * smoothstep(.67,.96,rough) * .22;
   diffuseColor.rgb *= light * vec3(.63,.79,1.);
   `,
      )
  }
  const water = new T.Mesh(new T.PlaneGeometry(19, 210), material)
  water.rotation.x = -PI / 2
  water.position.y = -0.9
  water.receiveShadow = !low
  root.add(water)
  return (t) => (time.value = t)
}

function bridge(g, b, paint, low) {
  const { z, d } = b
  const { rect, line } = paint
  const centre = z === 0
  // Concrete end plates, steel floor beams and guard rails.
  g.box(0, -0.52, z, 19, 0.5, d, 0x5c605d)
  for (let i = -2; i <= 2; i++) rect(i * 4, z, 2.05, 0.19, '#eee5c5b6')
  if (centre)
    for (let s of [-1, 1]) {
      line(s * 6.6, z + 2.17 * s, s * 4.4, z + 2.17 * s, 0.27, '#f4ebccc2')
      for (let t of [-1, 1])
        line(s * 5.04, z + 2.17 * s + 0.43 * t, s * 4.35, z + 2.17 * s, 0.27, '#f4ebccc2')
    }
  for (const side of [-1, 1]) {
    const Z = z + side * (d / 2 - 0.1)
    g.box(0, -0.78, Z, 19, 0.72, 0.28, 0x455256)
    g.box(0, 0.001, Z, 19, 0.14, 0.59, stone)
    g.box(0, 0.81, Z, 19, 0.14, 0.12, centre ? 0x934730 : 0x83918d)
    if (!low) g.box(0, 0.49, Z, 19, 0.089, 0.084, 0x5a625e)
    for (let j = -8; j <= 8; j++) {
      let x = j * 1.153
      if (!low || j % 2 === 0) g.box(x, 0.09, Z, 0.13, 0.82, 0.13, iron)
      if (!low || j % 2 === 0) g.box(x, 0.144, Z, 0.88, 0.022, 0.5, j % 2 === 0 ? ink : yellow)
      if (j % 2 === 0) {
        g.box(x, -0.82, Z, 0.25, 0.9, 0.32, tar)
        if (centre) {
          let h = 1.1 + 3.2 * (1 - (j / 8) ** 2)
          g.rod([x, 0.21, Z], [x, h, Z], 0.13, 0x86402b)
          if (j !== 8) {
            let H = 1.1 + 3.2 * (1 - ((j + 2) / 8) ** 2)
            g.rod([x, h, Z], [x + 2.306, H, Z], 0.22, 0xb96339)
            if (j >= 0) g.rod([x, h, Z], [x + 2.306, 0.42, Z], 0.108, 0x8d4a37)
            else g.rod([x, 0.42, Z], [x + 2.306, H, Z], 0.108, 0x8d4a37)
          }
        }
      }
    }
    rect(0, z + side * (d / 2 - 0.89), 19, 1.03, '#99968a')
    rect(0, z + side * (d / 2 - 1.38), 19, 0.14, '#ddb759')
    for (const s of [-1, 1]) {
      g.box(9.48 * s, -1.25, Z, 1.2, 2.31, 0.78, stone)
      g.box(9.48 * s, 0.81, Z, 1.24, 0.17, 0.82, 0x9e927c)
      if (!low) {
        g.box(9.48 * s, 0.44, Z, 1.22, 0.21, 0.8, ink)
        g.box(9.48 * s, 0.44, Z, 0.66, 0.22, 0.819, yellow)
      }
      line(9.27 * s, z, 9.27 * s, Z, 0.16, '#2a3130')
      if (centre || side === s) {
        const x = 9.68 * s
        g.rod([x, 0.84, Z], [x, 4.53, Z], 0.085, slate, 0.072)
        g.rod([x, 4.53, Z], [x, 4.94, Z - side * 1.33], 0.063, iron)
        g.box(x, 4.83, Z - side * 1.66, 0.46, 0.18, 0.91, iron)
        g.box(x, 4.81, Z - side * 1.66, 0.39, 0.05, 0.8, 0xdbc378)
      }
    }
  }
}

function barge(g, s, low) {
  const x = s * 5.6,
    z = s * 44
  g.box(x, -1.1, z, 4.34, 1.48, 15.8, 0x374748)
  g.box(x, 0.16, z, 4.4, 0.18, 15.82, 0x943e2b)
  g.box(x, 0.34, z, 4.32, 0.052, 15.76, 0x796953)
  g.box(x, 0.4, z + s * 5.1, 3.8, 1.23, 4.67, 0xa7a58f)
  g.box(x, 0.4, z - 1.86 * s, 3.86, 0.23, 9.3, ink)
  for (const k of [-1, 1]) {
    g.box(x + k * 1.9, 0.39, z, 0.18, 0.57, 15.8, iron)
    g.box(x + k * 1.9, 0.88, z, 0.22, 0.12, 15.8, red)
  }
  g.box(x, 1.64, z + s * 5.1, 2.96, 1.37, 3.4, pale)
  g.box(x, 2.03, z + s * 5.1, 3.01, 0.66, 3.43, ink)
  g.box(x, 3, z + s * 5.1, 3.38, 0.16, 3.81, 0x3a5a66)
  g.rod([x, 3, z + 5.2 * s], [x, 4.61, z + 5.2 * s], 0.09, iron, 0.045)
  g.rod([x - 0.9, 3.95, z + 5.2 * s], [x + 0.9, 3.95, z + 5.2 * s], 0.056, iron)
  for (let j = 0; j < 4; j++) {
    let Z = z + s * (-5.46 + j * 2.3)
    g.box(x, 0.58, Z, 3.47, 0.58, 2.14, j % 2 ? 0x7f5033 : 0x55665d)
    if (!low) for (let k of [-1, 1]) g.box(x + k * 1.1, 0.64, Z, 0.045, 0.57, 2.22, 0x373934)
  }
}

export function wharf(g, map, p, low) {
  const { line, rect, stain } = p
  for (const b of map.bridges) {
    bridge(g, b, p, low)
    for (let s of [-1, 1]) {
      const x = s * (b.z === 0 ? 18.7 : 23),
        z = b.z + s * (b.d * 0.5 - 0.69)
      // Worn industrial zone lettering visible in the unlabelled 3-D view.
      const c = p.c
      c.save()
      c.translate(x, z)
      c.scale(1.17, 1)
      c.font = '900 2.95px monospace'
      c.textAlign = 'center'
      c.fillStyle = '#f4dfad9e'
      c.fillText(b.z === 0 ? 'C' : Math.abs(b.z) < 50 ? '//' : b.z < 0 ? 'A' : 'B', 0, 0.29)
      c.restore()
      line(x - 1.55, z + 0.22, x - 1.55, z - 1.82, 0.14, '#eacb828a')
      line(x + 1.55, z + 0.22, x + 1.55, z - 1.82, 0.14, '#eacb828a')
    }
  }
  for (const s of [-1, 1]) {
    barge(g, s, low)
    g.box(s * 9.94, -1.66, 0, 0.88, 1.62, 210, 0x655e53)
    for (let z = -95; z <= 95; z += 2.7) {
      if (map.bridges.some((b) => abs(b.z - z) < b.d * 0.5 + 1.1)) continue
      g.box(s * 9.54, -1.21, z, 0.51, 1.35, 2.59, 0x696967)
      g.box(s * 9.54, 0.14, z, 0.51, 0.03, 2.35, yellow)
      g.box(s * 9.54, 0.16, z, 0.52, 0.036, 1.11, ink)
      if (!low) g.box(s * 9.31, -0.89, z - 1.18, 0.32, 1.05, 0.27, 0x3b3936)
      if (sin(z * 2.7) > 0.12) {
        g.rod([s * 9.65, 0, z], [s * 9.65, 0.54, z], 0.22, ink, 0.17, 6)
        g.rod([s * 9.65, 0.52, z], [s * 9.65, 0.66, z], 0.27, 0x302520, 0.23, 6)
      }
      if (!low) {
        const v = s * 8.99
        g.rod([v, -0.32, z], [v + 0.17 * s, -0.32, z], 0.48, ink, 0.48, 8)
        g.rod([v - 0.01 * s, -0.32, z], [v + 0.02 * s, -0.32, z], 0.25, 0x464b46, 0.25, 8)
      }
    }
    // Weathered switch points and rails, embedded through road crossings.
    for (let i of [49.3, 53.8]) {
      for (let k of [-1, 1]) {
        const X = s * i + k * 0.76
        g.box(X, 0.002, 0, 0.105, 0.046, 230, 0x79746b)
      }
    }
    for (const z of [-97, 97]) {
      // Low freight wagons parked on tracks beyond the playable perimeter.
      for (const k of [0, 1]) {
        const X = s * 49.3,
          Z = z + sign(z) * k * 10.1
        for (let h of [-1, 1]) {
          g.box(X, 0.08, Z + h * 3.3, 2.17, 0.8, 2.3, ink)
          if (!low)
            for (const side of [-1, 1])
              g.rod(
                [X - 1.16, 0.46, Z + h * 3.3 + side * 0.76],
                [X + 1.16, 0.46, Z + h * 3.3 + side * 0.76],
                0.45,
                tar,
                0.45,
                8,
              )
        }
        g.box(X, 0.84, Z, 2.96, 0.35, 9.7, iron)
        g.box(X, 1.2, Z, 2.87, 2.42, 9.36, k ? 0x834336 : 0x556860)
        for (const side of [-1, 1])
          for (let j = -3; j <= 3; j++) g.box(X + 1.45 * side, 1.26, Z + 1.49 * j, 0.11, 2.39, 0.12, iron)
      }
    }
    for (const z of [-35, -20, 8, 19, 36]) {
      const x = s * 44.88
      g.rod([x, 0, z], [x, 7.5, z], 0.14, iron, 0.082)
      g.box(x, 7.49, z, 0.13, 0.09, 2.8, ink)
      for (const side of [-1, 1]) {
        g.box(x, 7.3, z + side * 1.34, 0.84, 0.3, 0.46, iron)
        g.box(x, 7.26, z + side * 1.34, 0.65, 0.08, 0.38, pale)
      }
      stain(x, z, 0.85, 0.75, '#151a1bbb')
      line(x, z, x + 4.8, z + 3.2, 0.17, '#19191c94')
    }
    for (const z of [-27, 0, 27])
      for (let side of [-1, 1])
        for (let j = 0; j < 8; j++) rect(s * (13.6 + j * 0.52), z + side * 2.25, 0.25, 1.16, '#eae4c2b4')
  }
}
