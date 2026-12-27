import { width as mapWidth, depth as mapDepth } from './frontier.js'
// Inspect only the commander's network view. A draft never mutates orders,
// unit positions or the simulated radio queue before the player confirms it.
import { $, btn, clock, doc, icon, theaters } from './ui.js'
import { chart } from './chart.js'

const roles = {
  A: ['radio', '通信', '扩大无线覆盖，改善邻近分队的通信和协同。'],
  B: ['supply', '补给', '补给车可就近重装，缩短前送交接时间。'],
  C: ['maneuver', '退路', '为伤员后送和脱离接触的分队提供接应点。'],
}
const stages = ['清剿', '排爆', '恢复', '警戒', '接网']
const modes = { take: '夺取', block: '封锁', drop: '放弃' }
const sequences = ['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA']
const sop = { auto: '工兵优先', safe: '安全作业', field: '就地抢通' }
const sopHint = {
  auto: '优先派工兵，无人可派时由步兵缓慢抢通。',
  safe: '清场后等待工兵到场，步兵不代替工兵。',
  field: '在场步兵先行临修，优先恢复通行。',
}
const escape = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
const label = (o) => o.label || roles[o.code][1]
const position = (o) => [100 * (0.5 + o.x / mapWidth), 100 * (0.5 + o.z / mapDepth)]
const at = (o) => {
  const [x, y] = position(o)
  return 'left:' + x + '%;top:' + y + '%'
}
export const nodeStatus = (o) =>
  o.blocked ? '已封锁' : o.online ? '已联网' : o.status || (o.taken ? '已控制' : '待清剿')
export const tone = (o) => (o.blocked ? 'blockade' : o.online ? 'linked' : o.taken ? 'held' : 'pending')
const options = (id, name, items, current, disabled) =>
  '<select id="nd-' +
  id +
  '" aria-label="' +
  name +
  '" data-setting="' +
  id +
  '">' +
  Object.entries(items)
    .map(
      ([k, v]) =>
        '<option value="' +
        k +
        '" ' +
        (k === current ? 'selected ' : '') +
        (disabled?.(k) ? 'disabled' : '') +
        '>' +
        v +
        '</option>',
    )
    .join('') +
  '</select>'
const uiButton = (action, body, attrs = '') =>
  '<button type="button" data-nd="' + action + '" ' + attrs + '>' + body + '</button>'

function diagram(s) {
  const base = s.bases[0],
    sites = s.objectives
  const lines = []
  for (const [i, o] of sites.entries()) {
    for (const end of [base, ...sites.slice(i + 1)]) {
      const [x, y] = position(o),
        [x2, y2] = position(end)
      const connected = o.online && (end === base || end.online)
      lines.push(
        `<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" class="${connected ? 'nd-solid' : ''}" vector-effect="non-scaling-stroke"/>`,
      )
    }
  }
  return `<div class="nd-map">
     <canvas aria-hidden="true"></canvas>
     <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>
     <div class="nd-base" style="${at(base)}">${icon('army', 19)}<small>基地</small></div>
     ${sites
       .map((o) =>
         uiButton(
           'pick/' + o.code,
           `<b>${o.code}</b><small>${label(o)}</small>`,
           `class="nd-pin ${tone(o)}" style="${at(o)}" aria-label="查看 ${o.code} ${o.name}"`,
         ),
       )
       .join('')}
   </div>`
}

