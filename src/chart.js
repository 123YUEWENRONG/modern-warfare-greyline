import { width as mapWidth, depth as mapDepth } from './frontier.js'
import { friendly, hostile, paperColors } from './factions.js'
// Tactical chart. The map layer is rasterized only when its geometry or viewport changes.
// All overlays use the same full-extent world projection as click-to-focus in the HUD.
const W = 550,
  H = 340,
  WIDTH = mapWidth,
  DEPTH = mapDepth,
  TAU = 2 * Math.PI
const X = (x) => (x / WIDTH + 0.5) * W,
  Y = (z) => (z / DEPTH + 0.5) * H
const hot = '#ff903e'
const sites = [
  [0, 0, '桥头路口'],
  [18, -19, '北侧粮站'],
  [22, 20, '南线货场'],
]
const docks = [
  [0, 0, '中央大桥'],
  [20, -27, '北岸泵站'],
  [23, 27, '南岸船坞'],
]
export function objectives(sim) {
  if (sim.objectives?.length) return sim.objectives
  const list = sim.map.sites ?? (sim.map.theater === 'river' ? docks : sites)
  return list.map(([x, z, name], i) => ({ x, z, name, code: 'ABC'[i], label: ['通信', '补给', '退路'][i] }))
}
const cache = new WeakMap()
function ink(c) {
  function path(pts, stroke, w = 1, fill = null, dash = []) {
    c.beginPath()
    for (const [x, y] of pts) c.lineTo(x, y)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (stroke) {
      c.lineWidth = w
      c.strokeStyle = stroke
      c.setLineDash(dash)
      c.stroke()
      c.setLineDash([])
    }
  }
  function disc(x, y, r, fill, stroke, w = 1, dash = []) {
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (stroke) {
      c.lineWidth = w
      c.strokeStyle = stroke
      c.setLineDash(dash)
      c.stroke()
      c.setLineDash([])
    }
  }
  function box(x, y, w, h, fill, stroke, lw = 1) {
    if (fill) {
      c.fillStyle = fill
      c.fillRect(x, y, w, h)
    }
    if (stroke) {
      c.lineWidth = lw
      c.strokeStyle = stroke
      c.strokeRect(x, y, w, h)
    }
  }
  function text(s, x, y, col, size = 11, weight = 600, align = 'center', halo = null, mono = false) {
    c.font =
      weight +
      ' ' +
      size +
      'px ' +
      (mono ? 'Consolas,monospace' : '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif')
    c.textAlign = align
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    if (halo) {
      c.lineWidth = 3.8
      c.strokeStyle = halo
      c.strokeText(s, x, y)
    }
    c.fillStyle = col
    c.fillText(s, x, y)
  }
  const diamond = (x, y, r, fill, stroke, w) =>
    path(
      [
        [x, y - r],
        [x + r, y],
        [x, y + r],
        [x - r, y],
        [x, y - r],
      ],
      stroke,
      w,
      fill,
    )
  return { path, disc, box, text, diamond }
}

// Marching isolines from a smooth illustrative height field.
function contours(c, paper) {
  const n = 111,
    m = 69,
    h = new Float32Array(n * m)
  for (let j = 0; j < m; ++j)
    for (let i = 0; i < n; ++i) {
      h[i + j * n] =
        Math.cos(i * 0.091 + j * 0.05) * 2.41 +
        Math.sin(j * 0.165 - i * 0.073) * 1.9 +
        Math.cos(j * 0.09 + i * 0.17) * 1.8 +
        Math.sin(i * 0.34 + j * 0.18) * 0.4 +
        Math.cos(j * 0.34 - i * 0.23) * 0.29 +
        Math.sin(i * 0.93 + j * 0.81) * 0.07
    }
  for (let l = -16; l < 17; l++) {
    const level = l * 0.43
    c.beginPath()
    for (let j = 0; j < m - 1; ++j)
      for (let i = 0; i < n - 1; ++i) {
        const k = i + j * n,
          a = h[k],
          b = h[k + 1],
          d = h[k + n],
          e = h[k + n + 1]
        let first = true
        const point = (x, y) => {
          if (first) c.moveTo(x * 5, y * 5)
          else c.lineTo(x * 5, y * 5)
          first = !first
        }
        if (a > level !== b > level) point(i + (level - a) / (b - a), j)
        if (b > level !== e > level) point(i + 1, j + (level - b) / (e - b))
        if (e > level !== d > level) point(i + (level - d) / (e - d), j + 1)
        if (a > level !== d > level) point(i, j + (level - a) / (d - a))
      }
    c.strokeStyle = paper ? '#7259362c' : '#b8cc9f33'
    c.lineWidth = l % 4 === 0 ? 1.15 : 0.62
    c.stroke()
  }
}

