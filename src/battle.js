import {limitsFor} from './armies.js'
import { observerBar, statusLine, toggleWatch, watchFrame } from './observer.js'
import { siteBar, sitePlan } from './siteOrders.js'
import { FieldDeck, kitText } from './fieldDeck.js'
import { width as mapWidth, depth as mapDepth, halfX as edgeX, halfZ as edgeZ } from './frontier.js'
import { openStaff } from './staffUI.js'
import { steer, actions, stopDirect, rules } from './command.js'
import { openNodes, nodeStatus, tone } from './nodeUI.js'
import { activity, unitReadout, actionTicker } from './actionsUI.js'
import { Planner, movedPlan, pendingPlan } from './planner.js'
import { teams } from './orders.js'
import { mountMobile } from './mobile.js'
import { Sim } from './sim.js'
import { plot } from './plot.js'
import { World, dist, clamp, live } from './world.js'
import { chart } from './chart.js'
import {
  $,
  $$,
  btn,
  ib,
  icon,
  mark,
  clock,
  pct,
  doc,
  amounts,
  plan,
  names,
  select,
  toggle,
  meter,
  setHTML,
} from './ui.js'

const carryName = { drag: '腋下拖行', rope: '拖带', back: '背负', shoulder: '肩扛', stretcher: '双人担架' }
const xy = (p) => Math.round(p.x) + ' / ' + Math.round(p.z)
const layers = {
  base: '标准态势',
  route: '路径与交战',
  cost: '通行成本',
  link: '通信网络',
  actions: '动作与痕迹',
}
const speedList = [0.5, 1, 2, 4]
const fields = (vals) =>
  Object.entries(vals)
    .map(([k, v]) => '<div class="pair"><span>' + k + '</span><b>' + v + '</b></div>')
    .join('')
