import { useAssignments, measure } from './assignments.js'
import { armyStrip, armyStaff } from './armyUI.js'
import { limitsFor, policies } from './armies.js'
import { sectors, taskProgress } from './operation.js'
import { kits } from './kit.js'
import { faction, corps, trades } from './formations.js'
import { width as mapWidth, depth as mapDepth, halfX as edgeX, halfZ as edgeZ } from './frontier.js'
import { crossing } from './nodes.js'
import { explanation } from './initiative.js'
import { infiltration } from './approach.js'
import { friendly, hostile } from './factions.js'
import {
  actions,
  allowed,
  subjects,
  commandCost,
  directKinds,
  levels,
  budgets,
  missions,
  living,
  lag,
  distance,
  percent,
  point,
  rules,
} from './command.js'
import { advise } from './services.js'
import { chart } from './chart.js'
import { clock, btn, icon, names, $ } from './ui.js'
import { corners } from './planner.js'
import {
  fieldMode,
  staffAvailable,
  staffRole,
  staffEquipment,
  staffReadiness,
  staffRosterGroups,
  staffRosterUnits,
} from './staffSummary.js'
const asRole = (u) => (u ? (u.tradeName || staffRole(u)) + ' · ' + u.name : '分队')
const plain = {
  rifle: '清场、夺取与近距救护',
  reserve: '保留兵力，支援节点或接替警戒',
  mg: '压制与掩护，注意弹药消耗',
  at: '对付装甲车辆，射前检查安全距离',
  medic: '止血、分类、搬运与交接',
  sniper: '复核本地射界，优先处理指定目标',
  scout: '搜索、复核目标与引导火力',
  engineer: '排险、修复、架中继与施工',
  apc: '装甲车辆，具有独立的耐久度和弹药状态',
  tank: '重型装甲车辆，具有独立的耐久度和弹药状态',
  mortar: '按报告申请间接火力，需审批',
  fpv: '无人机侦察与打击，受电子干扰',
  supply: '有限装载，按需求前送弹药燃油',
  tow: '拖回已排险车辆，陷车需工兵处理',
  hq: '转发命令和情报，转移后重新架设',
}
const p = (x, c = '') => '<p class="' + c + '">' + x + '</p>'
const pick = (k, t, entries, val) =>
  '<label>' +
  t +
  '<select id="sf-' +
  k +
  '" data-sfkey="' +
  k +
  '">' +
  entries
    .map(
      ([v, n]) =>
        '<option value="' + v + '" ' + (String(v) === String(val) ? 'selected' : '') + '>' + n + '</option>',
    )
    .join('') +
  '</select></label>'
const button = (k, t, c = '', disabled = false) =>
  '<button type="button" data-sf="' +
  k +
  '" class="' +
  c +
  '" ' +
  (disabled ? 'disabled' : '') +
  '>' +
  t +
  '</button>'