function drawBase(c, map, mode) {
  const { path, box, text, disc } = ink(c)
  const paper = mode === 'report',
    mini = mode === 'mini',
    port = map.theater === 'river',
    pit = map.theater === 'quarry'
  let seed = 29475
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const outline = paper ? '#595540' : '#b2beac',
    dim = paper ? '#6c6147' : '#b2c2ae'
  box(0, 0, W, H, paper ? '#e4dabc' : pit ? '#493d33' : '#283433')
  const shade = c.createRadialGradient(250, 151, 20, 272, 162, 340)
  shade.addColorStop(0, paper ? '#faf3d652' : pit ? '#cd977652' : '#7d918238')
  shade.addColorStop(1, paper ? '#74513230' : '#03101286')
  box(0, 0, W, H, shade)
  // Surveyed parcels, tree belts and track marks.
  if (!mini) {
    if (!port && !pit)
      for (const s of [-1, 1]) {
        for (const [x, z, w, d, angle] of [
          [43, 14, 25, 13, -0.04],
          [37, -17, 16, 10, 0.1],
          [52, 39, 42, 12, -0.05],
          [14, -25, 12, 15, 0.05],
          [55, -20, 9, 18, 0.07],
          [19, 32, 11, 16, -0.04],
        ]) {
          c.save()
          c.translate(X(x * s), Y(z))
          c.rotate(angle)
          let a = (w * W) / WIDTH,
            b = (d * H) / DEPTH
          box(-a / 2, -b / 2, a, b, paper ? '#91764013' : '#a6ab8010', paper ? '#8f7b5435' : '#c8d49434')
          for (let j = -b / 2 + 3; j < b / 2; j += 3.1)
            path(
              [
                [-a / 2, j],
                [a / 2, j],
              ],
              paper ? '#92784f22' : '#c8d49418',
              0.8,
            )
          c.restore()
        }
        for (const [x, z, n, dir] of [
          [47, -7, 13, 0],
          [31, 23, 14, 0],
          [9, 23, 7, 1],
          [16, -38, 21, 0],
          [53, 17, 10, 1],
          [40, -30, 10, 0],
        ]) {
          for (let j = 0; j < n; ++j) {
            const dx = X(x * s) - (dir ? 0 : j * 6) * s + rnd() * 4,
              dy = Y(z) + (dir ? j * 6 : 0) + rnd() * 4
            disc(
              dx,
              dy,
              1.9 + rnd() * 2.4,
              paper ? '#5060441e' : '#8eaa7635',
              paper ? '#4f614537' : '#a8c08240',
              0.6,
            )
          }
        }
      }
    if (pit) {
      // Quarry flats retain the cut marks and spoil fans of each bench.
      for (const o of map.obstacles.filter((o) => o.kind === 'bench')) {
        const a = (o.w * W) / WIDTH,
          b = (o.d * H) / DEPTH,
          x = X(o.x),
          y = Y(o.z)
        for (let i = 1; i <= 4; i++) {
          const w = a / 2 + i * 3,
            h = b / 2 + i * 2
          path(
            [
              [x - w, y - h + 6],
              [x - w + 5, y - h],
              [x + w - 6, y - h],
              [x + w, y - h + 6],
              [x + w, y + h - 6],
              [x + w - 7, y + h],
              [x - w + 4, y + h],
              [x - w, y + h - 6],
              [x - w, y - h + 6],
            ],
            paper ? '#80512d4e' : '#f2b36c41',
            0.84,
          )
        }
      }
    } else contours(c, paper)
    for (let i = 0; i < 5600; i++) box(rnd() * W, rnd() * H, 1, 0.9, rnd() < 0.5 ? '#030b0b1d' : '#fffde720')
  }
  // The river is permanent. Draw the bridge decks over the channel so the
  // gaps in the collision graph correspond exactly to the visible crossings.
  if (port) {
    const span = map.bridges?.[0]?.w ?? 19
    const x = X(-span / 2),
      a = X(span / 2) - x
    box(x, 0, a, H, paper ? '#90b5b5' : '#124568', paper ? '#476f76' : '#92bec9', 1.4)
    for (const s of [-1, 1]) {
      const bank = X((span / 2) * s)
      box(bank - 1.5, 0, 3, H, paper ? '#bfb699' : '#88978d')
      box(bank - 4 * s, 0, 1, H, paper ? '#dbe2d0' : '#659aba')
    }
    if (!mini)
      for (let i = 0; i < 90; i++) {
        const bx = x + 6 + rnd() * (a - 12),
          by = rnd() * H
        path(
          [
            [bx, by],
            [bx - 0.5, by + 4],
            [bx + 0.8, by + 7 + rnd() * 8],
          ],
          paper ? '#e0eadc77' : '#a3dcef4d',
          0.65,
        )
      }
  }
  for (const o of map.mud || []) {
    const x = X(o.x - o.w / 2),
      y = Y(o.z - o.d / 2),
      a = (o.w * W) / WIDTH,
      b = (o.d * H) / DEPTH
    box(x, y, a, b, paper ? '#8e753b2a' : '#a1894250')
    if (!mini)
      for (let j = 2; j < b; j += 3.7)
        path(
          [
            [x, y + j],
            [x + a, y + j],
          ],
          paper ? '#91794433' : '#ad9a5d6a',
          0.7,
          null,
          [3, 2],
        )
  }
  // Roads, demolished buildings, shell craters and trenches.
  for (const { x, z, w, d } of map.roads || []) {
    const a = (w * W) / WIDTH,
      b = (d * H) / DEPTH
    box(
      X(x) - a / 2,
      Y(z) - b / 2,
      a,
      b,
      paper ? '#d1c39e' : pit ? '#806955' : '#49514b',
      paper ? '#837c6690' : '#aeb8a280',
      0.9,
    )
  }
  for (const o of map.bridges || []) {
    const x = X(o.x - o.w / 2),
      y = Y(o.z - o.d / 2),
      a = (o.w * W) / WIDTH,
      b = (o.d * H) / DEPTH
    box(x, y, a, b, paper ? '#afa88f' : '#73786d')
    for (const by of [y, y + b]) {
      path(
        [
          [x - 1, by],
          [x + a + 1, by],
        ],
        paper ? '#686250' : '#cfdbbc',
        1.4,
      )
      for (const bx of [x - 1, x + a + 1]) box(bx - 1.3, by - 1.3, 2.6, 2.6, paper ? '#686250' : '#d8c691')
    }
    for (const bx of [x, x + a])
      path(
        [
          [bx, y],
          [bx, y + b],
        ],
        paper ? '#686250' : '#cfdbbc',
        1,
      )
  }
  for (const r of map.roads || []) {
    const points =
      r.w > r.d
        ? [
            [X(r.x - r.w / 2), Y(r.z)],
            [X(r.x + r.w / 2), Y(r.z)],
          ]
        : [
            [X(r.x), Y(r.z - r.d / 2)],
            [X(r.x), Y(r.z + r.d / 2)],
          ]
    path(points, paper ? '#6e654e90' : '#d6d2ae75', 0.85, null, [7, 4])
  }
  for (const z of map.rails || []) {
    for (const edge of [-0.85, 0.85])
      path(
        [
          [X(-92), Y(z + edge)],
          [X(92), Y(z + edge)],
        ],
        paper ? '#6f5a43' : '#d0c7ab',
        0.65,
      )
    path(
      [
        [X(-92), Y(z)],
        [X(92), Y(z)],
      ],
      paper ? '#65554494' : '#e0d2ad77',
      3.6,
      null,
      [0.8, 3],
    )
  }
  for (const t of map.trenches || []) {
    const a = (t.w * W) / WIDTH,
      b = (t.d * H) / DEPTH
    box(X(t.x) - a / 2, Y(t.z) - b / 2, a, b, paper ? '#918766' : '#1a2524', outline, 0.8)
    for (let i = 3; i < Math.max(a, b); i += 6) {
      if (a > b) box(X(t.x) - a / 2 + i, Y(t.z) - b / 2 - 2, 1, b + 4, dim + '91')
      else box(X(t.x) - a / 2 - 2, Y(t.z) - b / 2 + i, a + 4, 1, dim + '91')
    }
  }
  for (const t of map.craters || []) {
    disc(X(t.x), Y(t.z), t.r * 3.8, paper ? '#6858382b' : '#0a0d0c55', dim + '59', 0.9)
    disc(X(t.x) + 0.6, Y(t.z) + 0.5, t.r * 2.5, paper ? '#68583836' : '#0a0d0c47')
  }
  for (const o of map.obstacles || []) {
    if (o.kind === 'water') continue
    let a = (o.w * W) / WIDTH,
      b = (o.d * H) / DEPTH,
      x = X(o.x) - a / 2,
      y = Y(o.z) - b / 2
    if (!o.hp) {
      box(x, y, a, b, paper ? '#a7976d68' : '#15191568')
      if (!mini)
        for (let k = 0; k < Math.max(a, b); k += 2.1)
          box(x + rnd() * a - 1, y + rnd() * b - 1, 2, 2, paper ? '#6d664c7f' : '#b4a68b7f')
    } else if (o.kind === 'bench') {
      box(x + 2.4, y + 2.4, a, b, '#mapDepthb0859')
      const bevel = Math.min(a * 0.2, b * 0.2, 3.4)
      for (let i = 0; i < 3; i++) {
        const w = Math.min(a, b) * i * 0.11
        const l = x + w,
          r = x + a - w,
          t = y + w,
          u = y + b - w
        path(
          [
            [l, t + bevel],
            [l + bevel, t],
            [r - bevel, t],
            [r, t + bevel],
            [r, u - bevel],
            [r - bevel, u],
            [l + bevel, u],
            [l, u - bevel],
            [l, t + bevel],
          ],
          paper ? '#895e46' : '#efb392bd',
          0.9,
          (paper ? ['#ab8766', '#bb9876', '#c8ac86'] : ['#693e32', '#865239', '#a97550'])[i],
        )
      }
      if (!mini)
        for (let j = 3; j < a - 1; j += 4.5)
          path(
            [
              [x + j, y + b - 2],
              [x + j - 1.5, y + b + 1],
            ],
            paper ? '#74452999' : '#ffd6a6b0',
            1,
          )
    } else if (o.kind === 'crusher' || o.kind === 'mast' || o.kind === 'scales') {
      box(x + 2, y + 2, a, b, '#19100788')
      box(x, y, a, b, paper ? '#b0946d' : '#ae813b', paper ? '#6d503a' : '#fbda9c', 1.1)
      if (o.kind === 'crusher') {
        box(x + 2, y + 2, a * 0.24, b - 4, '#523e35')
        path(
          [
            [x + a * 0.26, y + b / 2],
            [x + a * 0.72, y + b / 2],
          ],
          '#3d342c',
          3.2,
        )
        disc(x + a * 0.84, y + b / 2, b * 0.34, '#745239', '#eed3a3', 1.2)
      } else if (o.kind === 'mast') {
        for (const i of [1, 4, 7]) disc(x + a / 2, y + b / 2, i, '#26150e55', '#f9db9b', 1)
      } else for (let j = 1; j < a - 4; j += 6) box(x + j, y + 1, 3, b - 2, '#443428')
    } else if (o.kind === 'tank') {
      box(x, y, a, b, paper ? '#b0a789' : '#58645e', dim, 0.85)
      for (const bx of [x + a * 0.26, x + a * 0.74]) {
        const r = Math.min(a * 0.205, b * 0.4)
        disc(bx + 1.5, y + b / 2 + 1.5, r, '#05090980')
        disc(bx, y + b / 2, r, paper ? '#d7d3bc' : '#7a8d86', outline, 1.2)
        if (!mini) disc(bx, y + b / 2, 1.4, outline)
      }
    } else if (o.kind === 'containers') {
      box(x + 1.8, y + 1.8, a, b, '#10171790')
      box(x, y, a, b, paper ? '#a99374' : o.style ? '#a46b4d' : '#597c82', paper ? '#786c54' : '#d0c2a2', 0.8)
      if (!mini) for (let j = 2; j < a - 1; j += 2.2) box(x + j, y + 1, 0.65, b - 2, '#e1d8b95f')
    } else if (o.kind === 'crane') {
      box(x, y, a, b, paper ? '#928157' : '#a78549', paper ? '#625332' : '#e2c48a', 1)
      path(
        [
          [x, y],
          [x + a, y + b],
          [x + a, y],
          [x, y + b],
          [x, y],
        ],
        paper ? '#dbcfb3' : '#f4d299',
        0.95,
      )
    } else if (o.kind === 'house' || o.kind === 'factory') {
      box(x + 2, y + 2, a, b, paper ? '#584e3950' : '#00000066')
      box(x, y, a, b, paper ? '#b3ac8e' : '#757d6f', paper ? '#746d50' : '#c0c9ad', 1.1)
      box(x + 3, y + 3, a - 6, b - 6, paper ? '#9f9679' : '#5c665c')
      if (!mini) {
        for (let i = 3; i < a - 3; i += 5)
          path(
            [
              [x + i, y + 3],
              [x + i, y + b - 3],
            ],
            dim + '59',
            0.8,
          )
        box(x + 5, y + b * 0.48, a - 10, 1, outline)
      }
    } else box(x, y, a, b, paper ? '#605d4e' : '#a3aca0')
  }
  const gridColor = paper ? '#453a2831' : '#ccd8ce27'
  const cols = mini ? 6 : 12,
    rows = mini ? 4 : 8
  for (let i = 1; i < cols; i++)
    path(
      [
        [(i * W) / cols, 0],
        [(i * W) / cols, H],
      ],
      gridColor,
      0.72,
    )
  for (let i = 1; i < rows; i++)
    path(
      [
        [0, (i * H) / rows],
        [W, (i * H) / rows],
      ],
      gridColor,
      0.72,
    )

  if (mini) return
  for (let i = 1; i < cols; i++) {
    text(String(i + 31), (i * W) / cols, 9, dim, 8, 500, 'center', null, true)
    for (let j = 1; j < rows; j++) {
      let x = (i * W) / cols,
        y = (j * H) / rows
      box(x - 2.4, y - 0.4, 4.8, 0.8, dim + '95')
      box(x - 0.4, y - 2.4, 0.8, 4.8, dim + '95')
    }
  }
  for (let i = 1; i < rows; i++) text(String(i + 49), 9, (i * H) / rows, dim, 8, 500, 'center', null, true)
  // Compass and metric scale.
  const north = paper ? '#403e33' : '#dae3d6',
    backing = paper ? '#e9dfc3' : '#222f30'
  const nx = W - 25
  text('N', nx, 20, north, 12, 700, 'center', backing, true)
  path(
    [
      [nx - 6, 51],
      [nx, 29],
      [nx + 6, 51],
      [nx, 47],
      [nx - 6, 51],
    ],
    north,
    1,
    backing,
  )
  path(
    [
      [nx, 29],
      [nx - 6, 51],
      [nx, 47],
    ],
    null,
    1,
    north,
  )
  for (let i = 0; i < 4; i++)
    box(20 + (i * W * 5) / WIDTH, H - 17, (W * 5) / WIDTH, 4, i % 2 ? backing : north, north, 0.85)
  for (const [i, s] of [
    [0, '0'],
    [2, '10'],
    [4, '20 m'],
  ])
    text(s, 20 + (i * W * 5) / WIDTH, H - 24, north, 9, 500, 'center', backing, true)
}

