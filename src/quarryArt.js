// Weathered red sandstone, ore machinery and weighbridge. All geometry is
// written into terrain.js's shared batches, including the mobile LOD.
const iron = 0x3b4143,
  coal = 0x282720,
  rust = 0x9e512f,
  yellow = 0xe19c37,
  ochre = 0xa7662a,
  concrete = 0xa19682,
  bone = 0xe6d6ba,
  zinc = 0x829091,
  vermilion = 0xbb4433

export function pitFloor(p, map, R) {
  const { c, rect, stain, line, patch } = p
  rect(0, 0, 318, 318, '#9a7257')
  // Worn drill cuts, chalky veins and granular fines, darker near the rim.
  for (let j = 0; j < 1250; j++) {
    const x = R(-159, 159),
      z = R(-159, 159)
    stain(
      x,
      z,
      R(2, 13),
      R(1, 6),
      ['#633829af', '#e2bd87aa', '#45352987', '#c67d52ae', '#cab798ba'][j % 5],
      R(-0.3, 0.4),
    )
  }
  for (const o of map.obstacles) {
    if (o.kind !== 'bench') continue
    for (let i = 0; i < 24; i++) {
      const x = o.x + R(-0.55, 0.55) * o.w,
        z = o.z + R(-0.59, 0.59) * o.d
      stain(x, z, R(1.2, 6), R(0.9, 4), i % 3 ? '#8334188c' : '#ce765a65', R(-1, 1))
    }
  }
  for (const o of map.obstacles.filter((o) => ['crusher', 'mast', 'scales', 'factory'].includes(o.kind))) {
    const w = o.w + 3,
      d = o.d + 3
    rect(o.x, o.z, w, d, '#887c6a')
    for (let x = o.x - w / 2; x < o.x + w / 2; x += 2.3)
      line(x, o.z - d / 2, x, o.z + d / 2, 0.073, '#36332d98')
    for (let i = -1; i <= 1; i++) {
      line(
        o.x - w / 2,
        o.z + i * d * 0.45,
        o.x + w / 2,
        o.z + i * d * 0.45,
        0.09,
        i ? '#e8bf75ed' : '#362d2f88',
      )
    }
    for (let i = 0; i < 36; i++)
      patch(o.x + R(-0.49, 0.49) * w, o.z + R(-0.49, 0.49) * d, R(0.2, 1), R(0.16, 0.62), '#1f1a1a50')
  }
  // Stop short of each actual endpoint so dust tracks cannot imply an
  // open path through one of the highwalls. Paint in road-local coordinates.
  for (const o of map.roads) {
    const l = Math.max(o.w, o.d),
      w = Math.min(o.w, o.d)
    c.save()
    c.translate(o.x, o.z)
    if (o.d > o.w) c.rotate(Math.PI * 0.5)
    rect(0, 0, l, w + 0.6, '#987156b0')
    rect(0, 0, l, w, '#ba9875')
    for (let i = 0; i < l * 4; i++)
      patch(R(-l / 2, l / 2), R(-w / 2, w / 2), R(0.2, 1.3), R(0.03, 0.4), '#7446304d')
    for (const side of [-1, 1]) {
      line(-l / 2, side * (w / 2 - 0.39), l / 2, side * (w / 2 - 0.39), 0.095, '#e5cb9fa8')
      for (const wheel of [-1, 1]) {
        const z = side * (w * 0.24 + wheel * 0.87)
        line(-l / 2, z, l / 2, z, 0.41, '#532f2267')
        for (let i = -l / 2; i < l / 2; i += 0.4) line(i, z - 0.18, i + 0.12, z + 0.18, 0.07, '#38251f5f')
      }
    }
    for (let x = -l / 2 + 1; x < l / 2 - 1; x += 4.2) rect(x, 0, 1.7, 0.13, '#ffdda890')
    c.restore()
  }
  // Loading lanes and dusty tire arcs at the crusher and southern exit.
  for (const [x, z, r] of [
    [16, -30, 7.2],
    [-28, 24, 6.2],
    [7, 25, 4.6],
    [-47, -1, 6.4],
    [47, 1, 6.4],
  ]) {
    for (let j = 0; j < 5; j++) {
      c.strokeStyle = '#4c352634'
      c.lineWidth = R(0.18, 0.4)
      c.beginPath()
      c.arc(x, z, r + j * 0.41, R(-0.7, 0.6), R(3.4, 5.5))
      c.stroke()
    }
    for (const side of [-1, 1])
      for (let j = -4; j <= 4; j++)
        line(x + j * 0.5, z + side * 2, x + j * 0.5 + 0.48, z + side * 2.62, 0.19, '#f4d37eab')
  }
}

