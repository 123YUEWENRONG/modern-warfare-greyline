// Song Cape is its own map. Parked wagons are solid, destructible cover.
// The track bed stays passable at grade even after a train is destroyed.
export function yard(stage) {
  const rails = [-35, -25, 14, 23, 33]
  const obstacles = []
  const add = (kind, x, z, w, d, h, hp, style = 0) => obstacles.push({ kind, x, z, w, d, h, hp, style })
  const hut = (x, z, w, d, style = 0) => add('factory', x, z, w, d, 5, 250, style)
  const wall = (x, z, w, d) => add('wall', x, z, w, d, 1.52, 78)
  const sand = (x, z, w, d) => add('bags', x, z, w, d, 0.87, 40)
  const rects = (rs) => rs.map(([x, z, w, d]) => ({ x, z, w, d }))
  for (const [i, line] of [
    [-58, -45, -17, 11, 24, 62],
    [-29, 6, 19, 43],
    [-61, -33, -20, 12, 25, 57],
    [-48, -35, -6, 18, 43],
    [-60, -19, 7, 20, 54],
  ].entries())
    for (const [j, x] of line.entries()) add('wagon', x, rails[i], 11.7, 3, 3.65, 118, (i + j) % 3)
  // A signal cabin, the north transshipment apron and the ambulance siding.
  hut(6, -9, 12, 6)
  hut(-33, -7.7, 15, 7, 1)
  hut(34, 5.8, 14, 6.4, 1)
  hut(40, -57, 18, 11)
  hut(-23, -53, 14, 8, 1)
  hut(-29, 53, 16, 8)
  hut(23, 52, 19, 7, 1)
  hut(49, 66, 12, 10)
  add('mast', -10, -6, 3.9, 3.5, 3.4, 195)
  add('tank', -55, 55, 11, 7, 5, 220)
  add('tank', -53, -55, 11, 7, 5, 220)
  for (const [x, z] of [
    [-4, -53],
    [16, -47],
    [9, -66],
    [-11, 64],
    [1, 49],
    [36, 44],
    [-43, 43],
    [24, -11],
    [-61, -13],
    [63, -11],
  ])
    add('containers', x, z, 7.7, 2.65, 2.7, 106)
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      hut(87 * s, 47 * t, 9, 13, 1)
      hut(111 * s, 69 * t, 15, 10)
      add('house', 104 * s, 8 * t, 9, 6, 3.7, 204, 1)
      add('containers', 101 * s, 27 * t, 7.5, 3.1, 2.6, 101)
      wall(75 * s, 39 * t, 9, 0.42)
      wall(37 * s, 73 * t, 0.45, 9)
      wall(119 * s, 31 * t, 0.45, 14)
      sand(54 * s, 6 * t, 4, 0.8)
      sand(81 * s, 12 * t, 0.72, 6)
      sand(12 * s, 76 * t, 5, 0.82)
      add('crate', 90 * s, 66 * t, 3, 2, 1.65, 36)
    }
    wall(22 * s, -17, 13, 0.42)
    wall(19 * s, 41, 8, 0.42)
    wall(50 * s, 20, 0.4, 7)
    wall(80 * s, -64, 10, 0.45)
    sand(10 * s, 7, 5, 0.8)
    sand(29 * s, -47, 0.8, 4.8)
    sand(32 * s, 60, 4, 0.8)
    sand(11 * s, 54, 0.84, 5)
  }
  if (stage > 0) sand(-17, -3, 4, 0.9)
  if (stage === 2) wall(24, -67, 11, 0.42)
  return {
    theater: 'yard',
    stage,
    rails,
    obstacles,
    tunnels: [],
    sites: [
      [-4, 1, '信号楼'],
      [21, -56, '北仓月台'],
      [-6, 55, '南线站台'],
    ],
    roads: rects([
      [0, 0, 266, 5.4],
      [-74, 0, 7, 178],
      [71, 0, 6, 178],
      [0, -72, 268, 5.8],
      [0, 70, 268, 5.5],
      [-38, -41, 73, 4.9],
      [1, 61, 139, 4.7],
      [-96, 0, 4, 178],
      [96, 0, 4, 178],
      [0, -53, 5, 42],
    ]),
    trenches: rects([
      [-41, -23, 2.4, 15],
      [33, -31, 2.4, 17],
      [34, 26, 2.3, 14],
      [-12, 21, 2.3, 14],
      [-39, 56, 2.5, 14],
      [45, -44, 14, 2.4],
      [-20, 5, 11, 2.5],
      [24, -5, 11, 2.5],
      [-16, -63, 11, 2.4],
      [62, 50, 2.4, 19],
    ]),
    mud: rects([
      [8, 42, 10, 6],
      [-32, -65, 9, 6],
      [48, -18, 8, 6],
      [-45, 31, 8, 6],
      [82, 27, 6, 7],
    ]),
    craters: [
      [-31, -13, 1.8],
      [14, 6, 1.42],
      [-9, 38, 2.1],
      [12, -43, 1.7],
      [4, -20, 2.15],
      [44, 29, 1.45],
      [-41, 7, 1.6],
      [-57, -40, 1.5],
      [52, -70, 1.8],
      [-9, -33, 1.3],
    ].map(([x, z, r]) => ({ x, z, r })),
  }
}
export function trackBed(map, rect, line, R) {
  for (const z of map.rails) {
    rect(0, z, 185, 5.7, '#3b3c39ac')
    for (let x = -92; x < 92; x += 0.73) {
      rect(x, z, 0.24, 2.78, R() < 0.5 ? '#403a32' : '#503f32')
      for (const k of [-1, 1]) rect(x, z + k * R(1.6, 2.5), R(0.25, 0.8), R(0.2, 0.6), '#2927246e')
    }
    for (const k of [-1, 1]) {
      line(-92, z + 0.83 * k, 92, z + 0.83 * k, 0.27, '#271f1c')
      line(-92, z + 0.83 * k, 92, z + 0.83 * k, 0.12, '#afa391')
    }
    for (const x of [-74, 71]) {
      for (let i = -3; i <= 3; i++) rect(x + i * 0.88, z, 0.66, 1.36, '#7d725f')
      for (const k of [-1, 1]) rect(x, z + k * 2.8, 6.8, 0.22, '#e3ae55')
    }
  }
}
export function wagon(g, o, low) {
  const { x, z, w, d, style } = o
  const steel = 0x323532,
    highlight = 0xad9b79,
    side = [0x944832, 0x3d6461, 0x78603e][style]
  const box = (dx, y, dz, a, b, c, color) => g.box(x + dx, y, z + dz, a, b, c, color)
  box(0, 0.64, 0, w, 0.36, d, steel)
  box(0, 0.97, 0, w - 0.3, 2.31, d - 0.12, side)
  box(0, 3.24, 0, w - 0.18, 0.25, d, 0x666560)
  box(0, 3.49, 0, w - 0.2, 0.14, 2.38, 0x89877b)
  for (const k of [-1, 1]) {
    box(k * 3.73, 0.04, 0, 2.84, 0.7, 2.3, 0x1d2121)
    box(0, 1.11, k * 1.46, 2.21, 2.09, 0.08, 0x333b39)
    box(0, 1.16, k * 1.51, 1.93, 1.95, 0.09, side)
    box(0, 1.22, k * 1.57, 0.07, 1.84, 0.08, steel)
    for (let i = -5; i <= 5; i++) {
      if (!i) continue
      box(i * 1.106, 0.98, k * 1.47, 0.095, 2.23, 0.1, steel)
    }
    for (const n of [-1, 1]) box(n * 4.8, 1.43, k * 1.47, 0.78, 0.29, 0.05, highlight)
    if (low) continue
    box(k * 5.7, 0.38, 0, 0.16, 0.44, 1.46, 0x20201f)
    for (const i of [-4.6, -2.85, 2.85, 4.6]) {
      g.rod([x + i, 0.42, z + k * 0.82], [x + i, 0.42, z + k * 1.26], 0.416, steel, 0.416, 12)
      g.rod([x + i, 0.42, z + k * 1.24], [x + i, 0.42, z + k * 1.32], 0.154, 0x655846, 0.154, 8)
    }
    for (let i = 0; i < 7; i++) box(k * 5.78, 1.04 + i * 0.31, 0.7, 0.11, 0.06, 0.62, highlight)
    for (const dz of [0.42, 0.98]) box(k * 5.78, 1, dz, 0.09, 2.3, 0.056, steel)
    for (let i = 1; i < 7; i++) box(k * i * 0.8, 3.6, 0, 0.075, 0.075, 2.4, 0x555954)
  }
}