function drawBrief(c, sim) {
  const { box, disc, text, path, diamond } = ink(c)
  const port = sim.map.theater === 'river',
    base = X(sim.bases?.[0]?.x ?? (port ? -76 : -66)),
    dark = '#152325'
  const sites = objectives(sim)
  // Estimates of territorial control on the static briefing. Individual
  // enemy formations and the command link are never read by this layer.
  const front = []
  for (let i = 0; i <= H; i += 5)
    front.push([421 + Math.sin(i * 0.038) * 9 + Math.sin(i * 0.083) * 3 + Math.cos(i * 0.019) * 12, i])
  c.save()
  path([...front, [W, H], [W, 0]], null, 1, hostile + '20')
  c.clip()
  for (let i = -80; i < W; i += 8)
    path(
      [
        [i, H],
        [i + H, 0],
      ],
      hostile + '52',
      0.85,
    )
  c.restore()
  path(front, hostile + 'af', 1.6, null, [7, 4])
  const zone = []
  for (let i = 0; i <= H; i += 5) zone.push([base + 48 + Math.cos(i * 0.04) * 8 + Math.sin(i * 0.02) * 16, i])
  path([...zone, [0, H], [0, 0]], null, 1, friendly + '22')
  path(zone, friendly + 'a5', 1.35, null, [7, 4])

  if (sim.mode !== 'field') {
  // Functional links belong to the public briefing, never to unit intel.
  for (let i = 0; i < sites.length; i++) {
    const a = sites[i],
      b = sites[(i + 1) % sites.length]
    path(
      [
        [X(a.x), Y(a.z)],
        [X(b.x), Y(b.z)],
      ],
      '#1f201c9a',
      3.5,
    )
    path(
      [
        [X(a.x), Y(a.z)],
        [X(b.x), Y(b.z)],
      ],
      '#ffc38db5',
      1.6,
      null,
      [3, 4],
    )
  }
  // Emphasize the opening objective without locking either of the others.
  // River routes follow the bridge lanes.
  for (const o of sites) {
    const px = X(o.x),
      py = Y(o.z),
      d = Math.sign(o.z)
    const x = px - 34
    const pts =
      sim.map.theater === 'quarry' && d
        ? [
            [base + 16, H / 2 + 13 * d],
            [X(d < 0 ? -37 : -29), py],
            [x, py],
          ]
        : d
          ? [
              [base + 16, H / 2 + 13 * d],
              [base + 46, py],
              [x, py],
            ]
          : [
              [base + 28, H / 2],
              [x, H / 2],
            ]
    path(pts, '#15232578', 4.2)
    const first = o.code === (sim.sequence || 'ABC')[0]
    path(pts, first ? '#ffe09f' : friendly, first ? 2.7 : 1.6, null, first ? [12, 3] : [7, 6])
    path(
      [
        [x - 11, py - 5.5],
        [x + 1, py],
        [x - 11, py + 5.5],
        [x - 8, py],
        [x - 11, py - 5.5],
      ],
      friendly,
      1,
      friendly,
    )
  }
  }
  disc(base, H / 2, 23, '#391d22dc', friendly + 'c7', 1.2, [3, 3])
  box(base - 13, H / 2 - 8, 26, 16, dark, friendly, 2)
  path(
    [
      [base - 13, H / 2 - 8],
      [base + 13, H / 2 + 8],
    ],
    friendly,
    1.2,
  )
  path(
    [
      [base - 13, H / 2 + 8],
      [base + 13, H / 2 - 8],
    ],
    friendly,
    1.2,
  )
  text('我方集结区', base - 3, H / 2 + 42, friendly, 13, 700, 'center', dark)
  text('敌控预估', W - 58, H / 2 + 27, hostile, 13, 700, 'center', dark)
  diamond(W - 58, H / 2, 12, '#152d3a', hostile, 1.5)
  text('?', W - 58, H / 2 + 0.5, hostile, 14, 700, 'center', null, true)
  for (const o of sites) {
    const x = X(o.x),
      y = Y(o.z)
    if(sim.mode==='field') { diamond(x,y,7,'#243136','#a6afb2',1); text(o.name,x,y-18,'#a6afb2',13,600,'center',dark); continue }
    disc(x, y, 24, '#ff903e22', hot, 1.6, [5, 4])
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2
      path(
        [
          [x + Math.cos(a) * 20, y + Math.sin(a) * 20],
          [x + Math.cos(a) * 29, y + Math.sin(a) * 29],
        ],
        hot,
        1.5,
      )
    }
    diamond(x, y, 16, hot, '#ffd39b', 1.15)
    text(o.code, x, y + 0.5, '#20170e', 16, 800, 'center', null, true)
    const ly = y + (o.z < 0 ? -43 : 43)
    const label = o.label || ['通信', '补给', '退路']['ABC'.indexOf(o.code)]
    const width = 15 + o.name.length * 13 + label.length * 11
    box(x - width / 2, ly - 11, width, 22, '#151f1ff0', hot + 'bb', 1)
    text(o.name, x - width / 2 + 5, ly, '#ffb578', 13, 700, 'left')
    text(label, x + width / 2 - 5, ly, '#fff5dc', 11, 600, 'right')
  }
}

