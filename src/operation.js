// A single four-battle operation. The route is saved as player decisions,
// never as a seed-dependent outcome. Free battles do not use this ledger.
export const sectors = {
  village: {
    title: '断线',
    task: '恢复村口的通信',
    text: '西线的通信从昨夜起中断。穿过灰岭，让车队和救护组能找到各自的路。哪一支先过村，由你决定。',
    objective: 'A 保持有效覆盖 55 秒，同时接通另一站。',
    reward: '下场初始情报 +25%',
    mission: 'signal',
    sequence: 'ABC',
    climate: 'clear',
    grant(c) {
      c.intel = Math.min(1, c.intel + 0.25)
    },
  },
  river: {
    title: '逆流',
    task: '接通河湾的补给线',
    text: '车队被困在西岸，泵站仓库还有能用的备料。抢通北岸的转运点，也要给满载回程的卡车留出一座桥。',
    objective: '在 B 装载后交接两次，保持 B 联网。',
    reward: '下场弹药 +45、燃料 +6',
    mission: 'convoy',
    sequence: 'BAC',
    climate: 'rain',
    grant(c) {
      c.resources.ammo += 45
      c.resources.fuel += 6
    },
  },
  quarry: {
    title: '回声',
    task: '打开南坡后送通道',
    text: '北面的运矿路在射界里，南坡还留有一条退路。把伤员送到接应点，让前线能换下一批人。没有伤员时可直接夺控。',
    objective: '经 C 后送 2 人、重整 1 次，保持 C 联网。',
    reward: '下场药品 +3、整备点 +1',
    mission: 'aid',
    sequence: 'CAB',
    climate: 'snow',
    grant(c) {
      c.resources.med += 3
      c.points += 1
    },
  },
  yard: {
    title: '末班车',
    task: '守住松岬编组站',
    text: '最后一列车要从松岬出发。废弃的货车把站场割成几条窄巷。恢复信号楼，把北仓或南线站台接入网络，维持发车窗口。',
    objective: 'A 与另一站保持联通 35 秒，联络路中断会重新计时。',
    reward: '决定全役结局',
    mission: 'normal',
    sequence: 'ABC',
    climate: 'clear',
    grant() {},
  },
}
export function availableSectors(c) {
  const h = c.history
  if (!h.length) return ['village']
  if (h.length === 3) return ['yard']
  if (h.length >= 4) return []
  return ['river', 'quarry'].filter((t) => !h.some((x) => x.theater === t))
}
export function setSector(c, key) {
  if (!availableSectors(c).includes(key)) return false
  const op = sectors[key]
  Object.assign(c, {
    theater: key,
    stage: Math.max(0, c.history.length - 1),
    mission: op.mission,
    sequence: op.sequence,
    climate: op.climate,
  })
  delete c.policy
  return true
}
export function beginOperation(c) {
  c.operation = true
  c.roll = []
  c.serial = 0
  setSector(c, 'village')
  return c
}
export function points(history) {
  return history.reduce((n, h) => n + (h.win ? 2 : h.partial ? 1 : 0), 0)
}
export function ending(c) {
  const score = points(c.history)
  const final = c.history.at(-1)
  const win = c.history.length === 4 && final.win && score >= 5
  if (win)
    return {
      win,
      score,
      title: score === 8 ? '全线贯通' : '列车启程',
      text:
        score === 8
          ? '村口的电台传来了汽笛声。车队、伤员和最后一批留守人员都找到了回程的路。'
          : '编组站恢复运行。列车在天亮前驶出松岬，余部接手沿途尚未修复的路段。',
    }
  return {
    win,
    score,
    title: final?.win ? '孤站待援' : final?.partial ? '未竟的撤离' : '停驶',
    text: final?.win
      ? '站场已经夺下，但沿线战果不足 5 分，后方没有足够的保障维持这条铁路。'
      : '末战未能守住发车窗口。列车留在松岬，幸存人员分批撤往后方。',
  }
}
export function markProgress(s) {
  if (!s.operation || s.theater !== 'yard') return ''
  const n = s.network[0]
  const open = n.relay && n.online.some((code) => code !== 'A' && !n.cuts?.['A' + code]?.cut)
  if (!open && s.dispatchTicks)
    s.log?.(
      0,
      '发车中断 · ' +
        (n.relay && n.online.length >= 2 ? '站间联络路被切断' : '所需节点离线') +
        '，已维持 ' +
        (s.dispatchTicks / 10).toFixed(1) +
        ' 秒，恢复后重新计时',
      1,
    )
  s.dispatchTicks = open ? (s.dispatchTicks || 0) + 1 : 0
  return s.dispatchTicks >= 350 ? '信号楼与另一站保持联通 35 秒，列车发出' : ''
}
export function taskProgress(s) {
  const b = s.staff[0],
    n = s.network[0]
  if (s.operation && s.theater === 'yard')
    return (
      (n.relay && n.online.length >= 2 && !s.dispatchTicks ? '联络路中断　' : 'A 联通另一站　') +
      Math.floor((s.dispatchTicks || 0) / 10) +
      ' / 35 秒'
    )
  switch (s.scenario.mission) {
    case 'signal':
      return 'A 覆盖 ' + Math.floor(b.held) + ' / 55 秒　接网 ' + n.online.length + ' / 2'
    case 'convoy':
      return 'B ' + (b.loads ? '已装载' : '待装载') + '　交接 ' + b.arrivals + ' / 2'
    case 'aid':
      return 'C 后送 ' + b.patients + ' / 2　重整 ' + b.rested + ' / 1'
    case 'isolate':
      return '孤立守军　' + Math.floor(b.isolation) + ' / 35 秒'
    default:
      return '接网 ' + n.online.length + ' / 3'
  }
}
const surnames = '周赵苏李陈钱沈徐江宋程许梁郑高何顾夏崔齐叶郭唐方魏罗杨刘胡冯朱张'
const given = [
  '志远',
  '青禾',
  '云飞',
  '思齐',
  '一舟',
  '文卓',
  '小满',
  '明川',
  '嘉树',
  '海宁',
  '长林',
  '卫东',
  '星河',
  '泽宇',
  '新雨',
  '东平',
  '天佑',
  '岚',
  '向阳',
  '宁',
  '松',
  '云峰',
  '林',
  '黎',
  '晨',
  '风',
]
export function serviceName(n, seed) {
  const index = (n * 127 + seed) % (surnames.length * given.length)
  return surnames[index % surnames.length] + given[Math.floor(index / surnames.length)]
}
// The fight-local memberId is used for hit tests. Serial numbers belong to
// the operation and are never reused, even when a replacement has the same slot.
export function register(s, roll, serial, baseSeed) {
  s.nextSerial = serial
  for (const u of s.units) {
    if (u.side || !u.members) continue
    const pool = roll
      .filter((r) => r.unit === u.name && !r.wait && !r.dead)
      .sort((a, b) => b.tours - a.tours || a.serial - b.serial)
    for (const m of u.members) {
      const veteran = pool.shift()
      const id = veteran?.serial ?? ++s.nextSerial
      m.serial = id
      m.tours = veteran?.tours ?? 0
      m.name = serviceName(id, baseSeed)
      if (veteran) {
        m.bias = veteran.bias
        m.speed = veteran.speed
        m.training = Math.min(1.25, veteran.training + 0.032)
        m.fatigue = Math.min(0.32, veteran.strain)
      } else if (s.stage || roll.length) m.training = Math.max(0.7, m.training * 0.91)
    }
  }
}
export function settle(c, s) {
  const h = c.history.at(-1)
  h.reason = s.result.reason
  h.lines = s.network[0].online.length
  h.assist = s.scenario.assist
  h.bonus = s.result.win ? sectors[h.theater].reward : ''
  h.progress = taskProgress(s)
  const records = new Map(c.roll.map((r) => [r.serial, { ...r, wait: Math.max(0, r.wait - 1), strain: 0 }]))
  const wounded = new Map(s.casualties.filter((v) => !v.side && v.memberId).map((v) => [v.memberId, v]))
  for (const u of s.units) {
    if (u.side || !u.members) continue
    for (const m of u.members) {
      const w = wounded.get(m.id)
      records.set(m.serial, {
        serial: m.serial,
        unit: u.name,
        name: m.name,
        bias: m.bias,
        speed: m.speed,
        training: m.training,
        strain: m.hp > 0 ? Math.max(0, m.fatigue * 0.36 - 0.05) : 0,
        tours: m.tours + 1,
        last: h.theater,
        dead: !!w?.dead,
        wait: w?.dead || m.hp > 0 ? 0 : w?.evacuated ? 1 : 2,
        evacuated: !!w?.evacuated,
      })
    }
  }
  c.serial = s.nextSerial
  c.roll = [...records.values()]
  c.hospital = c.roll.filter((r) => r.wait > 0).length
  if (s.result.win) sectors[h.theater].grant(c)
  c.finished = c.history.length === 4
  if (!c.finished) setSector(c, availableSectors(c)[0])
  else c.theater = h.theater
}