const heading = (x, y = '') => '<div class="sf-line"><strong>' + x + '</strong><small>' + y + '</small></div>'
const heading2 = (x, y = '') => '<div class="sf-line"><b>' + x + '</b><span>' + y + '</span></div>'
const meter = (x, c = '') => '<div class="sf-track ' + c + '"><i style="width:' + percent(x) + '"></i></div>'
const list = (xs) => Object.entries(xs).map(([k, v]) => [k, v.name || v[0]])
export function scenarioName(c) {
  return (
    levels[c.difficulty || 'training'].name +
    ' · ' +
    (fieldMode(c) ? '野战遭遇' : (missions[c.mission] || missions.normal)[0]) +
    (c.assist ? ' · 辅助' : '')
  )
}
export function scenarioMenu(app) {
  const c = app.draft
  const cfg = {
    redKit: c.redKit || 'standard',
    blueKit: c.blueKit || 'standard',
    redForce: c.redForce || 'field',
    blueForce: c.blueForce || 'ridge',
    difficulty: c.difficulty || 'training',
    budget: c.budget || 'normal',
    mission: c.mission || 'normal',
    assist: c.assist ? 'yes' : 'no',
  }
  app.dialog('对局设置', '<div id="sf-settings"></div>', 'scenario')
  const el = $('#sf-settings')
  const draw = () => {
    if (cfg.difficulty === 'hard') cfg.assist = 'no'
    const b = budgets[cfg.budget]
    el.innerHTML =
      heading('作战编制', '红方由你指挥') +
      ['redForce', 'blueForce']
        .map((key, i) => {
          const f = faction(cfg[key]),
            pack = i ? 'blueKit' : 'redKit'
          return (
            '<section class="corps-panel ' +
            (i ? 'enemy' : '') +
            '">' +
            pick(key, i ? '蓝方装备体系' : '红方装备体系', list(corps), cfg[key]) +
            '<div class="kit-line">' +
            [f.gun, f.belt, f.optic].join('　/　') +
            '</div>' +
            p(f.detail) +
            pick(pack, i ? '蓝方携行' : '红方携行', list(kits), cfg[pack]) +
            p(kits[cfg[pack]].hint) +
            '</section>'
          )
        })
        .join('') +
      pick('difficulty', '敌方难度', list(levels), cfg.difficulty) +
      p(
        {
          training: '敌军兵力较少。以两路行动为主，受到损失时会收缩。',
          standard: '敌军更齐整，会根据侦察报告换线、牵制并寻找保障缺口。',
          hard: '对方满编，更快响应战况。发现无线电活动集中时可能干扰通信。禁用接管。',
        }[cfg.difficulty],
      ) +
      (fieldMode(c)
        ? p('野战遭遇　地图地标仅用于辨认位置，不要求夺取或接通节点。')
        : c.operation
          ? p('本场任务　' + sectors[c.theater].objective + ' 也可按自由夺控条件取胜。')
          : pick('mission', '附加胜利目标', list(missions), cfg.mission) +
            p(missions[cfg.mission][1] + (cfg.mission === 'normal' ? '' : ' 仍可按自由夺控条件取胜。'))) +
      pick('budget', '双方指挥预算', list(budgets), cfg.budget) +
      p(
        '注意力 ' +
          b.max +
          ' · 带宽 ' +
          b.band +
          ' · 每 ' +
          b.period / 10 +
          ' 秒恢复 1 格 · 同时干预 ' +
          b.count +
          ' 队。',
      ) +
      pick(
        'assist',
        '短时接管',
        cfg.difficulty === 'hard'
          ? [['no', '强敌模式禁用']]
          : [
              ['no', '关闭 · 对等规则'],
              ['yes', '开启 · 单机体验'],
            ],
        cfg.assist,
      ) +
      p(
        '仅单机辅助。一次限一队，最长 12 秒，冷却 48 秒。占用 42 注意力及 2 格带宽，同步减弱，干扰可能中断。',
      ) +
      '<div class="actions">' +
      btn('close', '取消', 'ghost') +
      button('save', '确定', 'primary') +
      '</div>'
  }
  draw()
  el.onchange = (e) => {
    cfg[e.target.dataset.sfkey] = e.target.value
    draw()
  }
  el.onclick = (e) => {
    if (e.target.closest('[data-sf="save"]')) {
      Object.assign(c, cfg, { assist: cfg.assist === 'yes' })
      app.close()
      app.brief()
    }
  }
}
export function introduction(app) {
  app.dialog(
    '初次指挥',
    '<div id="sf-guide">' +
      heading('九分钟内，完成本场目标', '单人 · 即时 · 可暂停') +
      p(
        '你指挥一支混合部队。每张地图是一关，守军全部在场。可以直接开始并观察，也可以按空格暂停，改完计划再继续。',
      ) +
      heading('阵营与编制') +
      p(
        '简报里可为红蓝双方选择阵营和编制包。正规军需要工兵建设车间，炮兵群靠早期齐射，非正规队善于隐蔽机动与缴获。战中打开参谋的「阵营」页了解短板、改变调度，战后点阵营记录回看转折。装备体系与携行可在对局设置中独立调整。',
      ) +
      heading('归途行动 · 四场战役') +
      p(
        '先打通灰岭，再选择先去河湾还是采石场。前者可带来弹药和燃料，后者能补充药品和整备点。最后前往松岬编组站。每场胜利 2 分，部分成功 1 分，末战获胜且总分达到 5 分就能通关。自由作战可任选地图，也可选择不要求夺取节点的野战遭遇；战役与自由作战独立保存。',
      ) +
      '<ol><li><b>确认玩法</b>　野战遭遇不要求节点攻防，胜负进度见参谋首页。节点战则在战前打开「节点指挥」。缺通信先争 A，补给线太长先争 B，伤员多就保 C。点位需清剿、排爆、恢复、警戒和接网。三处联网，或两处联网并有效封锁另一处，或一处联网并瓦解敌军即可获胜。</li>' +
      '<li><b>分配兵力</b>　「推演」可以框选编组、画路线、设置出发时间或修工事。红色为我方，蓝色为已发现的敌军，橙色为目标。敌军位置会随视野和报告过期而丢失。</li>' +
      '<li><b>判断是否介入</b>　按 T 或点「参谋」。优先看风险和代价。普通任务交给分队自主执行。需要纠偏时，选「小队指令」和兵种，在图上点选或画线，检查代价再发送。时钟恢复后才会传令。</li>' +
      '<li><b>复核</b>　每隔约 40 秒查看保障条。态势板能追查指令为何延迟。战报点「指挥复盘」比较改令前后的记录。按 I 或打开通信中的动作诊断可查看单兵。</li></ol>' +
      '<details open><summary>现场指挥 · 不必离开战场</summary>' +
      p(
        '点红方标记或按 V 选队。点「机动」直接在地面画路线，「压制」从阵位拖向射向。「掩护跃进」再点另一队担任掩护，画出机动路线。两令独立传递。视界图的青色代表观察，金色代表直射，橙色表示遮挡。点「构筑」能就地画工事。点「跟拍」或按 Z 看单兵近景，拖动旋转镜头，切换队员即可看到各人的理由。按 Z 或 Esc 返回。',
      ) +
      '</details>' +
      '<details open><summary>阵营、兵种与强攻风险</summary>' +
      p(
        '对局设置可分别选择红蓝双方的装备与人员特性。高速冲过开阔地，连续受火或遭遇交叉射击时更容易伤亡。用烟幕挡住视线，轮流掩护，留一组控制撤离路线。',
      ) +
      Object.values(trades)
        .map(([job, text]) => p('<b>' + job + '</b>　' + text))
        .join('') +
      '</details>' +
      '<details><summary>对手如何判断你的部署</summary>' +
      p(
        '打开参谋 → 博弈。左侧检查自己是否反复经过同一路段、长时间没有轮换，右侧只列本方侦察员能复核的机会。换防、后送、护卫和改线会改变下次观察。报告会过期，推断可能错误。',
      ) +
      p(
        '机动可等候火力准备。火力侦察选隐蔽接近后点一个终点，可优先借道己方地道。在推演的工事页先选入口再选出口，工兵现场开挖，限 8–36 米。地道单线通行，进洞失联，出洞有声响。封烟会占用带宽和库存，也会遮住我方视野。',
      ) +
      '</details>' +
      '<details><summary>常用词</summary>' +
      p(
        'L1　任务式指挥，指定目标和规程。<br>L2　短时改变一个小队的任务。<br>L3　仅体验模式，短时手动接管。<br>交战规则（ROE）　何时允许开火。<br>常设规程（SOP）　无人干预时如何处理。<br>带宽　能同时传多少命令与协同请求。<br>注意力　干预越密集，其他方向越容易延误。<br>穿越机（FPV）　可侦察和打击的无人机。<br>战后复盘（AAR）　回看行动、原因与结果。',
      ) +
      '</details>' +
      '<details><summary>编制与职责</summary>' +
      Object.entries(plain)
        .map(([k, v]) => p('<b>' + staffRole({ role: k }) + '</b>　' + v))
        .join('') +
      '</details>' +
      btn('close', '了解，返回', 'primary') +
      '</div>',
    'intro',
  )
}
export const tier = (u) => (u.tier === '正常' ? '执行' : u.tier || '执行')
function fieldRatings(s) {
  const f = s.fieldStatus?.()
  if (!f)
    return (
      '<article>' +
      heading2('野战遭遇', clock(Math.max(0, (s.limit || 540) - s.t))) +
      p('不以占领节点取胜。') +
      '</article>'
    )
  const box = (title, value, ratio, caption, cls = '') =>
    '<article>' + heading2(title, value) + meter(ratio, cls) + '<small>' + caption + '</small></article>'
  return (
    box('我方有效分队', f.own + ' / ' + f.ownInitial, f.ownRatio, '按游戏胜负规则统计') +
    box(
      '敌方有效分队',
      f.opponent + ' / ' + f.opponentInitial,
      f.opponentRatio,
      '仅显示比赛进度，不显示位置',
      'violet',
    ) +
    box(
      '本场剩余',
      clock(f.remaining),
      f.remaining / Math.max(1, s.limit || 540),
      f.phase === 'winning'
        ? '优势维持 ' + Math.floor(f.hold) + ' / ' + f.required + ' 秒'
        : f.phase === 'losing'
          ? '劣势维持 ' + Math.floor(f.hold) + ' / ' + f.required + ' 秒'
          : f.phase === 'draw'
            ? '平局判定 ' + Math.floor(f.hold) + ' / ' + f.required + ' 秒'
            : '继续进行比赛',
    )
  )
}
function overview(s) {
  const b = s.staff[0],
    n = s.network[0],
    r = s.resources[0]
  return (
    '<section class="sf-ratings">' +
    (fieldMode(s)
      ? fieldRatings(s)
      : s.objectives
          .map((o, i) => {
            const k = o.code,
              seal = n.policy.modes[k] === 'block' ? b[k] : null
            const v = seal?.value ?? [b.cover, b.flow, b.capacity][i]
            const why = seal
              ? seal.status + ' · ' + seal.reason
              : o.online
                ? [
                    b.coverWhy + ' · 电量 ' + percent(b.batteries),
                    b.flowWhy + ' · 装载 ' + b.loads,
                    b.medWhy + ' · 移交 ' + b.patients,
                  ][i]
                : o.reason
            return (
              '<article>' +
              heading2(k + ' ' + (seal ? '封锁强度' : ['通信覆盖', '补给吞吐', '后送容量'][i]), percent(v)) +
              meter(v, seal ? 'violet' : '') +
              '<small>' +
              o.name +
              ' · ' +
              why +
              '</small></article>'
            )
          })
          .join('')) +
    '</section><div class="sf-res">' +
    [
      ['弹药', r.ammo],
      ['燃油', r.fuel],
      ['备件', r.parts],
      ['医疗', r.med],
      ['烟幕', r.smoke],
      ['炮弹', r.shells],
      ['无人机', r.drones],
    ]
      .map(([k, v]) => '<span>' + k + ' <b>' + v + '</b></span>')
      .join('') +
    '</div>'
  )
}
function contest(s) {
  const k = s.staff[0].knowledge
  const mapName = (w) => s.objectives.reduce((a, v) => (!a || distance(v, w) < distance(a, w) ? v : a), null)
  const show = (w, own) => {
    const t = mapName(w)
    const u = own && w.kind !== 'patient' ? s.units.find((v) => v.side === 0 && v.id === w.id) : null
    const label = (u ? u.name + ' · ' : '') + explanation[w.kind][0]
    return (
      '<article class="sf-read">' +
      heading2(label, own ? Math.floor(w.age) + ' 秒' : '置信 ' + percent(w.confidence)) +
      p(
        (t ? t.code + ' ' + t.name + ' 附近　' : '') +
          (own ? '本方自查' : (w.source || '观察报告') + ' · ' + Math.ceil(s.t - w.time) + ' 秒前'),
      ) +
      p(own ? explanation[w.kind][1] : explanation[w.kind][2] + '。仍须现场确认。', 'sf-choice') +
      (own && living(u) ? button('edit/' + u.id, '编辑 ' + u.name + ' 的意图') : '') +
      '</article>'
    )
  }
  const audit = k.audit.windows.slice(0, 6),
    intel = k.readings.windows.slice(0, 6)
  return (
    '<div class="sf-col sf-audit">' +
    heading('我方暴露风险', '自查 · 未必已被发现') +
    (audit.map((w) => show(w, true)).join('') ||
      p('还没有持续暴露的迹象。孤立、固定警戒和反复运输需要一段时间才能判断。')) +
    (fieldMode(s)
      ? ''
      : heading('联络路', '菱形中点 · 持续控制 4 秒') +
        ['AB', 'AC', 'BC']
          .map((key) =>
            p(
              key +
                '　' +
                (s.network[0].cuts[key]?.cut
                  ? '中断，需现场复核'
                  : s.network[0].routes.includes(key)
                    ? '畅通'
                    : '两端尚未同时接网'),
            ),
          )
          .join('') +
        p(
          '将伏击阵位、警戒中心或侦察与机动终点设在联络路中段。分队到场、通联有效且未被压制时，可阻断无人保护的通路。抵达警戒或压退对手可恢复。',
        )) +
    heading('反制手段') +
    p('换防需要新队到位。派护卫会从别处抽走兵力。改线延长补给往返，静默也会削弱己方通信。') +
    '</div><div class="sf-col sf-scout">' +
    heading('可利用的机会', '仅据我方观察') +
    (intel.map((w) => show(w, false)).join('') || p('暂无足够的重复观察。可在小队指令中安排侦察。')) +
    heading('协同与机动') +
    p('机动 → 火力准备。先等火力复核，失败则改为自主前进。') +
    p('火力侦察 → 接近方式。点一个终点自动比较隐蔽路线，多点时按手绘路线执行。') +
    (s.map.tunnels.some((t) => !t.side && !t.closed)
      ? p('地图青色同号洞口相连。步兵进洞会失联，守住出口可反制。', 'sf-choice')
      : p('尚无己方地道。推演 → 构筑工事 → 地道，先标入口再选出口，交给工兵开挖。')) +
    '</div>'
  )
}
// Equipment shortcuts expose the actual first available unit of each type.
// The full ledger below still allows choosing every individual squad.
export function staffEquipmentShortcuts(s) {
  const options = [
    ['主战坦克', (u) => staffRole(u) === '主战坦克'],
    ['步兵战车', (u) => staffRole(u) === '步兵战车'],
    ['反装甲火箭筒', (u) => u.role === 'at'],
    ['无人机', (u) => u.role === 'fpv'],
    ['迫击炮', (u) => u.role === 'mortar'],
    ['补给车', (u) => u.role === 'supply'],
  ]
  const own = staffRosterUnits(s)
  return (
    '<section class="sf-equipment-quick">' +
    heading('装备速选', '打开对应分队指令') +
    '<div class="sf-shortcuts">' +
    options
      .map(([label, matches]) => {
        const entries = own.filter(matches),
          ready = entries.filter(staffAvailable)
        if (!entries.length) return ''
        return ready.length
          ? button(
              'edit/' + ready[0].id,
              '<b>' +
                label +
                '</b><small>' +
                ready[0].name +
                ' · 可用 ' +
                ready.length +
                ' / ' +
                entries.length +
                '</small>',
              'sf-equipment-button',
            )
          : button('none', '<b>' + label + '</b><small>暂无可用</small>', 'sf-equipment-button', true)
      })
      .join('') +
    '</div></section>'
  )
}
function risk(s) {
  const b = s.staff[0],
    q = s.queue.filter((e) => !e.side)
  return (
    '<div class="sf-col">' +
    staffEquipmentShortcuts(s) +
    heading('参谋研判', '已知情报 · 按紧迫度排序') +
    (b.alerts.length ? b.alerts : advise(s, 0))
      .map(
        (a, i) =>
          '<article class="sf-risk ' +
          (a.weight >= rules.urgent ? 'hot' : '') +
          '">' +
          heading2('<em>0' + (i + 1) + '</em>' + a.title, a.uid ? asRole(s.units[a.uid - 1]) : '') +
          p(a.reason) +
          p(a.choice, 'sf-choice') +
          (staffAvailable(s.units[a.uid - 1]) ? button('edit/' + a.uid, '查看分队指令') : '') +
          (!a.uid && a.title.includes('待决') ? button('log', '查看待审批') : '') +
          '</article>',
      )
      .join('') +
    heading('指令在途', q.length + ' 道') +
    (q.length ? outbox(s) : p('无在途命令。调整小队任务会与自动协同共用带宽。')) +
    heading('敌情变化', '按最近两次报告估计') +
    ((b.trends || [])
      .filter((e) => s.t - e.time < rules.reportAge)
      .map((e) =>
        p(
          (names[e.role] || '目标') +
            ' · ' +
            e.site +
            ' 附近' +
            e.motion +
            '　置信 ' +
            percent(e.confidence) +
            ' · ' +
            Math.ceil(s.t - e.time) +
            ' 秒前',
        ),
      )
      .join('') || p('尚无可复核的目标报告。')) +
    '</div>'
  )
}
function outbox(s) {
  return s.queue
    .filter((e) => !e.side)
    .map(
      (q) =>
        '<article>' +
        heading2(q.text, '约 ' + Math.max(0, q.eta - s.t).toFixed(1) + ' 秒') +
        p((q.waiting || '等待确认') + ' · 带宽 ' + q.slots + ' · 注意力 ' + q.cost) +
        '</article>',
    )
    .join('')
}
const roster = (s) => s.units.filter((v) => !v.side && staffAvailable(v))
// Keep objective and roster on the first screen, not hidden behind role tabs.
function missionCard(s) {
  if (fieldMode(s)) {
    const f = s.fieldStatus?.()
    const margin = f ? ' · 剩余 ' + clock(f.remaining) : ''
    const threshold = f && Number.isFinite(f.threshold) ? percent(f.threshold) : ''
    return (
      '<section class="sf-mission">' +
      heading('本场目标 · 野战遭遇', margin.replace(/^ · /, '')) +
      p(
        threshold
          ? '一方有效分队降至已投入编制的 ' +
              threshold +
              ' 或更低，并持续 ' +
              f.required +
              ' 秒，即判定该方失利；双方同时满足则为平局。'
          : '以游戏的有效分队与胜负条件判定结果。',
      ) +
      p(
        '地标仅用于辨认位置，不要求占领。到时按双方剩余有效分队比例结算。' +
          (useAssignments(s)
            ? '差值不足 10 个百分点时，若仅一方完成保障任务则由该方获胜。我方进度　' + measure(s, 0).text
            : '差值不足 10 个百分点为平局。'),
        'sf-choice',
      ) +
      (f && ['winning', 'losing', 'draw'].includes(f.phase)
        ? p(
            { winning: '胜利', losing: '失利', draw: '平局' }[f.phase] +
              '判定进度 ' +
              Math.floor(f.hold) +
              ' / ' +
              f.required +
              ' 秒',
            'sf-warn',
          ) + meter(f.hold / Math.max(1, f.required))
        : '') +
      '</section>'
    )
  }
  const b = s.staff[0],
    target = s.scenario.mission || 'normal'
  const linked = s.network[0].online.length
  return (
    '<section class="sf-mission">' +
    heading('当前目标 · ' + scenarioName(s.scenario), '剩余 ' + clock(Math.max(0, (s.limit || 540) - s.t))) +
    (s.operation
      ? p(sectors[s.theater].objective + '　' + taskProgress(s))
      : p((missions[target] || missions.normal)[1])) +
    p('节点联网 ' + linked + ' / 3 · 仍可按自由夺控条件取胜。', 'sf-choice') +
    meter(linked / 3) +
    p(
      '计划顺序　' +
        [...s.network[0].policy.sequence]
          .map((k) => ({ take: '夺取', block: '封锁', drop: '放弃' })[s.network[0].policy.modes[k]] + k)
          .join(' → '),
    ) +
    (s.operation || target === 'normal'
      ? ''
      : p(
          {
            signal: '连续覆盖 ' + b.held + ' / 55 秒',
            convoy: '前送装载 ' + b.loads + ' 次 · 交接 ' + b.arrivals + ' / 2',
            aid: '本站后送 ' + b.patients + ' / 2 · 重整 ' + b.rested,
            isolate: '敌方失联断供 ' + b.isolation + ' / 35 秒',
          }[target] || '',
          'sf-choice',
        )) +
    '</section>'
  )
}

