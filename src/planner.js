import { width as mapWidth, depth as mapDepth, halfX as edgeX, halfZ as edgeZ } from './frontier.js'
import { friendly, hostile } from './factions.js'
import { retargetGroups } from './nodes.js'
import { WorksPlanner } from './worksPlanner.js'
import { $, icon, mark, plan, names, theaters, clock } from './ui.js'
import { teams, defaultPlan } from './orders.js'
import { chart } from './chart.js'

const clone = structuredClone
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const pt = ({ x, z }) => ({ x, z })
const limit = (x, a, b) => Math.max(a, Math.min(x, b))
const bt = (k, t, sel = false, attrs = '') =>
  `<button type="button" data-tool="${k}" class="${sel ? 'on' : ''}" ${attrs}>${t}</button>`
const field = (key, title, value, opts) =>
  `<label>${title}<select data-field="${key}" aria-label="${title}">${Object.entries(opts)
    .filter(([k]) => k !== 'withdraw')
    .map(([k, v]) => `<option value="${k}" ${String(value) === k ? 'selected' : ''}>${v}</option>`)
    .join('')}</select></label>`
const xy = (p) => Math.round(p.x) + ' / ' + Math.round(p.z)
const live = (u) => u.side === 0 && u.n && !u.wreck && !u.abandoned

// A vehicle, trailer or radio post is one selectable unit but is not an infantryman.
const onFoot = (u) => !['apc', 'tow', 'hq', 'supply'].includes(u.role)
const strength = (units) => units.reduce((n, u) => n + (onFoot(u) ? u.n : 0), 0)
const summary = (units) => strength(units) + ' 人 · ' + units.length + ' 单位'

export function pendingPlan(s) {
  let data = structuredClone(s.plans[0])
  let policy = s.network[0].policy
  for (const { side, patch } of s.queue) {
    if (side) continue
    if (patch.policy && s.mode === 'field') continue
    if (patch.policy) {
      const next = { ...policy, ...patch.policy, modes: { ...policy.modes, ...patch.policy.modes } }
      retargetGroups(s, 0, data.groups, policy, next)
      policy = next
    } else if (patch.plan) data = structuredClone(patch.plan)
    else movedPlan(data, patch)
  }
  return data
}

export function movedPlan(data, p) {
  for (const g of data.groups) {
    if (p.group && p.group !== 'all' && p.group !== g.key) continue
    if (p.goal) {
      g.goal = pt(p.goal)
      g.route = []
      g.auto = p.auto ?? false
    }
    if (p.mission && p.mission !== 'withdraw') {
      g.mission = p.mission
      if (p.mission !== 'take') g.auto = false
    }
    if (p.style) g.style = p.style
  }
  return data
}