function taskChain(o, mode, assigned, watch) {
  const phase = o.online ? 5 : Math.min(5, Math.max(0, o.stage || 0))
  const steps = stages
    .map((name, i) => {
      const done = i < phase,
        active = i === phase && !o.blocked
      return `<li class="${done ? 'nd-done' : active ? 'nd-now' : ''}" ${active ? 'aria-current="step"' : ''}>
   <b>${done ? icon('check', 14) : i + 1}</b>${name}</li>`
    })
    .join('')
  const consequence =
    mode === 'block'
      ? (assigned ? '由 ' + escape(assigned) + ' 前往警戒。' : '从自动任务中抽调警戒队。') +
        '本站服务停用。需要弹药、通信和视线，撤离或受压后封锁可能中断。'
      : mode === 'drop'
        ? '撤销本站任务与自动驻防，停止本站服务。'
        : ''
  return `<div class="nd-heading"><strong>${icon(roles[o.code][0], 18)} ${o.code}　${o.name}</strong><b class="${tone(o)}">${escape(nodeStatus(o))}</b></div>
 <p>${roles[o.code][2]}</p>
 ${consequence ? '<p class="nd-consequence"><b>计划' + modes[mode] + '</b>' + consequence + '</p>' : '<ol class="nd-stages" aria-label="接管步骤">' + steps + '</ol>'}
 <div class="nd-why">${o.worker ? '<b>' + escape(o.worker) + '</b>' : ''}${escape(mode === 'block' && watch ? watch.status + ' · 强度 ' + Math.round(watch.value * 100) + '% · ' + watch.reason : o.reason || (o.online ? '节点在线，支援周边分队。' : '等待分队进入节点。'))}</div>`
}

export function policySummary(p) {
  const targets = [...p.sequence].filter((k) => p.modes[k] === 'take')
  const block = [...p.sequence].filter((k) => p.modes[k] === 'block')
  if (!targets.length) return ['至少保留一处夺取目标', false]
  if (p.modes[p.reserve] === 'drop') return ['预备队不能派往放弃的节点', false]
  return [
    '夺取 ' +
      targets.join(' → ') +
      (block.length ? '　封锁 ' + block.join('、') : '') +
      (targets.length < 2 || (targets.length === 2 && !block.length) ? '　需瓦解敌军' : ''),
    true,
  ]
}

