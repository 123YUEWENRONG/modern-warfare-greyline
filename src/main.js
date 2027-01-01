import { limitsFor, setupDefaults, startingStock } from './armies.js'
import { armyTitle, armyPlanner, armyNotes, armyHistory } from './armyUI.js'
import { beginOperation, sectors, setSector } from './operation.js'
import { overview, rollCall } from './operationUI.js'
import { faction } from './formations.js'
import { width as mapWidth, depth as mapDepth } from './frontier.js'
import { scenarioMenu, scenarioName, introduction, staffReport } from './staffUI.js'
import { Sim } from './sim.js'
import { openNodes } from './nodeUI.js'
import { landscape, rotateButton } from './landscape.js'
import { openInspector, actionSummary, updateReportActivity, climatePicker } from './actionsUI.js'
import { Battle } from './battle.js'
import { Sound } from './audio.js'
import { makeMap } from './map.js'
import { chart, objectives } from './chart.js'
import { fresh, after, procurement } from './campaign.js'
import {
  $,
  $$,
  btn,
  ib,
  icon,
  mark,
  clock,
  pct,
  pad,
  doc,
  theaters,
  amounts,
  meter,
  setHTML,
  caption,
} from './ui.js'
const game = $('#game'),
  modal = $('#modal')
function read(key, def) {
  try {
    return (
      JSON.parse(
        localStorage.getItem((key === 'settings' ? 'gl1.' : 'gl3.2.') + key) ??
          localStorage.getItem('gl3.' + key),
      ) ?? def
    )
  } catch {
    return def
  }
}
function write(key, val) {
  try {
    localStorage.setItem((key === 'settings' ? 'gl1.' : 'gl3.2.') + key, JSON.stringify(val))
    return true
  } catch {
    return false
  }
}
const clone = (v) => structuredClone(v)
const inventory = (c) =>
  '<div class="inventory">' +
  Object.keys(amounts)
    .map((k) => '<div>' + amounts[k] + '<b>' + Math.floor(c.resources[k]) + '</b></div>')
    .join('') +
  '</div>'
const table = (log) =>
  '<div class="loglist">' +
  log
    .map(
      (l) =>
        '<div class="logrow lv' +
        l.level +
        '"><time>' +
        clock(l.t) +
        '</time><span>' +
        l.text +
        '</span></div>',
    )
    .join('') +
  '</div>'
const homeStrip = () =>
  '<div class="tools">' +
  ib('volume', app.opt.volume ? 'sound' : 'mute', '切换声音') +
  rotateButton() +
  ib('fullscreen', 'expand', '切换全屏') +
  '</div>'
const dl =
  location.protocol.startsWith('http') && !location.pathname.endsWith('Grayline.html')
    ? '<a href="Grayline.zip" download class="download">' + icon('download', 16) + ' 下载离线版和源码</a>'
    : ''
