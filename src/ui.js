export const $ = (q) => document.querySelector(q),
  $$ = (q) => Array.from(document.querySelectorAll(q))
export const paths = {
  next: 'M4 12h16m-7-7 7 7-7 7',
  left: 'M20 12H4m7 7-7-7 7-7',
  chevron: 'm9 5 7 7-7 7',
  close: 'm5 5 14 14M19 5 5 19',
  check: 'm4 12 5 5L20 6',
  add: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  menu: 'M3 5h18M3 12h18M3 19h18',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4v16l14-8Z',
  speed: 'm4 6 6 6-6 6m9-12 6 6-6 6',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
  sound: 'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m2-11q7 7 0 14',
  mute: 'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m-6 0 6-6',
  settings: 'M3 6h5m4 0h9M3 12h12m4 0h2M3 18h3m4 0h11M8 4h4v4H8zM15 10h4v4h-4zM6 16h4v4H6z',
  book: 'M4 4h7l1 2 1-2h7v15h-7l-1 1-1-1H4zM12 6v14',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17m6-14v17',
  scope: 'M12 2v5m0 10v5M2 12h5m10 0h5M12 4a8 8 0 1 0 .1 0M12 11v2',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM12 9a3 3 0 1 0 .1 0',
  fog: 'M3 6h10q6 0 6 4H2M5 14h17M2 18h14',
  flag: 'M5 22V3q4-2 8 0t7 0v11q-4 2-7 0t-8 0',
  signal: 'M4 20v-4m5 4v-8m5 8V8m5 12V4',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  logs: 'M3 5h2m3 0h13M3 12h2m3 0h13M3 19h2m3 0h13',
  radio: 'm9 21 3-12 3 12m-6-5h6M8 5q-5 4 0 8M16 5q5 4 0 8M5 2q-8 7 0 14M19 2q8 7 0 14',
  fire: 'm4 18 9-13 2 3 6-5-5 10-2-1-7 9M3 21l8-1',
  preserve: 'M12 2 3 6v6q0 5 9 10 9-5 9-10V6zM8 12h8m-4-4v8',
  maneuver: 'M3 19h5l6-13h6m-4-4 4 4-4 4M3 6h5l2 4m3 5 2 4h5m-4-4 4 4-4 4',
  fortify: 'M3 20V5h4v4h3V5h4v4h3V5h4v15h-7v-5h-4v5z',
  supply: 'M3 7l9-5 9 5v11l-9 4-9-4zM3 7l9 5 9-5M12 12v10M7 5l9 5',
  clock: 'M12 3a9 9 0 1 0 .1 0M12 6v6l4 2',
  layers: 'M2 7 12 2l10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  army: 'M3 10h18v11H3zM3 10l18 11m0-11L3 21M8 4v2m4-2v2m4-2v2',
  download: 'M12 2v14m-6-6 6 6 6-6M3 16v5h18v-5',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  pin: 'M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13zM12 6a3 3 0 1 0 .1 0',
}
export const icon = (k, size = 18) =>
  '<svg aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
  (k === 'pause' ? 4 : 1.7) +
  '" stroke-linejoin="round" stroke-linecap="round"><path d="' +
  paths[k] +
  '"/></svg>'
export const mark =
  '<svg class="mark" viewBox="0 0 42 40" fill="currentColor"><path d="M1 5H41L36 12H6ZM7 16h28l-5 7H12zm7 11h14l-7 10Z"/></svg>'
export const btn = (key, content, cls = '', title = '', attr = '') =>
  '<button type="button" class="' +
  cls +
  '" data-act="' +
  key +
  '" ' +
  (title ? 'title="' + title + '" aria-label="' + title + '"' : '') +
  attr +
  '>' +
  content +
  '</button>'
export const ib = (key, i, title, cls = '') => btn(key, icon(i), 'ib ' + cls, title)
export const pad = (n) => String(Math.floor(n)).padStart(2, '0'),
  clock = (n) => pad(Math.max(0, n) / 60) + ':' + pad(Math.max(0, n) % 60),
  pct = (n) => Math.round((n || 0) * 100) + '%'