// A bench is built from several connected strata. The contact footprint
// stays tight to its rectangular navigation blocker at walking height.
function sandstone(g, o, R, low) {
  const { x, z, h, w, d } = o
  const bevel = Math.min(0.88, 0.13 * Math.min(w, d))
  const corners = [
    [-w / 2 + bevel, -d / 2],
    [w / 2 - bevel, -d / 2],
    [w / 2, -d / 2 + bevel],
    [w / 2, d / 2 - bevel],
    [w / 2 - bevel, d / 2],
    [-w / 2 + bevel, d / 2],
    [-w / 2, d / 2 - bevel],
    [-w / 2, -d / 2 + bevel],
  ]
  const profile = []
  for (let i = 0; i < 8; i++) {
    const [u, v] = corners[i],
      [U, V] = corners[(i + 1) % 8]
    const count = Math.ceil(Math.hypot(U - u, V - v) / (low ? 2.6 : 1.55))
    for (let j = 0; j < count; j++) {
      const k = j / count
      profile.push([u + (U - u) * k, v + (V - v) * k, R(-0.12, 0.055), R(-0.065, 0.065)])
    }
  }
  const layers = low
    ? [
        [0, 0, coal],
        [0.38, 0.07, 0x87533e],
        [0.43, 0.1, 0xc48760],
        [0.73, 0.14, 0xa05d44],
        [1, 0.26, 0xb57450],
      ]
    : [
        [0, 0, coal],
        [0.18, 0.03, 0x734332],
        [0.29, 0.06, 0x995238],
        [0.33, 0.065, 0xb98263],
        [0.48, 0.085, 0x8e5137],
        [0.51, 0.16, 0xd19569],
        [0.67, 0.12, 0x95533a],
        [0.74, 0.145, 0x773e2f],
        [0.81, 0.2, 0xb4714c],
        [0.86, 0.225, 0xd3a272],
        [1, 0.255, 0xaf7552],
      ]
  let last
  for (const [height, inset, col] of layers) {
    const ring = profile.map(([u, v, dx, dy]) => [
      x + u * (1 - inset + dx * 0.48 + R(-0.08, 0.024) * height),
      height ? h * (height + dy * height + R(-0.008, 0.008)) : -0.07,
      z + v * (1 - inset + dx * 0.48 + R(-0.08, 0.024) * height),
    ])
    if (last)
      for (let i = 0; i < ring.length; i++) {
        const next = (i + 1) % ring.length
        g.face(last[next], last[i], ring[i], ring[next], col)
      }
    last = ring
  }
  const centre = [x, h * 0.99, z]
  for (let i = 0; i < last.length; i++) {
    const next = (i + 1) % last.length
    g.face(last[next], last[i], centre, centre, [0xb7805a, 0xb27b52, 0xa9704d, 0xbd8462][i % 4])
  }
  for (let j = 0; j < (w + d) * (low ? 0.43 : 1.38); j++) {
    const b = R(0.08, 0.56),
      side = R() > 0.5 ? 1 : -1
    const horiz = R() * (w + d) < w
    g.box(
      x + (horiz ? R(-0.5, 0.5) * w : side * w * 0.51),
      0.01,
      z + (horiz ? side * d * 0.51 : R(-0.5, 0.5) * d),
      b,
      b * R(0.32, 1.08),
      b * 0.76,
      j % 3 ? 0x874931 : 0xc5865a,
      R(0, 3),
    )
  }
}

