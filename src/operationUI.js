import { $, btn, icon, ib, mark, clock, pct, theaters } from './ui.js'
import { sectors, availableSectors, ending, points } from './operation.js'

const places = { village: [17, 49], river: [45, 24], quarry: [54, 74], yard: [83, 40] }
const route = (from, to) => [places[from], places[to]].map(([x, y]) => x * 8 + ',' + y * 5).join(' ')
const state = (h) => (h.win ? '完成' : h.partial ? '部分成功' : '失利')
const sum = (c, key) => c.history.reduce((a, b) => a + (b[key] || 0), 0)
function topography(c, selected) {
  const old = c.history.map((x) => x.theater),
    next = availableSectors(c)
  const routeKeys = [...old, ...(c.finished ? [] : [selected])]
  const contours = []
  for (const [x, z, t] of [
    [21, 34, 0.8],
    [122, 415, 1.1],
    [494, 348, 0.63],
    [758, 29, 1.25],
    [705, 490, 0.93],
    [381, 3, 0.54],
  ]) {
    for (let i = 1; i < 19; i++) {
      const coords = []
      for (let j = 0; j < 95; j++) {
        const a = (j / 95) * 6.283185
        const r =
          i *
          11 *
          t *
          (1 +
            0.09 * Math.sin(a * 3 + z) +
            0.13 * Math.cos(a * 5 + x + i * 0.08) +
            0.05 * Math.cos(9 * a + z))
        coords.push((x + Math.cos(a) * r).toFixed(1) + ',' + (z + Math.sin(a) * r * 0.72).toFixed(1))
      }
      contours.push(
        '<polygon points="' + coords.join(' ') + '" stroke-width="' + (i % 5 === 0 ? 1.7 : 0.8) + '"/>',
      )
    }
  }
  let blocks = ''
  for (const [xx, yy] of Object.values(places))
    for (let i = 0; i < 41; i++) {
      const a = i * 2.39,
        r = 25 + ((i * 37) % 63)
      blocks +=
        '<rect x="' +
        Math.round(xx * 8 + Math.cos(a) * r) +
        '" y="' +
        Math.round(yy * 5 + Math.sin(a) * r * 0.68) +
        '" width="' +
        (4 + (i % 6)) +
        '" height="' +
        (4 + (i % 8)) +
        '"/>'
    }
  return `<div class="op-chart">
   <svg viewBox="0 0 800 500" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
    <defs><pattern id="grid30" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M0 50 V0 H50" fill="none" stroke="#b5cdb044"/><path d="M0 5V0H5" fill="none" stroke="#cef1c499"/></pattern></defs>
    <g fill="none" stroke="#a3b88c45">${contours.join('')}</g>
    <path d="M264 -15 Q248 23 311 73 T404 147 C490 187 399 241 516 273 S636 300 555 365 S450 430 512 540" fill="none" stroke="#527e88" stroke-width="25"/>
    <path d="M264 -15 Q248 23 311 73 T404 147 C490 187 399 241 516 273 S636 300 555 365 S450 430 512 540" fill="none" stroke="#234956" stroke-width="21"/>
    <g fill="none" stroke="#9f9f79" stroke-width="3" opacity=".68">
    <path d="M-2 315L94 288 167 226 274 219 362 113 526 110 612 211 716 162 804 152 M5 93L97 146 136 237 201 359 308 399 441 360 570 372 650 205 771 259 840 250"/>
    <path d="M178 510L202 353 300 300 274 219 379 234 436 352 500 475 M420 0L374 133 379 234 515 180 620 220 649 390 812 482" stroke-width="1.8"/></g>
    <g fill="#a7ab9259">${blocks}</g>
    <path d="M610 -8L622 116 666 195 696 335 765 520" fill="none" stroke="#bfcbc183" stroke-width="5" stroke-dasharray="2 4"/>
    <rect width="100%" height="100%" fill="url(#grid30)"/>
    <g fill="none" stroke="#ffac62" stroke-width="3">${routeKeys
      .slice(1)
      .map(
        (k, i) =>
          '<polyline points="' +
          route(routeKeys[i], k) +
          '" ' +
          (i + 1 === old.length ? 'stroke-dasharray="8 8"' : '') +
          '/>',
      )
      .join('')}</g>
    <path d="M753 63L762 25 771 63 762 55Z" fill="#d6e2dc"/><text x="762" y="20" font-size="11" text-anchor="middle" fill="#d6e2dc">N</text>
   </svg>
   ${Object.entries(places)
     .map(([id, [x, y]]) => {
       const r = c.history.find((h) => h.theater === id)
       const hot = id === selected && !c.finished
       return btn(
         'sector/' + id,
         '<i>' +
           (r ? old.indexOf(id) + 1 : hot ? '◆' : next.includes(id) ? '＋' : '·') +
           '</i><span>' +
           theaters[id].name +
           '<small>' +
           (r ? state(r) : hot ? '当前行动' : next.includes(id) ? '可选方向' : '后续行动') +
           '</small></span>',
         'op-pin ' +
           (hot ? 'hot' : r ? (r.win ? 'ok' : 'past') : '') +
           (next.includes(id) ? ' selectable' : ''),
         '',
         'style="left:' + x + '%;top:' + y + '%" ' + (!next.includes(id) ? 'disabled' : ''),
       )
     })
     .join('')}
   <span class="op-legend">西线　/　${old.length} 场已结算</span>
  </div>`
}
export function overview(app) {
  const c = app.c,
    k = c.history.length,
    key = c.theater,
    op = sectors[key],
    end = c.finished ? ending(c) : null
  const last = c.history.at(-1)
  const history = c.history
    .map(
      (r, i) =>
        '<div class="op-past"><span>0' +
        (i + 1) +
        '　' +
        theaters[r.theater].name +
        '</span><time>' +
        clock(r.t) +
        '</time><b>' +
        state(r) +
        '　+' +
        (r.win ? 2 : r.partial ? 1 : 0) +
        '</b></div>',
    )
    .join('')
  $('#game').innerHTML = `<main class="op-hub"><section>
    <header class="roomtop"><div class="row">${ib('menu', 'left', '返回主菜单')}${mark}<strong>归途行动</strong><small>四场战役</small></div>
     <div class="row"><span class="op-score">战果　${points(c.history)} / 8</span>${btn('roll', icon('army') + '人员名册', 'ghost')}${ib('help', 'book', '指挥手册')}</div>
    </header>
    <div class="op-layout">
      ${topography(c, key)}
      <article class="op-brief">
      <div class="op-kicker">${end ? '战役结算　 /　' + (end.win ? '胜利' : '失利') : '行动 0' + (k + 1) + '　 /　' + theaters[key].name}</div>
      <h2>${end ? end.title : op.title}</h2>
      <p>${end ? end.text : op.text}</p>
      ${
        end
          ? '<div class="op-record">' +
            history +
            '</div><p>阵亡 ' +
            sum(c, 'killed') +
            ' 人，后送 ' +
            sum(c, 'evacuated') +
            ' 人，前送补给 ' +
            sum(c, 'deliveries') +
            ' 次。' +
            (c.history.some((h) => h.debug || h.assist) ? '本次使用过全图观察或单机辅助。' : '') +
            '</p>'
          : (k === 1
              ? '<div class="op-pick">' +
                availableSectors(c)
                  .map((id) =>
                    btn(
                      'sector/' + id,
                      '先去' + (id === 'river' ? '河湾' : '采石场'),
                      key === id ? 'op-chosen' : '',
                    ),
                  )
                  .join('') +
                '</div>'
              : '') +
            '<div class="op-task"><strong>' +
            op.task +
            '</strong><p>' +
            op.objective +
            '</p><span>' +
            op.reward +
            '</span></div>' +
            (last
              ? '<small>上一场　' +
                theaters[last.theater].name +
                ' · ' +
                state(last) +
                (last.bonus ? '，已获得' + last.bonus : '') +
                '。兵力 ' +
                pct(c.strength) +
                '，' +
                c.hospital +
                ' 人休养。</small>'
              : '<small>首场提示　部署后按 ▶ 开始。点红色小队可直接画路线，点「跟拍」看单兵反应。</small>')
      }
      </article>
    </div>
    <footer class="briefbottom"><div><strong>末战取胜且累计 5 分即胜利</strong><p>胜利 2 分，部分成功 1 分。每场也可以三站接网、两站接网并封锁第三站，或接通一站并瓦解敌军。</p></div>
    ${end ? btn('new', '新战役' + icon('next'), 'primary') : btn('stageBrief', '整备与部署' + icon('next'), 'primary')}</footer>
  </section></main>`
}
export function rollCall(app) {
  const c = app.mode === 'report' ? app.next : app.c
  const data = c.roll || []
  const status = (r) =>
    r.dead ? '阵亡' : r.wait ? (r.evacuated ? '已后送' : '疗养') + ' · 休 ' + r.wait + ' 场' : '可出战'
  app.dialog(
    '西线人员名册',
    `<div class="op-roll">
    <p>累计 ${data.length} 人　·　阵亡 ${data.filter((r) => r.dead).length}　·　休养 ${data.filter((r) => r.wait).length}</p>
    <p>${!data.length ? '首战结算后会记录每位步兵的服役经历。' : ''}已后送的伤员休养一场，其他幸存伤员休养两场。整备时补充兵员可让伤员提前归队。阵亡人员永久离队。</p>
    ${data
      .slice()
      .sort((a, b) => Number(a.dead) - Number(b.dead) || b.wait - a.wait || a.serial - b.serial)
      .map(
        (r) =>
          '<div class="' +
          (r.dead ? 'dead' : r.wait ? 'sick' : '') +
          '"><small>' +
          String(r.serial).padStart(3, '0') +
          '</small><b>' +
          r.name +
          '</b><span>' +
          r.unit +
          ' · ' +
          r.tours +
          ' 场</span><span>' +
          status(r) +
          '</span></div>',
      )
      .join('')}
    </div>`,
    'roll',
  )
}
