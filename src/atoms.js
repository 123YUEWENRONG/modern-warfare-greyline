// The simulator owns targeting and resource transfers. These cards reserve time
// and hands and describe what can happen before the caller commits a transfer.
// A support job has one clock, exposed here by mirror() and owned by support.js.
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(x, b))
const frequent = [0.2, 0.4, 0.6, 0.8],
  deliberate = [0.28, 0.65, 0.87]
function card(
  id,
  name,
  icon,
  pre,
  seconds,
  hands,
  load,
  noise,
  exposure,
  pose,
  fire,
  speed,
  fatigue,
  trace,
  fail,
  fallback,
  rules = {},
) {
  const { cost = '无', link = 0, breaks = frequent, ...limits } = rules
  return [
    id,
    Object.freeze({
      id,
      name,
      icon,
      pre,
      seconds,
      hands,
      load,
      noise,
      exposure,
      pose,
      fire: fire && hands < 2,
      speed,
      fatigue,
      trace,
      fail,
      fallback,
      link,
      cost,
      breaks: Object.freeze(breaks),
      limits: Object.freeze(limits),
    }),
  ]
}
const bullet = { ammo: 1, cost: '随身弹药 1 份', pressure: 0.86, breaks: [0.5] }
const fine = { pressure: 0.67, maxFatigue: 0.96, risk: 0.045, breaks: deliberate }
const node = { role: 'hq', pressure: 0.74, risk: 0.025, breaks: deliberate }
// Speed and exposure are ratios. Load is additional burden, fatigue per second.
// "hands" counts hands denied to the weapon. A shot uses the weapon itself.
// prettier-ignore
export const cards = Object.freeze(Object.fromEntries([
 card('lowCrawl','低姿匍匐','伏','可卧倒，无搬运任务',1.8,1,0,.07,.49,'crawl',false,.42,.003,'foot','贴地停顿','duck'),
 card('highCrawl','高姿匍匐','爬','压制可控，可支肘前进',1.6,1,0,.14,.65,'crawl',true,.64,.002,'foot','改低姿','lowCrawl',{pressure:.81}),
 card('bound','跃进','跃','体力充足，能接收掩护信号',2.25,1,0,.59,1.24,'walk',false,1.43,.008,'foot','失去掩护','highCrawl',{link:.25,pressure:.56,maxLoad:.8,maxFatigue:.82,morale:.35,risk:.025}),
 card('peek','探头观察','探','靠近掩体，未受强压制',.95,1,0,.06,.78,'crouch',false,0,0,'','视线中断','duck',{cover:.2,pressure:.53,breaks:[.18,.45,.68,.85]}),
 card('duck','缩回掩体','缩','保持低姿',.5,1,0,.07,.43,'crouch',false,0,0,'','暂缓观察','rest'),
 card('reverse','倒退入掩体','退','可后撤，面向威胁',1.5,0,0,.26,.84,'low',true,.82,.002,'foot','失衡卧倒','lowCrawl',{pressure:.81,maxLoad:.92,risk:.02}),
 card('trench','战壕低姿穿行','壕','进入战壕',1.7,0,0,.13,.57,'low',true,.9,.001,'foot','离开壕沟','walk',{trench:true}),
 card('slice','拐角切角','角','可警戒侧向视野',1.1,0,0,.16,.71,'low',true,.75,.001,'foot','贴近掩体','duck',{pressure:.68,maxFatigue:.91}),
 card('walk','队形行进','行','通路可行',1.8,0,0,.23,1,'walk',true,1,0,'foot','停止前进','rest'),
 card('hide','隐蔽待机','隐','可静止隐蔽',2.1,0,0,.02,.56,'crouch',true,0,-.002,'','隐蔽中止','duck'),
 card('evade','紧急规避','避','能快速离开暴露区',1.6,1,0,.49,1.15,'walk',false,1.32,.009,'foot','规避不及','lowCrawl',{maxLoad:.9,maxFatigue:.9,risk:.02}),
 card('single','单发','单','射界通畅，已装填',.12,0,0,.72,1.02,'fire',true,0,.001,'casing','失去射界','guard',bullet),
 card('short','短点射','短','射界通畅，已装填',.22,0,0,.85,1.07,'fire',true,0,.002,'casing','点射取消','single',{...bullet,pressure:.78}),
 card('long','长点射','压','持续压制，武器可用',.36,0,0,1,1.17,'fire',true,0,.003,'casing','压制中断','short',{...bullet,ammo:2,cost:'随身弹药 2 份',pressure:.68,breaks:[.33,.67]}),
 card('melee','枪托格斗','搏','徒步接敌，双手空闲，目标可触及',.82,2,0,.61,1.16,'low',false,0,.038,'noise','失去接触，挥击落空','reverse',{cost:'体力 · 不耗弹',breaks:[.24,.57,.86]}),
 card('handoff','分发备弹','递','邻队缺弹，双方可安全停步',1.4,2,0,.13,.68,'crouch',false,0,.002,'','保留背囊余弹','guard',{pressure:.4,cost:'从背囊转交至多 4 份'}),
 card('reload','掩体换匣','换','有备弹，优先在掩体后操作',1.95,2,0,.16,.62,'crouch',false,0,.001,'noise','弹匣未就位','duck',{...fine,ammo:1,cost:'转入弹匣，不重复扣弹',pressure:.68}),
 card('jam','排除卡壳','卡','武器故障，双手可用',2.4,2,0,.2,.66,'crouch',false,0,.002,'noise','故障未排除','duck',fine),
 card('barrel','机枪换管','管','机枪过热，人员可操作',3.25,2,0,.29,.73,'crouch',false,0,.003,'noise','机枪继续停火','rest',{...fine,role:'mg'}),
 card('switchAmmo','切换弹种','弹','有可用弹药与新目标',1.1,2,0,.14,.74,'crouch',false,0,.001,'noise','保留原弹种','guard',{...fine,ammo:1}),
 card('smoke','封烟','烟','烟幕可用，能收到协同信号',.82,2,0,.49,1.04,'low',false,0,.002,'smoke','封烟中止','hide',{pressure:.8,link:.22,cost:'烟幕 1 枚',smoke:1,risk:.04,breaks:[.25,.57,.83]}),
 card('drag','低姿拖拽','拖','伤员可移动，拖拽路径可通行',1.1,2,.26,.31,.79,'low',false,.62,.009,'drag','被迫放下伤员','rest',{maxFatigue:.98}),
 card('rope','绳索拖带','绳','可固定伤员',1.5,2,.21,.26,.85,'low',false,.71,.007,'drag','固定脱落','drag',{maxFatigue:.96}),
 card('back','背驮后送','背','有体力承受单人负重',2.4,2,.43,.38,1.29,'walk',false,1.13,.014,'foot','无法继续背负','drag',{maxFatigue:.73,pressure:.62}),
 card('shoulder','肩扛后送','扛','可独自抬起伤员',2.2,2,.49,.44,1.4,'walk',false,1.01,.016,'foot','肩部超负荷','drag',{maxFatigue:.69,pressure:.55}),
 card('stretcher','双人担架','担','两人可用，伤员已稳定',2.8,2,.33,.43,1.36,'walk',false,1.19,.009,'foot','失去搭档','rope',{people:2,maxFatigue:.8,pressure:.6}),
 card('construct','构筑工事','筑','队伍到场、材料齐备、场地可施工',5,2,0,.58,1.05,'crouch',false,0,.006,'noise','停工避险','hide',{cost:'按类型与长度扣材料',pressure:.6,breaks:deliberate}),
 card('repair','工兵修复','修','有工兵和备件，目标可维修',5.5,2,0,.58,.89,'crouch',false,0,.004,'noise','修复尚未完成','hide',{...fine,role:'engineer',cost:'依维修对象扣备件'}),
 card('disarm','工兵排爆','排','工兵确认危险物',3.6,2,0,.12,.74,'crouch',false,0,.004,'marker','误触，区域封锁','reverse',{...fine,role:'engineer',pressure:.48,risk:.16}),
 card('tow','回收拖曳','牵','拖救车可用，已挂接目标',2.5,2,0,.86,1.33,'walk',false,.4,.001,'rut','陷车，请求工兵','rest',{role:'tow',cost:'拖救燃料'}),
 card('inspect','缴获检查','查','接近遗留物，具备检查授权',2.8,2,0,.13,.69,'crouch',false,0,.002,'document','无法排除诱饵','hide',fine),
 card('haul','携带缴获物','获','有剩余携行量',1.2,1,.026,.31,1.08,'walk',true,.94,.002,'foot','放弃超额物资','walk',{maxLoad:.91}),
 card('treat','止血与分类','医','伤员仍可救治',2.8,2,0,.09,.68,'crouch',false,0,.002,'','中断救治','drag',{...fine,cost:'按伤势消耗药品'}),
 card('setup','架设指挥节点','架','节点完好，可展开',3.1,2,0,.35,1.05,'crouch',false,0,.002,'antenna','中继降级','hide',node),
 card('relocate','节点转移','移','指挥节点能转移',2.3,2,0,.46,1.2,'walk',false,1,.003,'radio','停用移动中继','setup',node),
 card('camo','架设伪装网','网','指挥节点可隐蔽',3.3,2,0,.21,.77,'crouch',false,0,.002,'net','伪装不全','hide',{...node,pressure:.55}),
 card('guard','掩护警戒','警','能观察周边',1.6,0,0,.06,.83,'crouch',true,0,0,'','失去警戒','duck',{pressure:.82}),
 card('rest','就地休整','休','停止行进',2.2,0,0,.04,.58,'crouch',false,0,-.008,'','恢复中断','duck')
]))