function drawMini(c, sim, data, bg) {
  const { disc, diamond, box, path, text } = ink(c)
  const sites = objectives(sim)
  const fog = data.fog !== false
  if (fog && data.shade !== false) {
    if (!bg.veil) {
      const buf = document.createElement('canvas')
      buf.width = 2 * WIDTH
      buf.height = 2 * DEPTH
      bg.veil = buf.getContext('2d')
    }
    const f = bg.veil
    f.globalCompositeOperation = 'copy'
    f.fillStyle = '#061317ab'
    f.fillRect(0, 0, 2 * WIDTH, 2 * DEPTH)
    f.globalCompositeOperation = 'destination-out'
    for (const u of sim.units || []) {
      if (u.side || !u.n || u.disabled || u.wreck || u.transit) continue
      const r = (u.sight || (u.role === 'scout' ? 36 : u.role === 'hq' ? 16 : 23)) * 2,
        x = WIDTH + u.x * 2,
        y = DEPTH + u.z * 2
      const grad = f.createRadialGradient(x, y, 0, x, y, r)
      grad.addColorStop(0, '#fff')
      grad.addColorStop(0.52, '#ffffffee')
      grad.addColorStop(1, '#fff0')
      f.fillStyle = grad
      f.fillRect(x - r, y - r, 2 * r, 2 * r)
    }
    c.drawImage(f.canvas, 0, 0, W, H)
  }
  if (data.corners?.length >= 3) {
    const pts = data.corners.map((p) => [X(p.x), Y(p.z)])
    path([...pts, pts[0]], '#f8f9e9', 3, '#fffce614')
  }
  for (const { color = friendly, points } of data.routes || []) {
    if (!points?.length) continue
    const line = points.map((p) => [X(p.x), Y(p.z)])
    path(line, '#101b20a0', 5.5)
    path(line, color, 3, null, [10, 5])
    disc(...line.at(-1), 7, '#182527', color, 2.7)
  }
  for (let i = 0; i < sites.length; i++) {
    const a = sites[i],
      b = sites[(i + 1) % sites.length]
    if (a.online && b.online)
      path(
        [
          [X(a.x), Y(a.z)],
          [X(b.x), Y(b.z)],
        ],
        friendly + 'af',
        2.4,
        null,
        [4, 5],
      )
  }
  for (const o of sites) {
    const x = X(o.x),
      y = Y(o.z),
      color = o.blocked ? '#d1a6ff' : o.online || o.taken ? friendly : hot
    if(sim.mode==='field') { diamond(x,y,6,'#243136','#a6afb2',1); text(o.name,x,y-18,'#a6afb2',12,500,'center','#111b1d'); continue }
    disc(x, y, 25, color + '18', color, 2.6, [6, 4])
    const state = o.status || o.label
    if (state) text(state, x + 14, y - 32, color, 17, 700, 'left', '#111b1d')
    text(o.code, x, y - 32, color, 23, 800, 'center', '#111b1d', true)
  }
  const g = sim.orders?.[0]?.goal
  if (g && !data.routes?.length && sites.every((o) => Math.hypot(o.x - g.x, o.z - g.z) > 2))
    diamond(X(g.x), Y(g.z), 11, '#202c2d', friendly, 3)
  // The visibility contract is fail-closed. Old reports and remembered contacts
  // inform the autonomous simulation, but never bypass the player's current LOS.
  for (const u of sim.units || []) {
    if (!u.n || u.wreck || u.disabled || (u.side && fog && !data.visible?.(u))) continue
    const x = X(u.x),
      y = Y(u.z),
      color = u.side ? hostile : friendly
    if (data.selected === u.id) disc(x, y, 13, null, '#fff', 3)
    if (u.role === 'hq') box(x - 7, y - 7, 14, 14, color, '#15201f', 2.5)
    else if (u.side) diamond(x, y, 8, color, '#121917', 2)
    else if (u.role === 'supply') {
      disc(x, y, 8, '#142528', '#f5ce73', 1.8)
      box(x - 5, y - 1.5, 10, 3, '#f5ce73')
      box(x - 1.5, y - 5, 3, 10, '#f5ce73')
    } else disc(x, y, u.role === 'apc' ? 7 : 5.8, color, '#121917', 1.7)
  }
}

