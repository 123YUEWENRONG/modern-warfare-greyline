// A platoon's field kit is issued once, before any deployment edits. The
// reserve pouches belong to the supply ledger, never to a weapon's magazine.
import { begin, cards, mirror, event, cancel } from './atoms.js'
import { unsafeHandoff } from './contact.js'

export const kits = {
  standard: { name: '常规携行', hint: '保留标准负重、携弹量与仓库库存。' },
  light: { name: '轻装机动', hint: '步速提高 9%，负重降低，随身弹药容量减少约四分之一。' },
  plate: { name: '加挂护板', hint: '每人首次遭轻武器命中减伤 60%。负重增加，不防爆炸、穿甲和格斗。' },
  ammo: {
    name: '弹药背囊',
    hint: '每队从仓库另取至多 4 份，增重。自动向 4 米内余弹不超过 30% 的友军分发，受压中断。',
  },
}
const packLoad = 0.03
const range = 4
const demand = (u) => u.ammo <= u.maxAmmo * 0.3
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

export function issueKit(s, u, key) {
  if (['hq', 'supply', 'tow', 'apc'].includes(u.role)) return
  u.kit = Object.hasOwn(kits, key) ? key : 'standard'
  u.plates = 0
  u.spareAmmo = 0
  if (u.kit === 'light') {
    u.paceFactor *= 1.09
    u.load = Math.max(0.08, u.load - 0.1)
    u.ammo = u.maxAmmo = Math.round(u.ammo * 0.75)
    u.magCap = Math.min(u.magCap, u.ammo)
    u.mag = Math.min(u.mag, u.magCap)
  } else if (u.kit === 'plate') {
    u.load += 0.14
    u.plates = u.n
  } else if (u.kit === 'ammo') {
    const stock = s.resources[u.side]
    u.spareAmmo = Math.max(0, Math.min(4, Math.floor(stock.ammo)))
    stock.ammo -= u.spareAmmo
    u.load += u.spareAmmo * packLoad
  }
}

function free(s, u) {
  return (
    u.members &&
    u.n &&
    !u.disabled &&
    !u.wreck &&
    !u.transit &&
    !u.manual &&
    !u.service &&
    !u.nodeJob &&
    !u.constructId &&
    !u.carry &&
    !u.servicing &&
    !u.towId &&
    u.departure <= s.t &&
    s.orders[u.side].mission !== 'withdraw' &&
    u.directive?.kind !== 'retreat' &&
    u.flash <= s.t
  )
}

function safe(s, u) {
  return u.suppression <= cards.handoff.limits.pressure && s.t - u.lastHit >= 1.2 && !unsafeHandoff(s, u)
}

const canPause = (s, u) =>
  !u.receiving &&
  !u.handoff &&
  !(u.shareAfter > s.t) &&
  (!u.action || (!u.action.passive && ['walk', 'guard', 'hide', 'rest', 'trench'].includes(u.action.id)))

function near(s, a, b) {
  return distance(a, b) <= range && s.nav.clear(a, b, 0.1) && s.nav.los(a, b)
}

function start(s, u) {
  if (!u.spareAmmo || demand(u) || !canPause(s, u) || !free(s, u) || !safe(s, u)) return
  let target,
    best = Infinity
  for (const v of s.units) {
    if (v === u || v.side !== u.side || !v.members || !demand(v) || !canPause(s, v)) continue
    if (!free(s, v) || !near(s, u, v) || !safe(s, v)) continue
    const score = (v.ammo / v.maxAmmo) * 20 + distance(u, v)
    if (score < best) {
      target = v
      best = score
    }
  }
  if (!target) return
  const chain = 'pack-' + u.id + '-' + s.tick
  u.handoff = { targetId: target.id, progress: 0, start: s.t, chain }
  target.receiving = u.id
  for (const a of [u, target]) {
    const b = a === u ? target : u
    a.state = a === u ? '分发备弹' : '接收备弹'
    a.reason = b.name + ' · 就地交接，暂停射击'
    a.yaw = Math.atan2(b.x - a.x, b.z - a.z)
    if (a.action) cancel(s, a, a.reason)
    if (
      !begin(s, a, 'handoff', { passive: true, chain, reason: a.reason, duration: cards.handoff.seconds })
    ) {
      release(s, u, '无法腾出双手')
      return
    }
  }
  event(s, u, 'action', '战地分弹', target.name + ' · 余弹 ' + target.ammo, '双方停步交接', chain)
}

// Commit only once after both teams have stayed eligible for the entire
// interval. Incoming truck deliveries or a new threat can invalidate a pair.
function release(s, u, why) {
  const h = u.handoff
  const v = s.units[h.targetId - 1]
  if (why) {
    event(s, u, 'interrupt', '战地分弹', v.name + ' · ' + why, '背囊库存未动', h.chain)
  } else {
    const amount = Math.min(u.spareAmmo, v.maxAmmo - v.ammo)
    u.spareAmmo -= amount
    u.load -= amount * packLoad
    v.ammo += amount
    s.stats[u.side].sharedAmmo += amount
    event(
      s,
      u,
      'success',
      '战地分弹',
      v.name + ' 收到 ' + amount + ' 份',
      '背囊剩余 ' + u.spareAmmo + ' 份',
      h.chain,
    )
    s.log(u.side, u.name + ' 转交 ' + v.name + ' 备弹 ' + amount + ' 份')
  }
  for (const a of [u, v]) {
    if (a.action?.id === 'handoff') {
      if (why) cancel(s, a, why)
      else mirror(s, a, null)
    }
    a.nextPlan = 0
    a.shareAfter = s.t + 3
  }
  u.handoff = null
  v.receiving = null
}

export function stopHandoff(s, u, why) {
  const a = u.receiving ? s.units[u.receiving - 1] : u
  if (a.handoff) release(s, a, why)
}

export function updateHandoffs(s) {
  for (const u of s.units) {
    const h = u.handoff
    if (!h) continue
    const v = s.units[h.targetId - 1]
    if (!free(s, u) || !free(s, v) || u.action?.id !== 'handoff' || v.action?.id !== 'handoff')
      release(s, u, '作业条件改变')
    else if (!safe(s, u) || !safe(s, v)) release(s, u, '受压或近距接敌')
    else if (!near(s, u, v)) release(s, u, '队伍分离或隔断')
    else if (!demand(v)) release(s, u, '已得到其他补给')
    else {
      h.progress = Math.min(1, (s.t - h.start + 1e-9) / cards.handoff.seconds)
      for (const a of [u, v]) mirror(s, a, 'handoff', h.progress)
      if (h.progress >= 1) release(s, u)
    }
  }
  if (s.tick % 5 === 0) for (const u of s.units) if (u.kit === 'ammo') start(s, u)
}

export function returnPacks(s) {
  for (const u of s.units) {
    if (u.handoff) release(s, u, '任务结束')
    if (!u.spareAmmo || !u.n || u.disabled || u.wreck) continue
    s.resources[u.side].ammo += u.spareAmmo
    u.load -= u.spareAmmo * packLoad
    u.spareAmmo = 0
  }
}