function relay(g, o, low) {
  const { x, z, w, d, h } = o
  g.box(x, 0, z, w, 0.24, d, concrete)
  g.box(x, 0.24, z, w - 0.24, h - 0.42, d - 0.24, zinc)
  g.box(x, h - 0.18, z, w + 0.18, 0.22, d + 0.18, iron)
  for (const sign of [-1, 1]) {
    g.box(x, h - 0.64, z + sign * (d / 2 - 0.1), w, 0.16, 0.12, yellow)
    g.box(x + sign * 0.81, 0.38, z + sign * (d / 2 - 0.1), 1.1, 2.16, 0.13, iron)
  }
  for (let k = 0; k < 6; k++) {
    const y = h + k * 1.44,
      r = 1.21 - k * 0.15,
      m = r - 0.15
    const shade = k % 2 ? bone : vermilion
    for (const dx of [-1, 1])
      for (const dz of [-1, 1]) {
        const u = [x + dx * r, y, z + dz * r]
        g.rod(u, [x + dx * m, y + 1.44, z + dz * m], 0.088, shade)
        const reverse = dx === dz
        g.rod(u, [x + (reverse ? -1 : 1) * dx * m, y + 1.44, z + (reverse ? 1 : -1) * dz * m], 0.055, shade)
        if (!low) g.rod(u, [x + (reverse ? -1 : 1) * dx * r, y, z + (reverse ? 1 : -1) * dz * r], 0.06, shade)
      }
  }
  g.box(x, h + 8.64, z, 1.35, 0.16, 1.35, iron)
  g.rod([x, h + 8.8, z], [x, h + 11, z], 0.074, bone)
  g.box(x, h + 11, z, 0.21, 0.23, 0.21, 0xff5039)
  for (const s of [-1, 1]) {
    const y = h + 6.1 + s * 0.78
    g.rod([x, y, z], [x + s * 1.01, y, z], 0.075, iron)
    g.rod([x + s * 0.72, y, z], [x + s * 1.19, y + 0.15, z + 0.1], 0.21, bone, 0.66, low ? 7 : 13)
    g.rod(
      [x + s * 1.2, y + 0.16, z + 0.1],
      [x + s * 1.16, y + 0.14, z + 0.1],
      0.66,
      concrete,
      0.22,
      low ? 7 : 13,
    )
  }
}