export function staffCards(s) {
  const available = roster(s)
  const all = staffRosterUnits(s)
  const unitRow = (u) => {
    const ok = staffAvailable(u)
    const action = u.directive ? actions[u.directive.kind]?.name || '已下达指令' : u.state
    const strength = ['apc', 'tank', 'tow', 'supply', 'hq', 'ifv', 'armor'].includes(u.role)
      ? '耐久 ' + Math.round(u.hp || 0) + '%'
      : '人员 ' + (u.n || 0) + ' / ' + (u.maxN || u.n || 0)
    const info = [strength, u.maxAmmo ? '弹药 ' + u.ammo + ' / ' + u.maxAmmo : '', action]
      .filter(Boolean)
      .join(' · ')
    return (
      '<div class="sf-roster-row' +
      (ok ? '' : ' unavailable') +
      '">' +
      '<div class="sf-equipment"><b>' +
      staffRole(u) +
      ' · ' +
      u.name +
      '</b>' +
      '<small>' +
      (u.tradeName ? u.tradeName + ' · ' : '') +
      staffEquipment(u) +
      '</small>' +
      '<small>' +
      info +
      '</small></div><div class="sf-roster-ctl">' +
      '<span>' +
      staffReadiness(u) +
      '</span>' +
      (ok ? button('edit/' + u.id, '指令') + button('focus/' + u.id, '定位') : '') +
      '</div></div>'
    )
  }
  return (
    '<div class="sf-col sf-home">' +
    armyStrip(s) +
    missionCard(s) +
    heading('快速操作', '点击后进入实际游戏功能') +
    '<div class="sf-shortcuts">' +
    button('edit', '小队指令', 'primary', !available.length) +
    button('log', '查看收发') +
    (fieldMode(s) ? '' : button('nodes', '节点指挥')) +
    '</div>' +
    heading('我方装备名册', '可指挥 ' + available.length + ' / ' + all.length + ' 队') +
    p('先按装备分类，再按分队选择。单击「定位」回战场查看，单击「指令」打开任务编辑器。') +
    staffRosterGroups(s)
      .map(
        (g) =>
          '<section class="sf-roster-group" data-role-group="' +
          g.key +
          '">' +
          heading2(g.name, '可用 ' + g.ready + ' / ' + g.units.length + ' 队') +
          g.units.map(unitRow).join('') +
          '</section>',
      )
      .join('') +
    '</div>'
  )
}
function logPage(s) {
  const b = s.staff[0],
    req = s.requests.filter((e) => !e.side && e.decision == null)
  return (
    '<div class="sf-col">' +
    heading('待审批与在途', '共享指挥带宽') +
    req
      .map(
        (q) =>
          '<article>' +
          heading2(q.text, '余 ' + Math.ceil(q.expires - s.t) + ' 秒') +
          '<div class="sf-row">' +
          button('approve/' + q.id, '批准') +
          button('deny/' + q.id, '否决') +
          (q.type === 'mortar' ? button('adjust/' + q.unitId, '编辑修正') : '') +
          '</div></article>',
      )
      .join('') +
    outbox(s) +
    heading('指挥日志', '最近记录在上') +
    (b.notices.length
      ? b.notices
          .map(
            (e) =>
              '<article>' +
              heading2(e.status + ' · ' + e.title, clock(e.t)) +
              p(e.reason + ' → ' + e.result) +
              '</article>',
          )
          .join('')
      : p('暂时没有指令或保障变化。')) +
    '</div>' +
    '<div class="sf-col">' +
    heading('协同断点', '我方记录') +
    s.events
      .filter((e) => e.side === 0 && ['reject', 'interrupt', 'degrade', 'fail'].includes(e.kind))
      .slice(-30)
      .reverse()
      .map(
        (e) =>
          '<article>' +
          heading2(e.name + ' · ' + e.title, clock(e.t)) +
          p(e.reason + ' → ' + e.result) +
          '</article>',
      )
      .join('') +
    '</div>'
  )
}
function renderMap(el, s, u, d) {
  el.style.cssText = 'height:340px;width:550px;max-height:none;max-width:none;flex:none'
  chart(el, 'plan', s)
  el.removeAttribute('style')
  const c = el.getContext('2d')
  c.save()
  c.scale(el.width / 550, el.height / 340)
  const X = (p) => (p.x / mapWidth + 0.5) * 550,
    Y = (p) => (p.z / mapDepth + 0.5) * 340
  const text = (x, y, t, color) => {
    c.font = 'bold 13px sans-serif'
    c.fillStyle = '#09161eef'
    c.fillRect(x - 3, y - 14, c.measureText(t).width + 6, 19)
    c.fillStyle = color
    c.fillText(t, x, y)
  }
  const spot = (p, r, color) => {
    c.beginPath()
    c.arc(X(p), Y(p), r, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
    c.lineWidth = 1.2
    c.strokeStyle = '#112126'
    c.stroke()
  }
  const line = (path, col) => {
    c.beginPath()
    path.forEach((v) => c.lineTo(X(v), Y(v)))
    c.strokeStyle = col
    c.lineWidth = 2.3
    c.stroke()
  }
  for (const key of fieldMode(s) ? [] : ['AB', 'AC', 'BC']) {
    const [a, b] = [...key].map((code) => s.objectives.find((o) => o.code === code))
    if (!a || !b) continue
    const mid = crossing(s, a, b),
      color = s.network[0].cuts[key]?.cut ? '#ff9864' : '#b1c0c9'
    c.setLineDash([2, 5])
    line([a, mid, b], color + '66')
    c.setLineDash([])
    c.save()
    c.translate(X(mid), Y(mid))
    c.rotate(Math.PI / 4)
    c.fillStyle = '#13242b'
    c.strokeStyle = color
    c.fillRect(-4, -4, 8, 8)
    c.strokeRect(-4, -4, 8, 8)
    c.restore()
    text(X(mid) + 6, Y(mid) + 6, key, color)
  }
  for (const { id, a, b } of s.map.tunnels.filter((v) => !v.side && !v.closed)) {
    c.setLineDash([3, 5])
    line([a, b], '#93e9ce88')
    c.setLineDash([])
    for (const v of [a, b]) {
      spot(v, 4, '#89e7c5')
      text(X(v) - 5, Y(v) - 6, '洞' + id, '#89e7c5')
    }
  }
  for (const o of s.objectives) {
    spot(o, 14, '#f39b3533')
    text(
      X(o) - 20,
      Y(o) - 12,
      o.code + ' ' + (fieldMode(s) ? o.name : o.label),
      fieldMode(s) ? '#9cb6ba' : o.online ? '#96efbe' : '#ffb973',
    )
  }
  for (const h of s.hazards) if (!h.clear && h.known.includes(0)) text(X(h), Y(h), '!', '#f7aa54')
  for (const w of s.works)
    if (!w.side && ['done', 'building'].includes(w.status)) line([w, { x: w.tx, z: w.tz }], '#aae9c0')
  for (const p of s.staff[0].posts) text(X(p), Y(p), '中继', '#8de5de')
  for (const v of roster(s)) spot(v, 4.1, friendly)
  for (const e of s.intel[0]) if (s.t - e.time <= 8 && e.confidence >= 0.5) spot(e, 4.8, hostile)
  if (u.directive?.route.length) {
    c.setLineDash([4, 3])
    line([u, ...u.directive.route], friendly)
    c.setLineDash([])
  }
  spot(u, 7.2, '#fff1ce')
  spot(u, 5.7, friendly)
  text(Math.min(459, X(u) + 9), Y(u) + 3, asRole(u), '#a5ffda')
  const target = subjects(s, u, d.kind).find((a) => a.id === d.subject)
  if (target) text(X(target) - 12, Y(target) + 20, '目标', '#ffb563')
  if (d.route.length) {
    const [a, b] = d.route
    if (b && actions[d.kind].aim === 'arc') {
      const mid = Math.atan2(Y(b) - Y(a), X(b) - X(a)),
        ang = ((d.angle || 90) * Math.PI) / 360
      c.beginPath()
      c.moveTo(X(a), Y(a))
      c.arc(X(a), Y(a), (550 * 24) / mapWidth, mid - ang, mid + ang)
      c.closePath()
      c.fillStyle = '#ffce5744'
      c.fill()
    }
    const preview =
      d.kind === 'probe' && d.approach && d.route.length === 1
        ? infiltration(s, u, d.route[0], d.approach)
        : null
    line([u, ...(preview?.route || d.route)], '#f8c46d')
    if (preview) for (const v of preview.route.slice(0, -1)) spot(v, 4, '#96ead3')
    d.route.forEach((v, i) => {
      spot(v, 6, '#ffbd64')
      text(X(v) - 3, Y(v) - 8, '' + (i + 1), '#ffbf71')
    })
  }
  c.restore()
}

export function openStaff(app, uid) {
  const battle = app.b,
    s = battle.s,
    units = roster(s),
    b = s.staff[0]
  let tab = uid ? 'edit' : 'risk',
    u = units.find((v) => v.id === +uid) || units[0],
    d
  if (!u) return
  const fresh = (kind = 'move') => {
    if (!actions[kind]?.roles.includes(u.role) || (fieldMode(s) && kind === 'seal'))
      kind = Object.keys(actions).find(
        (k) => actions[k].roles.includes(u.role) && (!fieldMode(s) || k !== 'seal'),
      )
    const first = subjects(s, u, kind)[0]
    d = {
      kind,
      uid: u.id,
      route: [],
      wait: 0,
      seconds: 45,
      assist: false,
      angle: 90,
      disposal: 'inspect',
      station: 'auto',
      urgent: false,
      prepare: false,
      approach: kind === 'probe' ? 'cover' : '',
      screen: false,
      subject: first?.id,
      item: first && !first.role ? 'body' : 'vehicle',
      code: Object.keys(s.network[0].policy.modes).find((k) => s.network[0].policy.modes[k] === 'block'),
    }
  }
  fresh()
  app.dialog('参谋态势板', '<div id="sf"></div>', 'staff')
  const el = $('#sf')
  const sheet = el.closest('.sheet')
  sheet.classList.add('sf-sheet')
  sheet.querySelector('h2').insertAdjacentHTML('afterend', '<small>战术暂停　' + clock(s.t) + '</small>')
  function editor() {
    const a = actions[d.kind],
      aim = a.aim,
      opts = subjects(s, u, d.kind)
    const subj = ['ally', 'delivery', 'patient', 'loot', 'tow', 'repair', 'fire', 'contact'].includes(aim)
    const subject = (v) =>
      aim === 'fire'
        ? '申请 ' + v.id + ' · ' + v.text
        : aim === 'contact'
          ? names[v.role] + ' · 置信 ' + percent(v.confidence) + ' · ' + clock(v.time)
          : v.role
            ? asRole(v) + (v.maxAmmo ? ' · 余弹 ' + v.ammo : '')
            : (v.dead ? '遗留物' : '待后送') +
              ' #' +
              v.id +
              ' · ' +
              (s.units[v.source - 1]?.side === 0 ? s.units[v.source - 1].name : '现场')
    const assisted = s.scenario.assist && directKinds(u).includes(d.kind)
    return (
      '<div class="sf-editor"><div class="sf-form">' +
      pick(
        'uid',
        '分队',
        units.map((v) => [v.id, asRole(v) + ' · ' + staffEquipment(v) + (v.directive ? ' · 干预中' : '')]),
        u.id,
      ) +
      p(staffEquipment(u) + (u.trade && trades[u.trade] ? '　' + trades[u.trade][1] : ''), 'sf-choice') +
      heading2(tier(u) + ' · ' + u.state, '通信 ' + percent(u.link)) +
      p(
        '余弹 ' +
          u.ammo +
          '　疲劳 ' +
          percent(u.fatigue) +
          '　负重 ' +
          percent(u.load) +
          '　压制 ' +
          percent(u.suppression),
      ) +
      (u.role === 'supply'
        ? p(
            '车载弹药 ' +
              u.supplyAmmo +
              ' / 64　油料 ' +
              u.supplyFuel +
              ' / 4　护卫 ' +
              (s.units[b.escort - 1]?.name || '无'),
          )
        : '') +
      (u.directive
        ? p(
            '当前 ' + actions[u.directive.kind].name + ' · 余 ' + Math.ceil(u.directive.until - s.t) + ' 秒',
            'sf-choice',
          )
        : '') +
      pick(
        'kind',
        '意图',
        Object.entries(actions)
          .filter(([k, a]) => a.roles.includes(u.role) && (!fieldMode(s) || k !== 'seal'))
          .map(([k, a]) => [k, a.name]),
        d.kind,
      ) +
      p(a.hint, 'sf-choice') +
      (d.kind === 'move' && !d.assist
        ? pick(
            'prepare',
            '火力准备',
            [
              [0, '即刻前进'],
              [1, '先等支援 · 最多 6 秒'],
            ],
            +d.prepare,
          ) + (d.prepare ? p('授权、弹药与射界仍须复核。已有弹药在途时等到落点。') : '')
        : '') +
      (d.kind === 'probe'
        ? pick(
            'approach',
            '接近方式',
            [
              ['', '沿手绘路线'],
              ['cover', '隐蔽接近 · 自动比较'],
              ['surface', '仅地面掩护'],
              ...(s.map.tunnels.some((t) => !t.side && !t.closed) && u.role !== 'apc'
                ? [
                    ['tunnel', '优先穿地道'],
                    ...s.map.tunnels
                      .filter((t) => !t.side && !t.closed)
                      .map((t) => ['via-' + t.id, '指定 ' + t.id + ' 号地道']),
                  ]
                : []),
            ],
            d.approach,
          ) +
          pick(
            'screen',
            '遇敌封烟',
            [
              [0, '不额外投烟'],
              [1, '允许 · 1 烟幕和 1 带宽'],
            ],
            +d.screen,
          ) +
          p('单点选出口外的终点，可指定已挖通的地道。多点按手绘地面路线行进。洞内失联，若入口被占用则绕行。')
        : '') +
      (subj
        ? pick(
            'subject',
            aim === 'patient' ? '伤员' : '对象',
            opts.length ? opts.map((v) => [v.id, subject(v)]) : [['', '暂无符合条件的对象']],
            d.subject,
          )
        : '') +
      (aim === 'block'
        ? pick(
            'code',
            '封锁点',
            s.objectives
              .filter((o) => s.network[0].policy.modes[o.code] === 'block')
              .map((o) => [o.code, o.code + ' ' + o.name]),
            d.code,
          )
        : '') +
      (aim === 'loot'
        ? pick(
            'disposal',
            '处置',
            [
              ['inspect', '只检查'],
              ['clear', '排险后封存'],
              ['take', '携带兼容弹药'],
              ['leave', '放弃'],
              ['tow', '检查后交拖救车'],
            ],
            d.disposal,
          )
        : '') +
      (aim === 'block' && !d.code ? p('先打开节点指挥，设为封锁并等待命令确认。', 'sf-warn') : '') +
      (aim === 'arc'
        ? pick(
            'angle',
            '射界角度',
            [45, 90, 135, 180].map((v) => [v, v + '°']),
            d.angle,
          )
        : '') +
      (aim === 'patient'
        ? pick(
            'station',
            '移交站',
            [['auto', '就近'], ...(!fieldMode(s) ? [['C', '优先 C 接应站']] : []), ['home', '回基地']],
            d.station,
          )
        : '') +
      (aim === 'delivery'
        ? pick(
            'urgent',
            '通行策略',
            [
              ['0', '遇险停车查验'],
              ['1', '冒险抢运 · 暴露增加'],
            ],
            +d.urgent,
          )
        : '') +
      (assisted
        ? pick(
            'assist',
            '执行方式',
            [
              [0, 'L2 · 自主完成'],
              [1, 'L3 · 单机接管 12 秒'],
            ],
            +d.assist,
          )
        : '') +
      (d.assist
        ? p('点战场修正目标或路线，干扰时立即退出。期间退出自主协同，其他方向延迟增加。', 'sf-warn')
        : d.kind === 'release'
          ? ''
          : pick(
              'wait',
              '确认后',
              [
                [0, '立即执行'],
                [5, '5 秒后'],
                [15, '15 秒后'],
                [30, '30 秒后'],
              ],
              d.wait,
            ) +
            pick(
              'seconds',
              '有效时间',
              [15, 30, 45, 60, 90].map((v) => [v, v + ' 秒']),
              d.seconds,
            )) +
      '</div><div class="sf-mapwrap"><div class="sf-line"><strong>小队战术图</strong><small>红 我方　蓝 敌情报告　! 路障</small></div><canvas id="sf-map" aria-label="小队战术图，点选或画线"></canvas><div class="sf-line" id="sf-tools"><span id="sf-range"></span>' +
      button('undo', '撤一点') +
      button('clear', '重画') +
      '</div></div></div>'
    )
  }
  function update() {
    const map = $('#sf-map')
    renderMap(map, s, u, d)
    const a = actions[d.kind],
      route = d.route
    const len = route.reduce((n, v, i) => n + distance(v, route[i - 1] || u), 0)
    const price = commandCost(d),
      why = allowed(s, u, d),
      eta = s.estimate() - s.t
    if (a.aim === 'delivery' && d.subject) {
      const v = s.units[d.subject - 1]
      const meters = len + distance(route.at(-1) || u, v)
      $('#sf-range').textContent =
        '约 ' +
        Math.round(meters) +
        ' 米 · 绕行 +' +
        Math.max(0, Math.ceil((meters - distance(u, v)) / 4.6)) +
        ' 秒起'
    } else
      $('#sf-range').textContent =
        a.aim === 'arc'
          ? route.length === 0
            ? '先点阵位'
            : route.length === 1
              ? '再点射向'
              : '射界 ' + d.angle + '°'
          : ['contact', 'none', 'ally', 'repair', 'loot'].includes(a.aim)
            ? '以所选对象为准'
            : route.length + ' 点 · 折线 ' + Math.round(len) + ' 米'
    if (d.kind === 'probe' && d.approach && route.length === 1)
      $('#sf-range').textContent = '预估 · ' + infiltration(s, u, route[0], d.approach).label
    const delay = b.attention < price.cost || s.band[0] < price.slots ? ' · 需排队' : ''
    $('#sf-bottom').innerHTML =
      '<div><b>注意力 −' +
      price.cost +
      '　带宽 ' +
      price.slots +
      ' 格</b><small class="' +
      (why ? 'sf-warn' : '') +
      '">' +
      (why || '预计传递 ' + eta.toFixed(1) + ' 秒' + delay) +
      '</small></div>' +
      button('send', d.assist ? '确认接管' : '发送指令', 'primary', !!why)
  }
  function bindMap() {
    const el = $('#sf-map'),
      pos = (e) => {
        const r = el.getBoundingClientRect()
        return {
          x: Math.max(1 - edgeX, Math.min(edgeX - 1, ((e.clientX - r.x) / r.width - 0.5) * mapWidth)),
          z: Math.max(1 - edgeZ, Math.min(edgeZ - 1, ((e.clientY - r.y) / r.height - 0.5) * mapDepth)),
        }
      }
    let path = null
    el.onpointerdown = (e) => {
      path = [pos(e)]
      el.setPointerCapture(e.pointerId)
    }
    el.onpointercancel = () => {
      path = null
      update()
    }
    el.onpointermove = (e) => {
      if (!path) return
      const q = pos(e)
      if (distance(q, path.at(-1)) > 1.6) {
        path.push(q)
        renderMap(el, s, u, { ...d, route: actions[d.kind].aim === 'arc' ? [path[0], q] : path })
      }
    }
    el.onpointerup = (e) => {
      if (!path) return
      const mode = actions[d.kind].aim,
        q = pos(e)
      if (mode === 'point' || mode === 'fire') d.route = [q]
      else if (mode === 'arc')
        d.route = path.length > 1 ? [path[0], q] : d.route.length === 1 ? [d.route[0], q] : [q]
      else if (['path', 'delivery', 'tow', 'patient', 'block'].includes(mode)) {
        if (path.length > 1) d.route = corners([...path, q], 8)
        else if (d.route.length < 8) d.route.push(q)
      } else if (['contact', 'ally', 'loot', 'repair'].includes(mode)) {
        const target = subjects(s, u, d.kind).sort((a, b) => distance(q, a) - distance(q, b))[0]
        if (target && distance(q, target) < 7) {
          d.subject = target.id
          d.item = target.role ? 'vehicle' : 'body'
          $('#sf-subject').value = target.id
        }
      }
      path = null
      update()
    }
  }
  function draw() {
    const flags = b.direct ? '接管中' : b.cool > s.t ? '冷却 ' + Math.ceil(b.cool - s.t) + ' 秒' : ''
    el.innerHTML =
      '<div class="sf-head"><div class="sf-tabs">' +
      [
        ['risk', '态势'],
        ...(s.armies ? [['army', '阵营']] : []),
        ['contest', '博弈'],
        ['edit', '小队指令'],
        ['log', '收发记录'],
        ['roles', '职责'],
      ]
        .map(([k, n]) => button(k, n, k === tab ? 'on' : ''))
        .join('') +
      '</div><div class="sf-meter"><b>注意力 ' +
      Math.floor(b.attention) +
      ' / ' +
      s.limits.max +
      '</b>' +
      meter(b.attention / s.limits.max) +
      '<span>带宽 ' +
      s.band[0] +
      ' / ' +
      limitsFor(s, 0).band +
      '　' +
      flags +
      '</span></div></div>' +
      (tab === 'risk' ? overview(s) : '') +
      '<div class="sf-main ' +
      (tab === 'edit' ? 'edit' : '') +
      '">' +
      (tab === 'edit'
        ? editor()
        : tab === 'army'
          ? armyStaff(s)
          : tab === 'contest'
            ? contest(s)
            : tab === 'log'
              ? logPage(s)
              : tab === 'roles'
                ? '<div class="sf-col">' +
                  heading('职责速查', '点选后编辑小队意图') +
                  units
                    .map((v) =>
                      button(
                        'edit/' + v.id,
                        '<b>' +
                          asRole(v) +
                          '</b>　' +
                          staffEquipment(v) +
                          ' · ' +
                          (trades[v.trade]?.[1] || plain[v.role] || '选择后编辑可用指令'),
                        'sf-role',
                      ),
                    )
                    .join('') +
                  '</div><div class="sf-col">' +
                  heading('指挥分层') +
                  p('L1 · 任务式指挥。平时让部队按已有计划执行。') +
                  p(
                    'L2 · 需要调整时只改一个小队。命令在恢复时钟后传递。窗口结束回归自主，已挂接的拖车和搬运中的伤员继续交接。',
                  ) +
                  p(
                    'L3 · 仅战前开启的单机辅助局可用。选择支持的狙击、工程、车辆、无人机或搬运任务，再选接管。',
                  ) +
                  p(
                    '执行 → 犹豫 → 保守 → 自保。失联、受压和指挥负荷会导致降级。主动干预将延迟其他命令和火力复核。',
                  ) +
                  p('地图标注包含已知障碍和近期报告。情报过期不会揭示目标实时位置。') +
                  button('guide', '查看游戏介绍') +
                  '</div>'
                : staffCards(s) + risk(s)) +
      '</div><div id="sf-bottom"><div><b>额外延迟 +' +
      lag(s, 0).toFixed(1) +
      ' 秒</b><small>在途 ' +
      s.queue.filter((q) => !q.side).length +
      ' · 负荷 ' +
      percent(b.pressure) +
      '</small></div>' +
      (fieldMode(s) ? '' : button('nodes', '节点指挥')) +
      button('return', '返回战场', 'primary') +
      '</div>'
    if (tab === 'edit') {
      update()
      bindMap()
    }
  }
  el.onchange = (e) => {
    const k = e.target.dataset.sfkey,
      v = e.target.value,
      y = el.querySelector('.sf-form').scrollTop
    if (k === 'uid') {
      u = s.units[+v - 1]
      fresh()
    } else if (k === 'kind') fresh(v)
    else if (k === 'subject') {
      d.subject = +v
      d.item = subjects(s, u, d.kind).find((a) => a.id === +v)?.role ? 'vehicle' : 'body'
    } else if (['assist', 'urgent', 'screen', 'prepare'].includes(k)) {
      d[k] = !!+v
      if (d.assist) d.wait = 0
    } else d[k] = ['wait', 'seconds', 'angle'].includes(k) ? +v : v
    draw()
    el.querySelector('.sf-form').scrollTop = y
  }
  el.onclick = (e) => {
    const key = e.target.closest('[data-sf]')?.dataset.sf
    if (!key) return
    const [k, id] = key.split('/')
    if (k === 'economy' && s.armies && Object.hasOwn(policies, id)) {
      if (s.queue.some((q) => !q.side && q.patch.armyPolicy) || s.armies[0].policy === id) return
      battle.send({ armyPolicy: id })
      app.toast('调度在途 · ' + policies[id][0] + (battle.paused ? ' · 继续行动后传令' : ''))
      draw()
      return
    }
    if (k === 'undo' || k === 'clear') {
      if (k === 'undo') d.route.pop()
      else d.route = []
      update()
      return
    }
    if (k === 'send') {
      if (allowed(s, u, d)) return
      battle.send({ directive: structuredClone(d) })
      battle.selected = u.id
      app.close()
      app.toast(
        '已发出 · ' + asRole(u) + ' · ' + actions[d.kind].name + (battle.paused ? ' · 继续行动后传递' : ''),
      )
      return
    }
    if (k === 'focus') {
      if (!units.some((v) => v.id === +id)) return
      app.close()
      battle.act('follow', id)
      return
    }
    if (k === 'nodes' || k === 'guide' || k === 'return') {
      app.close()
      if (k !== 'return') app.action(k === 'nodes' ? 'nodes' : 'intro')
      return
    }
    if (k === 'approve' || k === 'deny') {
      battle.act(k === 'approve' ? 'accept' : 'deny', id)
      draw()
      return
    }
    if (k === 'adjust' || k === 'edit') {
      if (id) {
        u = s.units[+id - 1]
        fresh(k === 'adjust' ? 'adjust' : 'move')
      }
      tab = 'edit'
    } else tab = k
    draw()
  }
  draw()
}
export function staffReport(app) {
  const s = app.s,
    rows = s.staff.flatMap((b) => b.history.map((e) => ({ ...e, side: b.side }))).sort((a, b) => a.t - b.t)
  const delta = ({ before: a, after: b }) => {
    if (!a || !b) return ''
    const vals = ['A', 'B', 'C']
      .filter((k) => Math.abs(a[k] - b[k]) > 0.005)
      .map((k) => k + ' ' + percent(a[k]) + ' → ' + percent(b[k]))
    for (const [key, l] of [
      ['delivered', '前送'],
      ['patients', '后送'],
      ['shots', '射击'],
    ])
      if (b[key] !== a[key]) vals.push(l + ' +' + (b[key] - a[key]))
    const labels = ['弹药', '油料', '备件', '医疗', '烟幕']
    a.stock.forEach((x, i) => {
      const delta = b.stock[i] - x
      if (delta) vals.push(labels[i] + ' ' + (delta > 0 ? '+' : '') + delta)
    })
    return p(
      '随后至多 ' +
        rules.snapshot +
        ' 秒　' +
        (vals.join('　') || '功能与交接无变化') +
        '　注意力 ' +
        a.attention +
        ' → ' +
        b.attention,
      'sf-choice',
    )
  }
  app.dialog(
    '指挥复盘',
    '<div id="sf-review">' +
      p('点记录定位时间轴。下方对比同一时段的变化，多项行动可能同时发生。') +
      '<div class="sf-tabs">' +
      button('own', '我方指挥', 'on') +
      button('service', '保障变化') +
      button('enemy', '对手决策') +
      button('review', '博弈转折') +
      '</div><div id="sf-reviews"></div></div>',
    'staffReport',
  )
  const root = $('#sf-review')
  function show(k) {
    root.querySelectorAll('[data-sf]').forEach((v) => v.classList.toggle('on', v.dataset.sf === k))
    $('#sf-reviews').innerHTML =
      rows
        .map((e, i) => {
          if (k === 'review') {
            if (!['评估', '研判', '机动', '协同', '反击', '止损', '降级', '恢复'].includes(e.status))
              return ''
            return button(
              'jump/' + i,
              heading2(clock(e.t) + '　' + (e.side ? '蓝方' : '红方') + ' · ' + e.title, e.status) +
                p(e.reason + ' → ' + e.result) +
                delta(e),
              'sf-review-row',
            )
          }
          if (k === 'enemy' ? !e.side : e.side || ['保障', '封锁'].includes(e.status) !== (k === 'service'))
            return ''
          return button(
            'jump/' + i,
            heading2(clock(e.t) + '　' + e.title, e.status) +
              p(e.reason + ' → ' + e.result) +
              (e.load == null
                ? ''
                : p('余弹 ' + e.ammo + ' · 疲劳 ' + percent(e.fatigue) + ' · 负重 ' + percent(e.load))) +
              delta(e),
            'sf-review-row',
          )
        })
        .join('') || p('没有此类记录。')
    if (k === 'enemy') {
      const a = s.staff[1].pressureStats
      $('#sf-reviews').insertAdjacentHTML(
        'afterbegin',
        p(
          '蓝方 · 多线行动 ' +
            (a.ticks * 0.1).toFixed(1) +
            ' 秒　' +
            a.chains +
            ' 次佯攻开火 · 实耗 ' +
            a.rounds +
            ' 份弹药',
          'sf-choice',
        ) +
          p('多线按不同方向同时执行不同进攻任务的时长统计，不含回程。谋划需等命令送达，拒绝和中断另有记录。'),
      )
    }
  }
  root.onclick = (e) => {
    const k = e.target.closest('[data-sf]')?.dataset.sf
    if (!k) return
    if (!k.startsWith('jump/')) return show(k)
    const entry = rows[+k.split('/')[1]]
    app.close()
    app.replaying = false
    Object.assign(app.reportData, { until: entry.t, selected: entry.uid || null, focusEvent: entry })
    app.track()
    $('#routeChart').scrollIntoView({ block: 'center' })
  }
  show(rows.some((e) => !e.side && !['保障', '封锁'].includes(e.status)) ? 'own' : 'service')
}