// Simplify a brush stroke by retaining turns with the largest perpendicular errors.
export function corners(pts, max) {
  if (!max) return []
  if (max === 1 || pts.length < 2) return pts.slice(-1)
  const keep = [0, pts.length - 1]
  while (keep.length < max) {
    let best = 2.3,
      at
    for (let j = 1; j < keep.length; j++) {
      const a = pts[keep[j - 1]],
        b = pts[keep[j]],
        x = b.x - a.x,
        z = b.z - a.z
      for (let i = keep[j - 1] + 1; i < keep[j]; i++) {
        const p = pts[i],
          t = limit(((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z || 1), 0, 1)
        const err = dist(p, { x: a.x + x * t, z: a.z + z * t })
        if (err > best) {
          at = i
          best = err
        }
      }
    }
    if (!at) break
    keep.push(at)
    keep.sort((a, b) => a - b)
  }
  return keep.map((k) => pts[k])
}
export class Planner {
  constructor(b) {
    this.b = b
    this.s = b.s
    this.app = b.app
    this.deploy = !this.s.tick
    this.data = b.draft()
    this.builder = new WorksPlanner(this)
    // Prune a completed march leg only after the last active member has passed it.
    // Pending orders have no progress yet.
    if (!this.deploy) {
      for (const g of this.data.groups) {
        const current = this.s.plans[0].groups.find((t) => t.key === g.key)
        if (!g.route.length || JSON.stringify(g.route) !== JSON.stringify(current.route)) continue
        const members = this.s.units.filter(
          (u) => live(u) && !u.disabled && g.ids.includes(u.id) && u.groupKey === g.key,
        )
        if (members.length) {
          const done = Math.min(...members.map((u) => u.wayIndex || 0))
          if (done >= g.route.length) g.route = []
        }
      }
    }
    this.initial = clone(this.data)
    this.index = Math.max(
      0,
      teams.findIndex((t) => t.key === b.selectedGroup),
    )
    this.mode = 'route'
    this.tab = 'mission'
    this.selection = new Set()
    this.box = null
    this.undo = []
    this.zoom = 1
    this.dx = this.dy = 0
    this.app.dialogName = 'planner'
    b.keys = {}
    this.app.sound.scene('paused')
    const title = this.deploy ? '推演部署' : '战术调整'
    const th = theaters[b.cfg.theater]
    $('#modal').innerHTML = `<section id="planner" role="dialog" aria-label="${title}">
   <header><div>${mark}<strong>${title}</strong><b id="pcount"></b><span>${th.name}　/　${clock(this.s.t)}</span></div>
   <div>${bt('cancel', '取消')}${bt('apply', this.deploy ? '应用计划' : '下达指令')}${this.deploy ? bt('start', '开始行动' + icon('play', 15)) : ''}</div></header>
   <div class="pmain">
    <aside><div id="groups"></div><nav id="pnav"></nav><div id="pedit"></div></aside>
    <div class="pcart"><div id="pbar"></div>
     <div id="pview"><canvas id="baseChart"></canvas><canvas id="drawChart" aria-label="作战地图，点击添加途经点，拖动节点调整路线"></canvas>
     <div class="pzoom">${bt('plus', icon('add', 16), false, 'title="放大"')}${bt('minus', icon('minus', 16), false, 'title="缩小"')}${bt('fit', icon('scope', 16), false, 'title="全图"')}</div>
     </div><div id="pcap"></div>
    </div>
   </div>
  </section>`
    const root = (this.root = $('#planner'))
    this.canvas = $('#drawChart')
    this.base = $('#baseChart')
    root.onclick = (e) => {
      const action = e.target.closest('[data-tool]')?.dataset.tool
      if (action) this.action(action)
    }
    root.onchange = (e) => this.change(e.target)
    this.refresh()
    this.bind()
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe($('#pview'))
    this.resize()
  }
  dispose() {
    this.ro.disconnect()
  }
  get g() {
    return this.data.groups[this.index]
  }
  save() {
    this.undo.push(clone(this.data))
    if (this.undo.length > 50) this.undo.shift()
  }
  restore() {
    if (this.undo.length) this.data = this.undo.pop()
  }
  change(el) {
    const { field, unit } = el.dataset
    if (!field && !unit) return
    this.save()
    const v = el.value
    if (unit) {
      this.selection.delete(+unit)
      for (const g of this.data.groups) g.ids = g.ids.filter((id) => id !== +unit)
      this.data.groups[+v].ids.push(+unit)
    } else {
      this.g[field] = field === 'delay' ? +v : field === 'auto' ? v === 'true' : v
      if (field === 'mission' && v !== 'take') this.g.auto = false
    }
    this.refresh()
  }
  action(cmd) {
    const [a, i, key] = cmd.split('/')
    if (a === 'work') return this.builder.action(i, key)
    if (this.builder.dirty && ['apply', 'start'].includes(a))
      return this.app.toast('请先将工事加入计划或清除草图')
    if (this.builder.dirty && a === 'tab' && i !== 'works') {
      this.builder.reset()
      this.app.toast('未加入计划的草图已清除')
    }
    const g = this.g
    switch (a) {
      case 'cancel':
        this.app.action('close')
        return
      case 'apply':
      case 'start': {
        if ([...this.selection].some((id) => !g.ids.includes(id))) {
          this.app.toast('请先点「编入' + g.name + '组」或「取消选择」')
          return
        }
        this.b.selectedGroup = g.key
        this.b.submitPlan(this.data)
        this.app.action('close')
        if (a === 'start') this.b.pause(false)
        this.app.toast(this.deploy ? '编组与路线已部署' : '计划已发出 · 等待通信确认')
        return
      }
      case 'unselect':
        this.selection.clear()
        break
      case 'assign': {
        if (!this.selection.size) return
        const members = this.s.units.filter((u) => live(u) && this.selection.has(u.id))
        if (members.some((u) => !g.ids.includes(u.id))) {
          this.save()
          for (const t of this.data.groups) if (t !== g) t.ids = t.ids.filter((id) => !this.selection.has(id))
          for (const u of members) if (!g.ids.includes(u.id)) g.ids.push(u.id)
        }
        this.app.toast(summary(members) + ' 已编入' + g.name + '组')
        this.selection.clear()
        break
      }
      case 'group':
        this.index = +i
        if (this.mode !== 'box') this.mode = 'route'
        break
      case 'tab':
        this.tab = i
        this.mode = i === 'works' ? 'works' : i === 'units' ? 'box' : 'route'
        $('#pedit').scrollTop = 0
        break
      case 'mode':
        this.mode = i
        this.tab = i === 'box' ? 'units' : 'mission'
        $('#pedit').scrollTop = 0
        break
      case 'undo':
        this.builder.reset()
        this.selection.clear()
        this.restore()
        break
      case 'clear':
        this.save()
        g.route = []
        break
      case 'restore':
        this.save()
        this.data = clone(this.initial)
        break
      case 'default':
        this.selection.clear()
        this.save()
        this.data = defaultPlan(this.s)
        break
      case 'target':
        this.save()
        this.target(this.s.objectives[+i])
        this.mode = 'route'
        break
      case 'remove':
        this.save()
        g.route.splice(+i, 1)
        break
      case 'plus':
      case 'minus':
        this.scale(a === 'plus' ? 1.35 : 1 / 1.35)
        return
      case 'fit':
        this.zoom = 1
        this.dx = this.dy = 0
        this.resize()
        return
    }
    this.refresh()
  }
  target(p) {
    this.g.goal = pt(p)
    this.g.auto = false
  }
  refresh() {
    const g = this.g,
      units = this.s.units.filter(live),
      active = units.filter((u) => g.ids.includes(u.id))
    this.root.style.setProperty('--team', teams[this.index].color)
    const selecting = this.mode === 'box'
    if (!selecting) this.selection.clear()
    this.root.classList.toggle('picking', selecting)
    this.root.classList.toggle('engineering', this.tab === 'works')
    $('#pcount').textContent = '我方 ' + strength(units) + ' 人'
    $('#groups').innerHTML =
      `<div class="pheading">行动编组 <small>我方 ${summary(units)}</small></div><div>${teams
        .map((t, i) => {
          const members = units.filter((u) => this.data.groups[i].ids.includes(u.id))
          return bt(
            'group/' + i,
            `<i></i>${t.name}<b>${strength(members)}人</b>`,
            this.index === i,
            `style="--c:${t.color}" title="${t.name}组 · ${summary(members)}" aria-pressed="${this.index === i}"`,
          )
        })
        .join('')}</div>`
    $('#pnav').innerHTML =
      bt('tab/mission', '任务计划', this.tab === 'mission') +
      bt('tab/units', '调整编组', this.tab === 'units') +
      bt('tab/works', '构筑工事', this.tab === 'works')
    const at = this.s.objectives.find((o) => dist(o, g.goal) < 1)
    const edit = $('#pedit')
    const scroll = edit.scrollTop
    if (this.tab === 'works') {
      this.builder.render(edit)
      edit.scrollTop = scroll
      this.geometry()
      if (this.width) this.draw()
      return
    }
    if (this.tab === 'units') {
      edit.innerHTML = `<p>在地图上框选，选择上方编组，再点「编入」。也可逐队调整。</p>${units
        .map((u) => {
          const i = this.data.groups.findIndex((v) => v.ids.includes(u.id))
          return `<label class="unitassign ${this.selection.has(u.id) ? 'picked' : ''}"><span><b>${u.name}</b> ${u.variant === 'tank' ? '主战坦克' : u.tradeName || names[u.role]}${onFoot(u) ? ' · ' + u.n + '人' : ''}</span><select aria-label="${u.name}所属编组" data-unit="${u.id}" style="color:${teams[i]?.color || 'white'}">${teams.map((t, k) => `<option value="${k}" ${k === i ? 'selected' : ''}>${t.name}组</option>`).join('')}</select></label>`
        })
        .join('')}${bt('default', '重置全队编组及计划')}`
    } else {
      edit.innerHTML = `<div class="psection">任务目标 <small>${at?.name || xy(g.goal)}</small></div>
    <div class="pobject">${this.s.objectives.map((o, i) => bt('target/' + i, '<b>' + o.code + '</b><span>' + o.name + '<small>' + [o.label, o.status].filter(Boolean).join(' · ') + '</small></span>', at === o)).join('')}</div>
    <div class="pfields">
    ${field('mission', '任务', g.mission, this.s?.mode==='field'?{...plan.mission[1],take:'前进'}:plan.mission[1])}${field('style', '战术', g.style, plan.style[1])}
    ${this.deploy ? field('delay', '出发', g.delay, { 0: '立即', 15: '15 秒后', 30: '30 秒后', 60: '60 秒后' }) : ''}
    ${g.mission === 'take' && this.s?.mode!=='field' ? field('auto', '夺取后', g.auto, { true: '继续夺点', false: '留守目标' }) : ''}</div>
    <div class="psection">途经点　${g.route.length} / 8 <small id="plength"></small></div>
    <div class="pnodes">${g.route.map((p, i) => bt('remove/' + i, i + 1 + ' ' + icon('close', 12), false, 'title="移除 ' + xy(p) + '"')).join('') || '<p>直接前往目标，沿途自主避障。</p>'}</div>
    <div class="psection">${g.name}组成员 <small>${summary(active)}</small></div>
    <div class="pcrew">${active.map((u) => '<span>' + u.name + ' · ' + (u.variant === 'tank' ? '主战坦克' : u.tradeName || names[u.role]) + (onFoot(u) ? ' ' + u.n + '人' : '') + '</span>').join('') || '<p>暂无成员，请在「调整编组」中分配。</p>'}</div>
    <p>医疗、工程与补给车按需前出，预备队按授权投入。</p>
    ${bt('restore', icon('reset', 14) + '撤销本次全部修改')}`
    }
    edit.scrollTop = scroll
    const modes = {
      box: '框选',
      ...(this.deploy ? { start: '集结点' } : {}),
      route: '画路线',
      goal: '指定目标',
      pan: '平移',
    }
    const reset = selecting
      ? bt('unselect', '取消选择', false, this.selection.size ? '' : 'disabled')
      : bt('clear', '清空路线', false, g.route.length ? '' : 'disabled')
    $('#pbar').innerHTML = `<div>${Object.entries(modes)
      .map(([k, t]) => bt('mode/' + k, t, this.mode === k, 'aria-pressed="' + (this.mode === k) + '"'))
      .join('')}</div><div>${bt('undo', '撤销', false, this.undo.length ? '' : 'disabled')}${reset}</div>`
    const caption = $('#pcap')
    if (selecting) {
      const picked = units.filter((u) => this.selection.has(u.id))
      caption.innerHTML = `<b id="pselected" aria-live="polite">${picked.length ? '已选 ' + summary(picked) : '拖动框选，点按增减'}</b><span>${picked.map((u) => u.name).join('、') || '选择目标组后确认编入'}</span>${bt('assign', '编入' + g.name + '组', false, picked.length ? '' : 'disabled')}`
    } else {
      caption.innerHTML = `<b>${g.name}组 · ${strength(active)} 人</b><span>${{ route: '点据点选目标，点空地或划线设路线', goal: '点击任意位置或据点，指定最终目标', start: '在西侧红色区域选择集结位置', pan: '拖动平移，双指或滚轮缩放' }[this.mode]}</span><small>264 × 176 m</small>`
    }
    this.canvas.setAttribute(
      'aria-label',
      selecting ? '拖动框选己方单位，点按可增减选择' : '作战地图，点击添加途经点，拖动节点调整路线',
    )
    this.geometry()
    if (this.width) this.draw()
  }
  // Only the plotted, friendly centers participate. Project from the current
  // deployment preview so moving a group or zooming never changes hit semantics.
  pick(a, b, moved, add = false) {
    const ids = add || !moved ? new Set(this.selection) : new Set()
    let nearest,
      range = 15
    for (const path of this.paths)
      for (const unit of path.pts) {
        const p = this.screen(unit)
        if (moved) {
          if (
            p.x >= Math.min(a.x, b.x) &&
            p.x <= Math.max(a.x, b.x) &&
            p.y >= Math.min(a.y, b.y) &&
            p.y <= Math.max(a.y, b.y)
          )
            ids.add(unit.id)
        } else {
          const d = Math.hypot(p.x - a.x, p.y - a.y)
          if (d < range) {
            nearest = unit.id
            range = d
          }
        }
      }
    if (!moved) {
      if (nearest != null) {
        if (ids.has(nearest)) ids.delete(nearest)
        else ids.add(nearest)
      } else ids.clear()
    }
    return ids
  }
  geometry() {
    const s = this.s
    const pos = this.deploy ? s.preview(this.data) : s.units
    this.paths = this.data.groups.map((g, i) => {
      const pts = pos.filter((u) => g.ids.includes(u.id) && s.units.some((t) => t.id === u.id && live(t)))
      if (!pts.length || this.mode === 'box' || this.tab === 'works') return { pts, line: [] }
      const center = pts.reduce((a, u) => ({ x: a.x + u.x / pts.length, z: a.z + u.z / pts.length }), {
        x: 0,
        z: 0,
      })
      const start = s.nav.free(center, 0.35)
      const line = [start]
      let m = 0
      for (const v of [...g.route, g.goal]) {
        const origin = line.at(-1)
        const path = s.nav.plan({ ...origin, side: 0, role: 'rifle', groupKey: g.key }, v, 0.35, g.style)
        if (!path.length) path.push(v)
        for (const p of path) {
          m += dist(line.at(-1), p)
          line.push(p)
        }
      }
      if (i === this.index && $('#plength')) $('#plength').textContent = '参考路程 ' + Math.round(m) + ' m'
      return { pts, line, start }
    })
  }
  resize() {
    const box = $('#pview')
    if (!box) return
    const w = box.clientWidth,
      h = box.clientHeight,
      f = Math.min(w / mapWidth, h / mapDepth),
      ratio = Math.min(2, devicePixelRatio)
    this.width = w
    this.height = h
    this.factor = f
    if (!w || !h) return
    this.base.style.width = mapWidth * f + 'px'
    this.base.style.height = mapDepth * f + 'px'
    chart(this.base, 'plan', this.s)
    this.canvas.width = Math.round(w * ratio)
    this.canvas.height = Math.round(h * ratio)
    this.ctx = this.canvas.getContext('2d')
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.draw()
  }
  scale(k, p = { x: this.width / 2, y: this.height / 2 }) {
    const z = limit(this.zoom * k, 1, 4)
    const ratio = z / this.zoom
    this.dx = this.dx * ratio + (p.x - this.width / 2) * (1 - ratio)
    this.dy = this.dy * ratio + (p.y - this.height / 2) * (1 - ratio)
    this.zoom = z
    this.draw()
  }
  world(p) {
    return { x: (p.x - this.width / 2 - this.dx) / this.f, z: (p.y - this.height / 2 - this.dy) / this.f }
  }
  screen(p) {
    return { x: p.x * this.f + this.width / 2 + this.dx, y: p.z * this.f + this.height / 2 + this.dy }
  }
  get f() {
    return this.factor * this.zoom
  }

  draw() {
    const w = this.width,
      h = this.height,
      f = this.f,
      c = this.ctx
    if (!w || !h || !c) return
    const tx = Math.max(0, edgeX * f - w / 2),
      ty = Math.max(0, edgeZ * f - h / 2)
    this.dx = limit(this.dx, -tx, tx)
    this.dy = limit(this.dy, -ty, ty)
    const top = this.screen({ x: -edgeX, z: -edgeZ }),
      small = w < 560
    c.clearRect(0, 0, w, h)
    c.drawImage(this.base, top.x, top.y, mapWidth * f, mapDepth * f)
    c.lineJoin = 'round'
    c.lineCap = 'round'
    const line = (ps, col, size, dash = []) => {
      c.strokeStyle = col
      c.lineWidth = size
      c.setLineDash(dash)
      c.beginPath()
      ps.forEach((p, i) => {
        const { x, y } = this.screen(p)
        if (i) c.lineTo(x, y)
        else c.moveTo(x, y)
      })
      c.stroke()
      c.setLineDash([])
    }
    const text = (p, t, col, offset = 0, size = 12, bg = true) => {
      const { x, y } = this.screen(p)
      c.font = 'bold ' + size + 'px "Microsoft YaHei","PingFang SC",sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      const tw = c.measureText(t).width + 12
      if (bg) {
        c.fillStyle = '#091519ec'
        c.fillRect(x - tw / 2, y + offset - size / 2 - 4, tw, size + 8)
      }
      c.fillStyle = col
      c.fillText(t, x, y + offset + 0.5)
    }
    const dot = (p, r, col, outline, width = 1.5) => {
      const { x, y } = this.screen(p)
      c.beginPath()
      c.arc(x, y, r, 0, 2 * Math.PI)
      c.fillStyle = col
      c.fill()
      c.strokeStyle = outline
      c.lineWidth = width
      c.stroke()
    }
    const z = this.s.zones[0]
    if (this.deploy) {
      const q = this.screen(z)
      const x = q.x - (z.w * f) / 2,
        y = q.y - (z.d * f) / 2
      c.strokeStyle = friendly + 'db'
      c.lineWidth = 1.3
      c.fillStyle = this.mode === 'start' ? friendly + '50' : friendly + '24'
      c.fillRect(x, y, z.w * f, z.d * f)
      c.setLineDash([6, 4])
      c.strokeRect(x, y, z.w * f, z.d * f)
      c.setLineDash([])
      text({ x: z.x, z: z.z - z.d / 2 + 3.5 }, '部署区', '#ffaba5', 0, small ? 10 : 12)
    }
    for (const u of this.s.units)
      if (u.side === 1 && u.n && !u.wreck && this.b.world.visible(u)) {
        const p = this.screen(u)
        c.save()
        c.translate(p.x, p.y)
        c.rotate(0.785)
        c.fillStyle = hostile
        c.fillRect(-4, -4, 8, 8)
        c.restore()
      }
    const current = this.g,
      color = teams[this.index].color
    for (const o of this.s.objectives) {
      const col = o.taken ? '#98e7bd' : '#ffad62'
      dot(o, 9 * f, col + '16', col + 'b6')
    }
    for (const i of [0, 1, 2, 3].sort((a, b) => +(a === this.index) - +(b === this.index))) {
      const { pts, line: path, start } = this.paths[i]
      if (!pts.length || this.mode === 'box' || this.tab === 'works') continue
      const col = teams[i].color,
        active = i === this.index,
        g = this.data.groups[i]
      if (active || g.route.length || !g.auto || g.start) {
        line(path, '#061017a8', active ? 5 : 3)
        line(path, active ? col : col + 'aa', active ? 2.6 : 1.6, active ? [9, 5] : [4, 5])
        for (let j = 1; j < path.length; j++) {
          const a = this.screen(path[j - 1]),
            b = this.screen(path[j])
          if (Math.hypot(a.x - b.x, a.y - b.y) < 54) continue
          c.save()
          c.translate((a.x + b.x) / 2, (a.y + b.y) / 2)
          c.rotate(Math.atan2(b.y - a.y, b.x - a.x))
          c.fillStyle = col
          c.beginPath()
          c.moveTo(7, 0)
          c.lineTo(-5, -5)
          c.lineTo(-3, 0)
          c.lineTo(-5, 5)
          c.closePath()
          c.fill()
          c.restore()
        }
      }
      for (const p of pts) dot(p, active ? 5 : 3.5, friendly, active ? '#ffe9de' : '#32151a', 1.4)
      if (active || (g.start && !small))
        text(start, g.name + (g.delay && this.deploy ? ' +' + g.delay + 's' : ''), col, -18, small ? 11 : 13)
    }
    for (const o of this.s.objectives) {
      const focus = dist(o, current.goal) < 1
      const col = o.taken ? '#98e7bd' : '#ffad62'
      const { x, y } = this.screen(o)
      c.save()
      c.translate(x, y)
      c.rotate(Math.PI / 4)
      c.fillStyle = focus ? col : '#161d1b'
      c.strokeStyle = focus ? '#fff4cf' : col
      c.lineWidth = 2
      c.fillRect(-10, -10, 20, 20)
      c.strokeRect(-10, -10, 20, 20)
      c.restore()
      text(o, o.code, focus ? '#181e1e' : col, 0, 13, false)
      const info = [o.label, o.status].filter(Boolean).join(' · ')
      if (this.tab !== 'works' || this.zoom > 1.5)
        text(
          o,
          small ? info || o.name : o.name + (info ? ' · ' + info : ''),
          col,
          small ? 21 : 24,
          small ? 10 : 12,
        )
    }
    if (this.tab === 'works') {
      for (const [i, path] of this.paths.entries())
        for (const u of path.pts) dot(u, 3, friendly, '#31161c', 1)
    }
    this.builder.draw(line, dot, text)
    if (this.tab === 'works') return
    if (this.mode === 'box') {
      const chosen = this.box?.ids || this.selection
      if (this.box) {
        const { a, b } = this.box
        c.save()
        c.fillStyle = friendly + '26'
        c.strokeStyle = '#ffd6d4'
        c.lineWidth = 1.6
        c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
        c.setLineDash([5, 3])
        c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
        c.restore()
      }
      for (const [i, path] of this.paths.entries())
        for (const u of path.pts) {
          const selected = chosen.has(u.id)
          if (selected) dot(u, 8, '#092127', '#ffffff', 1.8)
          dot(u, selected ? 5 : 4.6, friendly, teams[i].color, 1.3)
        }
      return
    }
    if (!this.s.objectives.some((o) => dist(o, current.goal) < 1)) {
      dot(current.goal, 9, '#17262b', color, 2)
      text(current.goal, '◎', color, 0, 15, false)
      text(current.goal, '目标', color, 21, 11)
    }
    current.route.forEach((p, j) => {
      dot(p, 10, '#0b1820', color, 2)
      text(p, String(j + 1), color, 0, 12, false)
    })
    if (this.stroke?.length) line(this.stroke, '#fff6c1', 3)
  }
  bind() {
    const el = this.canvas
    const screen = (e) => {
      const r = el.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const inside = (p) => Math.abs(p.x) <= edgeX && Math.abs(p.z) <= edgeZ
    const zone = this.s.zones[0]
    const touches = new Map()
    const pinch = () => {
      const [a, b] = touches.values()
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
    }
    const nav = this.s.nav
    const snap = (p) => {
      const nearby = this.s.objectives.find((o) => dist(o, p) * this.f < 18 || dist(o, p) < 4)
      if (nearby) return pt(nearby)
      const q = nav.free(p, 0.65)
      if (dist(p, q) > 2) this.app.toast('已移至邻近可通行地面')
      return q
    }
    let drag, zoom
    el.oncontextmenu = (e) => e.preventDefault()
    el.onwheel = (e) => {
      e.preventDefault()
      this.scale(Math.exp(-limit(e.deltaY, -180, 180) * 0.002), screen(e))
    }
    el.onpointerdown = (e) => {
      el.setPointerCapture(e.pointerId)
      const q = screen(e),
        p = this.world(q)
      touches.set(e.pointerId, q)
      if (touches.size >= 2) {
        if (drag?.saved) this.restore()
        this.builder.cancelStroke()
        zoom = pinch()
        drag = this.stroke = this.box = null
        this.refresh()
        return
      }
      const ix = this.g.route.findIndex((a) => dist(a, p) * this.f < 15)
      let op = this.mode
      if (e.button === 2 || (e.shiftKey && op !== 'box')) op = 'pan'
      else if (op === 'route' && ix >= 0) op = 'edit'
      else if (op === 'route' && dist(this.g.goal, p) * this.f < 15) op = 'goal'
      drag = { op, ix, q, p, last: q, move: false, add: e.shiftKey || e.ctrlKey || e.metaKey }
    }
    el.onpointermove = (e) => {
      if (!touches.has(e.pointerId)) return
      const q = screen(e),
        p = this.world(q)
      touches.set(e.pointerId, q)
      if (touches.size >= 2) {
        const n = pinch()
        this.dx += n.x - zoom.x
        this.dy += n.y - zoom.y
        this.scale(n.d / (zoom.d || 1), n)
        zoom = n
        return
      }
      if (!drag) return
      if (!drag.move && Math.hypot(drag.q.x - q.x, drag.q.y - q.y) < 5) return
      drag.move = true
      if (drag.op === 'works') {
        if (inside(drag.p)) this.builder.drag(drag.p, p)
      } else if (drag.op === 'box') {
        const ids = this.pick(drag.q, q, true, drag.add)
        this.box = { a: drag.q, b: q, ids }
        $('#pselected').textContent = '框内 ' + summary(this.s.units.filter((u) => ids.has(u.id)))
        this.draw()
      } else if (drag.op === 'pan') {
        this.dx += q.x - drag.last.x
        this.dy += q.y - drag.last.y
        this.draw()
      } else if (inside(p)) {
        if (drag.op === 'edit') {
          if (!drag.saved) {
            this.save()
            drag.saved = true
          }
          this.g.route[drag.ix] = nav.free(p, 0.65)
          this.geometry()
        } else if (drag.op === 'route') {
          if (!this.stroke) this.stroke = [drag.p]
          if (dist(p, this.stroke.at(-1)) * this.f > 3) this.stroke.push(p)
        } else this.stroke = [drag.p, p]
        this.draw()
      }
      drag.last = q
    }
    el.onpointercancel = (e) => {
      touches.delete(e.pointerId)
      this.builder.cancelStroke()
      if (drag?.saved) this.restore()
      drag = this.stroke = this.box = null
      this.refresh()
    }
    el.onpointerup = (e) => {
      touches.delete(e.pointerId)
      if (!drag || touches.size) return
      if (drag.op === 'works') {
        const q = this.world(screen(e))
        if (inside(drag.p)) this.builder.commit(drag.p, q, drag.move)
        else this.app.toast('请在地图内起笔')
        drag = null
        return
      }
      if (drag.op === 'box') {
        this.selection = this.pick(drag.q, screen(e), drag.move, drag.add)
        this.box = drag = null
        this.refresh()
        return
      }
      const p = this.world(screen(e)),
        { op, move } = drag,
        stroke = this.stroke
      drag = this.stroke = null
      if (!inside(p) || op === 'pan' || op === 'edit') {
        this.draw()
        return
      }
      if (op === 'start') {
        if (Math.abs(p.x - zone.x) > zone.w / 2 || Math.abs(p.z - zone.z) > zone.d / 2) {
          this.app.toast('请在红色部署区内选择集结点')
          this.draw()
          return
        }
        this.save()
        this.g.start = p
        this.mode = 'route'
      } else if (op === 'goal' || (!move && this.s.objectives.some((o) => dist(o, p) * this.f < 16))) {
        this.save()
        this.target(snap(p))
        this.mode = 'route'
      } else {
        const free = 8 - this.g.route.length
        if (!free) {
          this.app.toast('最多 8 个途经点，拖动节点可调整')
          this.draw()
          return
        }
        this.save()
        const points = move && stroke ? corners([...stroke, p], free) : [p]
        for (const x of points) {
          const q = nav.free(x, 0.65)
          if (!this.g.route.length || dist(q, this.g.route.at(-1)) > 1.5) this.g.route.push(q)
        }
      }
      this.refresh()
    }
  }
}
