import { $, btn, names, icon, pct } from './ui.js'
import { kits } from './kit.js'
import { actions, distance, living, point } from './command.js'
import { tools, draft, shortcuts, hasTarget, choices, validPoint, preview, applyStroke } from './quick.js'
import { buildable } from './irregular.js'
import { workTypes } from './works.js'
import { drawSight } from './sight.js'
import { infiltration } from './approach.js'

const tool = (k, label, art, cls = '', hint = '') =>
  btn('quick/' + k, (art ? icon(art, 17) : '') + label, cls, hint)
const text = (el, str) => {
  if (el.textContent !== str) el.textContent = str
}
const role = (u) => (u.variant === 'tank' ? '主战坦克' : u.tradeName || names[u.role] || '分队')
const available = (u) => u && u.side === 0 && living(u) && !u.abandoned
const current = (b, id) => b.s.units[id - 1]
const arc = (d) => actions[d?.kind]?.aim === 'arc'
const xy = (p) => ({ x: Math.round(10 * p.x) / 10, z: Math.round(10 * p.z) / 10 })
export const kitText = (u) =>
  u.kit === 'plate'
    ? '完好护板 ' + u.plates + ' 件'
    : u.kit === 'ammo'
      ? '背囊 ' + u.spareAmmo + ' 份' + (u.handoff ? ' · 分弹 ' + pct(u.handoff.progress) : '')
      : kits[u.kit]?.name || ''