function drawReport(c, sim, data) {
  const { disc, diamond, text, box, path } = ink(c)
  const limit = data.until ?? Infinity
  const selected = data.selected
  const paper = '#eee5cc',
    [ally, enemy] = paperColors
  // A scrubbed report reads the last completed sample. Do not fall back to
  // the final network state when replaying an earlier part of the operation.
  const history = data.history ?? []
  let frame = history.length ? undefined : data.nodes
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].t <= limit) {
      frame = history[i].nodes
      break
    }
  }
  const sites = objectives(sim).map((o) => {
    const state = frame?.find((n) => n.code === o.code) || (history.length ? {} : o)
    const color = state.blocked ? '#643e83' : state.online ? ally : state.taken ? '#1c6952' : '#75411c'
    return { x: X(o.x), y: Y(o.z), code: o.code, name: o.name, state, color }
  })
  for (let i = 0; i < sites.length; i++) {
    const a = sites[i],
      b = sites[(i + 1) % sites.length]
    if (a.state.online && b.state.online)
      path(
        [
          [a.x, a.y],
          [b.x, b.y],
        ],
        ally,
        2.8,
        null,
        [3, 4],
      )
    if(sim.mode==='field') diamond(a.x,a.y,6,'#243136','#a6afb2',1)
    else disc(a.x, a.y, 25, a.color + '1f', a.color, 1.3, [4, 3])
  }
  let label
  const trails = [...(data.trails || [])].sort(
    (a, b) => Number(a.id === selected) - Number(b.id === selected),
  )
  for (const tr of trails) {
    const pts = tr.path.filter((p) => (p.t ?? 0) <= limit).map((p) => [X(p.x), Y(p.z)])
    if (!pts.length) continue
    const emph = tr.id === selected,
      col = tr.side ? enemy : ally
    c.globalAlpha = emph ? 1 : selected != null ? 0.23 : 0.64
    if (emph) path(pts, paper, 5)
    path(pts, col, emph ? 2.7 : 1.55, null, tr.side ? [5, 3] : [])
    const [x, y] = pts[pts.length - 1]
    disc(...pts[0], 2.6, paper, col, 1.1)
    if (tr.side) diamond(x, y, emph ? 6 : 4, col, paper, 1)
    else disc(x, y, emph ? 5 : 3.5, col, paper, 1)
    if (emph) label = [tr.name, x, y, col]
  }
  c.globalAlpha = 1
  for (const u of sim.casualties || []) {
    if ((u.at ?? u.time ?? u.t ?? 0) > limit) continue
    const x = X(u.origin?.x ?? u.x),
      y = Y(u.origin?.z ?? u.z),
      col = u.side ? enemy : ally
    c.save()
    c.translate(x, y)
    if (u.dead && (u.diedAt ?? 0) <= limit) c.rotate(Math.PI / 4)
    disc(0, 0, 5.3, paper + 'eb')
    box(-4.4, -1, 8.8, 2, col)
    box(-1, -4.4, 2, 8.8, col)
    c.restore()
  }
  // Keep functional state legible over the accumulated movement trails.
  for (const { x, y, code, name, state, color } of sites) {
    const ly = y + (y > H / 2 ? 36 : -36)
    diamond(x, y, 10, paper, color, 1.5)
    text(code, x, y + 0.5, color, 11, 700, 'center', null, true)
    const details = [...new Set([state.label, state.status].filter(Boolean))].join(' · ')
    if (details) {
      const w = 18 + name.length * 12 + details.length * 11
      box(x - w / 2, ly - 9, w, 18, paper + 'ed', color + '90')
      text(name, x - w / 2 + 6, ly, color, 12, 700, 'left')
      text(details, x + w / 2 - 6, ly, color, 11, 700, 'right')
    } else text(name, x, ly, color, 12, 700, 'center', paper)
  }
  if (label) {
    let [name, x, y, col] = label
    text(name, Math.min(W - 37, Math.max(37, x)), y < 34 ? y + 16 : y - 18, col, 13, 700, 'center', paper)
  }
  box(W - 220, H - 34, 207, 23, paper + 'df', '#71644460')
  path(
    [
      [W - 209, H - 22],
      [W - 189, H - 22],
    ],
    ally,
    2,
  )
  text('我方', W - 172, H - 22, ally)
  path(
    [
      [W - 149, H - 22],
      [W - 129, H - 22],
    ],
    enemy,
    2,
    null,
    [5, 3],
  )
  text('敌方', W - 111, H - 22, enemy)
  text('＋ 伤   × 亡', W - 55, H - 22, '#4e4536', 11)
}

