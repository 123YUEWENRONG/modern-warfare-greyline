import { yard } from './yard.js'
import { expand } from './frontier.js'
import { quarry } from './quarry.js'
// Metres, x east and z south. Shared between the renderer and the offline simulation.
export function makeMap(stage = 0, theater = 'village') {
  if (theater === 'yard') return yard(stage)
  return expand(coreMap(stage, theater))
}
function coreMap(stage, theater) {
  if (theater === 'quarry') return quarry(stage)
  const obstacles = [],
    craters = [],
    trenches = [],
    mud = []
  const put = (kind, x, z, w, d, h, hp = 100, style = 0) => obstacles.push({ kind, x, z, w, d, h, hp, style })
  const house = (x, z, w, d, h, style) => put('house', x, z, w, d, h, 240, style)
  const wall = (x, z, len, vertical = false, h = 1.35, style = 0) =>
    put('wall', x, z, vertical ? 0.38 : len, vertical ? len : 0.38, h, 66, style)
  const bags = (x, z, len, vertical = false) =>
    put('bags', x, z, vertical ? 0.85 : len, vertical ? len : 0.85, 0.85, 36)
  const crate = (x, z, w = 2, d = 1.5) => put('crate', x, z, w, d, 1.2, 28)
  if (theater === 'river') {
    // The quay is 19 metres wide. Navigability is the complement of the three
    // crossings. Water remains visible across the full length from the banks.
    const bridges = [0, -27, 27].map((z) => ({ x: 0, z, w: 19, d: z ? 10 : 13 }))
    for (let s of [-1, 1]) {
      put('water', 0, s * 43.5, 19, 23, 0, -1)
      put('water', 0, s * 14.25, 19, 15.5, 0, -1)
      // Waterfront and warehouses. The central lanes of all three crossings
      // remain clear for trailer-equipped vehicles.
      put('factory', s * 30.5, s * 14, 15, 10.5, 4.85, 325, 0)
      put('factory', s * 22.5, -s * 42, 19, 10, 5.5, 365, 1)
      put('factory', s * 52, s * 42, 21, 11, 4.2, 310, 0)
      put('tank', s * 52, -s * 42, 12, 8, 5.1, 235, 1)
      put('containers', s * 34, -s * 13, 8, 5, 4.6, 160, s < 0 ? 1 : 0)
      put('containers', s * 19, -s * 9, 7, 2.45, 2.5, 95, 1)
      put('containers', s * 16, s * 19, 8.4, 2.5, 2.5, 95, 0)
      put('containers', s * 73, s * 17, 8, 5, 4.6, 140, s < 0 ? 0 : 1)
      put('containers', s * 70, -s * 37, 8, 2.5, 2.5, 115, 0)
      // Two rusted lattice cranes with their jibs over the water.
      put('crane', s * 13, s * 38, 5.25, 5.25, 5, 260, s)
      put('crane', -s * 13, s * 14, 5, 5, 5, 260, -s)
      wall(26 * s, 5.8 * s, 7, false, 1.25)
      wall(38.8 * s, -15 * s, 12, true, 1.6)
      wall(34 * s, 32.9 * s, 11, false, 1.65)
      wall(12 * s, -20 * s, 5, false, 1.2)
      wall(71 * s, -6 * s, 7, false, 1.4)
      wall(21 * s, 15 * s, 7, true, 1.25)
      bags(s * 11.6, s * 4.5, 3.2, true)
      bags(s * 13, s * 30.4, 4)
      bags(s * 27, -s * 23.1, 3.5)
      bags(s * 39, -s * 4.9, 5)
      crate(16 * s, 11 * s, 2.3, 1.7)
      crate(36 * s, -s * 19, 2.1, 2.2)
      crate(33 * s, 22 * s, 1.6, 2.7)
      crate(-s * 31, 35 * s, 2.2, 2.5)
      crate(72 * s, -s * 18, 2.1, 1.5)
      trenches.push(
        { x: s * 37, z: -s * 40, w: 2.8, d: 10 },
        { x: s * 39, z: -s * 34, w: 8, d: 2.8 },
        { x: s * 65, z: -s * 15, w: 2.85, d: 17 },
        { x: s * 72, z: s * 34, w: 14, d: 2.7 },
      )
      mud.push(
        { x: s * 42, z: s * 13, w: 7, d: 14 },
        { x: s * 23, z: -s * 18, w: 9, d: 6 },
        { x: s * 60, z: s * 20, w: 14, d: 8 },
      )
    }
    for (const [x, z, r] of [
      [-17, 2.6, 1.9],
      [-31, -7, 1.4],
      [-42, -11, 1.7],
      [-24, -27, 1.55],
      [-33, -34, 2.1],
      [-51, 18, 2.15],
      [-39, 24, 1.5],
      [-70, 2, 1.65],
      [-49, 34, 1.8],
      [-31, 23, 1.9],
      [12.2, -3.6, 1.12],
      [34, 2, 1.75],
      [27, -30, 1.35],
      [52, -13, 1.9],
      [32, -21, 1.5],
      [57, 3, 2.1],
      [70, 26, 1.9],
      [22, 22, 1.8],
      [42, 30, 2],
      [18, 34, 1.7],
    ])
      craters.push({ x, z, r })
    if (stage === 1) {
      bags(18, -23.6, 4)
      wall(19, -32.5, 8)
      put('containers', -28, -33, 8, 2.5, 2.5, 110, 1)
    } else if (stage === 2) {
      bags(17, 23.5, 3.6)
      wall(30, 24.2, 4)
      put('containers', 25, 37, 8, 2.5, 2.5, 110, 1)
    }
    return {
      stage,
      theater,
      obstacles,
      craters,
      trenches,
      mud,
      bridges,
      sites: [
        [20, -65, '北岸泵站'],
        [23, 65, '南岸船坞'],
        [0, 0, '中央大桥'],
      ],
      roads: [
        { x: -42, z: 0, w: 5, d: 111 },
        { x: 42, z: 0, w: 5, d: 111 },
        ...bridges.map((b) => ({ x: 0, z: b.z, w: 166, d: b.d - 2.8 })),
      ],
    }
  }
  // Orchard hamlet, shelled out northern yard, grain depot and forester's cottage.
  house(-14, -13, 10, 7, 3.5, 0)
  house(9.4, -11, 7, 8.3, 2.4, 2)
  house(-22, 17, 9, 11, 4.35, 1)
  house(11.2, 13.9, 9.5, 6.4, 3.55, 0)
  house(-28, -26.4, 10, 7.6, 3.4, 0)
  house(-14, 31.5, 7.9, 7.5, 2.25, 2)
  house(32.5, -25.7, 11, 8, 4.2, 1)
  house(30.6, 27.9, 8, 7, 3, 0)
  house(-48, 32, 11, 8, 3.8, 0)
  house(48, -31, 9, 8, 3.8, 0)
  house(-55.3, -28, 6.6, 9.3, 2.7, 2)
  house(53, 33, 10, 8.4, 3.1, 2)
  for (const s of [-1, 1]) {
    wall(-6.2, s * 10.8, 7, true, 1.65, 1)
    wall(8.6, s * 5, 6.7, false, 1.15)
    wall(16.8, s * 10, 5, true, 1.35)
    wall(27.5, s * 6, 7.5, false, 1.3, 1)
    wall(-26.5, s * 6.7, 6.7, false, 1.25)
    wall(s * 18.8, -31.8, 9.8, false, 1.3, 1)
    wall(s * 19.6, 34.6, 7, false, 1.15)
    bags(s * 5.3, s * 2.6, 3.55, true)
    bags(s * 27.5, -s * 14, 4, true)
    bags(s * 11.4, -s * 23, 4)
    crate(s * 20.6, s * 4.4)
    crate(s * 32, -s * 9, 1.5, 1.3)
    crate(-s * 7.1, s * 18.4, 2.2, 1.6)
    crate(s * 53.9, s * 3.8, 2, 1.5)
    trenches.push(
      { x: s * 36, z: -s * 29, w: 2.4, d: 14 },
      { x: s * 31, z: -s * 36, w: 12, d: 2.15 },
      { x: s * 22.4, z: -s * 34, w: 2.4, d: 7.5 },
      { x: s * 22, z: s * 14, w: 2.5, d: 10 },
    )
    mud.push({ x: s * 29, z: s * 13, w: 13, d: 12 }, { x: -s * 12, z: s * 23, w: 16, d: 9 })
  }
  for (const [x, z, r] of [
    [-8, -3, 1.7],
    [-29, 3.6, 2.1],
    [-28, 13, 1.8],
    [-22, -14.4, 1.65],
    [-3.2, 16.7, 1.6],
    [14, 1.7, 1.35],
    [22.2, -11, 2.15],
    [30.2, -16, 1.6],
    [34, 4, 1.95],
    [-34, -10, 1.4],
    [12, 26, 2.2],
    [7, -32, 1.85],
    [-8, 8, 1.5],
    [23, 18, 1.5],
    [-15, 5, 1.25],
    [46, 14, 1.4],
    [-49, 21, 1.65],
    [53, -21, 2.4],
    [-44, -16, 2.3],
  ])
    craters.push({ x, z, r })
  if (stage === 1) {
    wall(-16.6, -20.4, 6)
    bags(14, -20.7, 3.75, true)
    wall(21.6, -24.6, 8.2)
    crate(8.4, 23.1)
  }
  if (stage >= 2) {
    wall(-14.1, 18.1, 4, true)
    bags(22.2, 24, 4)
    crate(22, -18)
    wall(6.1, 23, 6, true)
  }
  // Outlying shunting yards and field defence sites on the enlarged west and east flanks.
  for (const s of [-1, 1]) {
    house(67 * s, 38 * s, 9.8, 7, 3.2, 0)
    house(71 * s, -38 * s, 10, 7.2, 3.4, 1)
    house(43 * s, 47 * s, 9.5, 6.4, 3.5, 0)
    house(21 * s, -46 * s, 8.5, 7, 3.1, 2)
    wall(10.8 * s, 43 * s, 10, false, 1.38)
    wall(64 * s, -32.7 * s, 7, false, 1.51, 1)
    wall(77 * s, 11 * s, 11, true)
    bags(67 * s, 6 * s, 7)
    bags(57 * s, 42 * s, 6)
    crate(68 * s, -17 * s)
    crate(30 * s, 44 * s, 2.4, 1.8)
    trenches.push(
      { x: 70 * s, z: 19 * s, w: 2.6, d: 14 },
      { x: 65 * s, z: 25 * s, w: 8, d: 2.6 },
      { x: 11 * s, z: -45 * s, w: 2.7, d: 8 },
    )
    mud.push({ x: 59 * s, z: -19 * s, w: 7, d: 14 })
    for (const [x, z, r] of [
      [71, 4.6, 2.4],
      [65, -21, 1.8],
      [76, 29, 1.5],
      [10, 49, 2],
      [53, 38, 2],
    ])
      craters.push({ x: s * x, z: s * z, r })
  }
  return {
    stage,
    theater,
    obstacles,
    craters,
    trenches,
    mud,
    roads: [
      { x: 0, z: 0, w: 166, d: 7.1 },
      { x: 0, z: 0, w: 5.55, d: 111 },
    ],
  }
}
