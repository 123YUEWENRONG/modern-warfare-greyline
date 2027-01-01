import { workTypes } from './works.js'
import { halfX as edgeX, halfZ as edgeZ } from './frontier.js'
import { friendly, hostile } from './factions.js'
import { nodeStatus } from './nodeUI.js'
import { cards } from './atoms.js'
import { traceNames } from './traces.js'
import { clamp, dist, live } from './world.js'
import { pct, names } from './ui.js'
const blue = '#8fdbfb',
  red = '#ff836b',
  white = '#f3f2df',
  gold = '#ffaf51',
  ink = '#0a151adc'
// Small, stable badges are still legible when the soldiers themselves
// collapse to a few pixels. Never expose enemy ammunition, hands or orders.
const aid = new Set(['drag', 'rope', 'back', 'shoulder', 'stretcher', 'treat'])
const service = new Set(['setup', 'camo', 'repair', 'tow', 'inspect', 'haul', 'relocate'])
const handling = new Set(['reload', 'switchAmmo', 'jam', 'barrel', 'disarm', 'smoke'])
function badge(u, s, detail) {
  if (u.side !== 0 || !live(u)) return null
  const id = u.action?.id || u.carry
  const card = cards[id],
    overloaded = u.load >= 0.78
  const covering = ['cover', 'guard'].includes(u.drill?.mode) || u.task === 'overwatch'
  const warning = u.droneWarningUntil > s.t
  const progress = clamp(u.action?.progress || 0, 0, 1)
  let glyph = card?.icon,
    name = card?.name,
    color = blue
  if (id === 'melee') {
    glyph = card?.icon || '搏'
    name = card?.name || '枪托近战'
    color = '#ff9064'
  } else if (u.jammed) {
    glyph = '卡'
    name = id === 'jam' ? name : '卡壳待排'
    color = red
  } else if (aid.has(id)) color = '#91efb5'
  else if (handling.has(id)) color = id === 'disarm' ? '#ffd65a' : gold
  else if (service.has(id)) color = '#cdbaf6'
  else if (warning) {
    glyph = '避'
    name = '低空告警'
    color = red
  } else if (covering || id === 'guard') {
    glyph = '掩'
    name = '掩护'
    color = '#a0efff'
  } else if (!detail && !['peek', 'bound', 'evade', 'rest'].includes(id)) glyph = null
  if (!glyph && !overloaded) return null
  return { glyph, name, color, overloaded, progress }
}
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
  if (b.watch) {
    const actor = w.followPerson
    if (actor) {
      const p = pr(actor),
        radius = Math.min(52, w.ppm * 0.4)
      c.beginPath()
      c.ellipse(p.x, p.y, radius, radius * Math.sin(w.pitch), 0, 0.25, Math.PI - 0.25)
      c.strokeStyle = '#ffe8a8bc'
      c.lineWidth = 2.1
      c.setLineDash([])
      c.stroke()
    }
    return
  }
  b.deck?.draw()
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
    { x: -edgeX, z: -edgeZ },
    { x: edgeX, z: -edgeZ },
    { x: edgeX, z: edgeZ },
    { x: -edgeX, z: edgeZ },
    { x: -edgeX, z: -edgeZ },
  ]
  line(
    edge.map((p) => pr(p)),
    white + '7f',
    1,
    [9, 6],
  )
  if (sheet === 'cost') {
    for (let x = -edgeX; x < edgeX; x += 4)
      for (let z = -edgeZ; z < edgeZ; z += 4) {
        if (w.fog && !w.inSight({ x: x + 2, z: z + 2 })) continue
        let risk = s.nav.cost(x, z, 0),
          color = risk > 0.58 ? '#f2563d' : risk > 0.32 ? '#f8b76c' : '#77c6d8'
        line(
          [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 4],
          ].map(([a, d]) => pr({ x: x + a, z: Math.min(edgeZ, z + d) })),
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
      disc(h, 125, blue + 'bb', 1, null, [8, 6])
      for (let u of w.near) line([pr(h, 2), pr(u, 1)], (u.link > 0.5 ? blue : red) + 'c0', 1, [3, 4])
    }
  }
  // Local indications are strictly friendly. Hidden works never appear here.
  if (b.deck?.active && b.deck.d.kind === 'adjust') {
    const a = s.requests.find((q) => q.side === 0 && q.id === b.deck.d.subject)
    if (a) disc(a, 6, gold, 1.7, gold + '1d', [5, 3])
  }
  for (const work of s.works || []) {
    if (work.side || ['done', 'destroyed', 'cancelled'].includes(work.status)) continue
    const start = pr(work),
      end = pr({ x: work.tx, z: work.tz }),
      shade = work.status === 'paused' ? '#ffac8f' : '#a0e6d1'
    const fraction = clamp(work.progress || 0, 0, 1)
    line([start, end], shade, 1.8, [4, 4])
    if (fraction)
      line(
        [start, { x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction }],
        shade,
        3,
      )
    const action = { queued: '待派工', moving: '在途', paused: '暂停', building: '施工' }[work.status]
    label(
      (start.x + end.x) * 0.5,
      Math.min(start.y, end.y) - 14,
      workTypes[work.kind].name + ' · ' + action + ' ' + pct(fraction),
      shade,
      11,
    )
  }
  // Contact belt is a smoothed interpolation of reported sightings. Never query hidden units here.
  const sightings = w.known.filter((e) => !e.disabled && e.confidence > 0.18)
  if (sightings.length && b.front) {
    const pts = []
    for (let z = -edgeZ; z <= edgeZ; z += 2) {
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
        let f = (Math.pow(1 + u.x / 145, 3) * (0.4 + u.morale)) / (65 + (u.z - z) ** 2)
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
  // Work with imperfect, aged, side-specific clues only. Suppress adjacent
  // captions, but leave uncertainty rings at their true projected radius.
  if (sheet === 'actions') {
    const clues = (s.clues?.[0] || []).slice().sort((a, b) => b.confidence - a.confidence)
    const placed = []
    for (const clue of clues) {
      if (clue.confidence < 0.13) continue
      const q = pr(clue)
      if (q.x < 0 || q.x > W || q.y < 46 || q.y > H) continue
      const tint = clue.kind === 'noise' || clue.kind === 'radio' ? '#d8c3ff' : '#ffdb8a'
      if (placed.some((v) => Math.abs(v.x - q.x) < (compact ? 70 : 106) && Math.abs(v.y - q.y) < 34)) continue
      const error = clamp(clue.error || 3, 1, 14)
      const y = q.y - 14
      c.save()
      c.globalAlpha = clamp(0.3 + clue.confidence, 0.44, 0.93)
      disc(clue, error, tint, 1, tint + '0a', [3, 5])
      line(
        [
          { x: q.x - 4, y: q.y },
          { x: q.x + 4, y: q.y },
        ],
        tint,
        1.25,
      )
      line(
        [
          { x: q.x, y: q.y - 4 },
          { x: q.x, y: q.y + 4 },
        ],
        tint,
        1.25,
      )
      const name = traceNames[clue.kind] || '痕迹'
      label(q.x, y, '? ' + name + ' ' + pct(clue.confidence), tint, compact ? 10 : 11)
      c.restore()
      placed.push(q)
      booked.push({ x: q.x, y, flag: compact ? 39 : 53 })
      if (placed.length >= (compact ? 4 : 9)) break
    }
  }

  // Draw only established friendly connections. The opponent's current
  // logistics and assignment state must remain hidden, even on this layer.
  if (sheet === 'link') {
    const linked = goals.filter((o) => o.online)
    for (const [i, o] of linked.entries())
      for (const v of [s.bases?.[0], ...linked.slice(i + 1)]) {
        if (!v) continue
        const path = [pr(o, 0.2), pr(v, 0.2)]
        line(path, ink, 3.1)
        line(path, '#7ee8bf', 1.5, [7, 4])
      }
  }
  for (const { a, b, id } of s.map?.tunnels?.filter((v) => !v.side && !v.closed) || []) {
    if (sheet === 'route') line([pr(a), pr(b)], '#9ce7cb', 1.4, [4, 5])
    for (const v of [a, b]) {
      const p = pr(v, 2.4)
      if (p.x > 0 && p.y > 45 && p.x < W && p.y < H) label(p.x, p.y, '洞 ' + id, '#9ce7cb')
    }
  }
  for (const obj of goals) {
    if(s.mode==='field'){const p=pr(obj,1.2);if(p.x>0&&p.x<W&&p.y>45&&p.y<H)label(p.x,p.y,obj.name,'#c6cfce',compact?10:12);continue}
    const col = obj.blocked ? '#e2adff' : obj.online ? '#7ee8bf' : obj.taken ? friendly : gold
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
    if (w.zoom < (compact ? 60 : 116) || sheet === 'link') {
      booked.push({ x: ax, y: ay - size - 15, flag: compact ? 40 : 77 })
      label(
        ax,
        ay - size - 15,
        (compact ? '' : obj.name + '  ') + (obj.label || '') + ' · ' + nodeStatus(obj),
        col,
        compact ? 10 : 12,
      )
    }
  }
  if (goal && goals.every((obj) => dist(goal, obj) > 1)) {
    disc(goal, 3, friendly, 2, friendly + '1d', [6, 3])
    let g = pr(goal)
    label(g.x, g.y, '任务地域', friendly)
  }
  for (let u of w.near)
    if (u.id === b.selected || sheet === 'route' || sheet === 'cost') {
      if (u.path.length)
        line([pr(u), ...u.path.map((p) => pr(p))], u.id === b.selected ? gold : friendly + 'b0', 1.8, [5, 4])
      if (u.targetId) {
        const e = w.known.find((e) => e.id === u.targetId)
        if (e) line([pr(u, 1), pr(e, 1)], hostile, 1, [4, 6])
      }
      if (u.assistId) {
        let a = s.units.find((t) => t.id === u.assistId) || s.casualties.find((t) => t.id === u.assistId)
        if (a && w.visible(a)) line([pr(u, 1), pr(a, 1)], '#9bffb2', 1.7, [3, 3])
      }
    }
  function pin(u, i) {
    const friend = u.side === 0,
      sel = u.id === b.selected && friend
    const color = sel ? gold : u.disabled ? '#dab993' : friend ? friendly : hostile
    const p = pr(u, 1.65)
    if (p.x < -20 || p.x > W + 20 || p.y < 35 || p.y > H + 45) return
    const hovered = u.id === b.hover
    const full = hovered || sel || w.zoom < 49,
      detail = full || sheet === 'actions',
      tag = badge(u, s, detail),
      scale = Math.max(unitScale * (w.zoom > 95 ? 0.76 : 1), tag ? 0.86 : 0.69)
    const extra = tag ? ((tag.glyph ? 19 : 0) + (tag.overloaded ? 19 : 0)) * scale : 0
    const width = full ? 68 * scale : 14 * scale + extra * 0.5
    const offset = full ? 0 : extra * 0.5
    const top = full ? 42 : 16
    let x = Math.round(p.x),
      y = Math.round(p.y - Math.min(27, w.ppm * 0.6) - 9)
    if (tag) x = clamp(x, 16, W - extra - 16)
    // Spread crowded markers in two axes, prioritising the closest slot.
    // Keep their ground tethers when a caption has to shift to the side.
    const ox = x,
      oy = clamp(y, 51 + top, H - 10)
    for (let j = 0; j < 17; j++) {
      const row = Math.ceil(j / 3)
      const trialX = clamp(
        ox + (j === 0 ? 0 : [1, 0, -1][j % 3]) * Math.ceil(row / 2) * (width + 10),
        13,
        W - extra - 13,
      )
      const trialY = clamp(oy - row * (full ? 34 : 22) * scale, 49 + top, H - 12)
      if (
        !booked.some(
          (q) =>
            Math.abs(q.x - trialX - offset) < width + (q.flag || 14) &&
            Math.abs(q.y - trialY) < (q.full || full ? 37 : 22) * scale,
        )
      ) {
        x = trialX
        y = trialY
        break
      }
    }
    booked.push({ x: x + offset, y, flag: width, full })
    b.hits.push({ x, y, id: u.id, friend, i })
    if (tag) b.hits.push({ x: x + 12 * scale + extra * 0.5, y, id: u.id, friend, i })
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
    else if (u.trade && (friend || !w.fog))
      c.fillText({ assault: '突', grenadier: '榴', observer: '观', signaller: '通' }[u.trade], 0, 0)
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
      c.fillStyle = u.work ? '#80edb5' : u.suppression > 0.35 ? gold : friendly
      c.fillRect(-12, 9, 24 * (u.work || (u.n === 1 && u.maxN === 1 ? u.hp / 100 : u.n / u.maxN)), 2)
    }
    if (tag) {
      let left = 14
      const stamp = (icon, col, progress) => {
        c.fillStyle = col
        c.fillRect(left, -8, 17, 16)
        c.fillStyle = '#0e1c21'
        c.font = 'bold 13px sans-serif'
        c.fillText(icon, left + 8.5, 0.5)
        if (progress > 0) {
          c.fillStyle = ink
          c.fillRect(left, 9, 17, 3)
          c.fillStyle = col
          c.fillRect(left, 9, 17 * progress, 2)
        }
        left += 19
      }
      if (tag.glyph) stamp(tag.glyph, tag.color, tag.progress)
      if (tag.overloaded) stamp('重', red, 0)
    }
    if (full) {
      const t = friend
        ? (u.variant === 'tank' ? '主战坦克' : u.tradeName || names[u.role]) +
          ' · ' +
          u.name +
          (u.n && !['apc', 'supply', 'tow', 'hq'].includes(u.role) ? ' ' + u.n + '人' : '') +
          ' · ' +
          (tag?.name || u.state) + (u.role==='hq' && s.armies?.[0].id==='regular' ? ' · '+ (s.armies[0].tech===2?'火控在线':s.armies[0].tech===1?'车间在线':'整备暂停') : '')
        : (u.disabled ? '可回收' : (!w.fog && u.tradeName) || (u.variant==='tank'?'主战坦克':names[u.role])) +
          (i ? ' ' + pct(i.confidence) : '')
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