export function initAtoms(s) {
  s.events = []
  const preset = s.climate || 'mixed'
  const climate = ['clear', 'rain', 'snow'].includes(preset) ? preset : ['clear', 'rain', 'snow'][s.seed % 3]
  const [name, wet, snow, speed] = {
    clear: ['晴朗', 0, 0, 0.09],
    rain: ['小雨', 0.87, 0, 0.32],
    snow: ['薄雪', 0.27, 0.9, 0.2],
  }[climate]
  const angle = ((s.seed % 360) * Math.PI) / 180
  s.weather = { name, wet, snow, windX: Math.cos(angle) * speed, windZ: Math.sin(angle) * speed }
}
export function event(s, u, kind, title, reason = '', result = '', chain = '') {
  const e = {
    t: s.t,
    uid: u.id,
    side: u.side,
    name: u.name,
    kind,
    title,
    reason,
    result,
    chain,
    x: u.x,
    z: u.z,
  }
  ;(s.events ??= []).push(e)
  return e
}

const signals = new Set([
  'reload',
  'jam',
  'barrel',
  'switchAmmo',
  'smoke',
  'repair',
  'disarm',
  'inspect',
  'treat',
  'setup',
  'relocate',
  'tow',
  'camo',
  'stretcher',
  'bound',
  'evade',
])
function inside(list, u) {
  return !!list?.some((b) => Math.abs(u.x - b.x) <= b.w / 2 && Math.abs(u.z - b.z) <= b.d / 2)
}
// Read only the performing side's unit, reserves and its immediate terrain.
function blocked(s, u, c, prepaid) {
  const r = c.limits
  if (u.n === 0 || u.disabled || u.wreck) return '单位失能'
  if ((c.hands === 2 || c.pose === 'fire') && (u.carry || u.towId || u.servicing)) return '双手占用'
  if (c.pose === 'fire' && u.jammed) return '武器卡壳'
  if (c.pose === 'fire' && !(u.mag >= r.ammo)) return '弹匣余量不足'
  if (c.id === 'jam' && !u.jammed) return '武器正常'
  if (c.id === 'barrel' && !u.heat) return '枪管未过热'
  if (c.id === 'melee' && ['hq', 'apc', 'tow', 'supply'].includes(u.role)) return '非徒步分队'
  if (r.role && r.role !== u.role) return '专业人员不符'
  if (r.people && u.n < r.people) return '配合人员不足'
  if ((u.suppression ?? 0) > (r.pressure ?? 1)) return '受压制'
  if ((u.fatigue ?? 0) > (r.maxFatigue ?? 1)) return '体力不足'
  if ((u.load ?? 0) + c.load > (r.maxLoad ?? 1.001)) return '负重过高'
  if ((u.link ?? 1) < c.link) return '链路中断'
  if ((u.morale ?? 1) < (r.morale ?? 0)) return '士气不足'
  if (!prepaid && r.ammo && !(u.ammo >= r.ammo)) return '随身弹药不足'
  if (!prepaid && r.smoke && !(s.resources?.[u.side]?.smoke >= r.smoke)) return '烟幕库存不足'
  if (r.cover && !(u.cover >= r.cover)) return '缺少掩体'
  if (r.trench && !s.nav?.inTrench?.(u) && !inside(s.map?.trenches, u)) return '已离开战壕'
  return ''
}
function effort(s, u, c) {
  const surface = inside(s.map?.mud, u) ? 0.12 : 0
  const weather = (s.weather?.wet || 0) * 0.05 + (s.weather?.snow || 0) * 0.08
  const burden = clamp((u.load || 0) + c.load)
  const stress =
    (u.suppression || 0) * 0.32 +
    (u.fatigue || 0) * 0.22 +
    burden * 0.16 +
    (1 - (u.morale ?? 1)) * 0.12 +
    (1 - (u.link ?? 1)) * 0.07
  return clamp(surface + weather + stress + (1 - (u.training ?? 1)) * 0.4, 0, 1.5)
}
// Local keyed roll; it never advances the combat RNG and never depends on rendering.
function roll(s, u, c) {
  let h = Math.imul(s.tick || 0, 19349663) ^ Math.imul(s.seed || 0, 83492791) ^ Math.imul(u.id, 73856093)
  for (const ch of c.id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
function record(s, u, a, kind, reason = '', result = '') {
  const c = cards[a.id]
  const key = kind + '/' + c.id + (kind === 'degrade' ? '/' + reason : '')
  const prior = (u.atomNotes ??= {})[key]
  const gap =
    kind === 'action'
      ? c.id === 'walk' || c.id === 'guard'
        ? 18
        : c.fire
          ? 5
          : 2
      : kind === 'degrade'
        ? 7
        : 2
  if (prior != null && s.t - prior < gap) return
  u.atomNotes[key] = s.t
  const e = event(s, u, kind, c.name, reason, result, a.chain || '')
  e.atom = c.id
}
function cue(s, u, c) {
  if (!signals.has(c.id) || !s.fx || !s.effects || s.t < (u.cueAfter || 0)) return
  u.cueAfter = s.t + 0.56
  s.fx('act', u, u, u.side)
  Object.assign(s.effects.at(-1), { action: c.id, uid: u.id })
}
function create(s, u, c, opts) {
  const strain = effort(s, u, c)
  const duration = opts.duration ?? c.seconds * (1 + strain * (c.fire ? 0.12 : 0.44))
  const chain = opts.chain || u.drill?.chain || 'u' + u.id + '-' + (s.tick ?? Math.floor(s.t * 10))
  return {
    ...opts,
    id: c.id,
    start: s.t,
    duration: Math.max(0.1, duration),
    progress: 0,
    elapsed: 0,
    chain,
    reason: opts.reason || '',
    passive: !!opts.passive,
    hands: c.hands,
    speed: c.speed * (1 - 0.08 * strain),
    fire: c.fire,
    fatigue: c.fatigue * (1 + 0.18 * strain),
    exposure: c.exposure,
    pose: c.pose,
    noise: c.noise,
    roll: c.limits.risk ? roll(s, u, c) : 1,
  }
}
export function begin(s, u, id, opts = {}) {
  const c = cards[id]
  if (!c || u.action) return false
  const reason = blocked(s, u, c, opts.prepaid)
  if (reason) {
    record(
      s,
      u,
      { id, chain: opts.chain || u.drill?.chain },
      'degrade',
      reason,
      '未启动，可改用' + cards[c.fallback].name,
    )
    return false
  }
  const a = (u.action = create(s, u, c, opts))
  record(s, u, a, 'action', a.reason || c.pre, '占用 ' + a.duration.toFixed(1) + ' 秒')
  cue(s, u, c)
  return true
}
function finish(s, u, outcome, reason) {
  const a = u.action,
    c = cards[a.id]
  a.ended = s.t
  a.outcome = outcome
  a.reason = reason
  a.fallback = c.fallback
  u.action = null
  u.lastAction = a
  if (outcome === 'done') {
    if (signals.has(a.id) && a.id !== 'bound' && a.id !== 'evade')
      record(s, u, a, 'success', reason, '动作完成')
  } else record(s, u, a, outcome, reason, c.fail + '，备选' + cards[c.fallback].name)
  return a
}
export function cancel(s, u, why = '改令') {
  return u.action ? finish(s, u, 'interrupt', why) : null
}
export function requestCancel(s, u, why = '改令') {
  if (!u.action || u.action.passive) return false
  u.action.stop = why
  return true
}
export function advance(s, u, dt = 0.1) {
  const a = u.action
  if (!a || a.passive) return null
  const c = cards[a.id],
    old = a.progress
  a.elapsed += dt
  a.progress = clamp((a.elapsed + 1e-9) / a.duration)
  const hard = u.n === 0 || u.disabled || u.wreck
  const why = blocked(s, u, c, a.prepaid)
  if (hard) return cancel(s, u, why)
  if (why) a.stop = why
  if (a.stop && (a.progress === 1 || c.breaks.some((p) => p > old && p <= a.progress)))
    return cancel(s, u, a.stop)
  if (a.progress < 1) return null
  if (c.limits.risk && a.roll < c.limits.risk * effort(s, u, c))
    return finish(s, u, 'fail', '操作失误 · ' + c.fail)
  return finish(s, u, 'done', a.reason)
}
export function mirror(s, u, id, progress = 0, reason = '') {
  const old = u.action
  if (!id && !old?.passive) return null
  if (old && (!old.passive || old.id !== id)) {
    if (old.passive) finish(s, u, 'done', old.reason)
    else cancel(s, u, reason || '转入保障任务')
  }
  if (!id || !cards[id]) return null
  if (!u.action) {
    const c = cards[id]
    u.action = create(s, u, c, { passive: true, reason, chain: u.service?.chain })
    record(s, u, u.action, 'action', reason || c.pre, '执行保障任务')
    cue(s, u, c)
  }
  u.action.progress = clamp(progress)
  u.action.elapsed = s.t - u.action.start
  if (reason) u.action.reason = reason
  return u.action
}
