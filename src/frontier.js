// One coordinate system in metres for navigation, charts and the orthographic view.
export const halfX = 132,
  halfZ = 88,
  width = 2 * halfX,
  depth = 2 * halfZ
export const dimensions = width + ' × ' + depth + ' m'
export function expand(m) {
  const port = m.theater === 'river',
    pit = m.theater === 'quarry'
  m.tunnels = []
  if (!m.sites)
    m.sites = [
      [0, 0, '桥头路口'],
      [18, -61, '北侧粮站'],
      [-7, 60, '南线货场'],
    ]
  const rect = (x, z, w, d) => ({ x, z, w, d })
  const put = (kind, x, z, w, d, h, hp, style = 0) =>
    m.obstacles.push({ kind, ...rect(x, z, w, d), h, hp, style })
  for (const r of m.roads) {
    if (r.w >= 164) r.w = width + 2
    if (r.d >= 110) r.d = depth + 2
  }
  // The flank roads connect the rear belts to every old central lane.
  for (const i of [-1, 1]) {
    m.roads.push(rect(94 * i, 0, 5.8, depth), rect(0, i * (port ? 65 : 61), width, port ? 6 : 5))
    if (port) {
      m.bridges.push(rect(0, 65 * i, 19, 9))
      put('water', 0, 57.75 * i, 19, 5.5, 0, -1)
      put('water', 0, 78.75 * i, 19, 18.5, 0, -1)
    }
    for (const j of [-1, 1]) {
      const at = (kind, x, z, w, d, h, hp, style) => put(kind, i * x, j * z, w, d, h, hp, style)
      const strong = (x, z, w, d) =>
        pit
          ? at('bench', x, z, w, d, 3.8, -1)
          : port
            ? at('containers', x, z, w, d, 2.55, 135, i * j < 0 ? 1 : 0)
            : at('house', x, z, w, d, i * j < 0 ? 3.4 : 4.2, 220, i < 0 ? 1 : 2)
      // Discontinuous yards, reverse entrances and L-shaped trenches. Keep
      // the long road and a second vehicle-width gap open in each district.
      strong(111, 20 + 4 * i * j, 14, 9)
      strong(85, 43, 9, 12)
      strong(114, 73, 12, 8)
      strong(47, 75 + 2 * i * j, 14, 9)
      strong(72, port ? 55 : 73, 10, port ? 5 : 7)
      if (pit) at('bench', 23, 78, 18, 6, 4.2, -1)
      else if (port) at('tank', 28, 78, 9, 6, 4.5, 180, 0)
      else at('house', 18, 76, 10, 6, 3.3, 190, 1)
      at('wall', 104, 39, 0.45, 13, 1.6, 79)
      at('wall', 111, 45, 14, 0.45, 1.3, 75)
      at('bags', 86, 17, 0.85, 6, 0.82, 36)
      at('bags', 42, port ? 71 : 55, 5, 0.85, 0.82, 36)
      at('crate', 61, port ? 72 : 55, 2.5, 2, 1.4, 30)
      at('wall', 32, port ? 58 : 69, 10, 0.45, 1.48, 68)
      at('crate', 78, port ? 74 : 54, 2.5, 2, 1.4, 30)
      at('wall', 119, 8, 9, 0.5, 1.35, 70)
      m.trenches.push(
        rect(88 * i, 31 * j, 2.7, 12),
        rect(82 * i, 25 * j, 12, 2.7),
        rect(55 * i, 81 * j, 19, 2.5),
        rect(101 * i, 55 * j, 2.6, 9),
      )
      m.mud.push(
        rect(104 * i, 30 * j, 12, 7),
        rect(35 * i, 82 * j, 9, 8),
        rect(59 * i, (54 + (port ? 2 : 0)) * j, 8, 5),
      )
      for (const [x, z, r] of [
        [97, 20, 1.9],
        [38, 77, 2],
        [56, 65, 1.6],
        [115, 51, 2.4],
        [126, 11, 2],
        [65, 79, 1.8],
      ])
        m.craters.push({ x: i * x, z: j * z, r })
    }
  }
  // Cover beside each logistics installation, with clearance at the flag.
  for (const [x, z] of m.sites)
    if (Math.abs(z) > 50) {
      const sign = Math.sign(z)
      put('bags', x - 5, z + sign * 4.7, 4.5, 0.85, 0.88, 38)
      put('crate', x + 5, z - sign * 5, 2.4, 2, 1.36, 33)
      m.trenches.push(rect(x - 1, z + sign * 8.7, 8.3, 2.5))
    }
  return m
}