export function openNodes(app, s, policy, onConfirm) {
  const battle = !onConfirm
  const queue = (s.queue || []).filter((q) => !q.side && q.patch.policy)
  const draft = structuredClone(queue.at(-1)?.patch.policy ?? policy ?? s.network[0].policy)
  const sites = s.objectives
  const find = (code) => sites.find((o) => o.code === code)
  const budgeted = !battle && app.c?.history?.length > 0
  const cost = budgeted && app.draft.points < 1
  const doctrine = Object.fromEntries(Object.entries(doc).map(([k, [name]]) => [k, name]))
  const reserve = {
    auto: '遵循常设指令',
    hold: '留守基地',
    ...Object.fromEntries(sites.map((o) => [o.code, '支援 ' + o.code + ' · ' + label(o)])),
  }
  const head = queue.length ? '在途方案 · 待确认' : battle ? '战术暂停　' + clock(s.t) : '战前计划'
  app.dialog(
    '节点指挥',
    `
   <div id="nd">
    <div class="nd-body">
      <section class="nd-overview">
        <div class="nd-heading nd-map-head"><strong>${theaters[s.theater]?.name || '节点网络'}</strong><small>联网 ${sites.filter((o) => o.online).length} / 3</small></div>
        ${diagram(s)}
        <div class="nd-legend"><i></i>在网<i></i>未连通<span>多点联网延伸覆盖与配送</span></div>
        <div id="nd-detail" aria-live="polite"></div>
      </section>
      <section class="nd-orders">
        <div class="nd-heading"><strong>优先顺序</strong>${options('sequence', '节点优先顺序', Object.fromEntries(sequences.map((k) => [k, [...k].join(' → ')])), draft.sequence)}</div>
        <div id="nd-list"></div>
        <p class="nd-hint">封锁需派队警戒。放弃会撤下驻防并移出自动序列。</p>
        <div class="nd-selects">
         <label>指挥学说${options('doctrine', '指挥学说', doctrine, draft.doctrine, (k) => cost && k !== app.c.doctrine)}</label>
         <p id="nd-doctrine-note"></p>
         <label>作业规程${options('sop', '作业规程 SOP', sop, draft.sop)}</label>
         <p id="nd-sop-note"></p>
         <label>预备队${options('reserve', '预备队部署', reserve, draft.reserve)}</label>
        </div>
        <p class="nd-win"><b>胜利条件</b>三处联网，或两处联网并封锁第三处，或至少一处联网并瓦解敌方作战分队。</p>
      </section>
    </div>
    <div class="nd-footer">
       <b id="nd-summary" aria-live="polite"></b>
       ${btn('close', '取消', 'ghost')}${uiButton('commit', (battle ? '下达指令' : '应用计划') + icon('next', 16), 'class="primary"')}
    </div>
   </div>`,
    'nodes',
  )
  const root = $('#nd'),
    sheet = root.closest('.sheet')
  sheet.classList.add('nd-sheet')
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-label', '节点指挥')
  sheet.querySelector('h2').insertAdjacentHTML('afterend', '<small>' + head + '</small>')
  const terrain = root.querySelector('canvas')
  // Rasterize once at full field resolution. The overlay uses the same
  // world projection in both orientations and needs no resize listeners.
  terrain.style.cssText = 'width:550px;height:340px'
  chart(terrain, 'plan', s)
  terrain.removeAttribute('style')
  let focused =
    [...draft.sequence].find((k) => draft.modes[k] === 'take' && !find(k).online) || draft.sequence[0]
  function drawRows() {
    $('#nd-list').innerHTML = [...draft.sequence]
      .map((code) => {
        const o = find(code)
        return `<div class="nd-order" data-code="${code}">
        ${uiButton('pick/' + code, `<b>${code}</b><span>${label(o)}<small class="${tone(o)}">${escape(nodeStatus(o))}</small></span>`, `aria-label="查看 ${o.name} 任务链"`)}
        ${Object.entries(modes)
          .map(([mode, t]) =>
            uiButton('mode/' + code + '/' + mode, t, `aria-label="${t} ${code}" data-mode="${mode}"`),
          )
          .join('')}
       </div>`
      })
      .join('')
  }
  function refresh() {
    root.querySelectorAll('[data-nd]').forEach((b) => {
      const [k, code, mode] = b.dataset.nd.split('/')
      if (k === 'pick') b.setAttribute('aria-pressed', String(code === focused))
      if (k === 'mode') b.setAttribute('aria-pressed', String(draft.modes[code] === mode))
    })
    const watch = s.network[0].posts?.[focused]
    const assigned = watch && s.units.find((u) => !u.side && u.id === watch && u.n)?.name
    $('#nd-detail').innerHTML = taskChain(
      find(focused),
      draft.modes[focused],
      draft.reserve === focused ? '预备队' : assigned,
      s.staff[0][focused],
    )
    $('#nd-doctrine-note').textContent =
      doc[draft.doctrine][1] + (budgeted ? (cost ? ' 当前整备点不足。' : ' 更换消耗 1 整备点。') : '')
    $('#nd-sop-note').textContent = sopHint[draft.sop]
    const [summary, valid] = policySummary(draft)
    $('#nd-summary').textContent = summary
    $('#nd-summary').classList.toggle('danger', !valid)
    root.querySelector('[data-nd=commit]').disabled = !valid
  }
  root.onchange = (e) => {
    const key = e.target.dataset.setting
    if (!key) return
    draft[key] = e.target.value
    if (key === 'sequence') {
      focused = draft.sequence[0]
      drawRows()
    }
    refresh()
  }
  root.onclick = (e) => {
    const control = e.target.closest('[data-nd]')
    if (!control || control.disabled) return
    const [key, code, mode] = control.dataset.nd.split('/')
    if (key === 'commit') {
      if (!policySummary(draft)[1]) return
      app.action('close')
      if (battle) app.b.send({ policy: draft })
      else onConfirm(draft)
      app.toast(battle ? '节点指令已发出 · 等待通信确认' : '节点计划已更新')
      return
    }
    focused = code
    if (key === 'mode') draft.modes[code] = mode
    refresh()
    if (key === 'pick') $('#nd-detail').scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  drawRows()
  refresh()
}