function crusher(g, o, R, low) {
  const { x, z, w, h, d } = o
  const X = (t) => x + (o.style ? -1 : 1) * w * t
  const a = X(-0.34),
    b = X(0.33),
    y = h - 0.66
  g.box(x, 0, z, w, 0.22, d, concrete)
  g.box(a, 0.22, z, w * 0.25, 1.48, d * 0.8, iron)
  g.box(a, 1.66, z, w * 0.27, 0.2, d * 0.86, yellow)
  // Feed hopper, flared lip and a broken heap of aggregate.
  g.rod([a, 1.83, z], [a, 3.4, z], 0.98, ochre, d * 0.4, 8)
  g.rod([a, 3.4, z], [a, 3.63, z], d * 0.416, yellow, d * 0.416, 8)
  for (let i = 0; i < (low ? 10 : 32); i++)
    g.box(
      a + R(-1, 1),
      3.23,
      z + R(-1.1, 1.1),
      R(0.4, 0.87),
      R(0.31, 0.8),
      R(0.4, 0.74),
      i % 2 ? 0x664738 : 0x885d44,
      R(-1, 1),
    )
  // Inclined conveyor with rollers, guards, trussed stringers and legs.
  const point = (p, dz, dy = 0) => [a + (b - a) * p, 1.26 + p * (y - 1.26) + dy, z + dz]
  g.face(point(0, -0.65), point(1, -0.65), point(1, 0.65), point(0, 0.65), coal)
  for (const side of [-1, 1]) {
    const offset = side * 0.72
    for (const dy of [0.12, -0.61]) g.rod(point(0, offset, dy), point(1, offset, dy), 0.12, yellow)
    for (let j = 0; j < 12; j++) {
      g.rod(
        point(j / 12, offset, j % 2 ? 0.12 : -0.61),
        point((j + 1) / 12, offset, j % 2 ? -0.61 : 0.12),
        0.071,
        ochre,
      )
      if (!low && side === 1) g.rod(point(j / 12, -0.73, 0.03), point(j / 12, 0.73, 0.03), 0.068, iron)
    }
    for (const p of [0.31, 0.65]) {
      const [x0, _, z0] = point(p, offset)
      g.rod([x0, 0.22, z0], point(p, offset), 0.135, iron)
    }
    for (const dir of [-1, 1]) {
      const base = b + dir * 1.61
      g.box(base, 0.22, z + side * 1.64, 0.21, y, 0.21, rust)
      g.rod([base, 0.22, z + side * 1.64], [b - dir * 1.61, y, z + side * 1.64], 0.086, iron)
    }
  }
  g.box(b, y - 0.21, z, 4.42, 0.31, 4.28, yellow)
  g.box(b, y, z, 3.46, 1.49, 3.52, zinc)
  g.box(b, y + 1.49, z, 3.89, 0.13, 3.8, iron)
  for (let i = -1; i <= 1; i++) g.box(b + i * 0.91, y + 0.49, z + 1.77, 0.76, 0.64, 0.09, coal)
  g.rod([b, y - 2.12, z], [b, y - 0.3, z], 0.61, ochre, 1.44, 9)
  if (!low) for (let j = 0; j < 14; j++) g.box(b + 1.72, 0.31 + j * 0.32, z, 0.12, 0.056, 0.76, yellow)
}

function scales(g, o) {
  const { x, z, w, d, h } = o
  g.box(x, 0, z, w, 0.3, d, concrete)
  g.box(x + 2.3, 0.26, z, 4.3, h - 0.4, d, 0x8c8573)
  g.box(x + 2.3, 1.29, z, 4.39, 1.03, d + 0.09, iron)
  for (let i = 0; i < 4; i++) g.box(x + 0.6 + i * 1.09, 1.29, z, 0.08, 1.08, d + 0.12, bone)
  g.box(x + 2.3, h - 0.15, z, 4.7, 0.18, d + 0.45, coal)
  g.box(x, h, z, w, 0.26, d + 0.42, yellow)
  for (const dz of [-1.4, 1.4]) {
    g.box(x - 4.7, 0.23, z + dz, 0.22, h, 0.22, iron)
    g.box(x - 2.3, 1.14, z + dz, 4.56, 0.21, 0.2, bone)
    for (let k = 0; k < 6; k++) g.box(x - 4.16 + k * 0.75, 1.13, z + dz, 0.33, 0.23, 0.23, vermilion)
  }
  for (let j = 0; j < 10; j++) g.box(x - 4.7 + j, h + 0.26, z, 0.085, 0.075, d + 0.42, ochre)
}

export function quarryFeature(g, o, R, low) {
  switch (o.kind) {
    case 'bench':
      sandstone(g, o, R, low)
      break
    case 'crusher':
      crusher(g, o, R, low)
      break
    case 'mast':
      relay(g, o, low)
      break
    case 'scales':
      scales(g, o)
      break
    default:
      return false
  }
  return true
}
export function rim(g, R, low) {
  // The highwalls beyond the playable edge step upward to a distant skyline.
  for (const side of [-1, 1]) {
    for (let j = -7; j <= 7; j++) {
      sandstone(g, { x: j * 21, z: (104 + R(-3, 3)) * side, w: 21.5, d: 17, h: R(3.6, 9.2) }, R, low)
    }
    for (let j = -4; j <= 4; j++) {
      sandstone(g, { x: 147 * side, z: j * 24, w: 15, d: 24.4, h: R(3.4, 7.4) }, R, low)
    }
  }
}
