import { armies, profile, limitsFor, policies, muster, startingStock, workshop } from './armies.js'
import { clock, doc, $, btn, icon } from './ui.js'
import { budgets } from './command.js'
import { useAssignments, measure, assignments } from './assignments.js'
import { fireCards } from './forceFire.js'

const line = (k, v) => '<div class="ar-line"><b>' + k + '</b><span>' + v + '</span></div>'
const stockLine = (r) =>
  '弹药 ' +
  r.ammo +
  '　炮弹 ' +
  r.shells +
  '　燃料 ' +
  r.fuel +
  '　医疗 ' +
  r.med +
  '　备件 ' +
  r.parts +
  '　机体 ' +
  r.drones
const option = (key, txt, chosen) =>
  '<button type="button" data-ar="' + key + '" aria-pressed="' + !!chosen + '">' + txt + '</button>'
const expense = { drones: '机体', shells: '炮弹', fuel: '燃料', parts: '备件' }
const fireText = (id) =>
  Object.values(fireCards)
    .filter((f) => f.army === id)
    .map(
      (f) =>
        f.name +
        '（' +
        Object.entries(f.cost)
          .map(([k, v]) => expense[k] + ' ' + v)
          .join('、') +
        '）',
    )
    .join('　')
const identity = (id, field) => {
  const a = profile(id)
  return (
    line('开局思路', a.loop) +
    line('核心能力', a.edge) +
    line('默认规程', a.orders) +
    line('支援消耗', fireText(id)) +
    line('后勤与缴获', a.support + ' 每车至多载弹 ' + a.haul + '。') +
    line('地图适应', a.terrain) +
    (field
      ? line('野战', '从集结区补给，不要求夺点。')
      : line('节点依赖', a.nodes.map((n, i) => 'ABC'[i] + ' ' + n).join('　'))) +
    line('主要短板', a.weak) +
    line('常见失利', a.lose) +
    line('对方应对', a.counter) +
    line('应变选择', a.answer)
  )
}
export const armyTitle = (c, key) =>
  profile(c[key + 'Army']).name + ' · ' + profile(c[key + 'Army']).packs[c[key + 'Pack'] || 0].name