const menu = (k, o) => '<label class="setting">' + plan[k][0] + select(k, o[k]) + '</label>'
const opts = (k, o) => '<div class="setting">' + plan[k][0] + toggle(k, o[k]) + '</div>'
// Keep interactive targets alive between pointerdown and pointerup, even as telemetry refreshes.
function livePanel(el, html) {
  if (!el || el._cache === html) return
  const old = Array.from(el.querySelectorAll('button'))
  if (!old.length) {
    setHTML(el, html)
    return
  }
  const draft = document.createElement('template')
  draft.innerHTML = html
  const fresh = Array.from(draft.content.querySelectorAll('button'))
  if (fresh.length !== old.length || old.some((b, i) => b.dataset.act !== fresh[i].dataset.act)) {
    setHTML(el, html)
    return
  }
  function patch(a, b) {
    if (a.nodeType === 3) {
      if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue
      return
    }
    if (a.nodeType === 1 && b.nodeType === 1) {
      for (const att of [...a.attributes]) if (!b.hasAttribute(att.name)) a.removeAttribute(att.name)
      for (const att of [...b.attributes])
        if (a.getAttribute(att.name) !== att.value) a.setAttribute(att.name, att.value)
    }
    const children = [...a.childNodes],
      target = [...b.childNodes]
    if (children.length !== target.length || children.some((c, i) => c.nodeName !== target[i].nodeName)) {
      a.replaceChildren(...target)
      return
    }
    for (let i = 0; i < children.length; i++) patch(children[i], target[i])
  }
  patch(el, draft.content)
  el._cache = html
}
function safelySteer(b, p, button) {
  if (button !== 0 || !b.s.staff[0].direct || !p) return false
  const value = { x: p.x, z: p.z }
  if (steer(b.s, value)) {
    b.commandLog.push({ tick: b.s.tick, steer: value })
    b.save()
    b.app.toast('接管修正 · 注意力 −' + rules.adjustCost)
  } else b.app.toast('超出条件 · 请选择有效目标或等待操作间隔')
  return true
}
export class Battle {
  constructor(app, cfg, restore = null) {
    this.app = app
    this.cfg = cfg
    const s = (this.s = new Sim(cfg))
    if (cfg.deployment) s.deploy(structuredClone(cfg.deployment))
    this.selectedGroup = 'all'
    this.fogMode = restore?.fogMode ?? 0
    this.layer = 'base'
    this.front = true
    this.hits = []
    this.tab = 0
    this.played = false
    this.paused = true
    this.rate = 1
    this.accum = 0
    this.keys = {}
    this.time = 0
    this.nextHud = -1
    this.commandLog = []
    this.trails = s.units.map(({ side, id, name, role }) => ({ side, id, name, role, path: [] }))
    this.foff = false
    this.startAlerts = new Set()
    this.lastAlert = -60
    this.ack = 0
    this.history = []
    this.remember()
  }
  async start(restore, progress) {
    const { s, app } = this
    if (restore) {
      this.foff = restore.foff
      this.commandLog = restore.log
      this.played = restore.tick > 0
      let i = 0,
        slice = performance.now()
      for (; s.tick <= restore.tick && !s.result; ) {
        while (this.commandLog[i]?.tick === s.tick) {
          let entry = this.commandLog[i++]
          if (entry.stopDirect) stopDirect(s)
          else if (entry.steer) steer(s, entry.steer)
          else if (entry.patch) s.order(entry.patch)
          else s.resolve(entry.id, entry.yes)
        }
        if (restore.tick === s.tick) break
        s.step()
        this.remember()
        s.effects.length = 0
        if (performance.now() - slice >= 62) {
          progress(s.tick / restore.tick)
          await new Promise((resolve) => setTimeout(resolve, 0))
          slice = performance.now()
        }
      }
      this.ack = s.logs.length
      this.startAlerts = new Set(restore.alerts || [])
    }
    if (s.result) return
    this.calcOrder()
    $('#game').innerHTML = `<main id="battle">
  <canvas id="field"></canvas><canvas id="plot"></canvas><div class="shade"></div>
  <div class="hud">
  <header class="tophud">
   <div class="cluster"><button class="brand" data-act="options" title="暂停菜单 · Esc">${mark}</button>
   <div id="targets"></div>
   <div id="timegroup"><span id="elapsed"></span><small> / ${clock(s.limit)}</small></div></div>
   <div class="speedbar"></div>
   <div class="cluster topbuttons"><span id="strength" title="我方可行动的徒步人员，不含车辆和指挥所"></span><span id="network"></span><span id="fogslot"></span>${btn('inspect', icon('pulse', 17) + '<span>动作</span>', 'ax-header', '动作诊断 · I')}${ib('fieldHelp', 'book', '指挥手册 · H')}${ib('options', 'menu', '暂停菜单 · Esc')}</div>
  </header>
  ${observerBar()}
  <section id="orders" class="panel"></section>
  <div class="leftbottom"><div id="rlog" class="panel"></div></div>
  <section id="info" class="panel"></section>
  <div id="decision"></div>
  <section class="mini panel"><div id="layerbar"></div><canvas id="map"></canvas><div id="mapkeys"></div></section>
  <div class="maptools">${ib('zoomIn', 'add', '放大')}${ib('zoomOut', 'minus', '缩小')}${ib('resetCamera', 'scope', '回到初始视角')}${ib('hide', 'eye', '隐藏界面 · Tab')}</div>
  <section id="qDeck" aria-label="现场指挥"></section><div id="playbar"></div><div class="sf-intercept"></div>
  </div><div id="hiddenHint">${btn('hide', '恢复界面　Tab', 'flat')}</div>
  </main>`
    this.world = new World($('#field'), s, app.sound, app.opt)
    this.world.fog = this.fogMode !== 2
    this.world.shade = this.fogMode === 0
    this.world.refreshFog()
    this.ctx = $('#plot').getContext('2d')
    this.deck = new FieldDeck(this)
    this.resize()
    this.bind()
    this.orders()
    this.speed()
    this.layerMenu()
    this.app.sound.scene('paused')
    this.world.draw(0, 0, null)
    this.hud()
    plot(this)
    mountMobile(this)
  }
  routes() {
    const s = this.s
    const routes = []
    for (const [i, g] of s.plans[0].groups.entries()) {
      if (!g.route.length && g.auto && this.layer !== 'route') continue
      const units = s.units.filter((u) => !u.side && live(u) && g.ids.includes(u.id))
      if (!units.length) continue
      const index = Math.min(...units.map((u) => u.wayIndex || 0))
      const origin = units.reduce((a, u) => ({ x: a.x + u.x / units.length, z: a.z + u.z / units.length }), {
        x: 0,
        z: 0,
      })
      routes.push({ color: teams[i].color, points: [origin, ...g.route.slice(index), g.goal] })
    }
    for (const u of s.units) {
      const t = u.directive
      if (u.side || !live(u) || !t?.active || !t.route.length) continue
      const points = t.returning ? [u, t.origin] : [u, ...t.route.slice(t.idx)]
      if (points.length > 1) routes.push({ color: '#ffc474', points })
    }
    return routes
  }
  draft() {
    return pendingPlan(this.s)
  }
  calcOrder() {
    const s = this.s
    const o = (this.pending = Object.assign(
      {},
      s.orders[0],
      ...s.queue.filter((q) => !q.side).map((q) => q.patch),
    ))
    const data = this.draft()
    const g = data.groups.find((t) => t.key === this.selectedGroup)
    if (g) {
      o.mission = g.mission
      o.style = g.style
      o.goal = g.goal
    }
    o.group = this.selectedGroup
  }
  submitPlan(data) {
    this.aim = false
    if (this.s.tick) {
      this.send({ plan: structuredClone(data) })
      return
    }
    // Construction orders are incremental. Keep the full sequence of
    // additions and cancellations so a reload recreates the same site IDs.
    const earlier = this.cfg.deployment?.works ?? []
    this.cfg.deployment = structuredClone(data)
    if (earlier.length) this.cfg.deployment.works = [...earlier, ...(this.cfg.deployment.works ?? [])]
    this.s.deploy(structuredClone(data))
    this.history.length = 0
    this.trails.forEach((u) => (u.path.length = 0))
    this.remember()
    this.world.models?.reset?.()
    this.world.frameId = null
    this.world.refreshFog()
    this.calcOrder()
    this.orders()
    this.save()
  }
  save() {
    this.app.saveBattle({
      cfg: this.cfg,
      log: this.commandLog,
      tick: this.s.tick,
      foff: this.foff,
      fogMode: this.fogMode,
      alerts: [...this.startAlerts],
    })
  }
  remember() {
    let s = this.s

    if (s.tick % 10 === 0 || s.result)
      this.history.push({
        t: s.t,
        held: s.objectives.filter((o) => o.taken).length,
        nodes: s.objectives.map(({ code, label, status, taken, online, blocked }) => ({
          code,
          label,
          status,
          taken,
          online,
          blocked,
        })),
        link: s.command[0].link,
        n: s.mode === 'field' ? s.fieldStatus().own : s.objectives.reduce((a, o) => a + (o.friendly || 0), 0),
        opp: s.mode === 'field' ? s.fieldStatus().opponent : s.objectives.reduce((a, o) => a + (o.enemy || 0), 0),
      })
    if (s.tick % 10 === 0 || s.result)
      for (const [i, u] of s.units.entries())
        if (live(u)) {
          if (this.trails[i].side !== u.side) {
            if (this.trails[i].path.length) this.trails.push(this.trails[i])
            this.trails[i] = { id: u.id, side: u.side, role: u.role, name: u.name, path: [] }
          }
          this.trails[i].path.push({ x: u.x, z: u.z, t: s.t })
        }
  }
  resize() {
    this.world.resize()
    let r = Math.min(1.5, devicePixelRatio),
      el = this.ctx.canvas
    el.width = innerWidth * r
    el.height = innerHeight * r
    this.ctx.setTransform(r, 0, 0, r, 0, 0)
    this.nextHud = -1
    this.mobileResize?.()
  }
  bind() {
    const el = $('#plot'),
      w = this.world
    el.onwheel = (e) => {
      e.preventDefault()
      if (this.watch) {
        w.zoom = clamp(w.zoom * Math.exp(e.deltaY * 0.0015), 7, 24)
        return
      }
      w.wheel(Math.exp(clamp(e.deltaY, -150, 150) * 0.0017), e.clientX, e.clientY)
    }
    el.oncontextmenu = (e) => e.preventDefault()
    let down = null,
      drag = false,
      touches = new Map(),
      lastDist
    const td = () => {
      let [a, b] = touches.values()
      return {
        d: Math.hypot(a.x - b.x, a.y - b.y),
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      }
    }
    el.onpointerdown = (e) => {
      let p = { x: e.clientX, y: e.clientY }
      down = p
      touches.set(e.pointerId, p)
      el.setPointerCapture(e.pointerId)
      this.deck.start(e)
      drag = false
      if (touches.size >= 2) {
        this.deck.stroke = null
        lastDist = td()
        drag = true
      }
    }
    el.onpointermove = (e) => {
      this.pointer = { x: e.clientX, y: e.clientY }
      if (this.deck.active && e.pointerType !== 'touch') this.deck.hover = w.point(e.clientX, e.clientY)
      if (down && touches.has(e.pointerId)) {
        touches.set(e.pointerId, this.pointer)
        if (touches.size >= 2) {
          const d = td()
          if (d.d > 10 && lastDist.d > 10) {
            if (!this.watch) w.pan(lastDist.x - d.x, lastDist.y - d.y)
            const turn = d.angle - lastDist.angle
            w.angle += Math.atan2(Math.sin(turn), Math.cos(turn))
            if (this.watch) w.zoom = clamp((w.zoom * lastDist.d) / d.d, 7, 24)
            else w.wheel(lastDist.d / d.d, d.x, d.y)
          }
          lastDist = d
          drag = true
          return
        }
        let dx = down.x - e.clientX,
          dy = down.y - e.clientY
        if (drag || Math.hypot(dx, dy) > 4) {
          drag = true
          if (this.deck.drag(e)) {
            down = this.pointer
            return
          }
          if (e.buttons === 2 || this.watch) {
            w.opening = false
            w.angle += dx * 0.006
          } else w.pan(dx, dy)
          down = this.pointer
        }
      }
      this.hover = this.find(e)?.id
      el.style.cursor =
        this.aim || this.deck.active ? 'crosshair' : drag ? 'grabbing' : this.hover ? 'pointer' : 'grab'
    }
    el.onpointercancel = () => {
      this.deck.stroke = null
      touches.clear()
      down = null
    }
    el.onpointerup = (e) => {
      touches.delete(e.pointerId)
      if (touches.size) {
        down = [...touches.values()][0]
        return
      }
      if (this.watch) {
        down = null
        drag = false
        return
      }
      if (drag && down && this.deck.stroke?.length > 1) {
        this.deck.mark(w.point(e.clientX, e.clientY), null, true)
      }
      this.deck.stroke = null
      if (!drag && down) {
        let p = w.point(e.clientX, e.clientY)
        if (safelySteer(this, p, e.button)) {
          down = null
          return
        }
        if (e.button === 2) {
          if (this.deck.active) this.deck.act('back')
          else if (
            !this.aim &&
            this.selected &&
            !this.hide &&
            !this.s.staff[0].direct &&
            actions.move.roles.includes(this.deck.u?.role)
          ) {
            this.deck.act('move')
            this.deck.mark(p)
          } else {
            this.aim = false
            this.orders()
          }
        } else if (this.deck.active) this.deck.mark(p, this.find(e))
        else if (this.aim) this.setGoal(p)
        else {
          let hit = this.find(e)
          if (!hit) {
            let best = 17
            for (const u of this.s.units)
              if (!u.side && u.n && !u.wreck && !u.transit) {
                const v = w.project(u, 0.8),
                  d = Math.hypot(v.x - e.clientX, v.y - e.clientY)
                if (d < best) {
                  hit = { id: u.id, friend: true }
                  best = d
                }
              }
          }
          this.site = null
          this.selected = hit?.friend ? hit.id : null
          this.intelId = hit && !hit.friend ? hit.id : null
          this.deck.refresh()
          this.nextHud = -1
        }
      }
      down = null
      drag = false
    }
    $('#map').onclick = (e) => {
      const r = e.target.getBoundingClientRect(),
        p = {
          x: ((e.clientX - r.left) / r.width) * mapWidth - edgeX,
          z: ((e.clientY - r.top) / r.height) * mapDepth - edgeZ,
        }
      if (this.aim) this.setGoal(p)
      else w.moveTo = p
    }
  }
  find(e) {
    return this.hits.find((q) => Math.abs(q.x - e.clientX) < 16 && Math.abs(q.y - e.clientY) < 14)
  }
  setGoal(p) {
    if (Math.abs(p.x) > edgeX || Math.abs(p.z) > edgeZ) {
      this.app.toast('请选择白色边界以内的地域')
      return
    }
    this.aim = false
    const g = this.s.nav.free(p)
    this.send({
      mission: this.pending.mission === 'withdraw' ? 'take' : this.pending.mission,
      goal: { x: g.x, z: g.z },
    })
  }
  send(patch) {
    if (patch.mission || patch.style || patch.goal || patch.window != null) patch.group ??= this.selectedGroup
    if (
      !this.s.tick &&
      !patch.plan &&
      (patch.mission || patch.style || patch.goal) &&
      patch.mission !== 'withdraw' &&
      !patch.window &&
      !this.pending.window
    ) {
      const data = this.draft()
      movedPlan(data, patch)
      this.submitPlan(data)
      this.app.sound.ui('order')
      const { group, mission, style, goal, auto, ...other } = patch
      if (!Object.keys(other).length) return
      patch = other
    }
    this.commandLog.push({ tick: this.s.tick, patch })
    this.s.order(patch)
    this.calcOrder()
    this.app.sound.ui('order')
    this.orders()
    this.nextHud = -1
    this.save()
  }
  change(k, v) {
    if (k === 'window') v = Number(v)
    if (k === 'mission' && v === 'withdraw') {
      this.app.confirm(
        '全线撤退',
        '所有编组将脱离接触。命令确认后 18 秒结束本场，并按失利结算。期间可改令。',
        '确认撤退',
        () => this.send({ mission: v, window: 0, group: 'all' }),
      )
      this.orders()
      return
    }
    if (k === 'mission' && ['repair', 'capture'].includes(v)) {
      this.send({
        mission: v,
        priority: v === 'repair' ? 'repair' : 'loot',
        forward: true,
        ...(v === 'capture' ? { salvage: true } : {}),
      })
      this.app.toast(v === 'repair' ? '维修优先 · 已允许工兵前出' : '缴获优先 · 已授权工兵检查弃车')
      return
    }
    if (k === 'group') {
      this.selectedGroup = v
      this.calcOrder()
      this.orders()
      return
    }
    this.send({ [k]: v })
  }
  orders() {
    const o = this.pending,
      s = this.s
    const at = s.objectives.find((t) => dist(o.goal, t) < 1)
    let tab = this.tab,
      html =
        tab === 0
          ? `<div class="briefbar"><span>${icon('flag', 15)} 任务指令</span><small>${doc[s.doctrine[0]][0]}</small></div>
  <div class="pair split">${select('mission', o.mission, s.mode==='field'?{...plan.mission[1],take:'前进'}:plan.mission[1])}${select('group', o.group)}</div>
  <div class="pair pick">${btn('aim', icon('pin', 15) + (this.aim ? '取消选点' : at ? at.code + ' · ' + at.name : '设点 ' + xy(o.goal)), this.aim ? 'active' : '', '点击后在地图上选择任务目标')}${ib('homeGoal', 'reset', s.mode === 'field' ? '恢复默认行动目标' : '恢复自动夺点')}</div>
  <div class="sub">战术风格</div>
  <div class="styles">${Object.entries(plan.style[1])
    .map(([k, v]) => btn('style/' + k, v, o.style === k ? 'active' : ''))
    .join('')}</div>
  ${menu('roe', o)}${menu('priority', o)}${opts('reserve', o)}`
          : tab === 1
            ? `<div class="briefbar"><span>${icon('settings', 15)} 常设指令</span><small>SOP</small></div>${menu('fire', o)}${menu('window', o)}${['fpv', 'salvage', 'forward', 'relocate'].map((k) => opts(k, o)).join('')}<p class="hint">仅对本方授权范围生效。自动火力仍需通过情报和安全距离检查。</p>`
            : '<div id="tabdata"></div>'
    $('#orders').innerHTML =
      `<div class="tabs">${['任务', '授权', '编组', '后勤'].map((t, i) => btn('tab/' + i, t, tab === i ? 'current' : '')).join('')}${ib('collapse', this.collapsed ? 'add' : 'minus', '收放面板')}</div>
  ${this.collapsed ? '' : '<div class="nd-links">' + btn('planner', icon('map', 16) + (s.tick ? '战术图' : '推演部署') + '<kbd>P</kbd>', 'planopen', '调整编组、路线与工事 · P') + (s.mode === 'field' ? '' : btn('nodes', icon('radio', 16) + '节点指挥<kbd>N</kbd>', 'planopen', '节点指挥 · N')) + '</div>'}
  ${this.collapsed ? '' : btn('quick/pick', icon('army', 16) + '现场指挥 <small>点我方标记选队</small><kbd>V</kbd>', 'q-open')}
  ${this.collapsed ? '' : btn('staff', icon('pulse', 16) + '参谋态势板 <b id="sf-budget"></b><kbd>T</kbd>', 'sf-open')}
  <div class="orderbody"  ${this.collapsed ? 'hidden' : ''}>${html}</div><div id="delivery"></div>`
    this.nextHud = -1
  }
  speed() {
    setHTML(
      $('.speedbar'),
      ib(
        'pause',
        this.paused ? 'play' : 'pause',
        this.paused ? '开始 / 继续 · 空格' : '暂停 · 空格',
        this.paused ? 'accent' : '',
      ) +
        speedList
          .map((r, i) => btn('rate/' + r, r + '×', this.rate === r ? 'active' : '', '速度 · ' + (i + 1)))
          .join(''),
    )
    setHTML(
      $('#playbar'),
      this.paused
        ? `<div class="pausebox">${this.played ? '<b>战术暂停</b><span>可继续下达指令</span>' : '<b>部署阶段</b><span>各组将按计划自主行动</span>'}${btn('pause', (this.played ? '继续行动' : '开始行动') + icon('play', 15), 'primary', '空格')}</div>`
        : '<div id="tips"></div>',
    )
  }
  pause(value = !this.paused) {
    this.paused = value
    this.played = true
    this.keys = {}
    this.app.sound.scene(value ? 'paused' : 'battle')
    this.speed()
    this.save()
  }
  layerMenu() {
    setHTML(
      $('#layerbar'),
      icon('layers', 15) +
        '<select aria-label="调试图层" id="layer">' +
        Object.entries(layers)
          .map(
            ([k, v]) =>
              '<option ' + (k === this.layer ? 'selected' : '') + ' value="' + k + '">' + v + '</option>',
          )
          .join('') +
        '</select>' +
        btn('front', '战线', this.front ? 'active' : ''),
    )
    setHTML(
      $('#fogslot'),
      btn(
        'fog',
        icon(this.fogMode === 0 ? 'fog' : 'eye', 16) + ['战争迷雾', '无雾层', '全图观察'][this.fogMode],
        this.world.fog ? 'fogbutton' : 'fogbutton danger',
        '切换迷雾 · F · 士兵始终依靠自身视野',
      ),
    )
  }
  info() {
    let s = this.s,
      u = s.units.find((t) => t.id === this.selected && t.side === 0),
      e = this.world.known.find((i) => i.id === this.intelId)
    if (!this.world.fog && this.intelId) u = s.units.find((t) => t.id === this.intelId)
    const close = ib('clear', 'close', '关闭详情')
    return u
      ? `<div class="pair"><h3>${u.side ? '敌方 · ' : ''}${u.name}　<em>${u.variant === 'tank' ? '主战坦克' : u.tradeName || names[u.role]}</em></h3>${close}</div>
  ${u.equipment ? '<p class="kit-line">' + u.equipment + (u.grenades != null ? ' · 剩余 ' + u.grenades + ' 枚' : '') + (u.cellPower != null ? ' · 电量 ' + Math.ceil(u.cellPower) + ' 秒' : '') + '</p>' : ''}
  ${kitText(u) ? '<p class="kit-line">' + kitText(u) + '</p>' : ''}
  ${s.t - (u.rushWarn ?? -10) < 4 ? '<div class="danger">开阔地连续受火 · 改线或封烟</div>' : ''}
  ${!u.side ? unitReadout(s, u) : ''}
  ${!u.side && u.directive ? '<div class="amber">' + actions[u.directive.kind].name + ' · ' + (s.t < u.directive.start ? '等待 ' + Math.ceil(u.directive.start - s.t) : '余 ' + Math.ceil(u.directive.until - s.t)) + ' 秒</div>' : ''}
  <b class="${u.side ? 'other-force' : 'own-force'}">${u.state}　${u.n}/${u.maxN}</b>
  <p class="note">${u.reason || '等待情况更新'}</p>
  ${u.side ? '' : '<p style="color:var(--gold)">' + (plan.group[1][u.groupKey] || '独立行动') + (u.role === 'supply' ? ' · 载弹 ' + Math.floor(u.supplyAmmo) + ' · 燃料 ' + Math.floor(u.supplyFuel) : u.role === 'apc' ? ' · 燃料 ' + u.fuel.toFixed(1) : '') + '</p>'}
  ${u.work ? meter(u.work, 'cyan') : ''}
  <div class="duo">${fields({ 通信: pct(u.link), 士气: pct(u.morale), 疲劳: pct(u.fatigue), 压制: pct(u.suppression), 掩体: pct(u.cover), 负重: pct(u.load), 弹药: u.ammo, 战力: pct(Math.max(0, (u.n - 1 + u.hp / 100) / Math.max(1, u.maxN))) })}</div>
  <div class="note">${u.tier} · ${u.degrade || '集结中'} · ${plan.style[1][u.style] || '自动'}</div><div class="note">${u.carry ? carryName[u.carry] : u.cargo ? '携行战利品 ' + u.cargo : u.replan || '阵位就绪'}</div>
  ${u.link < 0.35 ? '<div class="danger">弱链路 · 协同受限</div>' : ''}
  ${u.side ? '<div class="other-force">全图观察 · 对方数据</div>' : btn('follow/' + u.id, icon('scope', 14) + '定位小队', 'flat') + btn('staff/' + u.id, '小队指令', 'sf-army')}`
      : e
        ? `<div class="pair"><h3 class="other-force">情报 / ${names[e.role]}</h3>${close}</div>${fields({ 情报源: e.source, 置信度: pct(e.confidence), 最后报告: clock(e.time), 坐标: xy(e) })}<p class="note">${s.t - e.time > 1.25 ? '已丢失接触，标记为最后位置。' : '接触中，情报正在更新。'}</p>`
        : ''
  }
  hud() {
    const s = this.s,
      w = this.world,
      o = s.objectives.find((v) => !v.taken) || s.objective,
      r = s.resources[0],
      q = s.queue.filter((v) => !v.side),
      cmd = s.command[0],
      t = s.t
    const known = w.known.filter((e) => !e.disabled)
    if (!q.length && !this.aim && !this.collapsed && this.tab === 0) {
      const current =
        this.selectedGroup === 'all'
          ? s.orders[0]
          : s.plans[0].groups.find((g) => g.key === this.selectedGroup)
      if (
        current &&
        (dist(current.goal, this.pending.goal) > 0.1 || current.mission !== this.pending.mission)
      ) {
        this.calcOrder()
        const site = s.objectives.find((v) => dist(v, current.goal) < 1)
        setHTML(
          $('#orders [data-act="aim"]'),
          icon('pin', 15) + (site ? site.code + ' · ' + site.name : '设点 ' + xy(current.goal)),
        )
      }
    }
    setHTML($('#elapsed'), clock(t))
    statusLine(this)
    const b = s.staff[0],
      direct = s.units[b.direct - 1]
    if ($('#sf-budget'))
      setHTML($('#sf-budget'), '注意力 ' + Math.floor(b.attention) + ' · 带宽 ' + s.band[0])
    if ($('.m-staff'))
      $('.m-staff').classList.toggle(
        'sf-urgent',
        b.alerts.some((a) => a.weight >= rules.urgent),
      )
    setHTML(
      $('.sf-intercept'),
      direct?.directive
        ? '接管 ' +
            (direct.variant==='tank'?'主战坦克':names[direct.role]) +
            ' · ' +
            actions[direct.directive.kind].name +
            ' · 点图修正 · ' +
            Math.ceil(direct.directive.until - t) +
            ' 秒 ' +
            btn('releaseDirect', '退出', 'link')
        : '',
    )
    const f = s.fieldStatus()
    livePanel(
      $('#targets'),
      f ? '<div class="encounter-score" title="战斗组数；低于初始20%并持续15秒结算。"><b>野战遭遇</b><span>我 '+f.own+'/'+f.ownInitial+'　敌 '+f.opponent+'/'+f.opponentInitial+'</span><small>' + (f.phase==='engage' ? '击败对方战斗组 · 地标不计分' : (f.phase==='winning'?'胜利':f.phase==='losing'?'失败':'平局')+'倒计时 '+Math.max(0,Math.ceil(f.required-f.hold))+'秒')+'</small></div>' :
      s.objectives
        .map((v, i) =>
          btn(
            'target/' + i,
            '<b>' + v.code + '</b><span>' + nodeStatus(v) + '</span>',
            tone(v),
            '定位' + v.name + ' · ' + v.label + ' · ' + nodeStatus(v),
          ),
        )
        .join(''),
    )
    const present = s.units.reduce(
      (n, u) => n + (!u.side && live(u) && !['apc', 'supply', 'tow', 'hq'].includes(u.role) ? u.n : 0),
      0,
    )
    setHTML($('#strength'), icon('army', 14) + '我方 ' + present + ' 人')
    setHTML($('#network'), icon('signal', 17) + pct(cmd.link) + (cmd.ew ? ' 干扰' : ''))
    setHTML(
      $('#delivery'),
      '<div class="pair"><span class="' +
        (q.length ? 'amber' : 'cyan') +
        '">' +
        (q.length ? '在途 ' + q.length + '　' + Math.max(0, q[0].eta - t).toFixed(1) + ' s' : '指令已确认') +
        '</span>带宽 ' +
        s.band[0] +
        '/' +
        limitsFor(s,0).band +
        '</div>' +
        (this.collapsed
          ? ''
          : q
              .slice(0, 2)
              .map((v) => '<div class="cut">' + v.text + '</div>')
              .join('')),
    )
    if (this.tab === 2)
      livePanel(
        $('#tabdata'),
        s.units
          .filter((u) => u.side === 0 && !u.wreck)
          .map((u) =>
            btn(
              'follow/' + u.id,
              '<i class="dot ' +
                (u.link < 0.34 || !live(u) ? 'bad' : '') +
                '"></i><b>' +
                (plan.group[1][u.groupKey]?.[0] || '·') +
                ' / ' +
                u.name +
                '</b><span>' +
                (u.variant === 'tank' ? '主战坦克' : u.tradeName || names[u.role]) +
                '</span><span>' +
                activity(u) +
                '</span>',
              'roster ' + (u.id === this.selected ? 'active' : ''),
            ),
          )
          .join(''),
      )
    if (this.tab === 3)
      livePanel(
        $('#tabdata'),
        '<div class="duo">' +
          fields(Object.fromEntries(Object.keys(amounts).map((k) => [amounts[k], Math.floor(r[k])]))) +
          fields({
            补给送达: s.stats[0].deliveries || 0,
            前送弹药: s.stats[0].deliveredAmmo || 0,
            乘员组: s.reserveCrew?.[0] ?? 1,
            伤员: s.stats[0].wounded,
            后送: s.stats[0].evacuated,
            缴获: s.stats[0].captured,
            维修: s.stats[0].repaired,
          }) +
          '</div><hr>' +
          s.units
            .filter((u) => u.side === 0 && ['supply', 'tow', 'engineer', 'medic', 'hq'].includes(u.role))
            .map((u) =>
              btn(
                'follow/' + u.id,
                '<div class="pair"><b>' +
                  u.name +
                  '</b>' +
                  u.state +
                  '</div>' +
                  meter(u.role === 'supply' ? u.transfer || u.supplyAmmo / 64 : u.work || u.link, 'cyan'),
                'supportrow',
              ),
            )
            .join(''),
      )
    this.deck.refresh()
    if (this.site) livePanel($('#qDeck'), siteBar(s, this.site))
    livePanel($('#info'), this.info())
    const log = s.logs.filter((l) => l.side !== 1)
    livePanel(
      $('#rlog'),
      '<div class="pair"><span class="row">' +
        icon('radio', 14) +
        ' 战场通信</span>' +
        btn('inspect', '动作诊断', 'link') +
        btn('logs', '全部记录 ' + icon('chevron', 13), 'link') +
        '</div>' +
        actionTicker(s, log, this.layer)
          .slice(-3)
          .reverse()
          .map(
            (l) =>
              '<div class="cut lv' +
              l.level +
              '" title="' +
              l.text +
              '"><time>' +
              clock(l.t) +
              '</time>' +
              l.text +
              '</div>',
          )
          .join(''),
    )
    const req = s.requests.find((r) => r.side === 0 && r.decision == null)
    const correcting =
      req && q.find((x) => x.patch.directive?.kind === 'adjust' && x.patch.directive.subject === req.id)
    const prompt = req
      ? [
          '火力待批 · ' + Math.ceil(req.expires - t) + ' 秒',
          req.text +
            (correcting
              ? ' · 修正传递中' + (this.paused ? '，先继续行动收令' : '')
              : req.correction
                ? ' · 已修正 ' + xy(req.correction)
                : ''),
          btn(
            'accept/' + req.id,
            correcting ? '按原点批准' : req.correction ? '批准修正' : '批准',
            'primary',
          ) +
            btn('deny/' + req.id, '否决') +
            (req.type === 'mortar' ? btn('correct/' + req.unitId, '修正') : ''),
        ]
      : this.prompt && this.prompt.end > t
        ? this.prompt.item
        : null
    livePanel(
      $('#decision'),
      prompt && !(req && this.deck.d?.kind === 'adjust' && this.deck.d.subject === req.id)
        ? '<div class="panel signal"><div class="pair"><strong>' +
            prompt[0] +
            '</strong>' +
            (req ? '' : ib('dismiss', 'close', '关闭')) +
            '</div><p>' +
            prompt[1] +
            '</p><div class="row">' +
            prompt[2] +
            '</div></div>'
        : '',
    )
    const warn =
      cmd.retreat != null
        ? '撤退倒计时 ' + Math.max(0, Math.ceil(18 - t + cmd.retreat)) + ' 秒 · 改令可取消'
        : f ? '击败对方战斗组 · 地标不计分' : '控制 ' +
          s.objectives.filter((v) => v.taken).length +
          ' / 3　' +
          (this.aim
            ? '点击地图设置目标'
            : $('#battle').classList.contains('handheld')
              ? '节点 · 调整优先级'
              : 'N 节点指挥 · P 调整计划')
    setHTML(
      $('#tips'),
      (f ? '<span class="tipline">'+icon('flag',14)+warn+'</span>' : btn('target', icon('flag', 14) + warn, 'tipline')) +
        '<small>' +
        (this.layer === 'actions'
          ? '虚线圈为推断线索 · I 检查动作与协同'
          : this.layer === 'cost'
            ? '蓝色通行顺畅 · 红色通行成本高'
            : this.layer === 'link'
              ? '蓝色链路正常 · 红色链路衰减'
              : known.length
                ? '敌情 ' + known.length + ' 条　 ·　当前可见'
                : '滚轮缩放　拖动平移　Q / E 旋转') +
        '</small>',
    )
    const corners = [
      [0, 0],
      [w.w, 0],
      [w.w, w.h],
      [0, w.h],
    ].map(([x, y]) => w.point(x, y))
    setHTML(
      $('#mapkeys'),
      '<span class="own-force">▰ 我方</span><span class="other-force">◆ 敌方</span><span class="amber">◇ 目标</span>',
    )
    if (!this.hide)
      chart($('#map'), 'mini', s, {
        corners,
        fog: w.fog,
        shade: w.shade,
        visible: (u) => w.visible(u),
        routes: this.routes(),
        selected: this.selected,
      })
  }
  alerts() {
    const s = this.s,
      t = s.t
    const messages = s.logs.slice(this.ack).filter((l) => l.side === 0 && l.level > 1)
    this.ack = s.logs.length
    let importance = messages.length > 0
    const b = s.staff[0],
      a = b.alerts[0]
    if (!this.firstContact && s.command[0].contact) {
      this.firstContact = true
      importance = true
    }
    if (t >= (this.checkpoint || rules.reviewStart) && a && this.pending.mission !== 'withdraw') {
      this.checkpoint = t + rules.reviewPeriod
      if (a.weight >= rules.warn) {
        this.prompt = {
          end: t + 12,
          item: [
            a.title,
            a.reason + ' · ' + a.choice,
            btn('staff', '参谋态势板', 'smallaction') + btn('dismiss', '维持原令', 'link'),
          ],
        }
        if (a.weight >= rules.urgent) importance = true
      }
    }
    const report = b.notices[0]
    if (report && report !== this.lastReceipt && ['拒绝', '确认', '延迟', '中断'].includes(report.status)) {
      this.lastReceipt = report
      if (report.title.startsWith('小队') || report.title.startsWith('接管'))
        this.app.toast(report.status + ' · ' + report.title + ' · ' + report.reason)
    }
    if (importance && t - this.lastAlert > 9) {
      this.lastAlert = t
      this.app.sound.ui('alert')
      if (this.app.opt.pace === 'pause') this.pause(true)
      if (this.app.opt.pace === 'slow' && this.rate > 1) {
        this.rate = 1
        this.speed()
        this.app.toast('关键情况 · 已降至正常速度')
      }
    }
  }
  frame(wall) {
    const s = this.s
    this.time += wall
    const before = s.t
    if (!this.paused) {
      this.accum += wall * this.rate
      while (this.accum >= 0.1 && !this.paused && !s.result) {
        this.accum -= 0.1
        const len = s.queue.length,
          doctrine = s.doctrine[0],
          win = s.orders[0].window
        s.step()
        this.remember()
        if (s.tick % 80 === 0) this.save()
        if (len !== s.queue.length || win !== s.orders[0].window) {
          this.calcOrder()
          if (win !== s.orders[0].window || doctrine !== s.doctrine[0]) this.orders()
        }
        this.alerts()
      }
    }
    if (s.result) {
      this.app.finish(this)
      return
    }
    const motion = Object.keys(this.keys).length ? this.keys : null
    if (this.watch) watchFrame(this, wall)
    this.world.draw(s.t - before, wall, motion, this.paused ? s.t - before : wall * this.rate)
    if (this.time > this.nextHud) {
      this.hud()
      this.nextHud = this.time + 0.2
    }
    plot(this)
  }
  key(e) {
    if (e.repeat) return
    if (this.watch && ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) return
    if (e.code === 'KeyZ' || (e.code === 'Escape' && this.watch)) {
      this.act('watch')
      return
    }
    if (this.deck.active && e.code === 'Enter') {
      e.preventDefault()
      this.deck.act('send')
      return
    }
    if (this.deck.active && e.code === 'Backspace') {
      e.preventDefault()
      this.deck.act('undo')
      return
    }
    if (e.code === 'Escape') {
      if (this.deck.active) {
        this.deck.act('back')
        return
      }
      if (this.aim) {
        this.aim = false
        this.orders()
      } else if (this.selected || this.intelId || this.site) this.act('clear')
      else if (this.hide) this.act('hide')
      else this.app.options()
      return
    }
    const act = {
      Space: 'pause',
      KeyV: 'quick/pick',
      KeyF: 'fog',
      KeyP: 'planner',
      KeyN: 'nodes',
      KeyH: 'fieldHelp',
      Tab: 'hide',
      KeyL: 'logs',
      KeyI: 'inspect',
      KeyR: 'resetCamera',
      KeyT: 'staff',
      KeyG: 'aim',
      KeyC: 'target',
      Digit1: 'rate/0.5',
      Digit2: 'rate/1',
      Digit3: 'rate/2',
      Digit4: 'rate/4',
    }[e.code]
    if (act) {
      e.preventDefault()
      this.app.action(act)
      return
    }
    if (['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE'].includes(e.code)) this.keys[e.code] = 1
  }
  act(key, param) {
    const w = this.world,
      s = this.s
    this.nextHud = -1
    if (['watch', 'watchStep', 'watchUnit'].includes(key)) {
      toggleWatch(this, key)
      return
    }
    if (this.watch && !['rate', 'pause', 'fog', 'hide'].includes(key)) toggleWatch(this, 'watch')
    if (key === 'site' && this.site) {
      const { code, act } = this.site
      if (param === 'close') this.act('clear')
      else if (param === 'send' && act) {
        const { policy, why } = sitePlan(s, code, act)
        if (!why) {
          this.send({ policy })
          this.site.act = ''
          this.app.toast('节点改令已发送 · ' + code)
        }
      } else this.site.act = act === param ? '' : param
      return
    }
    if (
      [
        'clear',
        'follow',
        'aim',
        'hide',
        'staff',
        'planner',
        'nodes',
        'homeGoal',
        'quick',
        'correct',
      ].includes(key)
    )
      this.site = null
    if (key === 'quick') {
      this.deck.act(param)
      return
    }
    if (['clear', 'follow', 'aim', 'hide', 'staff', 'planner', 'nodes', 'homeGoal'].includes(key))
      this.deck.cancel()
    switch (key) {
      case 'pause':
        this.pause()
        break
      case 'rate':
        this.rate = Number(param)
        this.pause(false)
        break
      case 'aim':
        this.aim = !this.aim
        this.orders()
        break
      case 'staff':
        this.prompt = null
        openStaff(this.app, param)
        break
      case 'correct': {
        const request = s.requests.find(
          (q) => q.side === 0 && q.unitId === Number(param) && q.type === 'mortar' && q.decision == null,
        )
        if (!request || !live(s.units[request.unitId - 1])) {
          this.app.toast('火力申请已经结束')
          break
        }
        if (s.staff[0].direct) {
          this.app.toast('请先结束直接接管')
          break
        }
        this.pause(true)
        this.deck.locate(request.unitId)
        this.deck.act('adjust')
        w.moveTo = { x: request.x, z: request.z }
        break
      }
      case 'releaseDirect':
        if (stopDirect(s)) {
          this.commandLog.push({ tick: s.tick, stopDirect: true })
          this.save()
          this.nextHud = -1
        }
        break
      case 'nodes':
        if(s.mode === 'field') { this.app.toast('野战遭遇中地标仅用来定位'); break }
        openNodes(this.app, s)
        break
      case 'planner':
        this.app.planner = new Planner(this)
        break
      case 'target': {
        this.focusId = param == null ? ((this.focusId ?? -1) + 1) % 3 : Number(param)
        const target = s.objectives[this.focusId]
        if (this.aim) this.setGoal(target)
        else {
          w.moveTo = { x: target.x, z: target.z }
          if (!this.deck.active && !s.staff[0].direct) {
            this.selected = this.intelId = null
            this.deck.cancel()
            this.site = s.mode === 'field' ? null : { code: target.code, act: '' }
          }
        }
        break
      }
      case 'homeGoal': {
        this.aim = false
        const goal = s.nextSite()
        this.send({ mission: 'take', goal: { x: goal.x, z: goal.z }, auto: true, window: 0 })
        break
      }
      case 'switch':
        this.change(param, !this.pending[param])
        this.prompt = null
        break
      case 'style':
        this.change('style', param)
        this.prompt = null
        break
      case 'urgent':
        this.change('priority', param)
        this.prompt = null
        break
      case 'dismiss':
        this.prompt = null
        break
      case 'accept':
      case 'deny': {
        const yes = key === 'accept',
          id = Number(param)
        s.resolve(id, yes)
        this.commandLog.push({ tick: s.tick, id, yes })
        this.app.sound.ui('order')
        this.save()
        break
      }
      case 'front':
        this.front = !this.front
        this.layerMenu()
        break
      case 'fog':
        this.fogMode = (this.fogMode + 1) % 3
        w.fog = this.fogMode !== 2
        w.shade = this.fogMode === 0
        this.intelId = null
        if (!w.fog) this.foff = true
        this.save()
        w.refreshFog()
        this.layerMenu()
        this.app.toast(
          [
            '战争迷雾 · 隐藏未发现的敌军',
            '无雾层 · 未发现的敌军仍隐藏',
            '全图观察 · 仅玩家可见全场，双方士兵仍需侦察',
          ][this.fogMode],
        )
        break
      case 'tab':
        this.tab = Number(param)
        this.collapsed = false
        this.orders()
        break
      case 'collapse':
        this.collapsed = !this.collapsed
        this.orders()
        break
      case 'clear':
        this.selected = this.intelId = null
        this.deck.refresh()
        break
      case 'follow':
        this.selected = Number(param)
        this.intelId = null
        w.moveTo = s.units.find((u) => u.id === this.selected)
        break
      case 'zoomIn':
      case 'zoomOut':
        w.wheel(key === 'zoomIn' ? 0.76 : 1.32, w.w / 2, w.h / 2)
        break
      case 'resetCamera':
        w.resetCamera()
        break
      case 'hide':
        this.hide = !this.hide
        $('#battle').classList.toggle('clean', this.hide)
        break
    }
  }
}