const app = {
  sound: new Sound(),
  opt: read('settings', {
    volume: 0.6,
    quality: matchMedia('(pointer:coarse)').matches ? 0 : 1,
    pace: 'slow',
  }),
  slot: 'campaign',
  slots: { campaign: read('campaign', null), free: read('free', null) },
  get save() {
    return this.slots[this.slot]
  },
  set save(value) {
    this.slots[this.slot] = value
  },
  mode: 'menu',
  toast(t) {
    $('#toast').innerText = t
    $('#toast').classList.add('visible')
    clearTimeout(this.timer)
    this.timer = setTimeout(() => $('#toast').classList.remove('visible'), 2900)
  },
  store() {
    if (!write(this.slot, this.save) && !this.storageWarn) {
      this.storageWarn = true
      this.toast('本地存储不可用，进度将保留到关闭页面。')
    }
  },
  saveBattle(b) {
    this.save = { kind: 'battle', c: this.c, b }
    this.store()
  },
  close() {
    this.planner?.dispose()
    this.planner = null
    modal.replaceChildren()
    this.onYes = null
    this.dialogName = null
    this.b?.resize()
  },
  dialog(title, body, key = 'dialog') {
    this.dialogName = key
    if (this.b) {
      this.b.keys = {}
      this.sound.scene('paused')
    }
    modal.innerHTML =
      '<section class="sheet"><header><h2>' +
      title +
      '</h2>' +
      ib('close', 'close', '关闭') +
      '</header>' +
      body +
      '</section>'
  },
  confirm(title, text, ok, cb) {
    this.dialog(
      title,
      '<p>' +
        text +
        '</p><div class="actions">' +
        btn('close', '取消', 'ghost') +
        btn('yes', ok, 'primary') +
        '</div>',
      'confirm',
    )
    this.onYes = cb
  },
  dispose() {
    if (this.b) {
      this.b.world?.dispose()
      this.b = null
    }
    this.close()
    this.reportData = null
    this.replaying = false
  },
  menu() {
    this.dispose()
    this.mode = 'menu'
    this.sound.scene('menu')
    const resume = this.slots.campaign
    const free = this.slots.free && this.slots.free.kind !== 'done'
    game.innerHTML = `<main class="splash">
  <div id="art"></div><div id="grain"></div><div class="fogveil"></div>
  <div class="splashbar"><span>${mark} 灰线行动 <b>/</b> <small>OP. GRAYLINE</small></span>${homeStrip()}</div>
  <div class="menublock">
   <div class="eyebrow"><i></i>现代战争</div>
   <h1>灰线</h1><div class="latin">GRAYLINE</div>
   <div class="menuactions">
    ${btn(resume ? 'continue' : 'new', '<span>' + icon('play', 18) + (resume ? (resume.kind === 'done' ? '查看战役结局' : '继续归途行动') : '开始归途行动') + '</span>' + icon('next', 24), 'primary launch')}
    ${btn('free', icon('map') + (free ? '继续自由作战' : '自由作战'), 'menulink')}
    ${resume || free ? '<div class="op-restart">' + (resume ? btn('new', icon('reset', 14) + '新战役', 'link') : '') + (free ? btn('skirmish', icon('reset', 14) + '新自由局', 'link') : '') + '</div>' : ''}
    ${btn('intro', icon('book') + '游戏介绍与兵种速查', 'menulink sf-menu-intro')}
    ${btn('options', icon('settings') + '游戏设置', 'menulink')}
   </div>
  </div>
  <footer class="splashfoot"><span><i class="light"></i> 单人战役　<span class="muted">/　战术即时战略</span></span>${dl}<span class="mono version">GL–01　 /　 V 3.2.1</span></footer></main>`
  },
  restart() {
    let seed = this.save ? Math.floor(Math.random() * 85000) + 1000 : 337
    this.c = { ...fresh(seed), ...setupDefaults, scale: 'large' }
    if (this.slot === 'campaign') {
      beginOperation(this.c)
      this.hub()
    } else {
      Object.assign(this.c, { mode: 'field' })
      this.save = { kind: 'brief', c: this.c }
      this.store()
      this.prepare()
    }
  },
  hub() {
    this.dispose()
    this.mode = 'campaign'
    const prep = this.save?.c === this.c ? this.save.prep : undefined
    this.save = { kind: this.c.finished ? 'done' : 'route', c: this.c, prep }
    this.store()
    this.sound.scene('menu')
    overview(this)
  },
  resume() {
    if (!this.save) return
    this.c = this.save.b?.cfg ?? this.save.c
    if (this.save.kind === 'battle') this.launch(this.save.b)
    else if (this.save.kind === 'report') this.launch(this.save.b, true)
    else if (this.c.operation && this.save.kind !== 'brief') this.hub()
    else if (!this.c.operation && this.save.kind === 'done') this.restart()
    else this.prepare()
  },
  prepare() {
    this.dispose()
    this.mode = 'brief'
    this.sound.scene('menu')
    this.draft = clone(this.save?.prep ?? this.c)
    if (!this.draft.redArmy)
      Object.assign(this.draft, {
        redArmy: 'regular',
        blueArmy: 'regular',
        redPack: 0,
        bluePack: 0,
        carriedStock: this.draft.history.length > 0,
      })
    this.draft.sequence ??= 'ABC'
    this.draft.spent ??= []
    this.briefTab = this.c.history.length ? 'shop' : 'doctrine'
    this.brief()
  },
  brief() {
    let c = this.draft,
      k = c.history.length,
      st = theaters[c.theater],
      old = this.c.doctrine
    c.sequence ??= 'ABC'
    const field = !c.operation && c.mode === 'field'
    c.climate ??= 'mixed'
    if (c.policy) Object.assign(c.policy, { sequence: c.sequence, doctrine: c.doctrine })
    this.save = { kind: 'brief', c: this.c, prep: c }
    this.store()
    const shop = this.briefTab === 'shop',
      fee = Number(!!k && old !== c.doctrine),
      budget = c.points - fee
    game.innerHTML = `<main class="backdrop"><section class="room">
  <header class="roomtop"><div class="row">${ib(c.operation ? 'board' : 'menu', 'left', c.operation ? '返回战役地图' : '返回主菜单')}${mark}<strong>前线指挥所</strong></div>
  <div class="steps">${field ? '<span class="here">野战遭遇 · 无需夺点</span>' : st.points.map((t, i) => '<span class="here"><b>' + 'ABC'[i] + '</b>' + t + '</span>').join('')}</div>
  <div class="row">${ib('help', 'book', '指挥手册')}${ib('options', 'settings', '设置')}</div></header>
  <div class="theaterbar"><div>${
    c.operation
      ? btn('board', icon('map', 15) + '战役地图', '') +
        '<b>0' +
        (k + 1) +
        ' / 04　' +
        sectors[c.theater].title +
        '</b>'
      : '<small>模式</small>' +
        btn('matchMode/field', '野战遭遇', field ? 'chosen' : '') +
        btn('matchMode/nodes', '节点作战', !field ? 'chosen' : '') +
        '<small>战场</small>' +
        Object.entries(theaters)
          .map(([id, v]) => btn('theater/' + id, v.name, c.theater === id ? 'chosen' : ''))
          .join('')
  }</div><div><small>兵力</small>${btn('scale/standard', '标准', c.scale === 'standard' ? 'chosen' : '')}${btn('scale/large', '加强', c.scale === 'large' ? 'chosen' : '')}</div></div>
  <div class="briefgrid">
   <section class="mapboard"><div class="briefhead">${caption((c.operation ? sectors[c.theater].task : field ? '野战遭遇' : '节点作战') + '　 /　 264 × 176 m')}<h2>${st.name}</h2></div>
   <p><strong class="own-force">${armyTitle(c, 'red')}</strong>　对　<strong class="other-force">${armyTitle(c, 'blue')}</strong>　·　${c.operation ? sectors[c.theater].objective + ' 或按自由夺控条件取胜。' : field ? '地标仅供定位。对方有效战斗组降至 20% 以内并维持 15 秒即可获胜。超时比剩余比例，差不足 10 个百分点' + (c.missionTie && c.redArmy !== c.blueArmy ? '按保障任务裁定。' : '为平局。') + (c.difficulty === 'hard' ? '强敌额外两组。' : '') : st.hint}</p>
   <canvas class="chart" id="briefChart"></canvas>
   <div class="maplegend">${field ? climatePicker(c.climate) + '<span class="note">地图地标不计分</span>' : ''}<label class="sequence" ${field ? 'hidden' : ''}>优先顺序<select id="sequence" aria-label="节点优先顺序">${['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA'].map((seq) => '<option value="' + seq + '" ' + (seq === c.sequence ? 'selected' : '') + '>' + [...seq].join(' → ') + '</option>').join('')}</select></label>${field ? '' : climatePicker(c.climate) + btn('preNodes', icon('radio', 16) + '节点指挥', 'nd-brief')}</div>
   <p class="note">${field ? '可在推演部署中任意设置路线，无需经过地标。' : c.policy ? [...c.sequence].map((code) => code + ' ' + { take: '夺取', block: '封锁', drop: '放弃' }[c.policy.modes[code]]).join('　') : '点击地图选首攻，打开节点指挥可改封锁与弃守。'}　限时 9 分钟</p></section>
   <section class="prep">
    <div class="pair"><h3>战前准备</h3><span class="amber">整备点　<b>${budget}</b></span></div>
    <div class="ar-brief">${btn('armyMenu', icon('army', 17) + '<b>阵营与编制</b>', 'sf-brief ar-open')}${btn('scenario', icon('settings', 17) + '<b>对局设置</b><span>' + scenarioName(c) + '</span>' + icon('chevron', 15), 'sf-brief')}</div>
    <div class="prepnav">${btn('prepare/doctrine', '指挥学说', shop ? '' : 'current')}${btn('prepare/shop', '物资整备', shop ? 'current' : '')}</div>
    ${
      shop
        ? `<div class="shoplist">${procurement(c)
            .map(([t, desc, price, ok], i) =>
              btn(
                'buy/' + i,
                '<span>' + t + '<small>' + desc + '</small></span><b>− ' + price + '</b>',
                'buy',
                '',
                !ok || price > budget ? 'disabled' : '',
              ),
            )
            .join('')}</div>
     <div class="pair"><span class="muted">待归队 ${c.hospital}　缴获车 ${c.garage ? 1 : 0}　已混编 ${c.secondArmor ? 1 : 0}</span>${btn('refund', '撤销整备', 'link')}</div>`
        : '<div class="doctrines">' +
          Object.entries(doc)
            .map(([key, [name, desc]]) =>
              btn(
                'doctrine/' + key,
                icon(key, 27) +
                  '<span>' +
                  name +
                  '<small>' +
                  desc +
                  '</small></span>' +
                  (c.doctrine === key ? icon('check') : ' '),
                'doctrine ' + (c.doctrine === key ? 'chosen' : ''),
                '',
                k && key !== old && c.points < 1 ? 'disabled' : '',
              ),
            )
            .join('') +
          '</div><p class="hint">' +
          (k ? '更换学说消耗 1 整备点。' : '选择默认的作战倾向，战中可随时调整战术风格。') +
          '</p>'
    }
     <div class="readiness">${Object.entries({
       兵力: c.strength,
       士气: c.morale,
       ...(c.redArmy === 'irregular'
         ? { 医疗储备: Math.min(1, startingStock(c).med / 6) }
         : { 步战车: c.armor }),
       ...(c.redArmy === 'regular' ? { 坦克: c.tankHealth ?? 1 } : {}),
       中继: c.hqHealth,
     })
       .map(
         ([label, n]) =>
           '<div><div class="pair">' + label + '<b>' + pct(n) + '</b></div>' + meter(n, 'cyan') + '</div>',
       )
       .join('')}</div>
     ${inventory({ ...c, resources: startingStock(c) })}
   </section>
  </div>
  <footer class="briefbottom"><span class="muted mono">SEED　${c.seed}　 /　${'第 ' + (k + 1) + ' 场'}</span><span class="muted">可在战术图上编组、绘制路线与设置出发时间</span>${btn('deploy', '直接进入', 'ghost')}${btn('planStart', icon('map', 18) + '推演部署' + icon('next', 18), 'primary')}</footer></section></main>`
    this.mapData = {
      map: makeMap(c.stage, c.theater),
      stage: c.stage,
      theater: c.theater,
      sequence: c.sequence,
      mode: field ? 'field' : 'nodes',
    }
    const drawBrief = () => chart($('#briefChart'), 'brief', this.mapData)
    drawBrief()
    const setSeq = (value) => {
      c.sequence = value
      if (c.policy) c.policy.sequence = value
      this.mapData.sequence = value
      $('#sequence').value = value
      this.store()
      drawBrief()
    }
    $('#climate').onchange = (e) => {
      c.climate = e.target.value
      this.store()
    }
    $('#sequence').onchange = (e) => setSeq(e.target.value)
    $('#briefChart').onclick = (e) => {
      if (field) return
      const r = e.currentTarget.getBoundingClientRect()
      const x = ((e.clientX - r.left) / r.width - 0.5) * mapWidth,
        z = ((e.clientY - r.top) / r.height - 0.5) * mapDepth
      const site = objectives(this.mapData).find((o) => Math.hypot(o.x - x, o.z - z) < 11)
      if (!site) return
      setSeq(site.code + c.sequence.replace(site.code, ''))
      if (c.policy && c.policy.modes[site.code] !== 'take') {
        c.policy.modes[site.code] = 'take'
        this.brief()
      }
      this.toast('首攻 ' + site.code + ' · ' + site.name)
    }
  },
  launch(saved, report = false, planFirst = false) {
    this.dispose()
    this.mode = 'loading'
    this.sound.ui('start')
    game.innerHTML =
      '<main class="loading">' +
      mark +
      '<b>正在建立战场通信</b><span>' +
      theaters[this.c.theater].name +
      '</span><i></i></main>'
    setTimeout(async () => {
      try {
        const b = new Battle(this, this.c, saved)
        const label = $('.loading b')
        await b.start(saved, (fraction) => {
          label.textContent =
            (report ? '正在还原战报' : '正在恢复战场') + '　' + Math.floor(fraction * 100) + '%'
        })
        this.mode = 'battle'
        this.b = b
        if (this.b.s.result) this.finish(this.b)
        else {
          this.b.save()
          if (planFirst) this.b.act('planner')
        }
      } catch (error) {
        console.error(error)
        this.menu()
        const message = error?.message || String(error)
        const hint = /^Error creating WebGL context\b/.test(message)
          ? '无法初始化 WebGL 2。请确认浏览器支持 WebGL 2，且已开启图形加速。'
          : theaters[this.c.theater].name + '载入失败。请返回重试，若仍失败请附上完整错误信息。'
        this.dialog('未能载入战场', '<p>' + hint + '</p><p id="error"></p>' + btn('close', '返回', 'primary'))
        $('#error').textContent = message
      }
    }, 70)
  },
  finish(b) {
    let s = b.s,
      logs = b.commandLog
    this.save = { kind: 'report', c: this.c, b: { cfg: b.cfg, log: logs, tick: s.tick, foff: b.foff } }
    this.store()
    this.mode = 'report'
    $('#toast').classList.remove('visible')
    this.sound.scene('report')
    this.sound.ui(s.result.win ? 'win' : 'lose')
    this.reportData = {
      events: s.events || [],
      history: b.history,
      trails: b.trails,
      until: s.t,
      selected: null,
    }
    this.s = s
    this.foff = b.foff
    this.reportTab = 'main'
    this.next = after(this.c, s, b.foff)
    this.b = null
    b.world?.dispose()
    this.report()
  },
  report() {
    let s = this.s,
      { win, reason } = s.result,
      stats = s.stats[0],
      held = s.objectives.filter((o) => o.taken).length
    const statsRow = {
      阵亡: stats.killed,
      负伤: stats.wounded,
      后送: stats.evacuated,
      修复: stats.repaired,
      前送补给: stats.deliveries || 0,
    }
    const tab = this.reportTab,
      enemy = s.logs.filter(
        (l) =>
          l.side === 1 &&
          /止损|投入预备队|有限反击|反攻|已确认 · 前移|主攻 . · 侧翼|收回预备队|指挥网中断/.test(l.text) &&
          !/命令在途|已确认 · 预备队/.test(l.text),
      )
    const logs = s.logs.filter((l) =>
      tab === 'enemy'
        ? l.side === 1
        : l.side !== 1 &&
          (tab === 'all' ||
            (tab === 'main' && l.level > 0) ||
            (tab === 'fire' &&
              /火力|指引|迫击|批准|狙击|射击|发射|命中|无人机|引导|否决|友军|取消|FPV/.test(l.text)) ||
            (tab === 'aid' &&
              /伤|亡|排爆|工兵|修|补给|前送|缴获|白桦|筑垒|铁索|回收|抢救|转运/.test(l.text))),
    )
    const flow = this.reportData.history,
      first = flow.find((x) => x.n > 0)
    const peak = flow.reduce((best, p) => (p.held > best.held ? p : best), flow[0])
    const linkLow = flow.reduce((low, p) => (p.link < low.link ? p : low), flow[0])
    const delays = s.logs
      .filter((l) => l.side === 0 && l.text.startsWith('已确认'))
      .map((l) => parseFloat(l.text.split('延迟 ')[1]))
      .filter(Number.isFinite)
    const notes = [
      ...armyNotes(s),
      ...s.stats.map(
        (v, i) =>
          (i ? '蓝方' : '红方') +
          ' · ' +
          faction(s.forces[i]).name +
          '　暴露中被命中 ' +
          v.rushHits +
          ' 次，榴弹 ' +
          v.grenades +
          ' 枚，卡壳 ' +
          v.jams +
          ' 次，护板挡伤 ' +
          v.plateHits +
          ' 次，战地转交 ' +
          v.sharedAmmo +
          ' 份备弹。',
      ),
      s.mode === 'field'
        ? '双方剩余战斗组：' +
          s.fieldStatus().own +
          '/' +
          s.fieldStatus().ownInitial +
          ' 对 ' +
          s.fieldStatus().opponent +
          '/' +
          s.fieldStatus().opponentInitial +
          '。结算不使用据点数。'
        : first
          ? clock(first.t) + ' 首次进入节点区。最多同时控制 ' + peak.held + ' 处（' + clock(peak.t) + '）。'
          : '前锋未能进入据点。',
      clock(linkLow.t) +
        ' 通信最低 ' +
        pct(linkLow.link) +
        '。' +
        (delays.length
          ? '共确认 ' + delays.length + ' 道指令，最大延迟 ' + Math.max(...delays).toFixed(1) + ' 秒。'
          : '全程按初始指令执行。'),
      '炮弹消耗 ' +
        ((s.armies?.[0].initialStock.shells ?? this.c.resources.shells) +
          (s.armies?.[0].depotUses || 0) * 2 -
          s.resources[0].shells) +
        '，无人机消耗 ' +
        ((s.armies?.[0].initialStock.drones ?? this.c.resources.drones) - s.resources[0].drones) +
        '，剩余备件 ' +
        s.resources[0].parts +
        '。',
    ]
    if (this.c.operation) {
      const h = this.next.history.at(-1)
      notes.unshift(
        h.progress +
          '。' +
          (this.next.finished
            ? '这是最后一场。'
            : (h.bonus ? '下场获得' + h.bonus + '。' : '保留剩余人员、库存和缴获。') +
              '目前有 ' +
              this.next.hospital +
              ' 人休养。'),
      )
    }
    const highlights = logs.length ? table(logs) : '<p class="muted">该类别无记录</p>'
    game.innerHTML = `<main class="backdrop"><section class="room report">
   <header class="roomtop"><div class="row">${mark}<strong>战后复盘</strong>　<span class="muted">${theaters[this.c.theater].name}　/　${s.mode === 'field' ? '野战遭遇' : '控制 ' + held + ' 处'}</span></div>
    <small class="mono">${this.s.scenario.assist ? '单机辅助 / ' : ''}${this.foff ? '全图观察记录　 /　 ' : ''}SEED　${s.seed}　·　${clock(s.t)}</small></header>
   <div class="briefgrid">
    <div class="paper">
    <div class="pair"><h2>${s.result.draw ? '平局' : win ? '行动成功' : s.result.partial ? '部分成功' : '行动失利'}</h2><span class="stamp ${win ? '' : 'redstamp'}">${s.result.draw ? '比赛结束' : win ? '任务完成' : s.result.partial ? '可以继续' : '未达目标'}</span></div>
    <p>${reason}。${s.mode === 'field' ? '地标不计分' : s.objectives.map((o) => o.code + ' ' + o.label + ' · ' + o.status).join('　')}，我方平均士气 ${pct(s.command[0].morale)}。</p>
    <canvas id="routeChart" class="chart"></canvas>
    <div class="row scrub">${ib('replay', 'play', '播放轨迹')}<input id="scrub" aria-label="回放时间" type="range" min="0" max="${s.t}" step="0.1" value="${this.reportData.until}"><time id="cursor"></time>
    <select id="trail" aria-label="编组路线"><option value="">全部路线</option>${this.reportData.trails
      .filter((u) => u.path.length)
      .map(
        (u) =>
          '<option ' +
          (this.reportData.selected === u.id ? 'selected' : '') +
          ' value="' +
          u.id +
          '">' +
          (u.side ? '敌 · ' : '') +
          u.name +
          '</option>',
      )
      .join('')}</select></div>
    <div class="timelinebar" id="situation"></div>
    </div>
    <div class="record"><div class="stats">${Object.entries(statsRow)
      .map(([k, n]) => '<div><b>' + n + '</b>' + k + '</div>')
      .join('')}</div>
    ${btn('staffReport', icon('pulse', 15) + ' 指挥复盘 · 改令与保障变化 ' + icon('chevron', 14), 'sf-quick')}
    ${actionSummary(s)}
    <p class="note">${
      enemy.length
        ? '对方动向　' +
          enemy
            .slice(-4)
            .map((l) => clock(l.t) + ' ' + l.text)
            .join('。')
        : s.armies?.[1].events.find((e) => e.key === 'phase')?.text || '对方未发出反击或撤退指令。'
    }</p>
    <div class="tabs">${Object.entries({
      main: '要点',
      ...(s.armies ? { armies: '阵营' } : {}),
      fire: '火力',
      aid: '保障',
      all: '全部',
      enemy: '敌方',
    })
      .map(([k, t]) => btn('report/' + k, t, tab === k ? 'current' : ''))
      .join('')}</div>
    ${tab === 'main' ? '<div class="reportnotes">' + notes.map((n) => '<div>' + n + '</div>').join('') + '</div>' : ''}${tab === 'armies' ? armyHistory(s) : highlights}</div>
   </div>
   <footer class="briefbottom">${this.c.operation ? btn('roll', '人员名册', 'link') : btn('summary', '作战总结', 'link')}${btn('retry', icon('reset') + '重新推演', 'ghost')}${btn('next', (this.c.operation ? (this.next.finished ? '查看结局' : '返回战役地图') : '选择下一战场') + icon('next'), 'primary')}</footer>
   </section></main>`
    this.track()
  },
  track() {
    const r = this.reportData
    chart($('#routeChart'), 'report', this.s, r)
    const h = (r.until >= this.s.t ? r.history.at(-1) : r.history[Math.floor(r.until)]) || r.history[0]
    $('#situation').innerHTML =
      this.s.mode === 'field'
        ? '<span>可行动战斗组　<b>' +
          h.n +
          ' / ' +
          h.opp +
          '</b> 我 / 敌</span><span>通信　<b>' +
          pct(h.link) +
          '</b></span>'
        : '<span>节点　<b>' +
          h.nodes.map((o) => o.code + ' ' + o.status).join(' · ') +
          '</b></span><span>区域战力　<b>' +
          h.n.toFixed(1) +
          ' / ' +
          h.opp.toFixed(1) +
          '</b>　我 / 敌</span><span>通信　<b>' +
          pct(h.link) +
          '</b></span>'
    updateReportActivity(r)
    $('#cursor').textContent = clock(r.until)
    $('#scrub').value = r.until
    setHTML($('[data-act="replay"]'), icon(this.replaying ? 'pause' : 'play'))
    if (this.replaying || r.until < this.s.t || $('.record .future')) {
      const list = $$('.record .logrow')
      let last
      list.forEach((row) => {
        const tm = row.querySelector('time').innerText
        row.classList.toggle('future', tm > clock(r.until))
        if (tm <= clock(r.until)) last = row
      })
      if (last) {
        let p = last.parentElement
        p.scrollTop = last.offsetTop - p.clientHeight * 0.64
      }
    }
  },
  summary() {
    this.dispose()
    this.mode = 'end'
    this.save = { kind: 'done', c: this.c }
    this.store()
    const h = this.c.history,
      won = h.filter((r) => r.win).length,
      total = (k) => h.reduce((a, b) => a + b[k], 0)
    game.innerHTML =
      '<main class="backdrop end"><div class="sheet">' +
      caption('GRAYLINE　 /　战役总结') +
      '<h2>' +
      (won === h.length ? '全线告捷' : won ? '局部突破' : '撤出战场') +
      '</h2>' +
      '<p>' +
      h.length +
      ' 次行动中完成 ' +
      won +
      ' 次任务。共阵亡 ' +
      total('killed') +
      ' 人，后送 ' +
      total('evacuated') +
      ' 人，缴获 ' +
      total('captured') +
      ' 辆装甲车。</p>' +
      h
        .map(
          (r) =>
            '<div class="history"><span>' +
            theaters[r.theater].name +
            '</span><time>' +
            clock(r.t) +
            '</time><b class="' +
            (r.win ? 'cyan' : 'danger') +
            '">' +
            (r.win ? '完成' : r.partial ? '部分成功' : '失利') +
            (r.debug ? ' · 调试' : '') +
            '</b></div>',
        )
        .join('') +
      '<div class="actions">' +
      btn('menu', '主菜单', 'ghost') +
      btn('skirmish', '新自由局' + icon('next'), 'primary') +
      '</div></div></main>'
  },
  help() {
    this.dialog(
      '指挥手册',
      `<div class="manual">
    ${btn('intro', '游戏介绍与兵种速查', 'sf-quick')}
    <h3>归途行动　 /　四场单人战役</h3><p>从灰岭村落出发，选择河湾与采石场的先后顺序，末战在松岬编组站。每场有特定任务，也能靠常规夺控取胜。胜利得 2 分，部分成功得 1 分。四场战果至少 5 分且最后一场胜利，整场战役才获胜。失败可重试，也能带着损失继续推进。已后送人员休养一场，其他幸存伤员休养两场，阵亡者永久离队。整备时补充兵员可提前归队。</p>
    <h3>阵营与编制</h3><p>在简报点「阵营与编制」，分别选择我方和对手。主阵营决定兵力、后勤、行动规程与专属支援。另可在对局设置更换装备和携行。按 T 进入「阵营」页检查运作条件，决定抢攻、节约或恢复。新命令要经过通信和带宽队列。</p>
    <h3>00　先看参谋</h3><p>默认由小队按任务自主行动。按 T 或手机点「参谋」查看风险和命令，点「小队指令」选职责和意图。地图支持拖线与点选。看「收发记录」可查延迟、拒绝原因并处理审批。调整封锁可直接点顶部据点。额外胜利目标、带宽、敌方强度和单机接管均在战前「对局设置」选择。还可给双方步兵选择行装。轻装能加快行进，护板可抵挡一次轻武器伤害的一部分，背囊队会在安全时向附近缺弹的友军分弹。</p>
    <h3>现场指挥　点红方标记或按 V</h3><p>选中步兵队点「跟拍」或按 Z，可看每位队员的动作与意图。拖动旋转，双指缩放，换人、换队均不会改令。按 Z 或 Esc 返回指挥。点机动在地面画路线，点压制或伏击从阵位拖向射向，点构筑拖画工事。掩护跃进需另点一队提供掩护，再画机动路线，两道命令分别传递。手机双指平移或缩放，电脑按住 Shift 拖动平移。右键点地预览机动，Enter 发送，退格撤点，Esc 取消。视界中青色为估算观察范围，金色为标称直射距离，橙色为遮挡。不会显示未探明的敌军。</p>
    <h3>01　部署与编组</h3><p>点击简报地图上的据点设为首攻目标，也可直接调整夺点顺序。选「推演部署」打开战术图，在推演地图点「框选」，拖框选取己方小队，选组后点击「编入」。上方统计徒步人员，车辆和中继单列。点选集结点，依次点图或拖动画线，再指定任务和目标。手机可双指缩放，战场中双指旋转。直接进入后按播放键，部队会自主行动。</p>
    <h3>02　自由野战或节点任务</h3><p>新自由局默认「野战遭遇」。地标不计分，双方从集结区出发。有效战斗组降至已投入编制的 20% 以内并持续 15 秒时判负。双方同时满足则打平。9 分钟后按剩余比例结算，差不足 10 个百分点默认打平。不同阵营可在战前改用保障任务裁定平局。可在简报切换为传统节点作战。</p><h4>节点作战</h4><p>三个节点同时开放。夺取依次需要清剿、排爆、恢复、警戒和接网。A 提供通信覆盖，B 用于就近补给，C 接应撤离和后送。接入更多节点会延伸覆盖并加速配送。敌军反击、设施受损或作业受阻会中断服务。9 分钟内完成三处接网、两处接网并封锁第三处，或至少一处接网并瓦解敌方作战分队，即可获胜。</p>
    <p>在主战场点顶部 A、B、C，可直接选择先攻、夺取、封锁、放弃或调派预备队，核对后点「下令」。简报或战中打开「节点指挥」设置优先顺序、学说、作业规程与预备队。封锁需要有弹药的警戒队到场并维持通信。放弃会停止值守并移出自动序列。选择安全作业须等工兵到场，选择就地抢通可让步兵慢速排障。战中重排需等通信确认。</p>
    <h3>03　临机改令</h3><p>随时按 P 暂停推演、调整路线。任务卡先选编组，再指定地域或任务。主界面顶部 A、B、C 可定位据点。指令需经通信链路确认。补给车自动向前线运送弹药与燃料，点「后勤」查看车组位置与送达次数。医疗、工程和拖救分队按授权自主支援。</p>
    <h3>04　战场视野</h3><p>红框是我方，蓝色菱形是敌方，橙色标记目标。「战争迷雾」将未知区域遮暗，隐藏未发现的敌军。「无雾层」移除遮罩，敌情仍受侦察限制。「全图观察」向玩家显示双方位置，战报会注明。三种显示均保留双方士兵自己的视野和情报限制。</p>
    <h3>05　存档与复盘</h3><p>「授权」可设间接火力审批。战后拖动时间轴查看双方轨迹。选择下一战场可带入剩余物资、人员与车况。每 8 秒和下令后自动保存，进度保存在当前浏览器。</p>
    <h3>06　动作与协同</h3><p>点选己方单位，打开「详情」检查动作进度、双手占用、射击限制和当前操典。绿标代表医疗，橙标代表装备与保障，红标提示受阻、过载或无人机威胁，蓝标代表掩护与机动。小地图切到「动作与痕迹」可看推断线索，虚线圈表示位置存在误差。</p>
    <p>按 I 或在「通信」中打开「动作诊断」，时间暂时冻结。筛选受阻、协同、痕迹、反制与档位变化，点记录可追溯原因、结果和前后动作。战后点「动作复盘」能查看双方记录，选择「定位到战报」跳到事发时刻。</p>
    <h3>07　贴身自卫与转移</h3><p>发现近敌时，徒步分队会打断等待或作业，优先开火。空弹、卡壳或来不及射击时，贴身可用枪托反击，标记为「搏」。挥击消耗体力，隔着障碍或对手躲开会落空。搬运伤员占用双手。补给车等到安全后交接。停火且未受击时，普通行进会逐步提速，压制、疲劳和负重会削弱提速。</p>
    <h3>08　自由施工</h3><p>在「推演部署」或战中战术图选「构筑工事」，选择地道、沙袋墙、堑壕、拒马、铁丝网或防护网，拖线或点两端，检查工时、建材和位置。点「加入计划」再应用。工兵或有条件的步兵到场后开始施工，受压会暂停。取消未完工单可收回未用建材。</p>
    <h3>09　单兵</h3><p>动作诊断中的「单兵」显示队员各自的射界、携弹、伤势和行动。小队共用命令与射击节奏，队员依本地视野和体力选择掩护、机动、接替开火或救护。</p>
    <h3>10　相互反制</h3><p>参谋板的「博弈」页根据本方报告提示机会和可能暴露的习惯。试试轮换警戒、为车队补上护卫、转移接应点。对手必须重新观察才能判断变化。机动任务可选择等候火力准备，火力侦察可选隐蔽接近。三张地图都要先用工兵开挖 8–36 米的地道。划线起点是工地，洞口要避开障碍，不可穿水。完工后再给徒步队下达「火力侦察 → 指定地道」，在出口外点一个终点，徒步分队进洞后暂时失联，出洞时会留下声响。</p>
    <h3>11　多线压力</h3><p>蓝方会按本方侦察与电台报告分路。佯攻需要人员和弹药。频繁传令留下无线电痕迹，另一条补给线可能遭到试探。撤空的区域只有被对方侦察复核后，才会改变其判断。</p>
    <p>战中从参谋查看敌情变化。战后「指挥复盘 → 对手决策」可核对哪份报告引发了调动、指令何时送达、哪支队伍脱离或停止进攻。</p>
    <h3>12　装备与风险</h3><p>在对局设置分别选择红方与蓝方阵营。突击组擅长近距离交战，榴弹组自动检查友军间隔，观察组测距可缩短准备时间，通信保障组停步时会转发信号。长时间高速冲过无遮蔽地段，尤其遭交叉射击时，伤亡风险上升。封烟、短跃进和掩护能降低风险。战报可查双方暴露中弹、卡壳和榴弹消耗。</p>
    <div class="keygrid">${Object.entries({
      移动: '拖动 / WASD',
      旋转: '右拖 / Q E',
      缩放: '滚轮 / 双指',
      暂停: '空格',
      切换速度: '1 至 4',
      定位据点: 'C',
      推演部署: 'P',
      参谋态势板: 'T',
      选择地域: 'G',
      切换迷雾: 'F',
      通信记录: 'L',
      动作诊断: 'I',
      节点指挥: 'N',
      隐藏界面: 'Tab',
      镜头复位: 'R',
      菜单: 'Esc',
    })
      .map(([k, v]) => '<div class="pair">' + k + '<kbd>' + v + '</kbd></div>')
      .join('')}</div></div>
    <div class="actions">${btn('close', '返回' + icon('next'), 'primary')}</div>`,
      'help',
    )
  },
  options() {
    const o = this.opt
    this.dialog(
      this.b ? '战术暂停' : '游戏设置',
      `<div class="prefs"><label>总音量<input aria-label="总音量" type="range" value="${o.volume}" id="vol" min="0" max="1" step=".01"></label>
   <label>关键事件<select id="pace"><option value="none">保持速度</option><option value="slow">加速时降至正常</option><option value="pause">自动暂停</option></select></label>
   <label>画质 ${this.b ? '（下次载入生效）' : ''}<select id="quality"><option value="0">流畅</option><option value="1">标准</option><option value="2">精细</option></select></label></div>
   <div class="actions mobile-options">${rotateButton()}${ib('fullscreen', 'expand', '全屏')}${this.b ? btn('exit', '保存并返回主菜单', 'ghost') : ''}${btn('close', this.b ? '返回战场' : '完成', 'primary')}</div>`,
      'settings',
    )
    $('#pace').value = o.pace
    $('#quality').value = o.quality
  },
  action(str) {
    const [k, p] = str.split('/')
    const b = this.b
    if (k !== 'pause') this.sound.ui('click')
    switch (k) {
      case 'intro':
        introduction(this)
        break
      case 'armyMenu':
        armyPlanner(this)
        break
      case 'armyJump':
        this.replaying = false
        this.reportData.until = +p
        this.track()
        break
      case 'scenario':
        scenarioMenu(this)
        break
      case 'staffReport':
        staffReport(this)
        break
      case 'free':
      case 'continue':
        this.slot = k === 'free' ? 'free' : 'campaign'
        if (this.save) this.resume()
        else this.restart()
        break
      case 'skirmish':
      case 'new': {
        const slot = k === 'new' ? 'campaign' : 'free'
        const go = () => {
          this.slot = slot
          this.restart()
        }
        if (this.slots[slot] && this.slots[slot].kind !== 'done') {
          const name = slot === 'campaign' ? '归途行动' : '自由作战'
          this.confirm(
            '重新开始' + name,
            '会替换当前的' + name + '存档。另一种模式的进度保留。',
            '重新开始',
            go,
          )
        } else go()
        break
      }
      case 'stageBrief':
        this.prepare()
        break
      case 'board':
        this.hub()
        break
      case 'roll':
        rollCall(this)
        break
      case 'sector':
        if (this.c.theater !== p && setSector(this.c, p)) {
          if (this.save.prep) {
            setSector(this.save.prep, p)
            this.toast('整备已保留，目标与天气按新战场重置')
          }
          this.hub()
        }
        break
      case 'help':
      case 'fieldHelp':
        this.help()
        break
      case 'options':
        this.options()
        break
      case 'volume':
        this.opt.volume = this.opt.volume ? 0 : 0.6
        this.sound.setVolume(this.opt.volume)
        write('settings', this.opt)
        $('.tools').outerHTML = homeStrip()
        break
      case 'landscape':
        landscape(this)
        break
      case 'fullscreen':
        ;(document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen?.()
        )?.catch(() => this.toast('当前窗口无法使用全屏'))
        break
      case 'close':
        this.close()
        if (b && !b.paused) this.sound.scene('battle')
        break
      case 'yes': {
        let fn = this.onYes
        this.close()
        if (b && !b.paused) this.sound.scene('battle')
        fn?.()
        break
      }
      case 'exit':
        b.save()
        this.menu()
        break
      case 'menu':
        this.menu()
        break
      case 'matchMode':
        if (!this.draft.operation) {
          this.draft.mode = p === 'field' ? 'field' : 'nodes'
          this.brief()
        }
        break
      case 'preNodes': {
        const c = this.draft
        if (c.mode === 'field') return
        openNodes(this, new Sim(c), c.policy, (policy) => {
          if (this.c.history.length && policy.doctrine !== this.c.doctrine && c.points < 1)
            return this.toast('整备点不足')
          Object.assign(c, { policy, sequence: policy.sequence, doctrine: policy.doctrine })
          this.brief()
        })
        break
      }
      case 'theater':
      case 'scale':
        if (k === 'theater' && this.draft.operation) break
        this.draft[k] = p
        this.brief()
        break
      case 'prepare':
        this.briefTab = p
        this.brief()
        break
      case 'doctrine':
        this.draft.doctrine = p
        this.brief()
        break
      case 'buy': {
        let c = this.draft,
          [, , cost, ok, fn] = procurement(c)[Number(p)]
        if (ok && c.points >= cost) {
          fn()
          c.points -= cost
          c.spent.push(p)
          this.brief()
        }
        break
      }
      case 'refund':
        this.draft = {
          ...clone(this.c),
          theater: this.draft.theater,
          mode: this.draft.mode,
          scale: this.draft.scale,
          sequence: this.draft.sequence,
          climate: this.draft.climate,
          policy: this.draft.policy,
          doctrine: this.draft.doctrine,
          missionTie: this.draft.missionTie,
          redArmy: this.draft.redArmy,
          blueArmy: this.draft.blueArmy,
          redPack: this.draft.redPack,
          bluePack: this.draft.bluePack,
          redKit: this.draft.redKit,
          blueKit: this.draft.blueKit,
          redForce: this.draft.redForce,
          blueForce: this.draft.blueForce,
          difficulty: this.draft.difficulty,
          budget: this.draft.budget,
          assist: this.draft.assist,
          mission: this.draft.mission,
        }
        this.draft.spent = []
        this.brief()
        break
      case 'planStart':
      case 'deploy': {
        const fee = Number(this.draft.history.length > 0 && this.draft.doctrine !== this.c.doctrine)
        if (this.draft.points < fee) return this.toast('整备点不足，撤销部分整备或恢复原学说')
        this.c = clone(this.draft)
        this.c.points -= fee
        delete this.c.spent
        this.launch(undefined, false, k === 'planStart')
        break
      }
      case 'retry':
        this.launch()
        break
      case 'report':
        this.reportTab = p
        this.report()
        break
      case 'replay':
        if (this.reportData.until >= this.s.t) this.reportData.until = 0
        this.replaying = !this.replaying
        this.track()
        break
      case 'summary':
        this.c = this.next
        this.summary()
        break
      case 'next':
        this.c = this.next
        if (this.c.operation) {
          this.hub()
          break
        }
        this.save = { kind: 'brief', c: this.c }
        this.store()
        this.prepare()
        break
      case 'inspect':
        openInspector(this, p && +p)
        break
      case 'logs': {
        const s = b.s
        this.dialog(
          '通信与指挥记录',
          btn('inspect', icon('pulse') + '动作诊断' + icon('chevron', 14), 'ax-access') +
            '<p>当前带宽 ' +
            s.band[0] +
            '/' +
            limitsFor(s, 0).band +
            '　·　士气 ' +
            pct(s.command[0].morale) +
            '　·　链路 ' +
            pct(s.command[0].link) +
            '</p>' +
            s.queue
              .filter((q) => q.side === 0)
              .map(
                (q) =>
                  '<p class="amber">在途　' + q.text + '　' + Math.max(0, q.eta - s.t).toFixed(1) + ' 秒</p>',
              )
              .join('') +
            table(s.logs.filter((l) => l.side !== 1).reverse()),
          'logs',
        )
        break
      }
      default:
        b?.act(k, p)
    }
  },
}
document.addEventListener('pointerdown', () => app.sound.unlock(), { once: true })
document.addEventListener('keydown', () => app.sound.unlock(), { once: true })
document.addEventListener('click', (e) => {
  const bt = e.target.closest('[data-act]')
  if (bt && !bt.disabled) {
    bt.blur()
    app.action(bt.dataset.act)
  } else if (e.target === modal) app.action('close')
})
document.addEventListener('change', (e) => {
  const t = e.target,
    v = t.value
  if (t.dataset.plan) app.b?.change(t.dataset.plan, v)
  if (t.id === 'layer') {
    app.b.layer = v
    app.b.layerMenu()
  }
  if (t.id === 'trail') {
    app.reportData.focusEvent = null
    app.reportData.selected = v ? Number(v) : null
    app.track()
  }
  if (t.id === 'quality' || t.id === 'pace') {
    app.opt[t.id] = t.id === 'quality' ? +v : v
    write('settings', app.opt)
  }
  t.blur()
})
document.addEventListener('input', (e) => {
  const t = e.target
  if (t.id === 'vol') {
    app.opt.volume = +t.value
    app.sound.setVolume(+t.value)
    write('settings', app.opt)
    if ($('.tools')) $('.tools').outerHTML = homeStrip()
  }
  if (t.id === 'scrub') {
    app.replaying = false
    app.reportData.until = +t.value
    app.track()
  }
})
document.addEventListener('keydown', (e) => {
  if (app.dialogName) {
    if (e.code === 'Escape') app.action('close')
    return
  }
  if (e.target.closest('input,select')) return
  if (app.b) app.b.key(e)
  else if (e.code === 'KeyI' && app.mode === 'report') app.action('inspect')
  else if (e.code === 'Escape' && app.mode === 'brief' && app.c.operation) app.hub()
  else if (e.code === 'Escape' && ['brief', 'campaign'].includes(app.mode)) app.menu()
})
document.addEventListener('keyup', (e) => {
  if (app.b) delete app.b.keys[e.code]
})
addEventListener('blur', () => {
  if (app.b) app.b.keys = {}
})
addEventListener('pagehide', () => app.b?.save())
document.addEventListener('visibilitychange', () => {
  if (document.hidden && app.b && !app.b.paused) app.b.pause(true)
})
addEventListener('resize', () => {
  if (app.b) app.b.resize()
  else if (app.mode === 'brief') chart($('#briefChart'), 'brief', app.mapData)
  else if (app.mode === 'report') app.track()
})
let last = performance.now()
function frame(tm) {
  let dt = Math.min(Math.max(0, (tm - last) / 1000), 0.5)
  last = tm
  if (!app.dialogName) {
    if (app.b) app.b.frame(dt)
    else if (app.replaying) {
      app.reportData.until = Math.min(app.s.t, app.reportData.until + dt * 7)
      if (app.reportData.until === app.s.t) app.replaying = false
      app.track()
    }
  }
  requestAnimationFrame(frame)
}
app.sound.setVolume(app.opt.volume)
app.menu()
requestAnimationFrame(frame)