export const names = {
  rifle: '步兵',
  mg: '机枪',
  medic: '医疗',
  at: '反装甲',
  scout: '侦察',
  engineer: '工兵',
  hq: '指挥所',
  tow: '拖救车',
  supply: '补给车',
  apc: '步战车',
  mortar: '迫击炮',
  fpv: '无人机',
  sniper: '狙击',
  reserve: '预备队',
}
export const plan = {
  mission: [
    '任务',
    {
      take: '夺取',
      hold: '坚守',
      recon: '侦察',
      recover: '回收',
      repair: '维修',
      capture: '缴获',
      withdraw: '撤退',
    },
  ],
  group: ['编组', { all: '全部编组', a: '主攻组', b: '侧翼组', c: '火力组', d: '保障组' }],
  style: ['战术风格', { auto: '自动', assault: '突击', flank: '包抄', smoke: '烟幕', steady: '稳扎' }],
  roe: ['交战规则', { free: '自主交战', careful: '谨慎接敌', return: '仅许还击' }],
  priority: ['资源优先', { combat: '战斗优先', medical: '救治优先', repair: '维修优先', loot: '缴获优先' }],
  fire: ['间接火力', { auto: '安全时自动批准', manual: '人工批准', off: '禁止使用' }],
  window: ['时间窗口', { 0: '持续执行', 30: '30 秒', 60: '60 秒', 90: '90 秒' }],
  reserve: ['投入预备队'],
  salvage: ['允许缴获'],
  forward: ['允许工兵前出'],
  fpv: ['允许 FPV'],
  relocate: ['前移指挥所'],
}
export const doc = {
  maneuver: ['机动渗透', '利用侧翼隐蔽接敌，分散推进。'],
  fire: ['火力优先', '更早投入间接火力，弹药消耗更快。'],
  preserve: ['保存战力', '重视伤员后送，受压时提前脱离。'],
  fortify: ['稳扎稳打', '降低推进速度，依托掩体作战。'],
}
export const theaters = {
  village: {
    name: '灰岭村落',
    hint: '村屋掩护着十字路口，两翼可绕行至粮站与货场。路南留有一辆弃车，工兵可尝试修复。',
    points: ['桥头路口', '北侧粮站', '南线货场'],
  },
  river: {
    name: '河湾工业带',
    hint: '宽河分隔两岸，五座桥梁可供车辆通行。沿岸有仓库和集装箱，中央大桥、泵站与船坞都可直接进攻。',
    points: ['中央大桥', '北岸泵站', '南岸船坞'],
  },
  yard: {
    name: '松岬编组站',
    hint: '五条铁轨横穿站场。车厢阻挡视线和通行，南北两翼有平交道。北仓和南线站台各有独立的出入口。',
    points: ['信号楼', '北仓月台', '南线站台'],
  },
  quarry: {
    name: '赤岩采石场',
    hint: '两排错落的赤岩台阶遮断视线。北侧运矿路通往料场，南侧壕沟连接坡道与塔台。可沿采坑边缘绕行。',
    points: ['中继塔台', '碎石料场', '南坡道口'],
  },
}
export const amounts = {
  ammo: '弹药',
  parts: '备件',
  med: '药品',
  fuel: '燃料',
  shells: '炮弹',
  drones: '无人机',
  smoke: '烟幕',
}
export const setHTML = (el, html) => {
  if (el && el._cache !== html) {
    el.innerHTML = html
    el._cache = html
  }
}
export const select = (k, val, obj = plan[k][1]) =>
  '<select aria-label="' +
  plan[k][0] +
  '" data-plan="' +
  k +
  '">' +
  Object.entries(obj)
    .map(
      ([key, v]) => '<option value="' + key + '" ' + (val == key ? 'selected' : '') + '>' + v + '</option>',
    )
    .join('') +
  '</select>'
export const toggle = (k, v) => btn('switch/' + k, '<i></i>', 'switch ' + (v ? 'on' : ''), plan[k][0])
export const meter = (n, cls = '') =>
  '<div class="meter ' + cls + '"><i style="width:' + pct(n) + '"></i></div>'
export const caption = (t) => '<div class="caption">' + t + '</div>'
