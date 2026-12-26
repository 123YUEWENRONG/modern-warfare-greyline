// The open pit is cut into two offset runs of sandstone. Its benches block
// observation and movement. Every navigable floor stays at the same datum.
export const quarrySites = [
  [-2, 0, '中继塔台'],
  [23, -28, '碎石料场'],
  [7, 26, '南坡道口'],
]
export function quarry(stage) {
  const obstacles = []
  const place = (kind, x, z, w, d, h, hp, style = 0) => obstacles.push({ kind, x, z, w, d, h, hp, style })
  const bench = (x, z, w, d, h) => place('bench', x, z, w, d, h, -1)
  const wall = (x, z, w, d, h = 1.35) => place('wall', x, z, w, d, h, 68)
  const bags = (x, z, w, d) => place('bags', x, z, w, d, 0.83, 36)
  // Staggered cuts shelter the ore road to the north. Narrow infantry
  // gaps cut through to the central lane beside the broad western haul road.
  bench(-27, -12.6, 10, 10.8, 3.5)
  bench(-16, -15.2, 12, 11.4, 5.15)
  bench(-7, -17.7, 6, 8, 3.95)
  bench(7.6, -13, 10.2, 9, 3.7)
  bench(14.5, -15, 3.6, 5, 2.65)
  // South of the mast the cuts open the other way. A long, covered
  // crosscut and two trenches let infantry work between the haul roads.
  bench(-20.7, 15.4, 10.4, 9.2, 3.6)
  bench(-11.7, 13.5, 7.6, 8.8, 2.9)
  bench(16.6, 11.7, 12.4, 7, 4.8)
  bench(22.9, 16.7, 6.8, 3, 3.4)
  bench(34.7, 18, 5.4, 4.5, 2.7)
  bench(30.5, -16.5, 8, 7, 2.8)
  // The perimeter rim is broken up to preserve the two outer flanking routes.
  for (const s of [-1, 1]) {
    bench(s * 13, -48, 17, 10, 4.3)
    bench(s * 30, -49, 17, 8, 5.7)
    bench(s * 38, 49, 13, 10, 4.5)
    bench(s * 24.5, 47, 14, 14, 5.1)
    bench(s * 13, 49.5, 9, 9, 3.4)
    bench(s * 73.5, s * 18, 11, 19, 4.5)
    bench(s * 71, -s * 29.5, 15, 10, 3.3)
    place('factory', s * 53, -s * 43, 16, 9.5, 4.5, 290, s > 0 ? 1 : 0)
    place('tank', s * 52, s * 43, 11, 7, 4.8, 220)
    place('containers', s * 62, s * 13, 8, 4.8, 4.55, 154, s > 0 ? 0 : 1)
    wall(s * 53.2, -s * 12, 0.42, 10, 1.8)
    wall(s * 26, s * 4.8, 6, 0.43)
    bags(s * 67, -s * 7, 4.2, 0.88)
    bags(s * 39, -s * 24.6, 4, 0.88)
    place('crate', s * 33.8, -s * 5, 2, 1.9, 1.2, 34)
  }
  // Three landmarks sit beside the task anchors. Never place a collider
  // over the centre as it is also a valid route destination for a trailer.
  place('mast', -3.8, -6.45, 4.1, 3.8, 3.4, 212)
  place('crusher', 21.7, -37.8, 17.8, 5.8, 5.9, 315)
  place('scales', 6.7, 33.25, 10, 3.75, 3.1, 175)
  place('crusher', -29, 36.2, 15, 5.3, 5.6, 294, 1)
  place('containers', -21, -36.8, 8, 2.5, 2.5, 100)
  place('containers', 30, 31.7, 8, 2.5, 2.5, 97, 1)
  place('factory', -7, -35.8, 11, 8, 4.1, 260, 0)
  place('crate', 16.6, -23.1, 2.25, 1.8, 1.2, 38)
  place('crate', -14, 29.85, 2.4, 2.25, 1.2, 28)
  wall(-4.2, 6.4, 7, 0.45)
  wall(5.4, 6.8, 3.7, 0.45)
  wall(-35, 27, 0.45, 5.6, 1.7)
  wall(15.5, 31, 0.45, 6, 1.7)
  wall(36.8, -34.5, 8, 0.45)
  bags(7.2, -4.95, 3.9, 0.85)
  bags(-10.4, -5, 3.5, 0.85)
  bags(20.6, -33.1, 5, 0.85)
  bags(8.2, 20.8, 5.2, 0.85)
  bags(-24.9, -23.7, 5.2, 0.85)
  if (stage === 1) wall(24, -21, 4.7, 0.43)
  if (stage >= 2) bags(0, 30, 0.85, 3.5)
  const rects = (a) => a.map(([x, z, w, d]) => ({ x, z, w, d }))
  return {
    stage,
    theater: 'quarry',
    tunnels: [
      { id: 1, a: { x: -33.5, z: -15 }, b: { x: -2.7, z: -15 } },
      { id: 2, a: { x: -27, z: 14 }, b: { x: -6.8, z: 14 } },
      { id: 3, a: { x: 9, z: 12 }, b: { x: 24, z: 12 } },
    ],
    sites: quarrySites.map((s) => s.slice()),
    obstacles,
    roads: rects([
      [0, 0, 166, 7.6],
      [-37, -14, 6.5, 28],
      [-5, -28, 64, 6],
      [22, -19.5, 5.2, 17],
      [42, -31, 5.7, 47],
      [35.3, -28, 18, 6],
      [-29, 16, 5.15, 32],
      [5, 25.7, 68, 5.7],
      [1.5, 15, 5, 30],
      [42, 28, 6, 55],
    ]),
    trenches: rects([
      [-0.65, -16, 2.4, 13],
      [-5.25, -22.8, 11.6, 2.45],
      [-4.8, 14.8, 2.5, 8.5],
      [-10.9, 19.95, 11, 2.4],
      [15, 21.55, 6.15, 2.32],
      [24, -9, 7.4, 2.4],
      [-65, -15, 2.6, 9],
      [65, 24.2, 2.6, 12],
    ]),
    mud: rects([
      [11.5, -21.1, 6, 5.6],
      [31.4, -7.6, 8.8, 5.9],
      [-12.6, 24, 7.2, 7.3],
      [-32, 15.6, 8, 6.4],
      [13.9, 18.1, 7, 4.6],
      [-32, -34, 9, 6.8],
      [31, 38, 8, 6.6],
    ]),
    craters: [
      [-35, -4.2, 1.7],
      [-21, 2.8, 1.46],
      [-2.5, 3.4, 1.2],
      [10.6, 5.4, 1.32],
      [29, 1.4, 1.45],
      [-26, -29, 1.6],
      [11, -29.7, 1.65],
      [29, -22, 1.4],
      [-31, 21.5, 2.12],
      [-22.8, 27.3, 1.55],
      [11, 30.7, 1.43],
      [37.6, 23.2, 1.78],
      [-54, -19, 1.45],
      [54, 18, 2.2],
      [-49, 26, 1.75],
      [45, -22, 1.96],
      [-11, 37, 1.65],
      [5, -40, 1.98],
      [60, -1, 1.6],
      [-62, 4, 1.8],
    ].map(([x, z, r]) => ({ x, z, r })),
  }
}