export function chart(el, mode, sim, data = {}) {
  if (!el || !sim?.map || !el.clientWidth || !el.clientHeight) return
  const scale = Math.min(window.devicePixelRatio || 1, 3)
  const w = Math.round(el.clientWidth * scale),
    h = Math.round(el.clientHeight * scale)
  if (el.width !== w) el.width = w
  if (el.height !== h) el.height = h
  let bg = cache.get(el)
  const broken = sim.map.obstacles?.reduce((n, o) => n + Number(o.hp === 0), 0)
  if (!bg || bg.map !== sim.map || bg.mode !== mode || bg.w !== w || bg.h !== h || bg.broken !== broken) {
    const buf = document.createElement('canvas')
    buf.width = w
    buf.height = h
    const c = buf.getContext('2d')
    c.scale(w / W, h / H)
    drawBase(c, sim.map, mode)
    bg = { map: sim.map, mode, w, h, broken, buf }
    cache.set(el, bg)
  }
  const ctx = el.getContext('2d')
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(bg.buf, 0, 0)
  ctx.scale(w / W, h / H)
  if (mode === 'brief') drawBrief(ctx, sim)
  else if (mode === 'mini') drawMini(ctx, sim, data, bg)
  else if (mode === 'report') drawReport(ctx, sim, data)
  ctx.restore()
}
