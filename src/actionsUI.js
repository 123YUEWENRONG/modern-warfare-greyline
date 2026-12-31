import { width as mapWidth, depth as mapDepth } from './frontier.js'
// All views read snapshots of recorded decisions. Opening a panel never advances
// the simulation or gives units or the player access to unconfirmed reports.
import { $, btn, ib, icon, clock, pct, names, meter, setHTML } from './ui.js'
import { cards } from './atoms.js'
import { traceNames } from './traces.js'

const labels = {
  action: '动作',
  success: '完成',
  fail: '失败',
  interrupt: '中断',
  degrade: '降级',
  team: '协同',
  reject: '拒绝',
  trace: '痕迹',
  tier: '档位',
  counter: '反制',
}
const categories = [
  ['all', '全部', Object.keys(labels)],
  ['action', '执行', ['action', 'success']],
  ['stop', '受阻', ['interrupt', 'fail', 'degrade', 'reject']],
  ['team', '协同', ['team', 'reject']],
  ['trace', '痕迹', ['trace']],
  ['counter', '反制', ['counter']],
  ['tier', '档位', ['tier', 'degrade']],
]
const stoppage = (e) => categories[2][2].includes(e.kind)
const poses = { idle: '站立', walk: '行进', crawl: '匍匐', low: '低姿', crouch: '蹲伏', fire: '瞄准' }
const grip = (n) => ['空闲', '单手', '双手'][n] ?? '—'
const human = (t) =>
  String(t ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const stamp = (t) => clock(Math.round(t * 10) / 10) + '.' + (Math.round(t * 10) % 10)
const side = (s) => (s === 1 ? '敌' : '我')
const option = (v, label, selected) =>
  `<option value="${human(v)}" ${String(selected) === String(v) ? 'selected' : ''}>${human(label)}</option>`
const button = (act, body, cls = '', attr = '') =>
  `<button type="button" class="${cls}" data-ax="${act}" ${attr}>${body}</button>`
const badge = (e) => `<span class="ax-badge ax-${e.kind}">${labels[e.kind] || '记录'}</span>`
const reason = (e) => [e.reason, e.result].filter(Boolean).join(' → ')
const signer = (e) => human(e.name || '指挥所')
const ticker = (e) =>
  (e.memberId && e.title?.startsWith(e.name + '·') ? '' : signer(e) + ' · ') + human(e.title)
const details = (rows) =>
  `<dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${human(v)}</dd></div>`).join('')}</dl>`
const weather = (s) =>
  s.weather
    ? `${human(s.weather.name)}　风速 ${Math.hypot(s.weather.windX || 0, s.weather.windZ || 0).toFixed(1)} m/s`
    : ''
export const climatePicker = (value) =>
  `<label class="ax-climate">天气<select id="climate" aria-label="战场天气">${Object.entries({
    mixed: '随机',
    clear: '晴朗',
    rain: '降雨',
    snow: '降雪',
  })
    .map(([v, t]) => option(v, t, value))
    .join('')}</select></label>`

export function activity(u) {
  return u.n && !u.disabled ? cards[u.action?.id]?.name || u.state : u.state
}
function gear(s, u) {
  if (!u.n || u.disabled) return '已失去行动能力'
  const rows = []
  if (u.role === 'hq') {
    rows.push(u.deployed ? '中继在线' : '节点未就位', u.camouflaged ? '已伪装' : '未伪装')
  }
  if (u.jammed) rows.push('卡壳')
  if (u.magCap) rows.push('弹匣 ' + Math.max(0, u.mag ?? 0) + ' / ' + u.magCap)
  if (u.role === 'mg') rows.push('热量 ' + pct(u.heat))
  if (u.ammoType && u.role === 'apc') rows.push(u.ammoType)
  if (u.droneWarningUntil > s.t) rows.push('无人机预警')
  if (u.evasionUntil > s.t) rows.push('规避中')
  return rows.join(' · ')
}
export function unitReadout(s, u) {
  const a = u.action,
    c = cards[a?.id],
    d = u.drill
  const kit = gear(s, u)
  const action = c?.name || '动作诊断'
  const busy = c
    ? [
        grip(a.hands),
        a.fire ? '可射击' : '禁射',
        a.passive ? '' : Math.max(0, (a.duration || 0) * (1 - a.progress)).toFixed(1) + ' s',
      ]
        .filter(Boolean)
        .join(' · ')
    : u.tier
  return btn(
    'inspect/' + u.id,
    `<span><b>${icon('pulse', 15)} ${action}</b><small>${human(busy)}</small>${icon('chevron', 13)}</span>
    ${c ? meter(a.progress || 0, 'cyan') : ''}${d ? `<small>${human(d.name)} · 评分 ${Math.round(d.score)}</small>` : ''}
    ${kit ? `<small class="${u.jammed || u.droneWarningUntil > s.t ? 'danger' : ''}">${human(kit)}</small>` : ''}`,
    'ax-unit',
    '动作诊断 · ' + u.name,
  )
}
// Blend a small number of high-signal events into the regular radio feed.
export function actionTicker(s, logs, layer) {
  const out = logs.slice(-3)
  const events = s.events || []
  let remaining = layer === 'actions' ? 3 : 1
  for (let i = events.length - 1; i >= 0 && remaining; i--) {
    const e = events[i]
    if (s.t - e.t > 8) break
    if (
      e.side !== 0 ||
      (!['interrupt', 'fail', 'degrade', 'counter'].includes(e.kind) && layer !== 'actions')
    )
      continue
    out.push({
      t: e.t,
      text: labels[e.kind] + ' · ' + ticker(e) + (e.reason ? '　' + human(e.reason) : ''),
      level: stoppage(e) ? 2 : 1,
    })
    remaining--
  }
  return out.sort((a, b) => a.t - b.t)
}

export function actionSummary(s) {
  const own = (s.events || []).filter((e) => e.side === 0)
  const interrupted = own.filter((e) => e.kind === 'interrupt' || e.kind === 'fail').length
  const rejected = own.filter((e) => e.kind === 'reject').length
  return (
    btn(
      'inspect',
      `<span>${icon('pulse', 18)} 动作复盘</span><small>中断或失败 ${interrupted}　拒绝 ${rejected}</small>${icon('chevron', 14)}`,
      'ax-access',
      '',
      'id="ax-report"',
    ) + '<div id="ax-cursor"></div>'
  )
}
// Find the event nearest the scrubbed time without rebuilding the action list.
export function updateReportActivity(r) {
  const el = $('#ax-cursor')
  if (!el) return
  const list = r.events
  let l = 0,
    h = list.length
  while (l < h) {
    const m = (l + h) >> 1
    if (list[m].t <= r.until) l = m + 1
    else h = m
  }
  const mark = r.focusEvent
  if (mark && Math.abs(mark.t - r.until) > 0.05) r.focusEvent = null
  let e = r.focusEvent
  for (let i = l - 1; !e && i >= 0; i--) {
    const a = list[i]
    if (r.selected ? a.uid === r.selected : a.side === 0 && a.kind !== 'action' && a.kind !== 'success') e = a
  }
  if (!e) {
    setHTML(el, '')
    return
  }
  const detail = reason(e)
  setHTML(
    el,
    `<time>${stamp(e.t)}</time> ${badge(e)} <b>${side(e.side)} · ${ticker(e)}</b>${detail ? ` <span>${human(detail)}</span>` : ''}`,
  )
  if (r.focusEvent && Number.isFinite(e.x + e.z)) {
    const cv = $('#routeChart'),
      c = cv.getContext('2d')
    c.save()
    c.scale(cv.width / 550, cv.height / 340)
    c.translate((0.5 + e.x / mapWidth) * 550, (0.5 + e.z / mapDepth) * 340)
    c.beginPath()
    c.arc(0, 0, 12, 0, Math.PI * 2)
    c.strokeStyle = '#faf0ce'
    c.lineWidth = 4
    c.stroke()
    c.strokeStyle = '#963808'
    c.lineWidth = 2
    c.stroke()
    c.restore()
  }
}

function cardView(id) {
  const c = cards[id]
  if (!c) return ''
  const fallback = cards[c.fallback]?.name || c.fallback || '暂停行动'
  const effect = `${c.fatigue >= 0 ? '+' : ''}${+(100 * c.fatigue).toFixed(2)}% / 秒`
  return `<div class="ax-spec"><div class="ax-cap">动作规格卡 <small>基准数值</small></div>
   <label><span>${human(c.icon)}</span><select id="ax-card" aria-label="动作规格卡">${Object.values(cards)
     .map((k) => option(k.id, k.name, id))
     .join('')}</select></label>
   ${details([
     ['前置条件', c.pre],
     ['占用时间', c.seconds + ' 秒'],
     ['手部占用', grip(c.hands)],
     ['额外负重', pct(c.load)],
     ['射击权限', c.fire ? '允许' : '禁止'],
     ['姿态', poses[c.pose] || c.pose],
     ['速度倍率', c.speed + ' ×'],
     ['疲劳增量', effect],
     ['噪声', pct(c.noise)],
     ['暴露面积', pct(c.exposure)],
     ['资源消耗', c.cost || '无'],
     ['通信要求', c.link ? '链路 ≥ ' + pct(c.link) : '本地执行'],
     ['中断节点', c.breaks?.map(pct).join('、') || '无'],
     ['失败结果', c.fail],
     ['降级动作', fallback],
     ['留下痕迹', traceNames[c.trace] || c.trace || '无'],
   ])}
   <p>执行时长和实际代价受地形、天气与小队状态影响。</p></div>`
}
// Only local state appears here. A contact ID is private until the observer
// view confirms it. Never use a raw target object or guess its position.
export function memberRoster(s, uid, known = []) {
  const u = s.units.find((v) => !v.side && v.id === uid)
  const groups = s.units.filter((v) => !v.side && v.members?.length)
  if (!u?.members?.length) {
    const strength = groups.reduce((n, g) => n + g.n, 0)
    return `<div class="ax-cap">我方单兵<small>${strength} 人可行动</small></div>
   <p>${u ? '当前单位为车辆或节点。' : ''}选择步兵分队，查看每名队员的行动与状态。</p>
   <div class="ax-files">${groups
     .map((v) =>
       button(
         'squad/' + v.id,
         `<b>${human(v.name)}</b> <span>${human(names[v.role])}</span><small>${v.n} / ${v.members.length}</small>${icon('chevron', 13)}`,
         v.n ? '' : 'ax-out',
       ),
     )
     .join('')}</div>`
  }
  const detail = (m) => {
    const down = m.hp <= 0
    const c = down && s.casualties?.find((c) => c.source === u.id && c.memberId === m.id)
    const role = c?.dead
      ? '阵亡'
      : c?.evacuated
        ? '完成后送'
        : c?.carrierId
          ? '后送中'
          : c?.stable
            ? '待转运'
            : down
              ? '等待救护'
              : m.state
    const contact = !down && m.targetId && known.find((e) => e.id === m.targetId)
    const report = contact ? ' · 观察' + human(names[contact.role] || '目标') : ''
    const condition = m.suppression > 0.54 || m.fatigue > 0.8 || m.hp <= 38
    const status = down ? (c?.dead ? '阵亡' : '失能') : poses[m.posture] || '警戒'
    const peer = m.partnerId && u.members.find((v) => v.id === m.partnerId && v.hp)
    const text = down
      ? c?.dead || c?.evacuated
        ? ''
        : c?.stable
          ? '已止血'
          : c?.compress
            ? '已加压包扎'
            : '需要止血'
      : human(m.reason) + report + (peer ? ' · 搭档 ' + human(peer.name) : '')
    const hasLog = s.events?.some((e) => e.side === 0 && e.uid === u.id && e.memberId === m.id)
    return `<article class="ax-person ${down ? 'ax-out' : condition ? 'ax-risk' : ''}">
   <div><strong>${human(m.name)}</strong><b>${human(role)}</b>${hasLog ? button('history/' + m.id, '记录' + icon('chevron', 12), 'ax-history', 'aria-label="' + human(m.name) + ' 个人记录"') : '<small>' + status + '</small>'}</div>
   ${m.serial ? '<small>服役编号 ' + String(m.serial).padStart(3, '0') + '　出战 ' + (m.tours + 1) + ' 场　训练 ' + pct(m.training) + '</small>' : ''}
   ${text ? '<p>' + text + '</p>' : ''}
   ${
     down
       ? ''
       : `<div class="ax-vitals">${[
           ['生命', Math.ceil(m.hp)],
           ['余弹', m.ammo],
           ['士气', pct(m.morale)],
           ['疲劳', pct(m.fatigue)],
           ['压制', pct(m.suppression)],
         ]
           .map(([label, v]) => '<span>' + label + '<b>' + v + '</b></span>')
           .join('')}</div>`
   }
   </article>`
  }
  return `<div class="ax-cap">${human(u.name)} · ${human(names[u.role])}<small>${u.n} / ${u.members.length} 人可行动</small></div>
   ${u.members.map(detail).join('')}
   ${button('squad/0', '全部步兵分队', 'ax-rosterback')}`
}
function diagnostics(s, uid) {
  const unit = s.units.find((u) => u.id === uid && u.side === 0),
    board = s.board?.[0]
  const a = unit?.action,
    d = unit?.drill,
    card = cards[a?.id]
  if (unit) {
    const kit = gear(s, unit)
    return `<div class="ax-cap">当前状态 <small>${names[unit.role]} · ${unit.name}</small></div>
    <h3>${human(card?.name || unit.state)}　<small>${human(unit.tier || '准备')}</small></h3>
    ${a ? meter(a.progress || 0, 'cyan') + `<p>${grip(a.hands)} · ${a.fire ? '允许射击' : '限制射击'} · ${pct(a.progress)} ${a.passive ? '' : ' / ' + a.duration.toFixed(1) + ' 秒'}</p>` : ''}
    <p>${human(a?.reason || unit.reason)} ${human(kit)}</p>
    ${unit.members?.length ? button('tab/members', icon('army', 15) + '单兵状态　' + unit.n + ' / ' + unit.members.length + icon('chevron', 14), 'ax-rosterback') : ''}
    ${d ? `<div class="ax-cap">${human(d.name)} <small>操典评分 ${Math.round(d.score)}</small></div><p>${human(d.reason)}</p>` : ''}
    ${details([
      ['链路 / 士气', pct(unit.link) + ' / ' + pct(unit.morale)],
      ['疲劳 / 压制', pct(unit.fatigue) + ' / ' + pct(unit.suppression)],
      ['负重 / 掩体', pct(unit.load) + ' / ' + pct(unit.cover)],
      ...(a
        ? [
            ['噪声 / 暴露', pct(a.noise) + ' / ' + pct(a.exposure)],
            ['当前速度倍率', a.speed.toFixed(2) + ' ×'],
          ]
        : []),
    ])}`
  }
  return `<div class="ax-cap">我方协同网 <small>链路 ${pct(s.command[0].link)}</small></div>
    ${details([
      ['在线单位', board?.online ?? 0],
      ['已接纳 / 已拒绝', (board?.accepted || 0) + ' / ' + (board?.denied || 0)],
      ['同步报告', board?.reports?.length || 0],
      ['待核痕迹', s.clues?.[0]?.length || 0],
    ])}
    ${(board?.jobs || [])
      .slice(0, 6)
      .map((j) => `<p>${human(j.name)} · 优先级 ${j.priority} · ${human(j.chain)}</p>`)
      .join('')}`
}
function intel(s) {
  const clues = (s.clues?.[0] || []).filter((c) => c.confidence > 0).sort((a, b) => b.time - a.time)
  return `<div class="ax-cap">痕迹推断 <small>${clues.length} 条</small></div><p>置信度随时间衰减，坐标为我方估计。</p>${clues.length ? clues.map((c) => `<div class="ax-clue"><strong>${human(traceNames[c.kind] || c.kind)}</strong><b>${pct(c.confidence)}</b><p>${human(c.source)} · ${clock(c.time)} · ${Math.round(c.x)} / ${Math.round(c.z)}　±${Math.ceil(c.error || 0)} m</p></div>`).join('') : '<p>当前无可用线索。</p>'}`
}

// The visible list is paginated; the unabridged source is kept so an action
// still links to the other members of its chain under a narrow filter.
export function openInspector(app, uid = 0) {
  const recap = app.mode === 'report'
  const s = recap ? app.s : app.b?.s
  if (!s) return
  const r = recap ? app.reportData : null
  if (recap) app.replaying = false
  const rows = (s.events || []).filter((e) => recap || e.side === 0)
  const owners = new Map()
  for (const u of s.units)
    if ((recap || !u.side) && (!u.abandoned || u.n))
      owners.set(u.side + '-' + u.id, (recap ? side(u.side) + ' · ' : '') + u.name + ' / ' + names[u.role])
  for (const e of rows)
    if (e.uid && !owners.has(e.side + '-' + e.uid))
      owners.set(e.side + '-' + e.uid, (recap ? side(e.side) + ' · ' : '') + e.name)
  const start = recap ? r.until : s.t
  let owner = uid ? '0-' + uid : '',
    camp = owner || !recap ? '0' : '',
    cat = 'all',
    selected = -1,
    page = 0,
    tab = uid && !recap ? 'status' : 'detail',
    query = '',
    matches = [],
    cardId = 'lowCrawl'
  const count = 48
  const entries = rows.map((e, i) => ({
    i,
    e,
    who: e.side + '-' + e.uid,
    text: [e.name, e.title, e.reason, e.result, e.chain].join(' ').toLowerCase(),
  }))
  const title = recap ? '动作复盘' : '动作诊断'
  app.dialog(
    title,
    `<div id="ax" role="region" aria-label="${title}">
    <div class="ax-toolbar">
      ${recap ? '<select id="ax-side" aria-label="阵营"><option value="">双方</option><option value="0">我方</option><option value="1">敌方</option></select>' : ''}
      <select id="ax-owner" aria-label="筛选小队"></select>
      <input type="search" id="ax-search" aria-label="搜索事件" placeholder="搜索动作、原因、结果">
      <small>${weather(s)}</small>
    </div>
    <div class="ax-cols">
      <section class="ax-stream"><nav id="ax-tabs" aria-label="记录类别"></nav>
        <div id="ax-rows"></div>
        <div id="ax-footer"></div>
      </section>
      <section class="ax-side"><nav id="ax-sub" aria-label="诊断工具"></nav><div id="ax-info"></div></section>
    </div>
  </div>`,
    'inspect',
  )
  const root = $('#ax'),
    sheet = root.closest('.sheet')
  sheet.classList.add('ax-sheet')
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-label', title)
  sheet
    .querySelector('h2')
    .insertAdjacentHTML(
      'afterend',
      `<span class="ax-clock">${recap ? '复盘时刻' : '战术暂停'}　${stamp(start)}</span>`,
    )
  const line = (entry, brief = false) => {
    const { e, i } = entry,
      chosen = i === selected
    return button(
      'pick/' + i,
      `<time>${stamp(e.t)}</time>${badge(e)}<span><b>${recap ? side(e.side) + ' · ' : ''}${ticker(e)}</b>${!brief && reason(e) ? '<small>' + human(reason(e)) + '</small>' : ''}</span>`,
      'ax-row' + (chosen ? ' ax-current' : ''),
      chosen ? 'aria-current="true"' : '',
    )
  }
  function list(reset) {
    const offset = page * count,
      limit = Math.max(1, Math.ceil(matches.length / count))
    const container = $('#ax-rows')
    const scroll = container.scrollTop
    container.innerHTML =
      matches
        .slice(offset, offset + count)
        .map((a) => line(a))
        .join('') ||
      `<div class="ax-empty">${icon('logs', 26)}<b>${rows.length ? '没有匹配的记录' : '行动尚未记录'}</b><p>${rows.length ? '尝试调整筛选条件。' : '行动开始后可在此追踪各小队的动作。'}</p></div>`
    $('#ax-footer').innerHTML =
      `<small>${matches.length} 条记录</small>${button('page/-1', icon('left', 15), '', 'aria-label="上一页" ' + (!page ? 'disabled' : ''))}<time>${page + 1} / ${limit}</time>${button('page/1', icon('next', 15), '', 'aria-label="下一页" ' + (page >= limit - 1 ? 'disabled' : ''))}`
    container.scrollTop = reset ? 0 : scroll
    const current = container.querySelector('.ax-current')
    if (reset && current) container.scrollTop = Math.max(0, current.offsetTop - container.clientHeight * 0.3)
  }
  function refresh(t = Infinity) {
    const filter = entries.filter(
      (a) =>
        (camp === '' || String(a.e.side) === camp) && (!owner || owner === a.who) && a.text.includes(query),
    )
    const active = categories.find((k) => k[0] === cat)
    matches = filter.filter((a) => active[2].includes(a.e.kind)).reverse()
    $('#ax-tabs').innerHTML = categories
      .map(([key, label, kinds]) =>
        button(
          'cat/' + key,
          label +
            (key === 'stop'
              ? '<sup>' + filter.filter((a) => kinds.includes(a.e.kind)).length + '</sup>'
              : ''),
          cat === key ? 'ax-on' : '',
        ),
      )
      .join('')
    let target = matches.findIndex((a) => a.e.t <= t)
    if (t === start && r?.focusEvent) {
      const idx = matches.findIndex((a) => a.e === r.focusEvent)
      if (idx !== -1) target = idx
    }
    if (target < 0) target = Math.max(0, matches.length - 1)
    page = Math.floor(target / count)
    selected = matches[target]?.i ?? -1
    list(true)
    right()
  }
  function roster() {
    $('#ax-owner').innerHTML =
      option('', '全部小队', owner) +
      [...owners]
        .filter(([id]) => !camp || id.startsWith(camp + '-'))
        .map(([id, name]) => option(id, name, owner))
        .join('')
  }
  function detail() {
    const e = rows[selected]
    if (!e)
      return recap
        ? '<p>选择一条记录，查看动作受到哪些因素影响。</p>'
        : diagnostics(s, owner ? +owner.slice(2) : 0)
    const linked = e.chain ? entries.filter((a) => a.e.side === e.side && a.e.chain === e.chain) : []
    const same = linked.length > 1
    const near = same
      ? linked
      : entries.filter((a) => a.e.side === e.side && a.e.uid === e.uid && Math.abs(a.e.t - e.t) <= 15)
    const focus = near.findIndex((a) => a.i === selected)
    const atom = cards[e.atom] || Object.values(cards).find((c) => c.name === e.title)
    return `<div class="ax-cap"><span>${badge(e)} ${stamp(e.t)}</span><small>${recap ? side(e.side) + '方 · ' : ''}${signer(e)}</small></div>
     <h3>${human(e.title)}</h3>
     <div class="ax-cause">${e.reason ? '<label>触发原因</label><p>' + human(e.reason) + '</p>' : ''}${e.result ? '<label>执行结果</label><p>' + human(e.result) + '</p>' : ''}</div>
     <div class="ax-lineactions">
      ${recap ? button('jump', icon('scope', 15) + '定位到战报', 'ax-jump') : ''}
      ${atom ? button('spec/' + atom.id, icon('book', 15) + '查阅规格', 'ax-outline') : ''}
      ${!recap && e.uid ? button('unit/' + e.uid, icon('pulse', 15) + '小队状态', 'ax-outline') : ''}
     </div>
     <div class="ax-cap">${same ? '协同动作链' : '同队前后记录'}<small>${same ? near.length + ' 条' : '前后 15 秒'}</small></div>
     <div class="ax-timeline">${near
       .slice(Math.max(0, focus - 4), focus + 5)
       .map((a) => line(a))
       .join('')}</div>
    `
  }
  function right() {
    const tools = recap
      ? { detail: '动作链', spec: '规格卡' }
      : { detail: '动作链', status: '状态', members: '单兵', intel: '线索', spec: '规格卡' }
    $('#ax-sub').innerHTML = Object.entries(tools)
      .map(([key, name]) => button('tab/' + key, name, tab === key ? 'ax-on' : ''))
      .join('')
    const info = $('#ax-info')
    info.innerHTML =
      tab === 'spec'
        ? cardView(cardId)
        : tab === 'members'
          ? memberRoster(s, owner ? +owner.slice(2) : 0, app.b?.world?.known)
          : tab === 'intel'
            ? intel(s)
            : tab === 'status'
              ? diagnostics(s, owner ? +owner.slice(2) : 0)
              : detail()
    info.scrollTop = 0
  }
  root.onclick = (e) => {
    const el = e.target.closest('[data-ax]')
    if (!el || el.disabled) return
    const [action, val] = el.dataset.ax.split('/')
    el.blur()
    if (action === 'pick') {
      selected = +val
      tab = 'detail'
      const entry = matches.findIndex((a) => a.i === selected)
      const oldPage = page
      if (entry >= 0) page = Math.floor(entry / count)
      list(oldPage !== page)
      right()
    } else if (action === 'cat') {
      cat = val
      tab = 'detail'
      refresh()
    } else if (action === 'page') {
      page += +val
      selected = matches[page * count]?.i ?? -1
      tab = 'detail'
      list(true)
      right()
    } else if (action === 'tab') {
      tab = val
      if (tab === 'spec' && cards[rows[selected]?.atom]) cardId = rows[selected].atom
      right()
    } else if (action === 'history') {
      const team = s.units.find((v) => !v.side && v.id === +owner.slice(2))
      const m = team?.members?.find((q) => q.id === +val)
      if (!m) return
      $('#ax-search').value = m.name
      query = m.name.toLowerCase()
      cat = 'all'
      tab = 'detail'
      refresh()
    } else if (action === 'squad') {
      owner = +val ? '0-' + val : ''
      $('#ax-search').value = query = ''
      cat = 'all'
      tab = 'members'
      roster()
      refresh()
    } else if (action === 'unit') {
      owner = '0-' + val
      tab = 'status'
      query = ''
      $('#ax-search').value = ''
      cat = 'all'
      roster()
      refresh()
    } else if (action === 'spec') {
      cardId = val
      tab = 'spec'
      right()
    } else if (action === 'jump') {
      const item = rows[selected]
      if (!item || !recap) return
      app.action('close')
      r.focusEvent = item
      r.selected = r.trails.some((t) => t.id === item.uid && t.path.length) ? item.uid : null
      r.until = item.t
      $('#trail').value = r.selected || ''
      app.track()
      $('#routeChart').scrollIntoView({ block: 'nearest' })
    }
  }
  root.onchange = (e) => {
    const t = e.target
    if (t.id === 'ax-card') {
      cardId = t.value
      right()
      return
    }
    if (t.id === 'ax-owner') {
      owner = t.value
    } else if (t.id === 'ax-side') {
      camp = t.value
      owner = ''
      roster()
    } else return
    tab = recap ? 'detail' : tab === 'members' ? 'members' : owner ? 'status' : 'detail'
    refresh()
  }
  $('#ax-search').oninput = (e) => {
    query = e.target.value.trim().toLowerCase()
    tab = 'detail'
    refresh()
  }
  roster()
  refresh(start)
}