export function armyPlanner(app) {
  const c = app.draft,
    editing = {
      missionTie: !!c.missionTie,
      redArmy: c.redArmy || 'regular',
      blueArmy: c.blueArmy || 'regular',
      redPack: c.redPack || 0,
      bluePack: c.bluePack || 0,
      doctrine: c.doctrine,
    }
  let side = 'red'
  app.dialog('阵营与编制', '<div id="ar-plan"></div>', 'armyMenu')
  const panel = $('#ar-plan')
  panel.closest('.sheet').classList.add('ar-sheet')
  function draw() {
    const our = side === 'red',
      id = editing[side + 'Army'],
      a = profile(id),
      pack = editing[side + 'Pack']
    const { groups, pool, p, stock } = muster(id, pack, c.scale)
    const b = limitsFor({ limits: budgets[c.budget], armies: [{ id }] }, 0)
    const carry = our && c.carriedStock
    const r = our ? startingStock({ ...c, ...editing }) : stock
    const cost = Number(c.history.length > 0 && app.c.doctrine !== editing.doctrine)
    panel.innerHTML =
      '<div class="ar-sides">' +
      ['red', 'blue']
        .map((k, i) =>
          option(
            k,
            '<small>' + (i ? '蓝方　对手' : '红方　我方') + '</small>' + armyTitle(editing, k),
            k === side,
          ),
        )
        .join('') +
      '</div>' +
      '<div class="ar-body"><section><div class="ar-cards">' +
      Object.entries(armies)
        .map(([k, f]) =>
          option(
            'id/' + k,
            icon({ regular: 'fortify', barrage: 'fire', irregular: 'maneuver' }[k], 25) +
              '<b>' +
              f.name +
              '</b><small>' +
              f.tag +
              '</small>',
            id === k,
          ),
        )
        .join('') +
      '</div>' +
      '<h3>编制包</h3>' +
      a.packs
        .map((q, j) => option('pack/' + j, '<b>' + q.name + '</b><small>' + q.desc + '</small>', j === pack))
        .join('') +
      (c.mode === 'field' && !c.operation && editing.redArmy !== editing.blueArmy
        ? '<h3>时间到且战力相差不足 10 个百分点</h3><div class="ar-options">' +
          option('tie/0', '保留平局', !editing.missionTie) +
          option('tie/1', '按保障任务裁定', editing.missionTie) +
          '</div><p>红方 · ' +
          assignments[editing.redArmy].text +
          '。蓝方 · ' +
          assignments[editing.blueArmy].text +
          '。只有一方完成时该方获胜。</p>'
        : '') +
      '<h3>指挥学说</h3>' +
      (our
        ? '<div class="ar-doc">' +
          Object.entries(doc)
            .map(([k, v]) => option('doc/' + k, v[0], editing.doctrine === k))
            .join('') +
          '</div><p>' +
          doc[editing.doctrine][1] +
          (cost ? ' 改换学说消耗 1 整备点。' : '') +
          '</p>'
        : '<p>' + doc[a.doctrine][0] + ' · 对手依照已知情报调整行动。</p>') +
      '<div class="ar-stock"><strong>步兵 ' +
      groups +
      ' 组　每组 ' +
      a.unitSize +
      ' 人</strong><p>编制点 ' +
      pool +
      '　专项占用 ' +
      p.price +
      '　步兵每组 ' +
      a.cost +
      ' 点。以上为满编普通步兵，另有专业组与预备队。</p>' +
      '<p>' +
      (carry ? '沿用上场结余与整备，开局包物资不重复发放。' : '') +
      stockLine(r) +
      '</p><p>带宽 ' +
      b.band +
      ' 格 · 每 ' +
      b.period / 10 +
      ' 秒恢复 1 格 · 基础附加延迟 ' +
      a.lag +
      ' 秒</p></div></section>' +
      '<section><h3>' +
      a.name +
      '　/　' +
      a.tag +
      '</h3>' +
      identity(id, !c.operation && c.mode === 'field') +
      '</section></div>' +
      '<footer><span>' +
      (editing.redArmy === editing.blueArmy ? '同阵营对局' : '非对称对局') +
      '　' +
      (c.difficulty === 'hard' && c.mode === 'field' ? '强敌另有两支开局分队' : '战时按实际库存与通信调度') +
      '</span>' +
      option('baseline', '正规对正规') +
      option('save', '确认编制') +
      '</footer>'
  }
  panel.onclick = (e) => {
    const key = e.target.closest('[data-ar]')?.dataset.ar
    if (!key) return
    const [act, v] = key.split('/')
    if (act === 'save') {
      if (c.redArmy !== editing.redArmy && c.policy) c.policy.sop = profile(editing.redArmy).sop
      Object.assign(c, editing)
      app.close()
      app.brief()
      return
    }
    if (act === 'red' || act === 'blue') side = act
    if (act === 'baseline')
      Object.assign(editing, {
        missionTie: false,
        redArmy: 'regular',
        blueArmy: 'regular',
        redPack: 0,
        bluePack: 0,
        doctrine: 'fortify',
      })
    if (act === 'id' && editing[side + 'Army'] !== v) {
      editing[side + 'Army'] = v
      editing[side + 'Pack'] = 0
      if (side === 'red') editing.doctrine = armies[v].doctrine
    }
    if (act === 'tie') editing.missionTie = v === '1'
    if (act === 'pack') editing[side + 'Pack'] = +v
    if (act === 'doc') editing.doctrine = v
    const top = panel.querySelector('.ar-body').scrollTop
    draw()
    if (['pack', 'doc', 'tie'].includes(act)) panel.querySelector('.ar-body').scrollTop = top
  }
  draw()
}
const how = (a, field) =>
  a.id === 'regular'
    ? '工兵到指挥所施工 ' +
      workshop.build +
      ' 秒，消耗 2 备件和 2 燃料。整备满 ' +
      a.dispatch +
      ' 投入山岳，扣 3 燃料。满 ' +
      workshop.uplink +
      ' 再用 1 备件启用火控所。指挥所与车辆需在线。' +
      (field ? '野战每秒整备 1。' : '有 B 每秒整备 1.3，无 B 每秒 0.7，断路暂停。')
    : a.id === 'barrage'
      ? '按规程时开局 95 秒优先齐射，抢攻可延长。炮弹不足 6 发，' +
        (field ? '车队交接后' : 'B 在线且车队交接后') +
        '用 22 弹药转运 2 发，间隔 42 秒，最多 2 次。'
      : '工兵自建地道和简易陷阱。缴获改装额外占 1 车组、1 备件和 4 弹药。联络员一次一条口信，直达 4 秒，借道 6 秒。待后送达到 3 人且无接应站时，士气下降，命令再延迟 1 秒。'