const help = {
  pair: '先点一支友军提供 90° 掩护，再画机动队路线。机动队收令后等 3 秒，两令独立执行。',
  build: '选择工事，在地面拖线。施工队按现有任务自动调度。',
}
const title = (u) => u.name + ' · ' + role(u)
const cmdname = (d) => tools[d.kind]?.[0] || actions[d.kind]?.name
const rgb = { gold: '#ffbf72', aqua: '#84eddf', bad: '#ff9480' }
function selectUnits(s, uid) {
  return (
    '<select class="q-squad" aria-label="选择并定位我方分队">' +
    s.units
      .filter(available)
      .map(
        (v) =>
          '<option value="' + v.id + '" ' + (v.id === uid ? 'selected' : '') + '>' + title(v) + '</option>',
      )
      .join('') +
    '</select>'
  )
}
export class FieldDeck {
  constructor(b) {
    this.b = b
    this.el = $('#qDeck')
    this.el.onchange = (e) => {
      const { value, classList } = e.target
      e.target.blur()
      if (classList.contains('q-squad')) this.locate(+value)
      else if (classList.contains('q-via')) this.d.approach = value
      else if (classList.contains('q-kind')) this.act(value)
      this.refresh()
    }
  }
  get u() {
    return current(this.b, this.b.selected)
  }
  get active() {
    return this.d?.uid === this.b.selected && !!this.d
  }
  cancel() {
    this.d = null
    this.stroke = null
    this.hover = null
    this.details = false
    this.b.nextHud = -1
  }
  locate(id) {
    const b = this.b
    this.cancel()
    if (!available(current(b, id))) return
    b.aim = false
    b.act('follow', id)
    this.refresh()
  }
  act(k) {
    const b = this.b,
      u = this.u,
      s = b.s
    if (k === 'pick') {
      const unit = s.units.find((v) => available(v) && v.role === 'rifle') || s.units.find(available)
      if (unit) this.locate(unit.id)
      return
    }
    if (!available(u) || s.staff[0].direct) {
      this.cancel()
      return
    }
    const d = this.d
    if (k === 'close') {
      this.cancel()
      b.act('clear')
    } else if (k === 'back') this.cancel()
    else if (k === 'info') this.details = !this.details
    else if (k === 'sight') this.eye = !this.eye
    else if (k === 'center') b.world.moveTo = u
    else if (k === 'send' && d && d.uid === u.id) {
      const plan = preview(s, u, d)
      if (plan.why) {
        b.app.toast(plan.why)
        return
      }
      if (d.kind === 'build') {
        if (!s.tick) b.submitPlan({ ...b.draft(), works: [plan.work] })
        else b.send({ construction: [plan.work] })
        b.app.toast(
          workTypes[d.work].name +
            ' · ' +
            (s.tick ? '工单在途' : '已排入施工') +
            ' · ' +
            plan.cost +
            ' 份建材',
        )
      } else {
        for (const order of plan.directives) b.send({ directive: structuredClone(order) })
        b.app.toast(
          (plan.directives.length > 1 ? '两队分别收令' : u.name + ' · ' + cmdname(d)) +
            ' · ' +
            (plan.delayed ? '等待传递' : '已发送'),
        )
      }
      this.cancel()
    } else if (k === 'undo' && d) {
      if (d.route.length) d.route.pop()
      else if (d.kind !== 'adjust') delete d.subject
      this.hover = null
    } else if (k === 'screen' && d) d.screen = !d.screen
    else if (k === 'prepare' && d) d.prepare = !d.prepare
    else if (d && d.kind === 'build' && workTypes[k]) {
      d.work = k
      d.route = []
      this.hover = null
    } else if (shortcuts(u).includes(k)) {
      this.cancel()
      b.aim = false
      this.d = draft(u.id, k)
      if (k === 'adjust') {
        const fire = choices(s, u, this.d)[0]
        this.d.subject = fire?.id
        if (fire) b.world.moveTo = point(fire)
      }
    }
    b.nextHud = -1
    this.refresh()
  }
  refresh() {
    const b = this.b,
      s = b.s,
      u = this.u,
      root = $('#battle')
    if (b.site) {
      this.uid = null
      this.key = null
      root.classList.add('has-deck')
      root.classList.remove('q-detail', 'q-active')
      this.el.dataset.mode = 'site'
      return
    }
    if (this.el.dataset.mode === 'site') {
      this.el._cache = null
      this.el.innerHTML = ''
      this.el.dataset.mode = ''
    }
    const show = available(u) && !b.aim && !s.staff[0].direct
    if (this.uid !== u?.id || (!show && this.el.firstChild)) {
      this.cancel()
      this.eye = false
      this.uid = u?.id
    }
    root.classList.toggle('has-deck', !!show)
    root.classList.toggle('q-detail', !!this.details)
    root.classList.toggle('q-active', !!this.active)
    if (!show) {
      this.key = null
      this.el.innerHTML = ''
      return
    }
    const d = this.d,
      menu = shortcuts(u)
    const key = [
      u.id,
      d?.kind,
      d?.work,
      this.eye,
      this.details,
      d?.prepare,
      d?.screen,
      !!u.directive,
      s.units
        .filter(available)
        .map((v) => v.id)
        .join('-'),
      ...(d?.kind === 'probe' ? s.map.tunnels.filter((t) => !t.side && !t.closed).map((t) => t.id) : []),
    ].join('/')
    if (this.key !== key) {
      this.key = key
      const head =
        selectUnits(s, u.id) +
        tool('center', '', 'scope', 'q-icon', '定位分队') +
        '<span class="q-state"></span>' +
        (!d && u.members ? btn('watch', '跟拍', 'q-watch', '跟拍分队 · Z') : '') +
        tool('sight', '视界', 'eye', this.eye ? 'lit' : '', '青色观察 · 金色直射 · 橙色遮挡') +
        (d ? '' : tool('info', '详情', 'logs', this.details ? 'lit' : '')) +
        tool('close', '', 'close', 'q-icon', '取消并关闭')
      let row = ''
      if (!d) {
        const short = menu.slice(0, 6)
        const more = menu.slice(6)
        row = short
          .map((k) =>
            tool(k, tools[k][0], tools[k][1], k === 'move' ? 'fav' : '', help[k] || actions[k]?.hint),
          )
          .join('')
        if (more.length)
          row +=
            '<select class="q-kind" aria-label="更多战场指令"><option value="">更多</option>' +
            more.map((k) => '<option value="' + k + '">' + tools[k][0] + '</option>').join('') +
            '</select>'
      } else {
        const k = d.kind
        const extra =
          k === 'build'
            ? Object.entries(workTypes)
                .filter(([id]) => buildable(s, 0, id))
                .map(([id, w]) => tool(id, w.name, null, id === d.work ? 'lit' : ''))
                .join('')
            : k === 'move'
              ? tool('prepare', '等火力', null, d.prepare ? 'lit' : '', '先等火力准备，仍需目标和授权')
              : k === 'probe'
                ? '<select class="q-via" aria-label="接近方式">' +
                  [
                    ['cover', '沿掩体'],
                    ['tunnel', '优先地道'],
                    ...s.map.tunnels
                      .filter((v) => !v.side && !v.closed)
                      .map((v) => ['via-' + v.id, v.id + ' 号地道']),
                  ]
                    .map(
                      ([id, label]) =>
                        '<option value="' +
                        id +
                        '" ' +
                        (d.approach === id ? 'selected' : '') +
                        '>' +
                        label +
                        '</option>',
                    )
                    .join('') +
                  '</select>' +
                  tool('screen', '遇敌封烟', null, d.screen ? 'lit' : '')
                : ''
        row =
          tool('back', '返回', 'left') +
          '<strong>' +
          cmdname(d) +
          '</strong>' +
          extra +
          '<span class="q-cost"></span>' +
          tool('undo', '', 'reset', 'q-icon', '撤销上一点') +
          tool('send', k === 'build' ? '施工' : '下令', 'check', 'primary')
      }
      this.el.dataset.mode = d?.kind || 'browse'
      this.el.innerHTML =
        '<div class="q-key"></div><div class="q-head">' +
        head +
        '</div><div class="q-row">' +
        row +
        '</div><div class="q-foot"></div>'
    }
    const q = s.queue.filter((a) => !a.side && a.patch.directive?.uid === u.id).at(-1)
    const t = u.directive
    const latest = s.staff[0].history.findLast?.(
      (e) => e.uid === u.id && s.t - e.t < 5 && ['拒绝', '中断'].includes(e.status),
    )
    const status = q
      ? q.waiting || cmdname(q.patch.directive) + ' · 在途 ' + Math.max(0, q.eta - s.t).toFixed(1) + ' 秒'
      : latest
        ? latest.status + ' · ' + latest.reason
        : t
          ? cmdname(t) + ' · ' + Math.ceil(t.until - s.t) + ' 秒'
          : u.state
    const stat = this.el.querySelector('.q-state')
    text(
      stat,
      status +
        (u.maxAmmo ? '　弹 ' + u.ammo : '') +
        '　' +
        (u.members ? u.n + ' 人' : '') +
        '　通信 ' +
        pct(u.link),
    )
    stat.title = stat.textContent
    const foot = this.el.querySelector('.q-foot')
    if (!d) {
      text(
        foot,
        [
          u.equipment || role(u),
          kitText(u),
          u.jammed ? '卡壳' : u.suppression > 0.48 ? '受压 ' + pct(u.suppression) : u.action?.name,
          u.link < 0.23 ? '失联' : null,
          '注意力 ' + Math.floor(s.staff[0].attention) + ' · 带宽 ' + s.band[0],
        ]
          .filter(Boolean)
          .join('　'),
      )
      return
    }
    const build = d.kind === 'build',
      route = d.route
    let pending = d
    if (build && this.stroke?.length > 1) pending = { ...d, route: [this.stroke[0], this.stroke.at(-1)] }
    const v = preview(s, u, pending)
    const length = route.reduce((n, p, i) => n + distance(route[i - 1] || u, p), 0)
    const info = build
      ? '余料 ' +
        v.stock +
        (v.meters ? '　' + v.meters.toFixed(1) + ' 米 · 用 ' + v.cost + ' 料 · ' + v.seconds + ' 秒' : '')
      : '注意力 −' +
        (v.cost ?? 0) +
        ' · 带宽 ' +
        (v.slots ?? 0) +
        ' · ' +
        (v.delayed ? '需排队' : (d.kind === 'pair' ? '首令 ' : '') + (s.estimate() - s.t).toFixed(1) + ' 秒')
    text(this.el.querySelector('.q-cost'), build ? '' : info)
    const subject = d.subject != null ? choices(s, u, d).find((v) => v.id === d.subject) : null
    let tip =
      v.why ||
      (build
        ? d.work === 'trap'
          ? '中央生效 · 会误伤，工兵可排险'
          : '自动派工 · 到场后开工'
        : (subject?.name || (subject ? role(subject) : '')) + ' ' + (help[d.kind] || actions[d.kind].hint))
    if (d.kind === 'pair' && !subject && !d.subject) tip = '点青圈选掩护队，再画跃进路线 · 两道命令分别传递'
    if (d.kind === 'pair' && subject)
      tip = '掩护队 ' + subject.name + '　' + (v.why || '掩护先发，机动另等 3 秒 · 任一命令可能延迟')
    if (d.kind === 'probe' && route.length === 1 && !v.why)
      tip = infiltration(s, u, route[0], d.approach).label + ' · ' + tip
    if ((d.kind === 'pair' || actions[d.kind]?.aim === 'path') && route.length)
      tip = route.length + ' 点 ' + Math.round(length) + ' 米 · ' + tip
    if (d.kind === 'supply' && subject && !v.why) tip = subject.name + ' · 添加途经点或直接下令'
    if (d.kind === 'adjust' && !v.why) tip = '仅修正落点，仍需批准并继续行动 · 收令后复核'
    if (build) tip = info + '　' + tip
    text(foot, tip)
    foot.title = tip
    foot.classList.toggle('q-warn', !!v.why)
    this.el.querySelector('[data-act="quick/send"]').disabled = !!v.why
    this.el.querySelector('[data-act="quick/undo"]').disabled =
      !route.length && (!d.subject || d.kind === 'adjust')
  }

