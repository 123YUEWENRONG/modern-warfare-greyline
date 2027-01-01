import { armies } from './armyData.js'
export { armies }
// The 3.1 schema omits redArmy/blueArmy and retains its rules.
export const policies = {
  auto: ['按规程', '按原定节奏整备，维持火力授权'],
  save: ['节约', '暂停扩建和改装，限制高消耗火力'],
  push: ['抢攻', '优先重火力，减少留给再整备的物资'],
  recover: ['恢复', '优先救护和修理，暂停扩建和改装'],
}
export function armyLog(s, i, key, text) {
  const a = s.armies?.[i]
  if (!a) return
  a.counts ??= {}
  a.events ??= []
  a.counts[key] = (a.counts[key] || 0) + 1
  a.events.push({
    t: s.t,
    key,
    text,
    tech: a.tech,
    policy: a.policy,
    stock: { ...s.resources[i] },
    band: s.band[i],
  })
  s.log(i, profile(a.id).short + ' · ' + text, 1)
}
export const workshop = {
  build: 8,
  parts: 2,
  fuel: 2,
  dispatch: 52,
  uplink: 96,
  signalParts: 1,
  lossDelay: 12,
}
export const supplyRules = { refillGap: 42, exchanges: 2, rounds: 2, perLoot: 5, maxLoot: 6 }
export const setupDefaults = {
  redArmy: 'regular',
  blueArmy: 'regular',
  redPack: 0,
  bluePack: 0,
  redForce: 'field',
  blueForce: 'field',
  doctrine: 'fortify',
  difficulty: 'standard',
}
export const profile = (id) => (Object.hasOwn(armies, id) ? armies[id] : armies.regular)
export function muster(id, pack, scale) {
  const f = profile(id),
    p = f.packs[+pack === 1 ? 1 : 0]
  const pool = f.pool[Number(scale === 'large')]
  const groups = Math.floor((pool - p.price) / f.cost)
  const stock = { ...f.stock }
  for (const [k, v] of Object.entries(p.bonus || {})) stock[k] += v
  return { groups, pool, stock, p }
}
export function limitsFor(s, i) {
  const a = s.armies?.[i]
  if (!a) return s.limits
  const f = profile(a.id)
  return { ...s.limits, band: Math.max(2, s.limits.band + f.band), period: s.limits.period + f.period }
}
export function startingStock(c) {
  if (!c.redArmy || c.carriedStock) return { ...c.resources }
  const { stock } = muster(c.redArmy, c.redPack, c.scale)
  const base = { ammo: 180, parts: 6, med: 6, fuel: 20, shells: 5, drones: 2, smoke: 5 }
  for (const k in stock) stock[k] = Math.max(0, stock[k] + (c.resources?.[k] ?? base[k]) - base[k])
  return stock
}
export function initArmies(s, c) {
  if (!c.redArmy && !c.blueArmy) return
  s.armies = ['red', 'blue'].map((key, i) => {
    const id = Object.hasOwn(armies, c[key + 'Army']) ? c[key + 'Army'] : 'regular'
    const pack = Number(+c[key + 'Pack'] === 1)
    const f = profile(id),
      { p, groups, pool, stock } = muster(id, pack, s.scale)
    s.resources[i] = i ? stock : startingStock({ ...c, redArmy: id, redPack: pack, scale: s.scale })
    if (i) s.doctrine[i] = f.doctrine
    return {
      id,
      pack,
      groups,
      pool,
      policy: 'auto',
      tech: 0,
      events: [],
      counts: {},
      build: 0,
      built: false,
      paid: false,
      progress: 0,
      dispatch: workshop.dispatch + (p.delay || 0),
      refillAt: 0,
      depotUses: 0,
      lootUsed: 0,
      status: '集结中',
      initialStock: { ...s.resources[i] },
    }
  })
  for (const [i, a] of s.armies.entries()) {
    s.band[i] = limitsFor(s, i).band
    s.orders[i].roe = profile(a.id).roe
    if (a.id === 'irregular') s.orders[i].priority = 'medical'
  }
}
export function lineup(s, i, list) {
  const a = s.armies?.[i]
  if (!a) return list
  const f = profile(a.id),
    p = f.packs[a.pack]
  let lines = 0
  const roster = list
    .filter((t) => {
      if (t[0] === 'apc' && a.id === 'irregular') return false
      if (t[0] === 'rifle' && !t[8]) return lines++ < a.groups
      return true
    })
    .map((t) => {
      const copy = [...t]
      if (t[0] === 'rifle' && !t[8]) copy[2] = f.unitSize
      if (t[0] === 'medic' && a.id === 'irregular') copy[2] = 1
      if (a.id === 'irregular' && ['rifle', 'mg', 'reserve'].includes(t[0])) copy[6] = Math.ceil(t[6] * 0.76)
      return copy
    })
  for (let k = 0; k < a.groups - lines; k++)
    roster.push([
      'rifle',
      ['东岭', '飞桥', '前哨', '山谷', '云杉', '斑鸠', '江岸'][k],
      f.unitSize,
      41 + (k % 2) * 4,
      (k % 2 ? 1 : -1) * (27 + Math.floor(k / 2) * 5),
      0.3,
      a.id === 'irregular' ? 16 : 23,
      27,
    ])
  if (p.extra === 'engineer') roster.push(['engineer', '石匠', 2, 46, 18, 0.4, 12, 24])
  if (p.extra === 'mortar') roster.push(['mortar', '夏雷', 2, 47, -22, 0.48, 9, 22])
  return roster
}
export function setupArmies(s, policy) {
  if (!s.armies) return
  for (const [i, a] of s.armies.entries()) {
    if (i || !policy?.sop) s.network[i].policy.sop = profile(a.id).sop
    for (const u of s.units.filter((u) => u.side === i && u.n)) {
      u.army = a.id
      if (a.id === 'irregular' && ['rifle', 'mg', 'reserve', 'at'].includes(u.role)) {
        u.improvised = true
        u.equipment = '简易改装 · ' + (u.equipment || '步枪')
      }
    }
    a.facility = s.units.find((u) => u.side === i && u.role === 'hq').id
    a.status = a.id === 'regular' ? '工兵筹建车间' : a.id === 'barrage' ? '炮班待命' : '等待本地报告'
    armyLog(
      s,
      i,
      'deploy',
      profile(a.id).name + ' · ' + profile(a.id).packs[a.pack].name + ' · 步兵 ' + a.groups + ' 组',
    )
  }
}
export function changePolicy(s, i, key) {
  const a = s.armies?.[i]
  if (!a || !Object.hasOwn(policies, key) || a.policy === key) return
  a.policy = key
  armyLog(s, i, 'policy', '资源调度改为「' + policies[key][0] + '」 · ' + policies[key][1])
}
export const careTime = (s, i) =>
  s.armies?.[i]
    ? profile(s.armies[i].id).kits *
      (s.network[i].exit ? 0.88 : 1) *
      (s.armies[i].policy === 'recover' ? 0.8 : 1)
    : 1