export function armyStrip(s) {
  const a = s.armies?.[0]
  if (!a) return ''
  return (
    '<button class="ar-strip" data-sf="army"><b>' +
    profile(a.id).name +
    '　' +
    (a.cycle?.title || '集结') +
    '</b><span>' +
    a.status +
    '　›</span></button>'
  )
}
export function armyStaff(s) {
  const a = s.armies[0],
    f = profile(a.id),
    b = limitsFor(s, 0),
    field = s.mode === 'field',
    m = a.cycle
  const next = s.queue.find((q) => !q.side && q.patch.armyPolicy)
  return (
    '<div class="sf-col ar-staff"><h3>' +
    f.name +
    '　·　' +
    f.packs[a.pack].name +
    '</h3>' +
    line('当前打法', (m?.title || f.tag) + '　' + (m?.why || f.loop)) +
    line('保障状态', a.status) +
    line('运作条件', how(a, field)) +
    line('针对蓝方', m?.response || profile(s.armies[1].id).counter) +
    line('资源余量', stockLine(s.resources[0])) +
    '<h3>调整资源调度</h3><p>消耗 9 注意力和 1 格带宽。每 ' +
    b.period / 10 +
    ' 秒恢复 1 格。' +
    (next ? '在途 · ' + policies[next.patch.armyPolicy][0] : '已确认 · ' + policies[a.policy][0]) +
    '</p>' +
    '<div class="ar-options">' +
    Object.entries(policies)
      .map(
        ([k, p]) =>
          '<button data-sf="economy/' +
          k +
          '" ' +
          (next || a.policy === k ? 'disabled' : '') +
          ' aria-pressed="' +
          (k === a.policy) +
          '"><b>' +
          p[0] +
          '</b><small>' +
          p[1] +
          '</small></button>',
      )
      .join('') +
    '</div></div><div class="sf-col ar-staff"><h3>本方执行记录</h3>' +
    a.events
      .slice(-10)
      .reverse()
      .map((e) => line(clock(e.t), e.text))
      .join('') +
    '<h3>对方公开编制　·　' +
    profile(s.armies[1].id).name +
    '</h3>' +
    identity(s.armies[1].id, field) +
    '</div>'
  )
}
export function armyNotes(s) {
  return (s.armies || []).map((a, i) => {
    const n = a.counts,
      fired = ['longGun', 'rotor', 'barrage', 'scrap', 'rover']
        .map((k) => (n[k] ? fireCards[k].name + ' ' + n[k] + ' 次' : ''))
        .filter(Boolean)
    const record = a.events.find((e) =>
      ['break', 'triage', 'fireLoss', 'transfer', 'intercept', 'fireAbort'].includes(e.key),
    )
    return (
      (i ? '蓝方' : '红方') +
      ' · ' +
      profile(a.id).name +
      ' / ' +
      profile(a.id).packs[a.pack].name +
      '　' +
      (a.sent ? '已投入坦克。' : '') +
      (fired.length ? fired.join('，') + '。' : '') +
      (record ? clock(record.t) + ' ' + record.text : '终局 · ' + a.status) +
      (useAssignments(s) ? '　保障任务 · ' + measure(s, i).text : '')
    )
  })
}
export function armyHistory(s) {
  if (!s.armies) return ''
  const events = s.armies.flatMap((a, i) => a.events.map((e) => ({ ...e, i }))).sort((a, b) => a.t - b.t)
  return (
    '<section class="ar-timeline"><p>点选一条记录，战场轨迹会跳到当时。库存为事件发生时的快照。</p>' +
    events
      .map((e) =>
        btn(
          'armyJump/' + e.t,
          '<b class="' +
            (e.i ? 'other-force' : 'own-force') +
            '">' +
            clock(e.t) +
            '　' +
            (e.i ? '蓝' : '红') +
            '</b><span>' +
            e.text +
            '<small>' +
            policies[e.policy][0] +
            ' · 带宽 ' +
            e.band +
            ' · ' +
            stockLine(e.stock) +
            '</small></span>',
          'ar-event',
        ),
      )
      .join('') +
    '</section>'
  )
}