  canPaint() {
    const d = this.d
    return (
      this.active &&
      (arc(d) ||
        d.kind === 'build' ||
        actions[d.kind]?.aim === 'path' ||
        (['pair', 'supply'].includes(d.kind) && d.subject != null))
    )
  }
  start(e) {
    this.stroke = null
    if (e.button === 0 && !e.shiftKey && this.canPaint()) {
      const p = xy(this.b.world.point(e.clientX, e.clientY))
      if (validPoint(p)) this.stroke = [p]
    }
  }
  drag(e) {
    if (!this.stroke) return false
    const p = xy(this.b.world.point(e.clientX, e.clientY))
    if (validPoint(p) && distance(this.stroke.at(-1), p) > 0.5) {
      this.stroke.push(p)
      if (this.d.kind === 'build') this.refresh()
    }
    return true
  }
  mark(p, hit = null, brush = false) {
    const d = this.d,
      u = this.u,
      s = this.b.s
    if (!this.active || !available(u)) return
    const subjectMode = d.kind === 'pair' || hasTarget(d)
    if (subjectMode && (!d.subject || !['pair', 'supply'].includes(d.kind))) {
      const choicesHere = choices(s, u, d)
      const physical = !['evacuate', 'focus', 'drone'].includes(d.kind)
      const pick = physical && hit?.friend && choicesHere.find((v) => v.id === hit.id)
      const screen = this.b.world.project(p)
      const delta = (v) => {
        const q = this.b.world.project(v)
        return Math.hypot(screen.x - q.x, screen.y - q.y)
      }
      const target = pick || choicesHere.filter((v) => delta(v) < 26).sort((a, b) => delta(a) - delta(b))[0]
      if (!target) {
        this.b.app.toast('请点青色圆环或有效的分队标记')
        return
      }
      d.subject = target.id
      this.stroke = null
    } else if (actions[d.kind]?.aim !== 'none') {
      if (!validPoint(p)) {
        this.b.app.toast('请选择地图边界内的位置')
        return
      }
      const path = brush && this.stroke ? [...this.stroke, xy(p)] : [xy(p)]
      applyStroke(d, path)
    }
    this.hover = null
    this.stroke = null
    this.refresh()
  }
  draw() {
    const { b, u, d } = this,
      { world: w, ctx: c, s } = b
    if (!available(u) || !this.el.firstChild) return
    let route = d?.route || []
    if (this.stroke?.length > 1) {
      const brush = { ...d, route: route.slice() }
      applyStroke(brush, this.stroke)
      route = brush.route
    }
    const partner = d?.kind === 'pair' && s.units[d.subject - 1]
    const established = !d && ['cover', 'ambush'].includes(u.directive?.kind) ? u.directive.route : null
    const [a, z] = established || route
    const face = z || this.hover
    let view = null
    if (arc(d) && a && face) view = drawSight(b, u, a, face)
    else if (partner && available(partner) && (route.length || this.hover))
      view = drawSight(b, partner, partner, route.at(-1) || this.hover)
    else if (this.eye) view = drawSight(b, u, established ? a : null, established ? z : null)
    const legend = this.el.querySelector('.q-key')
    const label = view
      ? '<b>视界 ' +
        Math.round(view.sight) +
        ' 米</b>' +
        (view.range
          ? '<span>' + ((partner || u).role === 'at' ? '反甲' : '直射') + ' ' + view.range + ' 米</span>'
          : '') +
        (view.blockedAt != null ? '<em>正向受阻 ' + Math.round(view.blockedAt) + ' 米</em>' : '')
      : ''
    if (legend.dataset.last !== label) {
      legend.innerHTML = label
      legend.dataset.last = label
    }
    c.save()
    const ring = (p, color, r = 8, label = '') => {
      const q = w.project(p)
      c.beginPath()
      c.arc(q.x, q.y, r, 0, Math.PI * 2)
      c.fillStyle = '#0b1b20de'
      c.fill()
      c.strokeStyle = color
      c.lineWidth = 1.7
      c.stroke()
      if (label) {
        c.fillStyle = color
        c.font = 'bold 11px sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(label, q.x, q.y)
      }
    }
    const line = (points, color, dash = [6, 4], size = 2) => {
      c.beginPath()
      for (const p of points) {
        const v = w.project(p)
        c.lineTo(v.x, v.y)
      }
      c.setLineDash(dash)
      c.strokeStyle = color
      c.lineWidth = size
      c.stroke()
      c.setLineDash([])
    }
    for (const q of s.queue) {
      if (q.side) continue
      for (const w of q.patch.construction || []) line([w, { x: w.tx, z: w.tz }], rgb.aqua, [5, 5], 3)
      const t = q.patch.directive
      if (!d && t?.uid === u.id && t.route?.length) line([u, ...t.route], rgb.gold)
    }
    if (d) {
      const work = d.kind === 'build'
      const target =
        (d.kind === 'pair' || hasTarget(d) || d.kind === 'adjust') &&
        (!d.subject || !['pair', 'supply'].includes(d.kind))
      if (target || d.subject) {
        const subjectList = choices(s, u, d)
        for (const v of subjectList) {
          if (!Number.isFinite(v.x + v.z)) continue
          if (v.id === d.subject) {
            line([u, v], rgb.aqua)
            ring(v, rgb.gold, 12, '✓')
            if (partner && route.length) line([v, route.at(-1)], rgb.aqua, [4, 4])
          } else if (target) ring(v, rgb.aqua, 10, d.kind === 'evacuate' ? '+' : '·')
        }
      }
      if (arc(d) || work) {
        if (a && face) {
          const ok = !work || preview(s, u, { ...d, route: [a, face] }).ok
          line([a, face], ok ? rgb.gold : rgb.bad, work ? [] : [6, 4], work ? 4 : 2)
          if (!z) ring(face, rgb.gold, 5)
        }
      } else if (route.length) {
        const via = d.kind === 'probe' && route.length === 1 ? infiltration(s, u, a, d.approach).route : route
        line([u, ...via], rgb.gold)
      }
      for (const [i, p] of route.entries())
        ring(p, rgb.gold, 10, work ? (i ? '终' : '起') : arc(d) ? (i ? '向' : '位') : String(i + 1))
    }
    c.restore()
  }
}