export const repairTime = (s, i) =>
  s.armies?.[i] ? (s.armies[i].tech >= 1 ? 0.78 : 1) * (s.armies[i].policy === 'recover' ? 0.8 : 1) : 1

const alive = (u) => !!(u?.n && !u.disabled && !u.wreck && !u.transit)
const restrained = (a) => a.policy === 'save' || a.policy === 'recover'
export function buildWorkshop(s, u, dt) {
  const i = u.side,
    a = s.armies?.[i]
  if (
    a?.id !== 'regular' ||
    a.built ||
    restrained(a) ||
    u.role !== 'engineer' ||
    u.directive ||
    u.service ||
    u.constructId ||
    u.nodeJob ||
    u.carry ||
    u.towId ||
    u.seen.length ||
    u.suppression > 0.42 ||
    u.fatigue > 0.85
  )
    return false
  const h = s.units[a.facility - 1],
    r = s.resources[i]
  if (
    !alive(h) ||
    h.hp < 30 ||
    u.link < 0.32 ||
    (!a.paid && (r.parts < workshop.parts || r.fuel < workshop.fuel))
  )
    return false
  if (s.units[a.builder - 1] !== u && alive(s.units[a.builder - 1]) && s.t - a.working < 1.5) return false
  a.builder = u.id
  a.working = s.t
  const onSite = Math.hypot(u.x - h.x, u.z - h.z) < 6 && s.nav.los(u, h, true)
  u.state = onSite ? '车间施工' : '前往指挥所'
  u.reason = '装甲整备 · 车间 ' + Math.floor((100 * a.build) / workshop.build) + '%'
  u.task = 'workshop'
  if (!onSite) {
    s.nav.move(u, h, 1.9, dt)
    return true
  }
  if (!a.paid) {
    r.parts -= workshop.parts
    r.fuel -= workshop.fuel
    a.paid = true
    armyLog(s, i, 'workshop', u.name + '在指挥所建车间 · 备件 −2，燃料 −2')
  }
  if (a.lastBuild !== s.tick) a.build += dt
  a.lastBuild = s.tick
  if (a.build + 1e-6 >= workshop.build) {
    a.built = true
    a.tech = 1
    armyLog(s, i, 'commission', '车间投入运营，开始整备预编坦克')
  }
  return true
}
export function armyTick(s) {
  for (const [i, a] of s.armies.entries()) updateEconomy(s, i, a)
}
function updateEconomy(s, i, a) {
  const units = s.units.filter((u) => u.side === i && alive(u))
  const truck = units.find((u) => u.role === 'supply')
  const depot = s.mode !== 'field' && s.network[i].depot
  const r = s.resources[i],
    st = s.stats[i]
  const cut =
    s.mode !== 'field' && Object.entries(s.network[i].cuts || {}).some(([k, v]) => k.includes('B') && v.cut)
  const supplied = truck && truck.link >= 0.28 && !cut && truck.suppression < 0.72
  const reason = !truck ? '补给车失能' : cut ? '通往补给站的道路被切断' : '补给车受压或离线'
  if (a.id === 'regular') workshopTick(s, i, a, supplied, reason, depot)
  else if (a.id === 'barrage') {
    if (
      supplied &&
      a.depotUses < supplyRules.exchanges &&
      s.t >= a.refillAt &&
      r.ammo >= 22 &&
      r.shells < 6 &&
      st.deliveries > (a.lastDelivery || 0) &&
      (depot || s.mode === 'field')
    ) {
      a.depotUses++
      a.lastDelivery = st.deliveries
      a.refillAt = s.t + supplyRules.refillGap
      r.ammo -= 22
      r.shells += supplyRules.rounds
      armyLog(s, i, 'transfer', '车队交接后转运炮弹 +2 · 通用弹药 −22')
    }
    a.status = !supplied
      ? reason
      : r.shells < 3
        ? '弹药不足齐射 · 等待转运'
        : '炮弹 ' + r.shells + ' 发 · 转运 ' + a.depotUses + ' / ' + supplyRules.exchanges
  } else {
    const backlog = s.casualties.filter((v) => v.side === i && !v.dead && !v.evacuated).length
    if (st.loot > a.lootUsed && a.lootUsed < supplyRules.maxLoot) {
      a.lootUsed++
      r.ammo += supplyRules.perLoot
      armyLog(s, i, 'scavenge', '回收本地库存 · 备用弹药 +' + supplyRules.perLoot)
    }
    a.status = '待后送 ' + backlog + ' 人 · 已回收 ' + a.lootUsed + ' 批'
    const crisis = backlog >= 3 && !s.network[i].exit
    if (crisis && !a.crisis) armyLog(s, i, 'triage', '待后送人员积压，通信协调和士气下降')
    if (crisis) for (const u of units) u.morale = Math.max(0.1, u.morale - 0.001)
    a.crisis = crisis
  }
}
function workshopTick(s, i, a, supplied, reason, depot) {
  const r = s.resources[i],
    h = s.units[a.facility - 1],
    status = a.tech
  const connected =
    alive(h) && h.hp >= 30 && h.deployed && !h.moving && s.command[i].link > 0.3 && !s.staff[i].quiet
  const blocked = !connected ? '指挥所未架设、静默或失联' : !supplied ? reason : r.fuel < 1 ? '燃料耗尽' : ''
  if (!a.built)
    a.status = restrained(a)
      ? '已暂停施工'
      : !a.paid && (r.parts < workshop.parts || r.fuel < workshop.fuel)
        ? '建车间缺 2 备件或 2 燃料'
        : s.t - a.working < 2
          ? '车间施工 ' + Math.floor((a.build / workshop.build) * 100) + '%'
          : '等待工兵前往指挥所'
  else if (blocked) {
    a.tech = connected ? 1 : 0
    a.status = blocked
    if (a.control) a.restart = workshop.lossDelay
  } else {
    a.tech = 1
    if (a.restart > 0) a.restart--
    if (!restrained(a)) a.progress += s.mode === 'field' ? 1 : depot ? 1.3 : 0.7
    if (a.progress >= a.dispatch && !a.sent && !restrained(a)) {
      const tank = s.units.find((u) => u.side === i && u.staging)
      if (tank && r.fuel >= 3 && tank.hp >= 18) {
        r.fuel -= 3
        a.sent = true
        const p = s.nav.free(tank.origin, 1.76)
        Object.assign(tank, p, {
          staging: false,
          n: 1,
          disabled: false,
          army: a.id,
          state: '装甲投入',
          equipment: '主战坦克',
          nextPlan: 0,
        })
        if (!s.plans[i].groups.some((g) => g.ids.includes(tank.id))) s.reintegrate(tank)
        if (s.encounter) s.encounter.initial[i]++
        armyLog(s, i, 'reinforce', '预编山岳已从集结区投入 · 燃料 −3')
      }
    }
    if (!a.control && a.progress >= workshop.uplink && r.parts >= workshop.signalParts && !restrained(a)) {
      r.parts -= workshop.signalParts
      a.control = true
    }
    if (a.control && !a.restart) a.tech = 2
    a.status = s.units.some((u) => u.side === i && u.staging && u.hp < 18)
      ? '山岳损毁 · 下场前需要野战维修'
      : a.tech === 2
        ? '火控所在线 · 远炮与直升机可用'
        : a.restart
          ? '正在重联 · ' + a.restart + ' 秒'
          : restrained(a)
            ? '已暂停整备'
            : !a.sent && r.fuel < 3
              ? '坦克缺 3 燃料'
              : a.progress >= workshop.uplink
                ? '火控所缺 1 备件'
                : (a.sent ? '火控所' : '装甲') +
                  '整备 ' +
                  Math.floor(a.progress) +
                  ' / ' +
                  (a.sent ? workshop.uplink : a.dispatch)
  }
  if (status > a.tech) armyLog(s, i, 'break', blocked + ' · 重火力降级')
  if (status < 2 && a.tech === 2) armyLog(s, i, 'uplink', '火控所联通 · 开放远炮与直升机')
}
