// A construction draft holds only the orders created in this dialog.
// The simulation owns checks, material accounting and work already in progress.
import { buildable, concealedIntel } from './irregular.js'
import { workTypes, checkWork, remainingMaterial } from './works.js'
import { $, pct } from './ui.js'

const stages = { queued: '待派工', moving: '前往工地', building: '施工中', paused: '暂停', done: '已建成' }
const end = (w) => ({ x: w.tx, z: w.tz })
const middle = (w) => ({ x: (w.x + w.tx) / 2, z: (w.z + w.tz) / 2 })
const length = (w) => Math.hypot(w.tx - w.x, w.tz - w.z)
const metres = (w) => length(w).toFixed(1) + ' m'
const xy = (w) => Math.round(w.x) + ' / ' + Math.round(w.z)
const line = (kind, p, q) => ({ kind, x: p.x, z: p.z, tx: q.x, tz: q.z })
const tool = (op, title, on = false, attrs = '') =>
  '<button type="button" data-tool="work/' +
  op +
  '" class="' +
  (on ? 'on' : '') +
  '" ' +
  attrs +
  '>' +
  title +
  '</button>'
const issued = (w, orders) => orders.some((o) => o.cancel === w.id)
const color = (w) => workTypes[w.kind].color

export class WorksPlanner {
  constructor(planner) {
    this.p = planner
    this.kind = 'wall'
    this.pending = (planner.s.queue || []).flatMap((q) =>
      q.side === 0 ? q.patch.construction || q.patch.plan?.works || [] : [],
    )
    // draft() may carry forward a previous plan which is still in transit.
    delete planner.data.works
  }
  get draft() {
    return this.p.data.works || []
  }
  get orders() {
    return [...this.pending, ...this.draft]
  }
  reset() {
    this.preview = null
    this.first = null
    this.focus = null
  }
  get dirty() {
    return !!(this.preview || this.first)
  }
  list() {
    const existing = (this.p.s.works || []).filter((w) => !w.side && stages[w.status])
    const rows = []
    this.draft.forEach((w, i) => {
      if (w.kind) rows.push({ w, tag: '待提交', action: 'remove/' + i })
    })
    this.pending.forEach((w) => {
      if (w.kind) rows.push({ w, tag: '在途' })
    })
    for (const w of existing) {
      const idx = this.draft.findIndex((cmd) => cmd.cancel === w.id)
      if (idx >= 0) rows.push({ w, tag: '拟撤单', action: 'remove/' + idx, off: true })
      else if (issued(w, this.pending)) rows.push({ w, tag: '撤单在途', off: true })
      else rows.push({ w, tag: stages[w.status], action: w.status === 'done' ? '' : 'cancel/' + w.id })
    }
    return rows
  }
  action(op, key) {
    const p = this.p
    if (op === 'type') {
      this.kind = key
      if (this.preview) this.preview.kind = key
      p.mode = 'works'
    } else if (op === 'pan') {
      p.mode = p.mode === 'pan' ? 'works' : 'pan'
    } else if (op === 'clear') {
      this.reset()
      p.mode = 'works'
    } else if (op === 'add') {
      if (!this.preview) return
      const test = checkWork(p.s, 0, this.preview, this.orders)
      if (!test.ok) return p.app.toast(test.reason)
      p.save()
      ;(p.data.works ??= []).push(this.preview)
      this.reset()
      p.mode = 'works'
      $('#pedit').scrollTop = 0
    } else if (op === 'cancel') {
      p.save()
      ;(p.data.works ??= []).push({ cancel: +key })
      this.focus = null
    } else if (op === 'remove') {
      p.save()
      this.draft.splice(+key, 1)
      this.focus = null
    } else if (op === 'locate') {
      const w = this.list()[+key]?.w
      if (!w) return
      this.focus = w
      p.zoom = Math.max(2.3, p.zoom)
      p.dx = -middle(w).x * p.f
      p.dy = -middle(w).z * p.f
    }
    p.refresh()
  }
  render(edit) {
    const p = this.p,
      s = p.s,
      spec = workTypes[this.kind]
    const rows = this.list()
    const remaining = remainingMaterial(s, 0, this.orders)
    const crew = s.units.find((u) => u.side === 0 && u.role === 'engineer' && u.n && !u.disabled)
    $('#pbar').innerHTML =
      '<div>' +
      Object.entries(workTypes)
        .filter(([kind]) => buildable(s, 0, kind))
        .map(([k, t]) =>
          tool(
            'type/' + k,
            t.name,
            k === this.kind && p.mode !== 'pan',
            'style="--swatch:' + t.color + '" aria-pressed="' + (k === this.kind && p.mode !== 'pan') + '"',
          ),
        )
        .join('') +
      '</div><div>' +
      tool('pan', '平移', p.mode === 'pan') +
      '<button type="button" data-tool="undo" ' +
      (p.undo.length ? '' : 'disabled') +
      '>撤销</button></div>'
    edit.innerHTML = `<div class="pw-stock"><b>可用建材</b><strong>${remaining}</strong><small>${crew ? '工兵 · ' + crew.name : '工兵失联或失能'}</small></div>
       <div class="pw-choice" style="--swatch:${spec.color}"><b>${spec.name}</b> ${spec.description}</div>
       <div class="pw-label">施工清单 <small>${rows.length} 段 · 点击定位</small></div>
       ${
         rows
           .map(({ w, tag, off, action }, i) => {
             const test = w.id != null ? w : checkWork(s, 0, w, this.orders)
             const dur =
               w.status === 'done'
                 ? '耐久 ' + Math.round(w.hp)
                 : w.id != null
                   ? (w.worker || '') + ' ' + pct(w.progress)
                   : '约 ' + test.seconds + ' 秒'
             const name = workTypes[w.kind].name
             return `<div class="pw-row ${w === this.focus ? 'focus' : ''}" style="--swatch:${color(w)}">
           ${tool('locate/' + i, `<span>${i + 1} · ${name} <b>${tag}</b></span><small>${metres(w)} · ${test.cost} 料 · ${dur}</small>`, false, 'title="定位工事 ' + xy(middle(w)) + '"')}
           ${action ? tool(action, off ? '保留' : w.id != null ? '撤单' : '移除', false, 'aria-label="' + (off ? '保留' : w.id != null ? '撤单' : '移除') + name + '"') : ''}
           ${w.reason && !off && w.status !== 'done' ? '<p>' + w.reason + '</p>' : ''}
         </div>`
           })
           .join('') ||
         '<p class="pw-empty">选择上方工事，在空地拖线或依次点两端。可在任意方向连续规划多段。</p>'
       }
       <p>每段 ${spec.min}–${spec.max} 米。加入计划后，点「${p.deploy ? '应用计划' : '下达指令'}」提交。施工需要队伍到场，遇险可能暂停。未完工撤单仅返还剩余材料。</p>`
    p.canvas.setAttribute('aria-label', '施工图，拖动或点选两端确定位置和方向，双指缩放平移')
    $('#pcap').innerHTML =
      '<div id="pw-hint" aria-live="polite"></div>' + tool('clear', '清除') + tool('add', '加入计划')
    this.hint()
  }
  hint() {
    const p = this.p,
      w = this.stroke || this.preview
    const test = w && checkWork(p.s, 0, w, this.orders)
    const hint = $('#pw-hint')
    if (!hint) return
    hint.classList.toggle('bad', !!w && !test.ok)
    hint.innerHTML = w
      ? '<b>' +
        metres(w) +
        ' · ' +
        test.cost +
        ' 料 · 约 ' +
        test.seconds +
        ' 秒</b><span>' +
        (test.ok ? '可建设 · 拖动端点微调' : test.reason) +
        '</span>'
      : p.mode === 'pan'
        ? '拖动平移 · 选工事继续绘制'
        : this.first
          ? '起点 ' + xy(this.first) + ' · 请点终点'
          : '拖线或点两端 · ' + workTypes[this.kind].min + '–' + workTypes[this.kind].max + ' 米'
    $('#pcap [data-tool="work/add"]').disabled = !test?.ok
    $('#pcap [data-tool="work/clear"]').disabled = !w && !this.first
  }
  // Clamp the visible proposal itself. The submitted endpoints are exactly
  // those drawn on the map, including after a pinch-zoom or a handle edit.
  segment(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z)
    const f = Math.min(1, workTypes[this.kind].max / (d || 1))
    return line(this.kind, a, { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f })
  }
  drag(start, stop) {
    const w = this.preview
    let anchor = this.first || start
    if (w) {
      const a = Math.hypot(w.x - start.x, w.z - start.z)
      const b = Math.hypot(w.tx - start.x, w.tz - start.z)
      if (Math.min(a, b) * this.p.f < 12) anchor = a < b ? end(w) : w
    }
    this.stroke = this.segment(anchor, stop)
    this.hint()
    this.p.draw()
  }
  cancelStroke() {
    this.stroke = null
  }
  commit(start, stop, moved) {
    if (moved) this.drag(start, stop)
    this.focus = null
    this.preview = moved ? this.stroke : this.first ? this.segment(this.first, stop) : null
    this.first = this.preview ? null : stop
    this.stroke = null
    this.hint()
    this.p.draw()
  }
  draw(line, dot, text) {
    const p = this.p,
      editing = p.tab === 'works'
    const render = (w, col, dash = [], selected = false) => {
      const path = [w, end(w)]
      const width = Math.max(3, workTypes[w.kind].width * p.f)
      line(path, '#051012cf', width + 2)
      line(path, col + '75', width)
      line(path, col, selected ? 3 : 2, dash)
      if (selected) for (const endpoint of path) dot(endpoint, 5, col, '#08171c', 2)
      if (w.kind === 'tunnel' && !w.side) {
        text(w, '入口', col, 15, 10)
        text(end(w), '出口', col, -16, 10)
      }
    }
    for (const [i, row] of this.list().entries()) {
      const w = row.w
      const col = row.off ? '#98a6ab' : color(w)
      render(w, col, w.status === 'done' ? [] : [4, 3], editing && w === this.focus)
      if (editing) text(middle(w), String(i + 1), col, -14, 11)
    }
    // Show only observed segments. Never project exact enemy endpoints,
    // assignments, completion progress or durability from an unseen order.
    const world = p.b.world
    for (const mark of concealedIntel(p.s, 0)) {
      dot(mark, 5, '#ffac56', '#061019', 2)
      text(mark, mark.kind === 'trap' ? '可疑陷阱' : '洞口', '#ffac56', 13, 10)
    }
    for (const w of p.s.works || []) {
      if (p.s.armies && ['tunnel', 'trap'].includes(w.kind) && world.fog !== false) continue
      if (w.side !== 1 || w.status !== 'done') continue
      if (
        world.fog !== false &&
        (!world.inSight?.(w) || !world.inSight?.(middle(w)) || !world.inSight?.(end(w)))
      )
        continue
      render(w, '#ff826b')
    }
    if (!editing) return
    const w = this.stroke || this.preview
    if (w) render(w, checkWork(p.s, 0, w, this.orders).ok ? '#acffcc' : '#ff826b', [5, 2], true)
    else if (this.first) dot(this.first, 6, '#fff6b8', '#10191d', 2)
  }
}
