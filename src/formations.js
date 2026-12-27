// Fictional formations. All gear and personnel rules work for either side.
export const corps = {
  field: {
    name: '北原合成旅',
    cloth: 0x788263,
    gun: 'R-26 自动步枪',
    belt: 'K-8 机枪',
    optic: 'S-40 精确步枪',
    rifle: 'rifle',
    skill: 1,
    march: 1,
    recover: 1,
    load: 0,
    wear: 1,
    view: 0,
    detail: '均衡编制，适合交替推进。没有额外负重或耐力修正。',
  },
  ridge: {
    name: '雾岭猎兵营',
    cloth: 0x56796d,
    gun: 'L-3 轻步枪',
    belt: 'LM-4 轻机枪',
    optic: 'L-9 长瞄步枪',
    rifle: 'light',
    skill: 1.02,
    march: 1.09,
    recover: 0.89,
    load: -0.045,
    wear: 1.08,
    view: 3,
    detail: '轻装侦察、视距较远，善于绕行。单发威力低，受压后恢复较慢。',
  },
  guard: {
    name: '砾原守备团',
    cloth: 0x998461,
    gun: 'V-72 重步枪',
    belt: 'D-12 重机枪',
    optic: 'R-7 栓动步枪',
    rifle: 'heavyRifle',
    skill: 1.03,
    march: 0.91,
    recover: 1.19,
    load: 0.08,
    wear: 0.85,
    view: 0,
    detail: '装备重枪，远射有力，受压后恢复快。携行重，变换阵位较慢。',
  },
  coast: {
    name: '潮岸突击队',
    cloth: 0x647181,
    gun: 'C-9 短卡宾枪',
    belt: 'C-5 班用机枪',
    optic: 'N-2 连发精确步枪',
    rifle: 'carbine',
    skill: 0.99,
    march: 1.055,
    recover: 1.05,
    load: 0.02,
    wear: 1.14,
    view: -1,
    detail: '短枪、快速连射，近距离优势明显。射程较短，耗弹较快。',
  },
}
export const faction = (k) => (Object.hasOwn(corps, k) ? corps[k] : corps.field)
// Each specialist retains its parent infantry class for orders and treatment.
export const sections = [
  ['rifle', '破晓', 3, 36, 19, 0.3, 23, 25, 'assault'],
  ['rifle', '流火', 2, 42, -20, 0.46, 17, 30, 'grenadier'],
  ['scout', '远镜', 2, 44, 26, 0.32, 13, 46, 'observer'],
  ['scout', '灯塔', 2, 49, -26, 0.39, 15, 29, 'signaller'],
]
export const trades = {
  assault: ['突击组', '短枪近战，跃进时负重较轻，近距射速高。'],
  grenadier: ['榴弹组', '携带三枚枪挂榴弹，自动复核射距、掩体与友军位置。'],
  observer: ['前沿观察组', '停步用测距镜确认目标，补充报告并缩短迫击炮准备时间。'],
  signaller: ['通信保障组', '静止时用背负电台向近邻转发。电池有限，静默时停止。'],
}
export function equip(u, key, trade) {
  const f = faction(key)
  u.corps = key
  u.trade = trade
  u.tradeName = trades[trade]?.[0]
  const specialty = {
    assault: '近战短卡宾',
    grenadier: f.gun + ' / GL 榴弹器',
    observer: '测距镜 / ' + f.gun,
    signaller: '背负中继 / ' + f.gun,
  }
  u.equipment =
    specialty[trade] ||
    { mg: f.belt, sniper: f.optic, rifle: f.gun, reserve: f.gun, scout: f.gun, at: '反甲筒 / ' + f.gun }[
      u.role
    ]
  if (trade === 'grenadier') u.grenades = 3
  if (trade === 'signaller') u.cellPower = 120
  if (['apc', 'supply', 'tow', 'hq'].includes(u.role)) return
  u.training *= f.skill
  u.load = Math.max(0.1, u.load + f.load)
  u.sight += f.view
  u.paceFactor = f.march
  u.steadyFactor = f.recover
  u.wearFactor = f.wear
}
export function knowsRange(s, side, mark) {
  return s.units.some(
    (u) =>
      u.side === side &&
      u.trade === 'observer' &&
      u.n &&
      !u.transit &&
      !u.moving &&
      !u.carry &&
      !u.disabled &&
      u.link >= 0.4 &&
      u.suppression < 0.42 &&
      !s.staff[side].quiet &&
      !u.manual &&
      u.seen.includes(mark.id) &&
      s.t - mark.time < 2,
  )
}
export function grenadier(s, u, t, r, cover) {
  return (
    u.grenades > 0 &&
    r >= 9 &&
    r <= 24 &&
    u.suppression < 0.42 &&
    s.orders[u.side].fire === 'auto' &&
    s.safe(u.side, t, 'mortar') &&
    !['apc', 'tow', 'supply', 'hq'].includes(t.role) &&
    (cover > 0.21 ||
      u.seen.some((id) => id !== t.id && Math.hypot(s.units[id - 1].x - t.x, s.units[id - 1].z - t.z) < 4))
  )
}
export function wear(u, wet, mud) {
  return Math.min(
    0.024,
    (0.0016 +
      0.0017 * wet +
      (mud ? 0.004 : 0) +
      0.003 * u.fatigue +
      0.0024 * Math.min(2, u.heat) +
      0.0018 * Math.max(0, 1 - u.training)) *
      (u.wearFactor || 1),
  )
}
// Risk comes from actual displacement and real, unmasked shots, never from
// the selected doctrine, difficulty, a hidden unit or a human input flag.
export function crossingRisk(s, t, shooter, cover) {
  if (
    !t.members ||
    t.transit ||
    t.carry ||
    cover > 0.44 ||
    ['crawl', 'low', 'crouch'].includes(t.posture) ||
    ['lowCrawl', 'highCrawl', 'trench', 'hide', 'reverse'].includes(t.action?.id)
  )
    return 0
  const age = s.t - (t.crossingAt ?? -100)
  const run = Math.min(1, (t.runOpen || 0) / 1.65)
  const bearing = Math.atan2(shooter.x - t.x, shooter.z - t.z)
  const cross = age < 3 && Math.cos(bearing - t.crossingDir) < 0.63
  if (run > 0.16) {
    t.crossingDir = bearing
    t.crossingAt = s.t
  }
  return Math.min(
    1.45,
    run * (1 - cover * 2.1) * (1 + (cross ? 0.62 : age < 2 ? 0.25 : 0)) * (1 - 0.78 * shooter.suppression),
  )
}
