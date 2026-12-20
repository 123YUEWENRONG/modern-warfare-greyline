import { clamp, dist, live } from './world.js'
import { pct, names } from './ui.js'
const blue = '#8fdbfb',
  red = '#ff836b',
  white = '#f3f2df',
  gold = '#ffaf51',
  ink = '#0a151adc'
export function plot(b) {
  const { s, world: w, ctx: c } = b,
    W = w.w,
    H = w.h,
    unitScale = clamp(W / 1340, 0.82, 1.18),
    sheet = b.layer
  const pr = (p, y = 0) => w.project(p, y)
  c.clearRect(0, 0, W, H)
  b.hits = []
  if (b.hide) return
  function line(pts, col, width = 1, dash = [], fill) {
    c.lineWidth = width
    c.setLineDash(dash)
    c.strokeStyle = col
    c.beginPath()
    for (const p of pts) c.lineTo(p.x, p.y)
    if (fill) {
      c.closePath()
      c.fillStyle = fill
      c.fill()
    }
    c.stroke()
    c.setLineDash([])
  }
  function disc(p, r, col, width = 1, fill, dash = []) {
    const pts = []
    for (let i = 0; i <= 80; i++)
      pts.push(pr({ x: p.x + Math.cos((i * Math.PI) / 40) * r, z: p.z + Math.sin((i * Math.PI) / 40) * r }))
    line(pts, col, width, dash, fill)
  }
  function label(x, y, text, col = white, sz = 12) {
    c.font = '600 ' + sz + 'px sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    let l = c.measureText(text).width + 12
    c.fillStyle = ink
    c.fillRect(x - l / 2, y - sz / 2 - 4, l, sz + 8)
    c.fillStyle = col
    c.fillText(text, x, y)
  }
  const edge = [
    { x: -82, z: -55 },
    { x: 82, z: -55 },
    { x: 82, z: 55 },
    { x: -82, z: 55 },
    { x: -82, z: -55 },
  ]
  line(
    edge.map((p) => pr(p)),
    white + '7f',
    1,
    [9, 6],
  )
  if (sheet === 'cost') {
    for (let x = -82; x < 82; x += 4)
      for (let z = -55; z < 55; z += 4) {
        if (w.fog && !w.inSight({ x: x + 2, z: z + 2 })) continue
        let risk = s.nav.cost(x, z, 0),
          color = risk > 0.58 ? '#f2563d' : risk > 0.32 ? '#f8b76c' : '#77c6d8'
        line(
          [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 4],
          ].map(([a, d]) => pr({ x: x + a, z: Math.min(55, z + d) })),
          ink.slice(0, 7) + '22',
          0.6,
          [],
          color + (risk > 0.58 ? '85' : '48'),
        )
      }
  }
  if (sheet === 'link') {
    let h = s.units.find((u) => u.side === 0 && u.role === 'hq')
    if (h && live(h)) {
      disc(h, 39, blue + 'bb', 1, blue + '10', [8, 6])
      disc(h, 81, blue + 'bb', 1, null, [8, 6])
      for (let u of w.near) line([pr(h, 2), pr(u, 1)], (u.link > 0.5 ? blue : red) + 'c0', 1, [3, 4])
    }
  }
  // Contact belt is a smoothed interpolation of reported sightings. Never query hidden units here.
  const sightings = w.known.filter((e) => !e.disabled && e.confidence > 0.18)
  if (sightings.length && b.front) {
    const pts = []
    for (let z = -55; z <= 55; z += 2) {
      let a = 0,
        n = 0,
        fr = 0,
        nt = 0
      for (let e of sightings) {
        let f = e.confidence / (55 + (e.z - z) ** 2)
        a += f * e.x
        n += f
      }
      for (let u of w.near) {
        let f = (Math.pow(1 + u.x / 90, 3) * (0.4 + u.morale)) / (65 + (u.z - z) ** 2)
        fr += f * u.x
        nt += f
      }
      if (n && nt) pts.push(pr({ x: (a / n + fr / nt) * 0.5 + Math.sin(z * 0.41) * 0.8, z }))
    }
    line(pts, '#f1d9ae22', 14)
    line(pts, '#ffe0afbd', 1.35, [7, 5])
    if (pts[28] && sheet !== 'base')
      label(
        pts[28].x,
        pts[28].y,
        '接触带 ' + pct(sightings.reduce((a, e) => a + e.confidence, 0) / sightings.length),
        white,
      )
  }
  const goals = s.objectives || [s.objective],
    goal = b.pending.goal
  const compact = W < 760 || H < 560
  for (const { points, color } of b.routes?.() || []) {
    if (!points?.length) continue
    const route = points.map((p) => pr(p, 0.14))
    line(route, ink, 3.6, [9, 6])
    line(route, color, 1.85, [9, 6])
    for (let i = 1; i < route.length; i++) {
      const q = route[i],
        v = route[i - 1],
        dx = q.x - v.x,
        dy = q.y - v.y
      if (Math.hypot(dx, dy) > 66) {
        c.save()
        c.translate((q.x + v.x) * 0.5, (q.y + v.y) * 0.5)
        c.rotate(Math.atan2(dy, dx))
        line(
          [
            { x: -6, y: -5 },
            { x: 1, y: 0 },
            { x: -6, y: 5 },
          ],
          ink,
          5,
        )
        line(
          [
            { x: -6, y: -5 },
            { x: 1, y: 0 },
            { x: -6, y: 5 },
          ],
          color,
          2.5,
        )
        c.restore()
      }
      if (i < route.length - 1) {
        c.fillStyle = ink
        c.strokeStyle = color
        c.lineWidth = 1.3
        c.beginPath()
        c.arc(q.x, q.y, 8, 0, Math.PI * 2)
        c.fill()
        c.stroke()
        c.font = 'bold 10px monospace'
        c.fillStyle = color
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(String(i), q.x, q.y + 0.5)
      }
    }
  }
  const booked = []
  for (const obj of goals) {
    const progress = clamp(obj.progress || 0, 0, 1),
      col = obj.taken || progress >= 0.999 ? blue : gold
    disc(obj, 9, col + 'c8', 1.4, col + '0b', [8, 5])
    disc(obj, 1.05, col, 1.7)
    const a = pr(obj),
      top = pr(obj, 3.1),
      ax = top.x,
      ay = top.y
    if (ax < -50 || ax > W + 50 || ay < 0 || ay > H + 60) continue
    const size = compact ? 9 : 11
    booked.push({ x: ax, y: ay, flag: 18 })
    line([a, top], col, 1.5)
    c.save()
    c.translate(ax, ay)
    c.rotate(Math.PI / 4)
    c.fillStyle = col
    c.fillRect(-size, -size, size * 2, size * 2)
    c.strokeStyle = ink
    c.lineWidth = 1.5
    c.strokeRect(-size, -size, size * 2, size * 2)
    c.restore()
    c.fillStyle = ink
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    c.font = 'bold ' + (compact ? 13 : 15) + 'px monospace'
    c.fillText(obj.code || 'A', ax, ay + 0.5)
    const bar = compact ? 32 : 48
    c.fillRect(ax - bar / 2 - 1, ay + size + 5, bar + 2, 5)
    c.fillStyle = blue
    c.fillRect(ax - bar / 2, ay + size + 6, bar * progress, 3)
    if (w.zoom < (compact ? 60 : 116)) {
      booked.push({ x: ax, y: ay - size - 15, flag: progress > 0 && progress < 1 ? 76 : 53 })
      label(
        ax,
        ay - size - 15,
        obj.name + (progress > 0 && progress < 1 ? '  ' + pct(progress) : ''),
        col,
        compact ? 10 : 12,
      )
    }
  }
  if (goal && goals.every((obj) => dist(goal, obj) > 1)) {
    disc(goal, 3, blue, 2, blue + '1d', [6, 3])
    let g = pr(goal)
    label(g.x, g.y, '任务地域', blue)
  }
  for (let u of w.near)
    if (u.id === b.selected || sheet === 'route' || sheet === 'cost') {
      if (u.path.length)
        line([pr(u), ...u.path.map((p) => pr(p))], u.id === b.selected ? gold : blue + 'b0', 1.8, [5, 4])
      if (u.targetId) {
        const e = w.known.find((e) => e.id === u.targetId)
        if (e) line([pr(u, 1), pr(e, 1)], red, 1, [4, 6])
      }
      if (u.assistId) {
        let a = s.units.find((t) => t.id === u.assistId) || s.casualties.find((t) => t.id === u.assistId)
        if (a && w.visible(a)) line([pr(u, 1), pr(a, 1)], '#9bffb2', 1.7, [3, 3])
      }
    }
  function pin(u, i) {
    const friend = u.side === 0,
      sel = u.id === b.selected && friend
    const color = sel ? gold : u.disabled ? '#dab993' : friend ? blue : red
    const p = pr(u, 1.65)
    if (p.x < -20 || p.x > W + 20 || p.y < 35 || p.y > H + 45) return
    const hovered = u.id === b.hover
    const full = hovered || sel || w.zoom < 49,
      scale = unitScale * (w.zoom > 95 ? 0.76 : 1)
    let x = Math.round(p.x),
      y = Math.round(p.y - Math.min(27, w.ppm * 0.6) - 9)
    for (
      let j = 0;
      j < 4 &&
      booked.some(
        (q) =>
          Math.abs(q.x - x) < (q.flag ? q.flag + 14 : (full ? 60 : 26) * scale) &&
          Math.abs(q.y - y) < (q.flag ? 23 : 24 * scale),
      );
      j++
    )
      y -= 22 * scale
    booked.push({ x, y })
    b.hits.push({ x, y, id: u.id, friend, i })
    line([{ x, y }, p], color + '95', 1)
    if (sel) disc(u, 2, gold, 1.6)
    c.save()
    c.translate(x, y)
    c.scale(scale, scale)
    c.strokeStyle = color
    c.fillStyle = ink
    c.lineWidth = 1.55
    c.beginPath()
    if (friend || u.disabled) c.rect(-12, -8, 24, 16)
    else {
      c.moveTo(-14, 0)
      c.lineTo(0, -11)
      c.lineTo(14, 0)
      c.lineTo(0, 11)
      c.closePath()
    }
    c.fill()
    c.stroke()
    c.font = 'bold 12px monospace'
    c.fillStyle = color
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const glyph = {
      medic: '+',
      mortar: '●',
      at: 'Λ',
      engineer: 'E',
      mg: 'Ⅱ',
      fpv: 'U',
      sniper: '⊕',
      tow: 'T',
      supply: 'S',
      reserve: 'R',
      hq: 'HQ',
      scout: '／',
    }
    if (u.disabled) c.fillText('!', 0, 0.6)
    else if (u.role === 'apc') {
      c.beginPath()
      c.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2)
      c.stroke()
    } else if (glyph[u.role]) c.fillText(glyph[u.role], 0, 0.8)
    else
      line(
        [
          { x: -8, y: -5 },
          { x: 8, y: 5 },
        ],
        color,
        1.4,
      ),
        line(
          [
            { x: 8, y: -5 },
            { x: -8, y: 5 },
          ],
          color,
          1.4,
        )
    if (friend) {
      c.fillStyle = ink
      c.fillRect(-12, 9, 24, 3)
      c.fillStyle = u.work ? '#80edb5' : u.suppression > 0.35 ? red : blue
      c.fillRect(-12, 9, 24 * (u.work || (u.n === 1 && u.maxN === 1 ? u.hp / 100 : u.n / u.maxN)), 2)
    }
    if (full) {
      const t = friend
        ? u.name + ' · ' + u.state
        : (u.disabled ? '可回收' : names[u.role]) + (i ? ' ' + pct(i.confidence) : '')
      label(0, -23, t, color, 12)
    }
    c.restore()
  }
  for (const u of s.units) {
    if (u.wreck || (!live(u) && !u.disabled)) continue
    if (w.visible(u)) pin(u, u.side === 1 && w.fog ? w.known.find((i) => i.id === u.id) : null)
  }
  if (b.aim && b.pointer) {
    let p = b.pointer
    disc(w.point(p.x, p.y), 3, gold, 1.5, gold + '30')
    label(p.x, p.y - 22, '点击设定目标', gold)
  }
  const x = W - (compact ? 27 : 49),
    y = compact ? 92 : 110
  c.save()
  c.translate(x, y)
  if (compact) c.scale(0.72, 0.72)
  c.rotate(-w.angle)
  c.lineWidth = 1.4
  c.strokeStyle = '#e1ebdeaa'
  c.fillStyle = ink
  c.beginPath()
  c.arc(0, 0, 23, 0, 7)
  c.fill()
  c.stroke()
  line(
    [
      { x: 0, y: -12 },
      { x: 6, y: 10 },
      { x: 0, y: 6 },
      { x: -6, y: 10 },
    ],
    white,
    1,
    [],
    white,
  )
  label(0, -28, 'N', white, 11)
  c.restore()
}
