import { armyStep } from './armyAI.js'
import { applyCourier, mountAccuracy, mountAccident } from './irregular.js'
import {
  initArmies,
  setupArmies,
  lineup,
  profile,
  policies,
  changePolicy,
  buildWorkshop,
  armyTick,
} from './armies.js'
import {
  advanceProgram,
  cancelProgram,
  fireCards,
  launchProgram,
  mortarCrew,
  pilotAvailable,
  preferSalvo,
  quoteProgram,
  recheckProgram,
  selectProgram,
} from './forceFire.js'
import { initEncounter, fieldStatus, encounterOutcome } from './encounter.js'
import { register, markProgress } from './operation.js'
import { issueKit, updateHandoffs, stopHandoff, returnPacks } from './kit.js'
import { faction, sections, equip, knowsRange, grenadier, crossingRisk } from './formations.js'
import { explanation, updateReadings } from './initiative.js'
import { traverse } from './approach.js'
import { serviceValue } from './opposition.js'
import {
  initStaff,
  queueCommand,
  lag,
  transmit,
  guide,
  upkeep,
  opposing,
  serviceAllowed,
  workIntent,
  current,
  levels,
  inSector,
  snapshot,
  note,
} from './command.js'
import { rateServices, missionWin, damageService } from './services.js'
import {
  initMembers,
  thinkMembers,
  memberAim,
  memberSight,
  memberShooter,
  memberFire,
  memberHit,
} from './individuals.js'
import { initWorks, submitWorks, updateWorks, runWork, damageWorks } from './works.js'
import {
  retargetGroups,
  initNodes,
  setPolicy,
  relayGain,
  serviceBase,
  controlPolicy,
  nextNode,
  updateNodes,
  runNodeWork,
  damageNodes,
} from './nodes.js'
import {
  kit,
  locked,
  tickAction,
  signature,
  sightRange,
  applyDrill,
  arm,
  feintFire,
  fired,
  posture,
  motionFactor,
  canFire,
} from './field.js'
import { begin, cancel, mirror, event, requestCancel } from './atoms.js'
import { initAtoms } from './atoms.js'
import { initTraces, updateTraces, leave } from './traces.js'
import { coordinateTeams } from './tactics.js'
import { drift, startSmoke, guidance, onLaunch, react, resolveImpact } from './reactions.js'
// Deterministic, local, fixed-clock simulation. No render or player visibility state is read here.
import { defaultPlan, teams } from './orders.js'
import { resupply, hasSupply } from './logistics.js'
import { makeMap } from './map.js'
import { Nav } from './nav.js'
import { closeEnemy, defend, unsafeHandoff } from './contact.js'
import { releaseApproach, suspendForContact, support, updateSupport } from './support.js'
import { balance as B, weapons, selectStrategic, selectTactic, selectPosture } from './doctrine.js'
const dt = 0.1,
  d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
  P = (x, z) => ({ x, z }),
  copy = (a) => P(a.x, a.z),
  clamp = (x, l = 0, h = 1) => Math.min(h, Math.max(l, x)),
  col = (s) => (s ? -1 : 1),
  vehicle = (u) => ['apc', 'tow', 'supply'].includes(u.role),
  live = (u) => u.n && !u.disabled && !u.wreck,
  supportRole = (u) => ['medic', 'engineer', 'tow', 'supply'].includes(u.role),
  fighter = (u) => ['rifle', 'reserve', 'apc'].includes(u.role),
  vanguard = (u) => fighter(u) || u.role === 'scout',
  pos = (s) => (s ? '东部' : '西部'),
  nameOf = {
    take: '夺取',
    hold: '坚守',
    recover: '回收',
    repair: '维修',
    capture: '缴获',
    recon: '侦察',
    withdraw: '撤退',
    auto: '自主',
    assault: '突击',
    flank: '包抄',
    smoke: '烟进',
    steady: '稳扎',
    free: '自主交战',
    careful: '谨慎交战',
    return: '仅还击',
    manual: '人工裁决',
    off: '禁止',
    combat: '战斗',
    medical: '后送',
    loot: '缴获',
  },
  options = {
    fire: '间瞄',
    reserve: '预备队',
    salvage: '缴获',
    forward: '工兵前出',
    relocate: '前移指挥所',
    fpv: 'FPV',
    priority: '优先',
    style: '操典',
    roe: '交战',
  },
  units = [
    // role, callsign, strength, depth, lane, load, ammo, vision
    ['rifle', '尖刀', 4, 35, 4, 0.34, 24, 27],
    ['rifle', '铁砧', 4, 37, -6, 0.33, 24, 27],
    ['scout', '夜枭', 2, 31, -2, 0.22, 14, 41],
    ['sniper', '苍鹰', 2, 39, -12, 0.37, 11, 42],
    ['mg', '雷鸣', 2, 39, 9, 0.48, 25, 31],
    ['at', '长矛', 2, 43, -4, 0.44, 9, 34],
    ['apc', '磐石', 1, 40, 0, 0, 22, 33],
    ['mortar', '冬雷', 2, 47, 14, 0.49, 9, 22],
    ['fpv', '游隼', 2, 45, -10, 0.35, 9, 24],
    ['medic', '白桦', 2, 44, 6, 0.27, 12, 22],
    ['engineer', '筑垒', 3, 39, 15, 0.42, 11, 23],
    ['tow', '铁索', 1, 48, 9, 0, 0, 20],
    ['reserve', '北风', 4, 48, -15, 0.34, 24, 27],
    ['supply', '驼铃', 1, 47, 3, 0, 0, 18],
    ['hq', '中继', 1, 49, -2, 0, 0, 25],
  ]
const reinforcements = [
  ['rifle', '长风', 5, 37, 23, 0.33, 22, 27],
  ['rifle', '霜刃', 5, 38, -23, 0.35, 22, 27],
  ['rifle', '赤松', 5, 43, 29, 0.36, 22, 27],
  ['mg', '苍雷', 4, 43, -31, 0.48, 23, 31],
  ['at', '游骑', 4, 45, 21, 0.44, 10, 34],
]
const active = (u) => (fighter(u) || ['scout', 'sniper', 'mg', 'at'].includes(u.role)) && live(u)
const defaults = { ammo: 180, parts: 6, med: 6, fuel: 20, shells: 5, drones: 2, smoke: 5 }
function dispatchLabel(p) {
  if (p.armyPolicy) return '资源调度 · ' + (policies[p.armyPolicy]?.[0] || '未知')
  if (p.construction) return '现场构筑 · 工单 ' + p.construction.length + ' 项'
  if (p.policy) {
    const { sequence, modes, doctrine, reserve, sop } = p.policy
    const name = {
      maneuver: '机动',
      fortify: '固守',
      fire: '火力',
      preserve: '保全',
      take: '夺取',
      block: '封锁',
      drop: '放弃',
      auto: '自主',
      hold: '留守',
      safe: '安全优先',
      field: '就地抢通',
    }
    const sites = [...(sequence || 'ABC')]
      .filter((k) => modes?.[k])
      .map((k) => name[modes[k]] + k)
      .join(' → ')
    return [
      '节点重排',
      sites || sequence,
      name[doctrine],
      sop && '规程 ' + name[sop],
      reserve && '预备队 ' + (name[reserve] || reserve),
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (p.plan) {
    const edits = (p.plan.groups || [])
      .filter((g) => g.goal && !g.auto)
      .map(
        (g) =>
          g.name +
          ' ' +
          (nameOf[g.mission] || '移动') +
          ' ' +
          Math.round(g.goal.x) +
          ' / ' +
          Math.round(g.goal.z) +
          ' · ' +
          (g.route?.length || 0) +
          ' 个途经点',
      )
    return (
      '更新战术编组与行进路线' +
      (edits.length ? ' · ' + edits.join('，') : '') +
      (p.plan.works?.length ? ' · 工事 ' + p.plan.works.length + ' 项' : '')
    )
  }
  const ls = p.mission
    ? [
        nameOf[p.mission] +
          (p.goal && p.mission !== 'withdraw'
            ? ' (' + Math.round(p.goal.x) + ',' + Math.round(p.goal.z) + ')'
            : ''),
      ]
    : []
  if (p.group)
    ls.push(
      teams.find((t) => t.key === p.group)?.name ||
        { vanguard: '前锋', support: '支援', all: '全队' }[p.group],
    )
  if (p.window != null) ls.push(p.window ? '时限 ' + p.window + ' 秒' : '持续执行')
  for (const [k, v] of Object.entries(p))
    if (options[k]) ls.push(options[k] + (nameOf[v] || (v ? '开放' : '关闭')))
  return ls.slice(0, 3).join(' · ') || '调整任务范围'
}
const initSide = (f) => [f(0), f(1)]
export class Sim {
  constructor({
    redArmy,
    blueArmy,
    redPack,
    bluePack,
    carriedStock,
    tankHealth = 1,
    missionTie = false,
    mode = 'nodes',
    redKit = 'standard',
    blueKit = 'standard',
    redForce = 'field',
    blueForce = redArmy || blueArmy ? 'field' : 'ridge',
    difficulty = 'training',
    budget = 'normal',
    mission = 'normal',
    assist = false,
    theater = 'village',
    scale = 'standard',
    sequence = 'ABC',
    policy = null,
    climate = 'mixed',
    operation = false,
    roll = [],
    serial = 0,
    baseSeed = 337,
    stage = 0,
    seed = 123,
    doctrine = 'maneuver',
    resources = {},
    strength = 1,
    experience = 0,
    intel = 0,
    armor = 1,
    secondArmor = 0,
    hqHealth = 1,
    morale = 0.9,
  } = {}) {
    this.missionTie = missionTie
    this.operation = operation
    this.mode = !operation && mode === 'field' ? 'field' : 'nodes'
    this.forces = [redForce, blueForce]
    this.packs = redKit === 'ammo' || blueKit === 'ammo'
    this.seed = seed >>> 0
    this.rand = this.seed
    this.stage = stage
    this.climate = climate
    this.t = 0
    this.tick = 0
    this.theater = theater
    this.scale = scale
    this.prioritySequence = [...sequence].sort().join('') === 'ABC' ? sequence : 'ABC'
    this.limit = 540
    this.secureTime = 0
    this.result = null
    this.map = makeMap(stage, theater)
    this.units = []
    this.smokes = []
    this.casualties = []
    this.craters = []
    this.effects = []
    this.logs = []
    const river = theater === 'river'
    const names =
      this.map.sites ??
      (river
        ? [
            [0, 0, '中央大桥'],
            [20, -27, '北岸泵站'],
            [23, 27, '南岸船坞'],
          ]
        : [
            [0, 0, '桥头路口'],
            [18, -19, '北侧粮站'],
            [22, 20, '南线货场'],
          ])
    this.objectives = names.map(([x, z, name], i) => ({
      code: 'ABC'[i],
      x,
      z,
      name,

      taken: false,
      friendly: 0,
      enemy: 0,
    }))
    this.objective = this.objectives[0]
    const span = river ? 76 : 66
    this.bases = [P(-span, 0), P(span, 0)]
    this.zones = initSide((s) => ({ x: -col(s) * (river ? 78 : 73), z: 0, w: river ? 80 : 94, d: 156 }))
    this.doctrine = [doctrine, this.mode === 'field' ? 'maneuver' : ['fortify', 'maneuver', 'fire'][stage]]
    this.intel = [[], []]
    this.queue = []
    this.hazards = []
    initStaff(this, { difficulty, budget, mission: this.mode === 'field' ? 'normal' : mission, assist })
    this.scenario.mode = this.mode
    const rival = levels[this.scenario.difficulty]
    this.requests = []
    this.impacts = []
    this.sequence = 1000
    this.resources = [
      { ...defaults, ...resources },
      { ...defaults, drones: stage >= 2 ? 2 : 1, shells: stage ? 3 : 2 },
    ]
    this.stats = initSide(() => ({
      killed: 0,
      wounded: 0,
      evacuated: 0,
      captured: 0,
      repaired: 0,
      loot: 0,
      deliveries: 0,
      deliveredAmmo: 0,
      deliveredFuel: 0,
      shots: 0,
      jams: 0,
      rushHits: 0,
      grenades: 0,
      plateHits: 0,
      sharedAmmo: 0,
      kills: 0,
    }))
    this.command = initSide(() => ({
      link: 1,
      morale: 1,
      press: 0,
      contact: 0,
      retry: 0,
      fireReady: 9,
      smokeReady: 0,
      droneReady: 4,
      retreat: null,
      staged: false,
      ew: false,
    }))
    if (this.scenario.difficulty === 'hard') this.resources[1] = { ...defaults }
    this.orders = initSide((s) => ({
      goal: copy(this.objective),
      mission: 'take',
      style: 'auto',
      roe: 'free',
      fire: 'auto',
      priority: this.doctrine[s] === 'preserve' ? 'medical' : 'combat',
      reserve: false,
      salvage: true,
      forward: true,
      fpv: true,
      relocate: false,
      group: 'all',
      window: 0,
    }))
    initArmies(this, { redArmy, blueArmy, redPack, bluePack, carriedStock, resources })
    this.sectors = initSide((s) => ({ vanguard: { ...this.orders[s] }, support: { ...this.orders[s] } }))
    this.nav = new Nav(this)
    for (let s = 0; s < 2; s++) {
      const standard = !!this.armies && this.scenario.difficulty !== 'training'
      const army = s && standard ? 1 : s ? clamp(rival.army + 0.08 * stage) : clamp(strength, 0.45, 1)
      const roster = lineup(
        this,
        s,
        (scale === 'large' ? units.concat(reinforcements) : units).concat(sections),
      )
      // Hard is deliberately a visible larger arcade opponent roster, not
      // hidden hit-rate modifiers or reinforcement spawning during play.
      if (s && this.mode === 'field' && this.scenario.difficulty === 'hard') {
        roster.push(['rifle', '蓝峰', 4, 43, -34, 0.34, 24, 27], ['reserve', '蓝湾', 4, 48, 34, 0.34, 24, 27])
      }
      for (const [i, t] of roster.entries()) {
        let [role, name, n, x, z, load, ammo, sight] = t
        let pos = P(-col(s) * (x + span - 47), z * col(s))
        if (this.armies && !t[8] && role === 'rifle') {
          const faction = this.armies[s].id
          const offset = faction === 'irregular' ? 5 : faction === 'barrage' ? 2 : -2
          pos.x += col(s) * offset
          if (faction === 'irregular') pos.z += Math.sign(pos.z) * 4
        }
        // Active defenders cover all three sectors at the beginning. No unit is spawned on capture.
        const post =
          this.mode !== 'field' && s && !t[8] && (!this.armies || role === 'rifle' || role === 'scout')
            ? { 0: 1, 1: 2, 2: 0, 15: 1, 16: 2, 17: 0 }[i]
            : null
        if (post != null) {
          const site = this.objectives[post]
          pos = P(site.x + (i < 15 ? 5 : 7), site.z + (i < 15 ? -1.5 : 2))
        }
        const p = this.nav.free(pos, ['apc', 'tow', 'supply'].includes(role) ? 1.76 : 0.55)
        let count = n > 2 ? Math.max(2, Math.round(n * army)) : n
        const u = this.spawn(s, role, name, p, count, load, ammo, sight)
        u.lane = z * col(s)
        u.slot = i
        u.post = post
        if (post != null) u.defense = copy(this.objectives[post])
        u.origin = copy(p)
        u.morale =
          s && standard
            ? 0.9
            : s
              ? this.mode === 'field' && this.scenario.difficulty === 'hard'
                ? 0.9
                : 0.83
              : clamp(morale, 0.3, 1)
        u.training = s && standard ? 1 : s ? rival.training + stage * 0.04 : 1 + experience * 0.18
        equip(u, this.forces[s], t[8])
        issueKit(this, u, s ? blueKit : redKit)
        if (role === 'hq') u.hp = s ? 100 : Math.max(18, hqHealth * 100)
        if (role === 'apc') {
          u.hp = s && standard ? 100 : s ? Math.min(100, rival.armor + stage * 14) : Math.max(5, armor * 100)
          if (u.hp < 18) {
            u.disabled = true
            u.n = 0
            u.state = '等待抢修'
          }
        }
      }
      if (this.armies ? this.armies[s].id === 'regular' : this.mode === 'field') {
        const a = this.spawn(
          s,
          'apc',
          '山岳',
          this.nav.free(P(this.bases[s].x, s ? 17 : -17), 1.76),
          1,
          0,
          22,
          33,
        )
        Object.assign(a, {
          variant: 'tank',
          equipment: '重型装甲单位',
          origin: copy(a),
          lane: s ? 17 : -17,
          slot: roster.length,
          hp: s ? rival.armor : 100,
          training: s ? rival.training : 1,
        })
        if (this.armies)
          Object.assign(a, {
            n: 0,
            staging: true,
            hp: s ? (standard ? 100 : rival.armor) : Math.max(5, tankHealth * 100),
            training: s && !standard ? rival.training : 1,
            state: '梯队待命',
            tradeName: '主战坦克',
            equipment: '车间整备 · 主战坦克',
          })
      }
      if (!s && secondArmor > 0) {
        const a = this.spawn(s, 'apc', '玄武', this.nav.free(P(-span - 4, 4), 1.76), 1, 0, 12, 32)
        a.training = 0.77
        a.hp = 100 * secondArmor
        a.lane = 5
      }
    }
    const salvage = river
      ? [
          [1, -25, 6, false],
          [1, 15, -29, false],
          [1, 31, -3, true],
          [0, -47, 23, true],
          [0, -14, 19, true],
          [1, 36, 28, true],
        ]
      : [
          [1, -16, 6, false],
          [1, 1, -5, false],
          [1, 18, -5, true],
          [0, -31, 9, true],
          [0, -9, 21, true],
          [1, 30, 15, true],
        ]
    for (const [s, x, z, burn] of salvage) {
      const u = this.spawn(s, 'apc', burn ? '焦骸' : '遗弃步战车', this.nav.free(P(x, z), 1.72), 0, 0, 0, 0)
      Object.assign(u, {
        wreck: burn,
        disabled: !burn,
        abandoned: true,
        hp: burn ? 0 : 19,
        yaw: this.rng() * 6,
        state: burn ? '烧毁' : '待检查',
        maxN: 1,
      })
    }
    if (intel > 0) {
      for (const u of this.units.filter((u) => u.side && live(u)).slice(0, Math.ceil(intel * 7)))
        this.report(0, u, '战前侦察', clamp(0.5 + intel * 0.28), 2)
    }
    this.nav.update()
    initWorks(this)
    initNodes(this, policy)
    // Both are ordinary node SOPs available in the player's policy editor.
    // Blue accepts the risks of local takeover until a cautious plan arrives.
    this.network[1].policy.sop = 'field'
    setupArmies(this, policy)
    this.plans = initSide((s) => defaultPlan(this, s))
    for (const s of [0, 1]) this.applyPlan(this.plans[s], s, true)
    if (operation) register(this, roll, serial, baseSeed)
    initAtoms(this)
    initTraces(this)
    if (this.mode === 'field') {
      initEncounter(this)
      this.log(0, '野战遭遇 · 地标仅供定位，双方按剩余可行动战斗组比例结算', 1)
    } else {
      setPolicy(this, 0, this.network[0].policy, true)
      this.log(0, '任务下达 · 清剿、排爆、修复、警戒、接网，可随时重排节点', 1)
    }
  }
  spawn(side, role, name, p, n, load, ammo, sight) {
    const u = {
      id: this.units.length + 1,
      side,
      role,
      name,
      ...p,
      n,
      maxN: n,
      load,
      ammo,
      maxAmmo: ammo,
      sight,
      slot: 0,
      lane: 0,
      hp: 100,
      yaw: Math.PI * 0.5 * col(side),
      moving: false,
      firing: false,
      disabled: false,
      wreck: false,
      abandoned: false,
      state: '集结',
      reason: '等待战术编组',
      tier: '正常',
      link: 1,
      morale: 0.9,
      fatigue: 0,
      suppression: 0,
      cover: 0,
      path: [],
      replan: '初始部署',
      targetId: null,
      carry: null,
      cargo: 0,
      towId: null,
      work: 0,
      training: 1,
      seen: [],
      nextFire: 1 + this.rng() * 2,
      flash: 0,
      lastHit: -99,
      lastContact: -99,
      lastShift: -99,
      nextPlan: 0,
      lastTier: -99,
      posture: 'idle',
      cool: 0,
      seenTime: 0,
      local: null,
    }
    if (role === 'supply') Object.assign(u, { supplyAmmo: 0, supplyFuel: 0, deliveryId: null, transfer: 0 })
    if (role === 'apc') u.fuel = 6
    kit(u)
    this.units.push(u)
    return u
  }
  groupFor(u) {
    const groups = this.plans?.[u.side]?.groups
    if (!groups) return this.orders?.[u.side] || {}
    const group = groups.find((g) => g.key === u.groupKey)
    if (u.legacy) return this.sectors[u.side][u.legacy]
    return group || groups[supportRole(u) || u.role === 'hq' ? 3 : 0]
  }
  // Read-only preview. Reserve each unit's footprint, keeping all deployed
  // centres inside the marked zone even when the assembly point is obstructed.
  preview(plan, s = 0) {
    const result = [],
      zone = this.zones[s]
    const inside = (p, r = 0) =>
      Math.abs(p.x - zone.x) <= zone.w / 2 - r && Math.abs(p.z - zone.z) <= zone.d / 2 - r
    for (const g of plan.groups.slice().sort((a, b) => Number(!!a.start) - Number(!!b.start))) {
      for (const id of g.ids) {
        const u = this.units[id - 1]
        if (!u || u.side !== s || u.wreck || u.abandoned || result.some((v) => v.id === id)) continue
        if (this.tick || !g.start) {
          result.push({ id, ...copy(this.tick ? u : u.origin || u) })
          continue
        }
        const r = vehicle(u) ? 1.65 : 0.62,
          c = g.start
        const x = clamp(c.x, zone.x - zone.w / 2 + r, zone.x + zone.w / 2 - r),
          z = clamp(c.z, zone.z - zone.d / 2 + r, zone.z + zone.d / 2 - r)
        let placed = null
        for (let i = 0; i < 480; i++) {
          const angle = i * 2.39996 + id * 0.47,
            distance = 1.94 * Math.sqrt(i)
          const p = P(x + Math.cos(angle) * distance, z + Math.sin(angle) * distance)
          if (!inside(p, r) || !this.nav.clear(p, p, r)) continue
          if (result.some((v) => d(p, v) < r + (vehicle(this.units[v.id - 1]) ? 1.65 : 1.12))) continue
          placed = p
          break
        }
        result.push({ id, ...(placed || copy(u.origin || u)) })
      }
    }
    return result
  }
  deploy(plan, s = 0) {
    if (this.tick) return false
    this.applyPlan(plan, s, true)
    this.nav.nextHeat = -1
    this.nav.update()
    this.log(
      s,
      '部署生效 · 已分配 ' + this.plans[s].groups.filter((g) => g.ids.length).length + ' 个任务编组',
      1,
    )
    return true
  }
  resetRoute(u) {
    if (u.handoff || u.receiving) stopHandoff(this, u, '任务路线改变')
    Object.assign(u, {
      path: [],
      waypoint: null,
      wayIndex: 0,
      rounded: false,
      nextPlan: 0,
      endpoint: null,
      defense: null,
      legacy: null,
    })
    if (u.action && !u.action.passive) requestCancel(this, u, '任务路线改变')
    this.nav.route.delete(u)
  }
  routePoint(u, g) {
    if (!g.route || g.mission === 'withdraw') return null
    while (u.wayIndex < g.route.length) {
      const p = this.nav.free(g.route[u.wayIndex], vehicle(u) ? 1.56 : 0.4)
      if (d(u, p) > (vehicle(u) ? 2.4 : 1.65)) return p
      u.wayIndex++
    }
    return null
  }
  reintegrate(u) {
    if (!this.plans) return
    for (const p of this.plans) for (const g of p.groups) g.ids = g.ids.filter((id) => id !== u.id)
    const g = this.plans[u.side].groups[supportRole(u) ? 3 : 0]
    g.ids.push(u.id)
    u.groupKey = g.key
    this.resetRoute(u)
    u.wayIndex = g.route.length
    u.departure = 0
    u.post = null
    if (u.role === 'supply') u.deliveryId = null
  }
  applyPlan(plan, s, initial = false) {
    const groups = structuredClone(plan.groups)
    const assigned = new Set()
    const previous = this.plans[s]
    const policy = this.network[s].policy
    if (!s && this.mode !== 'field')
      retargetGroups(
        this,
        s,
        groups.filter((g) => g.auto && g.goal),
        policy,
        policy,
      )
    for (const g of groups) {
      if (g.mission === 'withdraw') {
        g.mission = 'take'
        g.auto = true
        g.goal = copy(this.nextSite(s))
      }
      g.ids = g.ids.filter((id) => {
        const u = this.units[id - 1]
        if (assigned.has(id) || !u || u.side !== s || u.abandoned || u.wreck) return false
        assigned.add(id)
        return true
      })
      g.route = (g.route || []).slice(0, 8).map(copy)
      g.auto = g.auto !== false && g.mission === 'take'
      g.goal = copy(g.goal || this.objective)
      g.delay = clamp(g.delay || 0, 0, 120)
    }
    for (const u of this.units) {
      if (u.side !== s || assigned.has(u.id) || u.wreck || u.abandoned || !live(u)) continue
      const g = groups.find((g) => g.key === u.groupKey) || groups[0]
      g.ids.push(u.id)
    }
    this.plans[s] = { groups }
    if (plan.works) submitWorks(this, s, plan.works)
    if (initial) {
      for (const p of this.preview({ groups }, s)) Object.assign(this.units[p.id - 1], copy(p))
    }
    for (const g of groups) {
      const old = previous.groups.find((o) => o.key === g.key)
      const routeChange = !old || JSON.stringify(g.route) !== JSON.stringify(old.route)
      for (const id of g.ids) {
        const u = this.units[id - 1]
        const changed = initial || u.groupKey !== g.key || routeChange || u.legacy
        if (changed) this.resetRoute(u)
        else if (d(old.goal, g.goal) > 0.01 || old.style !== g.style || g.mission !== old.mission) {
          Object.assign(u, { nextPlan: 0, rounded: false, waypoint: null, endpoint: null })
        }
        if (initial || changed || old.delay !== g.delay) {
          u.departure = initial
            ? g.delay
            : old?.delay !== g.delay
              ? this.t + g.delay
              : Math.max(this.t, u.departure || 0)
          u.nextPlan = 0
        }
        u.groupKey = g.key
      }
    }
    if (initial) for (const u of this.units) if (u.side === s) initMembers(this, u)
    const lead = groups.find((g) => g.ids.length) || groups[0]
    this.command[s].retreat = null
    Object.assign(this.orders[s], {
      mission: lead.mission,
      goal: copy(lead.goal),
      style: lead.style,
      group: 'all',
      window: 0,
    })
  }
  redirect(p, s) {
    const order = this.orders[s],
      cmd = this.command[s]
    if (cmd.retreat != null && (p.goal || p.mission) && p.mission !== 'withdraw') {
      for (const g of this.plans[s].groups)
        if (g.mission === 'withdraw')
          Object.assign(g, { mission: 'take', auto: true, goal: copy(this.nextSite(s)) })
      order.mission = 'take'
    }
    const tasked = p.mission || p.goal || p.window != null
    if (p.relocate != null)
      for (const u of this.units) if (u.side === s && u.role === 'hq') u.relayPosition = null
    if (p.reserve != null) {
      cmd.reserveOverride = true
      this.network[s].policy.reserve = p.reserve ? 'auto' : 'hold'
    }
    Object.assign(order, p)
    if (order.mission === 'withdraw') order.group = 'all'
    if (tasked) {
      for (const [k, sector] of Object.entries(this.sectors[s])) {
        if (order.group !== k) continue
        Object.assign(sector, {
          goal: copy(order.goal),
          mission: order.mission,
          style: order.style,
          until: order.window ? this.t + order.window : 0,
        })
      }
      cmd.retreat = order.mission === 'withdraw' ? this.t : null
    }
    for (const g of this.plans[s].groups) {
      if (order.group !== 'all' && g.key !== order.group) continue
      if (p.style) g.style = p.style
      if (!tasked) continue
      if (p.goal || p.mission) {
        if (p.goal) g.goal = copy(p.goal)
        if (p.mission) g.mission = p.mission
        if (!p.mission && g.mission === 'withdraw') g.mission = 'take'
        if (p.goal) g.auto = p.auto ?? false
        if (g.mission !== 'take') g.auto = false
        if (p.goal || g.mission === 'withdraw') {
          g.route = []
          g.delay = 0
          for (const id of g.ids) {
            const u = this.units[id - 1]
            this.resetRoute(u)
            u.departure = 0
          }
        }
      }
      g.window = p.window ?? g.window ?? 0
      g.until = g.window ? this.t + g.window : 0
    }
    for (const u of this.units) {
      if (u.side !== s) continue
      if (tasked && order.group === (vanguard(u) ? 'vanguard' : 'support')) {
        this.resetRoute(u)
        u.legacy = order.group
      }
      u.nextPlan = 0
      u.endpoint = null
    }
  }
  rng() {
    let x = (this.rand = (Math.imul(this.rand, 1664525) + 1013904223) >>> 0)
    return x / 4294967296
  }
  log(side, text, level = 0) {
    this.logs.push({ t: this.t, side, text, level })
  }
  fx(type, from, to = from, side = 0) {
    this.effects.push({ type, x: from.x, z: from.z, tx: to.x, tz: to.z, side, t: this.t, fromId: from.id })
  }
  bandwidth(s) {
    if (this.band[s] < 1) return false
    this.band[s]--
    return true
  }
  releaseApproach(u) {
    releaseApproach(this, u)
  }
  estimate(s = 0) {
    const cmd = this.command[s],
      time = B.order.nominal + lag(this, s) + B.order.delay * (1 - cmd.link) + 1.5 * (1 - cmd.morale)
    const last = this.queue.filter((q) => q.side === s).at(-1),
      eta = Math.max(this.t + time, (last?.eta || -1) + 0.8)
    return eta
  }
  order(patch, s = 0) {
    const eta = this.estimate(s)
    const meta = queueCommand(this, s, patch, dispatchLabel(patch))
    this.queue.push({ eta, side: s, ...meta, patch: structuredClone(patch), sent: this.t })
    this.log(s, '命令在途 · ' + meta.text + ' / ' + (eta - this.t).toFixed(1) + ' 秒')
  }
  resolve(id, approved) {
    const req = this.requests.find((r) => r.id === id)
    if (!req || req.decision != null) return
    req.decision = !!approved
    req.ready = this.t + 0.6 + lag(this, req.side) + (1 - this.command[req.side].link) * 2
    note(
      this,
      req.side,
      '确认',
      approved ? '批准火力' : '否决火力',
      req.text,
      '仍需安全复核',
      null,
      req.chain,
      true,
    )
    this.log(req.side, (approved ? '批准' : '否决') + ' · ' + req.text)
  }
  deliver() {
    const waiting = [false, false]
    for (const q of this.queue) {
      if (waiting[q.side]) continue
      if (q.eta > this.t) {
        waiting[q.side] = true
        continue
      }
      const s = q.side
      if (!transmit(this, q)) {
        if (!q.done) waiting[s] = true
        continue
      }
      if (q.patch.directive) {
        q.done = true
        continue
      }
      const p = q.patch
      if (
        p.plan &&
        ['auto', 'safe', 'field'].includes(p.plan.sop) &&
        p.plan.sop !== this.network[s].policy.sop
      ) {
        this.network[s].policy.sop = p.plan.sop
        note(
          this,
          s,
          '协同',
          '节点规程 · ' + (p.plan.sop === 'field' ? '就地抢通' : '等待工兵'),
          p.plan.sop === 'field' ? '条件允许，恢复机会推进' : '保障承压，保护作业人员',
          p.plan.sop === 'field' ? '允许现场步兵接替' : '排险与恢复改由工兵接手',
        )
      }
      if (p.plan && s) {
        for (const g of p.plan.groups)
          for (const id of g.ids) {
            const u = this.units[id - 1]
            if (u.side !== s || !live(u)) continue
            if (u.link < 0.31) {
              u.defense ??= copy(this.groupFor(u).goal)
              continue
            }
            u.defense = null
            u.pressForward =
              (u.role === 'mg' || u.role === 'at') && u.ammo > 2 && u.morale > 0.44 && !u.resting
          }
        this.command[s].pressure = true
        if (this.staff[s].operations) this.staff[s].operations.liveFront = this.staff[s].operations.front
      }
      if (p.armyPolicy) changePolicy(this, s, p.armyPolicy)
      else if (p.construction) submitWorks(this, s, p.construction)
      else if (p.policy && this.mode !== 'field') setPolicy(this, s, p.policy)
      else if (p.policy) {
        /* landmark-only mode ignores node orders */
      } else if (p.plan) this.applyPlan(p.plan, s)
      else this.redirect(p, s)
      this.log(s, '已确认 · ' + q.text + ' / 延迟 ' + (this.t - q.sent).toFixed(1) + ' 秒', 1)
      q.done = true
    }
    this.queue = this.queue.filter((q) => !q.done)
    for (const s of [0, 1]) {
      for (const group of this.plans[s].groups) {
        if (group.until && this.t >= group.until) {
          Object.assign(group, {
            until: 0,
            window: 0,
            auto: true,
            mission: 'take',
            route: [],
            goal: copy(this.nextSite(s)),
          })
          this.log(s, group.name + '任务窗口结束 · 回归自主行动')
          for (const id of group.ids) this.resetRoute(this.units[id - 1])
          if (!this.plans[s].groups.some((g) => g.until))
            Object.assign(this.orders[s], { window: 0, mission: 'take', goal: copy(group.goal) })
        }
      }
      for (const sector of Object.values(this.sectors[s])) {
        if (sector.until && this.t >= sector.until) {
          sector.until = 0
          sector.mission = 'take'
          sector.goal = copy(this.objective)
          if (!Object.values(this.sectors[s]).some((k) => k.until))
            Object.assign(this.orders[s], { window: 0, mission: 'take', goal: sector.goal })
          this.log(s, '任务窗口结束 · 回归主目标')
        }
      }
    }
  }
  report(s, u, source, confidence, error = 0) {
    let e = this.intel[s].find((a) => a.id === u.id)
    if (!e) {
      e = { id: u.id }
      this.intel[s].push(e)
    }
    if (e.time === this.t && e.confidence > confidence) return
    const memory = this.staff[s].knowledge.seen
    const prev = memory[u.id]
    if (!prev || this.t - prev.time >= 4)
      memory[u.id] = { time: this.t, visits: !prev || this.t - prev.time > 28 ? 1 : prev.visits + 1 }
    // Only observations of visible work are reported. A unit's intended
    // route, ammunition, commander inputs and service destination are private.
    e.activity =
      confidence < 0.59
        ? null
        : u.deployed && u.role === 'hq'
          ? '中继'
          : u.carry
            ? '接应'
            : u.role === 'supply' && ['reload', 'unload', 'deliver'].includes(u.task)
              ? '转运'
              : u.role === 'engineer' && (u.job || u.work > 0)
                ? '工程'
                : u.state === '节点封锁' || u.action?.id === 'guard' || u.state === '据点警戒'
                  ? '警戒'
                  : null
    Object.assign(e, {
      ...P(
        u.x + (error ? this.rng() * error - error / 2 : 0),
        u.z + (error ? this.rng() * error - error / 2 : 0),
      ),
      time: this.t,
      source,
      confidence,
      initial: confidence,
      role: u.role,
      disabled: u.disabled || u.wreck,
    })
  }
  sense(s) {
    const cmd = this.command[s],
      friends = this.units.filter((u) => u.side === s && live(u)),
      hq = friends.find((u) => u.role === 'hq'),
      o = this.orders[s]
    const contacts = this.units.filter(
      (u) => !u.transit && u.side !== s && (live(u) || u.disabled || u.wreck),
    )
    this.intel[s] = this.intel[s].filter((e) => {
      e.confidence = clamp(e.initial - (this.t - e.time) * B.watch.decay)
      return e.confidence > 0.04 && this.t - e.time < B.watch.expiry
    })
    let strength = 0,
      signal = 0,
      resolve = 0
    const staff = this.staff[s]
    // Temporary repeaters are observed as stationary installations. Their
    // reports are separate from the unit roster and expire without updates.
    const observedPatients = (staff.knowledge.patients = staff.knowledge.patients.filter(
      (v) => this.t - v.time < 1,
    ))
    const patients = this.casualties.filter((v) => v.side !== s && !v.dead && !v.carrierId && !v.evacuated)
    const relayReports = (staff.knowledge.posts = staff.knowledge.posts.filter((e) => this.t - e.time < 6))
    const noisy = this.staff[1 - s].ew || (this.t > 30 && this.t % 78 < 57 && this.t % 78 >= 30)
    if (noisy !== cmd.ew) {
      cmd.ew = noisy
      this.log(s, noisy ? '出现电磁干扰 · 前移中继可改善链路' : '干扰衰减 · 恢复数据同步', noisy ? 1 : 0)
    }
    const booster = friends.find(
      (v) =>
        v.trade === 'signaller' &&
        v.cellPower > 0 &&
        !v.transit &&
        !v.carry &&
        !v.moving &&
        v.suppression < 0.45 &&
        v.link > 0.32 &&
        !v.manual &&
        !staff.quiet &&
        hq,
    )
    if (booster) {
      booster.cellPower = Math.max(0, booster.cellPower - 0.5)
      if (this.tick % 40 === 0) leave(this, booster, 'radio')
    }
    const doctr = this.doctrine[s]
    for (const u of friends) {
      if (u.transit) {
        u.link = 0.08
        u.seen = []
        strength += fighter(u) ? u.n : 0
        signal += u.link
        resolve += u.morale
        continue
      }
      const dist = hq ? d(hq, u) : 100
      u.link = hq
        ? clamp(
            1.12 -
              (dist / B.link.radius) * 0.86 -
              (noisy && this.objectives.some((site) => d(u, site) < B.link.jamRadius)
                ? B.link.jamStrength
                : 0) -
              0.2 * (1 - hq.hp / 100) -
              (hq.moving ? 0.09 : 0) -
              hq.suppression * 0.2,
            0.08,
            1,
          )
        : B.link.noNode
      if (hq) {
        const terrain = d(hq, u) > 17 && !this.nav.los(hq, u, true)
        u.link = clamp(
          u.link - (hq.deployed ? 0 : 0.105) - (terrain ? 0.047 : 0) - Math.max(0, 0.6 - u.morale) * 0.2,
          0.08,
          1,
        )
      }
      u.link = clamp(
        u.link +
          (booster && booster !== u && d(u, booster) < 25 && this.nav.los(u, booster, true) ? 0.12 : 0) +
          relayGain(this, u) * (this.armies ? profile(this.armies[s].id).link : 1) -
          (u.manual ? 0 : staff.pressure * 0.18) -
          (staff.quiet ? 0.31 : 0),
        0.08,
        1,
      )
      applyCourier(this, u)
      if (staff.pressure > 0.38 && !u.directive)
        u.morale = clamp(u.morale - 0.002 * staff.pressure, 0.1, 0.99)
      strength += fighter(u) ? u.n : 0
      signal += u.link
      resolve += u.morale
      u.seen = []
      u.peeking = u.action?.id === 'peek'
      u.peekOrigin = u.peeking ? u.action.point : null
      const range = sightRange(this, u)
      let broadcast = false
      for (const target of contacts) {
        const r = d(u, target)
        if (
          (r > range * signature(target) ||
            (!this.nav.los(u, target) && (!u.peekOrigin || !this.nav.los(u.peekOrigin, target)))) &&
          !memberSight(this, u, target, range * signature(target))
        )
          continue
        if (live(target)) u.seen.push(target.id)
        if (u.manual || staff.quiet || u.link < B.link.sync || u.suppression > 0.83 || u.morale < 0.24)
          continue
        broadcast = true
        const conf = clamp(0.86 + 0.2 * u.link - (0.24 * r) / range + (u.role === 'scout' ? 0.17 : 0))
        this.report(
          s,
          target,
          u.name,
          clamp(
            conf +
              (current(this, u)?.kind === 'probe' ? 0.14 : 0) -
              staff.pressure * 0.14 -
              (noisy ? 0.055 : 0),
          ),
        )
      }
      if (!u.manual && !staff.quiet && u.link >= B.link.sync && u.suppression < 0.6 && u.morale > 0.3) {
        // Wounded personnel supply evidence of a stalled handover, never a gun target.
        for (const patient of patients) {
          if (d(u, patient) > Math.min(14, range * 0.63) || !this.nav.los(u, patient)) continue
          let seen = observedPatients.find((v) => v.id === patient.id)
          if (!seen) observedPatients.push((seen = { id: patient.id, role: 'patient' }))
          Object.assign(seen, copy(patient), {
            time: this.t,
            confidence: clamp(0.54 + u.link * 0.31 - (noisy ? 0.13 : 0)),
            source: u.name,
          })
        }
        for (const post of this.staff[1 - s].posts) {
          if (
            !post.id ||
            post.until <= this.t ||
            d(u, post) > Math.min(17, range * 0.75) ||
            !this.nav.los(u, post)
          )
            continue
          const confidence = clamp(0.61 + 0.28 * u.link - staff.pressure * 0.14 - (noisy ? 0.1 : 0))
          let e = relayReports.find((e) => e.id === post.id)
          if (!e) relayReports.push((e = { id: post.id, role: 'relay', activity: '中继', ...copy(post) }))
          if (e.time !== this.t || confidence > e.confidence)
            Object.assign(e, { confidence, time: this.t, source: u.name })
          broadcast = true
        }
      }
      if (broadcast && u.seen.length) leave(this, u, 'radio')
      if (u.seen.length) {
        u.lastContact = this.t
        if (broadcast) {
          if (!cmd.contact || this.t - cmd.contact > 17)
            this.log(s, u.name + '报点 · 目视 ' + u.seen.length + ' 支敌军，协同网更新', 1)
          cmd.contact = this.t
        }
      }
      const tier =
        u.morale < B.morale.panic / 100 || u.suppression > 0.82
          ? '自保'
          : !u.directive && staff.pressure > 0.75
            ? '保守'
            : !u.directive && staff.pressure > 0.4
              ? '犹豫'
              : u.link < B.link.fallback ||
                  u.morale < B.morale.cautious / 100 ||
                  u.fatigue > 0.78 ||
                  u.suppression > 0.52
                ? '保守'
                : '正常'
      u.degrade =
        !u.directive && staff.pressure > 0.4
          ? '指挥负荷高'
          : u.link < B.link.fallback
            ? '中继弱'
            : u.suppression > 0.52
              ? '火力压制'
              : u.fatigue > 0.78
                ? '疲劳'
                : u.morale < 0.53
                  ? '士气低'
                  : '链路稳定'
      if (tier !== u.tier && this.t - u.lastTier > 4) {
        event(
          this,
          u,
          'tier',
          u.tier + ' → ' + tier,
          u.degrade,
          '通信 ' + Math.round(u.link * 100) + '% · 士气 ' + Math.round(u.morale * 100) + '%',
          u.drill?.chain,
        )
        u.tier = tier
        u.lastTier = this.t
        if (tier !== '正常') this.log(s, u.name + '转入' + tier + ' · ' + u.degrade, tier === '自保' ? 1 : 0)
      }
    }
    Object.assign(cmd, {
      link: signal / Math.max(1, friends.length),
      morale: resolve / Math.max(1, friends.length),
      strength,
    })
    // Only a surviving, linked operator can fuse a drone pass. Cloud and electronic jamming shorten range.
    const op = friends.find((u) => u.role === 'fpv' && u.link > 0.49 && u.suppression < 0.5)
    if (
      op &&
      !op.manual &&
      !staff.quiet &&
      o.fpv &&
      this.resources[s].drones > 0 &&
      this.t >= cmd.droneReady &&
      !noisy
    ) {
      const near = contacts.filter(
        (u) =>
          d(o.goal, u) < (o.mission === 'recon' ? 27 : 18) &&
          d(op, u) < 88 &&
          !u.wreck &&
          !(u.camouflaged || u.action?.id === 'hide') &&
          !this.smokes.some((q) => d(q, u) < q.r),
      )
      for (const u of near) this.report(s, u, '游隼航拍', 0.82, 0.7)
      cmd.droneReady = this.t + (doctr === 'maneuver' ? 10 : 14)
      if (near.length && !cmd.aerial) {
        cmd.aerial = true
        this.log(s, '航拍回传 · 目标区 ' + near.length + ' 处热源，等待前哨复核', 1)
      }
    }
    const before = staff.knowledge.audit.windows
    updateReadings(this, s, friends, note)
    const solved = before.find(
      (w) =>
        this.t - w.time < 1 &&
        !staff.knowledge.audit.windows.some((a) => w.ref === a.ref && w.kind === a.kind),
    )
    if (!s && solved && this.t >= (staff.lastAudit || 0)) {
      const v = solved.kind === 'patient' ? null : friends.find((u) => u.id === solved.id)
      note(
        this,
        s,
        '研判',
        '暴露风险变化 · ' + (v?.name || '现场'),
        explanation[solved.kind][0] + '，条件已变化',
        '仅限我方自查，对手仍可能记得旧位置',
        v,
      )
      staff.lastAudit = this.t + 12
    }
  }
  smoke(u, p) {
    return startSmoke(this, u, p)
  }
  hit(u, damage, attacker = null, melee = false, smallArms = false) {
    if (!live(u) || u.transit) return
    const s = u.side
    if (u.shiftWatch?.failed && this.t <= u.shiftWatch.until && d(u, u.shiftWatch) < 2.1) {
      event(
        this,
        u,
        'counter',
        '射后转移失败遭打击',
        '原阵位持续暴露',
        '受创 ' + Math.round(damage),
        u.shiftWatch.chain,
      )
      u.shiftWatch = null
    }
    if (u.handoff || u.receiving) stopHandoff(this, u, '交接时中弹')
    const casualty = memberHit(this, u, damage, attacker, smallArms)
    if (casualty?.protected) return
    u.hp = casualty ? casualty.hp : u.hp - damage
    u.lastHit = this.t
    u.morale = clamp(u.morale - B.morale.hit * 0.01)
    if (!melee) this.fx('hit', casualty ? { id: u.id, x: casualty.x, z: casualty.z } : u, u, s)
    if (vehicle(u) || u.role === 'hq') {
      if (u.hp > 14) return
      u.wreck = u.hp < -48 || u.role === 'hq'
      u.disabled = !u.wreck
      u.abandoned = !u.wreck && this.rng() < 0.36
      u.state = u.wreck ? '损毁' : u.abandoned ? '乘员弃车' : '失去动力'
      u.reason = '受到重创'
      u.n = 0
      u.hp = Math.max(0, u.hp)
      u.firing = false
      u.moving = false
      u.path = []
      this.log(s, u.name + ' · ' + u.state + (u.role === 'hq' ? '，转入失联预案' : '，等待现场评估'), 2)
      cancel(this, u, '单位失能')
      leave(this, u, 'wreck')
      if (u.role === 'hq') {
        u.deployed = false
        u.camouflaged = false
        event(this, u, 'degrade', '指挥节点中断', '设备受损', '本地判断 · 等待工兵抢修', u.drill?.chain)
      }
      this.fx('explosion', u, u, s)
    } else if (casualty?.lost || u.hp <= 0) {
      u.n--
      if (!casualty) u.hp = u.n ? 100 : 0
      const dead = this.rng() < 0.27
      const p = this.nav.free(
        casualty ? copy(casualty) : P(u.x + this.rng() * 2 - 1, u.z + this.rng() * 2 - 1),
        0.21,
      )
      this.casualties.push({
        id: ++this.sequence,
        side: s,
        ...p,
        origin: copy(p),
        dead,
        carrierId: null,
        evacuated: false,
        role: u.role,
        at: this.t,
        source: u.id,
        memberId: casualty?.memberId,
      })
      if (dead) leave(this, u, 'body', p)
      if (!u.n || (!u.action?.passive && u.action)) cancel(this, u, '队员伤亡')
      this.stats[s][dead ? 'killed' : 'wounded']++
      if (attacker && attacker.side !== s) {
        this.stats[attacker.side].kills++
        if (attacker.role === 'sniper' || !u.n)
          this.log(
            attacker.side,
            attacker.name +
              ' · ' +
              (u.n ? '击中' : '压制并瓦解') +
              '敌' +
              u.name +
              (attacker.observer && attacker.observer !== attacker.name
                ? ' / ' + attacker.observer + '指引'
                : ''),
          )
      }
      this.log(
        s,
        u.name + ' · ' + (dead ? '阵亡' : '负伤') + ' 1 人' + (!u.n ? '，编组失能' : ''),
        u.n ? 1 : 2,
      )
      if (!u.n) {
        u.state = '失去战力'
        u.reason = '无可行动人员'
        u.path = []
        u.firing = u.moving = false
      }
      for (const a of this.units)
        if (a.side === s && live(a) && d(a, u) < 15) a.morale = clamp(a.morale - B.morale.nearLoss * 0.01)
    }
  }
  blast(p, origin, type) {
    const s = origin.side,
      fpv = type === 'fpv',
      grenade = type === 'gl',
      rocket = type === 'at' || grenade,
      special = fireCards[type],
      radius = special?.radius ?? (fpv ? 3.2 : rocket ? 2.4 : 6)
    this.fx('explosion', p, p, s)
    if (!grenade) damageService(this, p, radius)
    if (!rocket) this.craters.push({ ...copy(p), r: fpv ? 1.05 : 1.7 })
    let count = 0
    for (const u of this.units) {
      const r = d(p, u)
      if (!live(u) || u.transit || r > radius) continue
      const cover = this.nav.cover(u, p),
        surface = (1 - cover * 0.53) * (this.nav.los(u, p, true) ? 1 : 0.3)
      const damage =
        (special?.damage ?? (grenade ? (vehicle(u) ? 7 : 61) : fpv ? 88 : rocket ? 58 : 84)) *
        (1 - (0.82 * r) / radius) *
        surface
      u.suppression = clamp(u.suppression + 0.6 * surface)
      this.hit(u, damage, origin)
      if (
        u.side !== s &&
        origin.link > B.link.sync &&
        this.intel[s].some((e) => e.id === u.id && this.t - e.time < 2)
      )
        count++
    }
    let gap = false
    for (const a of this.map.obstacles) {
      if (a.hp <= 0) continue
      const r = Math.hypot(
        Math.max(0, Math.abs(p.x - a.x) - a.w / 2),
        Math.max(0, Math.abs(p.z - a.z) - a.d / 2),
      )
      if (r > radius) continue
      a.hp = Math.max(0, a.hp - (grenade ? 15 : rocket ? 76 : 130) * (1 - r / radius))
      if (a.hp === 0) gap = true
    }
    damageWorks(this, p, radius, grenade ? 15 : rocket ? 76 : 130)
    if (!grenade) damageNodes(this, p, radius)
    if (!rocket)
      this.log(
        s,
        (special?.name || (fpv ? 'FPV' : '间瞄')) +
          '效果评估 · ' +
          (count ? '影响 ' + count + ' 个已知目标' : '未确认命中') +
          (gap ? '，掩体破坏，更新通路' : ''),
      )
  }
  safe(s, p, type) {
    return !this.units.some(
      (u) => u.side === s && live(u) && d(u, p) < (type === 'fpv' ? B.support.fpvSafe : B.support.safe),
    )
  }
  coordinate(s) {
    const c = this.command[s],
      o = this.orders[s],
      r = this.resources[s],
      doct = this.doctrine[s]
    if (c.fireReady > this.t || c.retry > this.t || this.requests.some((q) => q.side === s)) return
    c.retry = this.t + 2.2
    const sight = this.intel[s]
      .concat(this.staff[s].knowledge.posts)
      .filter(
        (e) =>
          !e.disabled &&
          this.t - e.time <= B.support.maxAge &&
          e.confidence > (doct === 'fire' ? 0.53 : 0.64),
      )
    if (
      !sight.length ||
      (o.roe === 'return' && this.units.every((u) => u.side !== s || this.t - u.lastHit > 9))
    )
      return
    if (o.fire === 'off') {
      if (!c.noFire) {
        this.log(s, 'SOP 禁止间瞄 · 各组转为直射掩护')
        c.noFire = true
      }
      return
    }
    const teams = this.units.filter(
      (u) =>
        u.side === s &&
        live(u) &&
        u.suppression < 0.59 &&
        u.link >= B.link.fire &&
        !u.carry &&
        !locked(u) &&
        !u.action?.passive,
    )
    const mortar = r.shells > 0 && mortarCrew(this, s, teams)
    const pilot =
      o.fpv && pilotAvailable(this, s) && teams.find((u) => u.role === 'fpv' && u.seen.length === 0)
    if (!mortar && !pilot) return
    const preparations = this.units.filter(
      (v) =>
        v.side === s &&
        live(v) &&
        v.link >= 0.35 &&
        v.directive?.active &&
        v.directive.prepUntil &&
        !v.directive.prepared,
    )
    let choice,
      heldByPolicy = false,
      best = 0
    for (const e of sight) {
      const priority = serviceValue(this, s, e)
      const high = priority >= 3 || ['hq', 'apc', 'mg', 'mortar', 'at'].includes(e.role)
      const cluster = sight.filter((a) => a !== e && d(a, e) < 7).length
      const corrected = mortar && guidance(this, mortar, e)
      const preferred = pilot && current(this, pilot)?.kind === 'drone' && pilot.directive.subject === e.id
      const salvo = mortar && preferSalvo(this, s)
      const type = preferred || (high && pilot && cluster < 2 && !corrected && !salvo) ? 'fpv' : 'mortar'
      if (type === 'fpv' && pilot?.manual && !preferred) continue
      const unit = type === 'fpv' ? pilot : mortar
      const program = selectProgram(this, s, type, high, cluster, preferred)
      if (program === null) {
        heldByPolicy = true
        continue
      }
      if (
        !unit ||
        !this.safe(s, e, fireCards[program]?.safe || type) ||
        (type === 'mortar' && d(unit, e) < 13)
      )
        continue
      const prepared = preparations.some((v) => d(e, v.directive.point) < 13)
      const weight =
        (prepared ? 14 : 0) +
        priority +
        (preferred ? 30 : 0) +
        (corrected ? 11 : 0) +
        (high ? 4 : 1) +
        cluster * 2.2 +
        e.confidence * 3 -
        d(e, o.goal) * 0.035
      if (weight > best) {
        best = weight
        choice = { e, unit, type, program }
      }
    }
    if (!choice) {
      if (this.t > (c.waited || 0)) {
        this.log(s, heldByPolicy ? '火力暂缓 · 当前调度保留库存' : '火力暂缓 · 安全距离或射程不足')
        c.waited = this.t + 14
      }
      return
    }
    const { e, unit, type } = choice
    const quote = quoteProgram(choice.program)
    if (c.link < 0.36 || !this.bandwidth(s)) {
      event(
        this,
        unit,
        'reject',
        '火力请求暂缓',
        c.link < 0.36 ? '中继链路不足' : '带宽已占用',
        '等待下一次评估',
        unit.correction?.chain,
      )
      this.log(s, '协同延迟 · 链路或带宽不足')
      return
    }
    const text =
      (o.mission === 'withdraw' ? '掩护撤出 · ' : '') +
      e.source +
      '指引 ' +
      (quote?.quote || (type === 'fpv' ? 'FPV' : '迫击炮')) +
      ' (' +
      Math.round(e.x) +
      ',' +
      Math.round(e.z) +
      ')'
    const ranged = type === 'mortar' && knowsRange(this, s, e)
    const manual = o.fire === 'manual'
    const q = {
      id: ++this.sequence,
      side: s,
      ...copy(e),
      type,
      ...quote,
      text,
      unitId: unit.id,
      chain: unit.correction?.chain || 'salvo-' + this.sequence,
      target: e.id,
      expires: this.t + 14,
      ready: this.t + (quote?.prep || 0) + (ranged ? 0.36 : 0.9) + lag(this, s) + 2 * (1 - unit.link),
      decision: manual ? null : true,
    }
    event(
      this,
      unit,
      'team',
      text,
      ranged ? '前沿观察组测距确认' : '提交火力申请',
      manual ? '等待指挥官决定' : '进入授权复核',
      q.chain,
    )
    this.requests.push(q)
    if (serviceValue(this, s, e) > 0)
      note(
        this,
        s,
        '火力',
        '复核保障目标 · ' +
          ({
            hq: '通信组',
            relay: '临时中继',
            engineer: '工兵',
            medic: '接应队',
            supply: '补给车',
            tow: '拖救车',
          }[e.role] || '警戒区'),
        e.source + ' · 置信 ' + Math.round(e.confidence * 100) + '%',
        manual ? '等待人工批准' : '等待安全复核',
        unit,
        q.chain,
      )
    this.log(s, (manual ? '等待批准 · ' : 'SOP 授权 · ') + text, manual ? 2 : 1)
  }
  salvos() {
    for (const q of this.requests) {
      const s = q.side,
        o = this.orders[s],
        r = this.resources[s],
        c = this.command[s],
        u = this.units[q.unitId - 1]
      const enemy = (q.target < 0 ? this.staff[s].knowledge.posts : this.intel[s]).find(
        (e) => e.id === q.target && !e.disabled,
      )
      if (q.decision == null && o.fire === 'auto') q.decision = true
      if (
        !q.recalled &&
        q.decision !== false &&
        q.expires > this.t &&
        (q.decision == null || this.t < q.ready)
      )
        continue
      const point = q.correction || enemy || q,
        key = q.type === 'fpv' ? 'drones' : 'shells'
      const block = q.recalled
        ? '接管修正，原目标取消'
        : q.decision === false
          ? '指挥否决'
          : q.expires <= this.t
            ? '审批超时'
            : o.fire === 'off' || (q.type === 'fpv' && !o.fpv)
              ? '授权撤销'
              : !live(u) || u.link < B.link.sync
                ? '发射组失联'
                : locked(u) || u.carry || u.servicing || u.suppression > 0.74
                  ? '发射组正忙或受压制'
                  : !q.program && r[key] < 1
                    ? '库存不足'
                    : !enemy || this.t - enemy.time > B.support.maxAge || enemy.confidence < 0.49
                      ? '标记失效'
                      : q.correction && d(q.correction, enemy) > 7
                        ? '目标已移出修正范围'
                        : !this.safe(s, point, q.safe || q.type)
                          ? '友军过近'
                          : recheckProgram(this, q)
      q.done = true
      if (block) {
        cancelProgram(this, q, block)
        event(this, u, 'reject', '取消发射', block, '停止准备 · 保留库存', q.chain)
        this.log(s, q.text + '取消 · ' + block)
        c.retry = q.recalled ? this.t : this.t + 7
        continue
      }
      const corrected = q.type === 'mortar' && (q.correction || guidance(this, u, point))
      if (q.program) {
        if (!launchProgram(this, u, q, point, enemy, corrected)) {
          c.retry = this.t + 7
          continue
        }
      } else r[key]--
      if (serviceValue(this, s, enemy) > 0)
        note(
          this,
          s,
          '火力',
          '保障目标 · ' + (q.programName || (q.type === 'fpv' ? '无人机出动' : '迫击炮发射')),
          q.text,
          '已复核有效情报和友军距离',
          u,
          q.chain,
        )
      if (q.correction && current(this, u)?.kind === 'adjust' && u.directive.subject === q.id)
        u.directive.finished = '已按修正位置发射'
      if (q.type === 'fpv' && current(this, u)?.subject === q.target)
        u.directive.finished = '已发射并移交制导'
      if (!q.program) {
        const spread = (q.type === 'fpv' ? 0.65 : corrected ? 1.3 : 2.7) * (1.6 - enemy.confidence)
        const p = P(point.x + (this.rng() - 0.5) * spread * 2, point.z + (this.rng() - 0.5) * spread * 2)
        this.fx(q.type, u, p, s)
        this.impacts.push({
          p,
          aim: copy(point),
          origin: u,
          type: q.type,
          t: this.t + (q.type === 'fpv' ? B.support.fpvTime : B.support.shellTime),
        })
        onLaunch(this, u, q, this.impacts.at(-1), corrected)
        this.log(s, u.name + '发射 · ' + enemy.source + (d(q, p) > 2 ? '修正落点' : '持续观察'), 1)
      }
      u.flash = this.t + 1
      u.lastShift = this.t
      u.observer = enemy.source
      u.cool = this.t + 1.8
      c.fireReady =
        this.t +
        B.support.cooldown *
          (fireCards[q.program]?.cadence || 1) *
          (this.doctrine[s] === 'fire' ? 0.68 : 1) *
          (o.priority === 'combat' ? 0.82 : 1)
    }
    this.requests = this.requests.filter((q) => !q.done)
    react(this)
    for (const a of this.impacts) {
      if (a.program) advanceProgram(this, a)
      if (!a.failed && a.t <= this.t) resolveImpact(this, a)
    }
    this.impacts = this.impacts.filter((a) => a.t > this.t)
  }
  weapon(u, t) {
    if (u.role === 'at' && vehicle(t)) return 'at'
    if (u.role === 'apc') return 'armor'
    if (u.trade === 'assault') return 'carbine'
    if (['rifle', 'reserve', 'at'].includes(u.role) || u.trade || (u.role === 'scout' && u.corps !== 'field'))
      return faction(u.corps).rifle
    if (['scout', 'sniper', 'mg'].includes(u.role)) return u.role
    return fighter(u) || u.role === 'at' ? 'rifle' : 'pistol'
  }
  acquire(u) {
    const s = u.side,
      o = this.orders[s]
    let enemy,
      score = -1
    if (
      !u.ammo ||
      u.carry ||
      u.towId ||
      u.suppression > 0.82 ||
      (u.tier === '自保' && this.t - u.lastHit > 6)
    )
      return null
    const marks = this.intel[s].filter((e) => !e.disabled && e.confidence > 0.68 && this.t - e.time < 1.2)
    const ids = new Set(u.seen)
    if (u.link > B.link.fire && ['sniper', 'at', 'mg', 'apc'].includes(u.role))
      for (const e of marks) ids.add(e.id)
    for (const id of ids) {
      const t = this.units[id - 1],
        dist = d(u, t)
      if (!live(t) || t.side === s || !inSector(u, t)) continue
      const weapon = this.weapon(u, t),
        spec = weapons[weapon]
      if ((dist > spec[0] || !this.nav.los(u, t)) && !memberSight(this, u, t, spec[0])) continue
      if (vehicle(t) && !['armor', 'at', 'mg'].includes(weapon) && dist > 10) continue
      if (o.roe === 'return' && this.t - u.lastHit > 9 && dist > 9) continue
      if (o.roe === 'careful' && dist > spec[0] * 0.77 && u.cover < 0.38 && this.t - u.lastHit > 5) continue
      if (weapon === 'at' && !this.safe(s, t, 'fpv')) continue
      if (weapon === 'at' && u.cover < 0.12 && dist > 24 && u.suppression > 0.36) continue
      const intelValue =
        u.link > B.link.fire
          ? serviceValue(
              this,
              s,
              marks.find((e) => e.id === id),
            )
          : 0
      const worth =
        intelValue * 1.4 +
        (current(this, u)?.kind === 'focus' && u.directive.subject === id ? 36 : 0) +
        (weapons[this.weapon(t, u)][5] + (t.role === 'hq' ? 8 : 0)) * (weapon === 'sniper' ? 2 : 1) +
        (weapon === 'at' ? 18 : 0) +
        (fighter(t) ? 3 : 0) +
        (u.targetId === id ? 1.5 : 0) +
        (u.drill?.targetId === id && u.link > 0.38 ? 8 : 0) +
        (t.firing ? 3 : 0) -
        0.12 * dist
      if (worth > score) {
        enemy = t
        score = worth
      }
    }
    if (enemy) u.observer = marks.find((e) => e.id === enemy.id)?.source
    return enemy
  }
  shot(u, t, shot = { id: 'single' }) {
    if (!canFire(u) || !inSector(u, t)) return false
    const shooter = memberShooter(this, u, t)
    if (!shooter) return false
    const s = u.side,
      o = this.orders[s],
      rs = this.resources[s],
      w = this.weapon(u, t)
    const [range, wait, hit, damage, supp] = weapons[w]
    // Hold fire if another team is masking the line between muzzle and aim point.
    const r = d(shooter, t),
      x = t.x - shooter.x,
      z = t.z - shooter.z
    if (
      this.units.some((a) => {
        if (u === a || a.side !== s || !live(a)) return false
        const f = ((a.x - shooter.x) * x + (a.z - shooter.z) * z) / (r * r || 1)
        return (
          f > 0.07 &&
          f < 0.95 &&
          Math.hypot(a.x - shooter.x - x * f, a.z - shooter.z - z * f) < (vehicle(a) ? 1.28 : 0.45)
        )
      })
    ) {
      u.reason = '友军穿越射界 · 暂缓'
      u.nextFire = this.t + 0.45
      return false
    }
    const cover = this.nav.cover(t, shooter)
    const danger = crossingRisk(this, t, shooter, cover)
    const gl = grenadier(this, u, t, r, cover)
    const supportGun = w === 'mg' || w === 'sniper'
    const cadence = !supportGun
      ? 1
      : u.corps === 'ridge'
        ? 0.94
        : u.corps === 'guard'
          ? 1.16
          : u.corps === 'coast'
            ? 0.86
            : 1
    if (danger > 0.42 && this.t - (t.rushWarn ?? -10) > 5) {
      t.rushWarn = this.t
      event(
        this,
        t,
        'counter',
        '开阔地连续受火',
        '高速推进，缺少有效遮挡',
        '伤亡与压制风险升高 · 建议封烟或交替掩护',
      )
      this.log(t.side, t.name + ' · 暴露受火，考虑封烟或改线', 1)
    }
    const chance = clamp(
      hit *
        mountAccuracy(u) *
        (u.improvised ? (u.moving ? 0.79 : 0.94) / (1 + Math.min(u.heat || 0, 2) * 0.12) : 1) *
        (1 + danger * 0.77) *
        (shot.id === 'single' ? 1.07 : shot.id === 'long' ? 0.92 : 1) *
        clamp(1 + (signature(t) - 1) * 0.42, 0.76, 1.15) *
        shooter.training *
        (0.76 + shooter.morale * 0.37) *
        (1.28 - (r / range) * 0.57) *
        (1 - 0.61 * cover) *
        (1 - 0.45 * shooter.suppression) *
        (1 - 0.25 * shooter.fatigue) *
        (o.roe === 'careful' ? 1.15 : 1) *
        (t.moving ? 0.88 : 1) *
        ((u.n / u.maxN) * 0.26 + 0.74),
      0.038,
      0.88,
    )
    const landed = this.rng() < chance
    const at = w === 'at',
      heavy = at || w === 'armor' || w === 'mg'
    if (landed && danger > 0.4) this.stats[t.side].rushHits++
    const p = landed ? copy(t) : P(t.x + (this.rng() - 0.5) * 6, t.z + (this.rng() - 0.5) * 6)
    u.yaw = Math.atan2(x, z)
    u.flash = this.t + (w === 'mg' ? 0.8 : 0.44)
    u.firing = true
    this.fx(heavy ? 'heavy' : 'shot', { id: u.id, x: shooter.x, z: shooter.z }, p, s)
    Object.assign(this.effects.at(-1), { burst: shot.id, uid: u.id, memberId: u.shooterId })
    u.lastBurst = shot.id
    fired(this, u, t, shot)
    memberFire(this, u, t, shot.id === 'long' ? 2 : 1)
    this.stats[s].shots++
    u.nextFire =
      this.t +
      (gl ? 4.2 : wait * cadence) *
        (0.86 + this.rng() * 0.4) *
        (1 + u.fatigue * 0.44 + u.suppression * 0.55) *
        (o.roe === 'careful' ? 1.25 : 1) *
        (this.doctrine[s] === 'fire' ? 0.85 : 1) *
        (u.ammo < 4 ? 1.4 : 1)
    u.lastShot = this.t
    u.volley = (u.volley || 0) + 1
    if (w === 'sniper' || at || u.volley % 4 === 0) {
      u.lastShift = this.t
      u.nextPlan = 0
    }
    if (w === 'sniper' || at)
      u.shiftWatch = { ...copy(u), due: this.t + 4, until: this.t + 10, chain: shot.chain }
    if (mountAccident(this, u, p)) return true
    t.suppression = clamp(
      t.suppression +
        0.01 *
          supp *
          (1 + 0.75 * danger) *
          (shot.id === 'long' ? 1.35 : shot.id === 'single' ? 0.91 : 1) *
          (1 - t.cover * 0.54),
    )
    t.lastHit = this.t
    if (gl) {
      u.grenades--
      this.stats[s].grenades++
      event(this, u, 'action', '枪挂榴弹', '射界与友军间隔通过复核', '剩余 ' + u.grenades + ' 枚', shot.chain)
      this.blast(p, u, 'gl')
    } else if (at) this.blast(p, u, 'at')
    else if (landed)
      this.hit(
        t,
        damage *
          (1 + 0.55 * danger) *
          (supportGun ? 1 + (cadence - 1) * 0.82 : 1) *
          (u.ammoType === '穿甲' ? (vehicle(t) ? 1.1 : 0.75) : 1) *
          (vehicle(t) ? (w === 'armor' ? 0.64 : 0.09) : 1) *
          (0.83 + this.rng() * 0.35),
        u,
        false,
        w !== 'armor' && u.ammoType !== '穿甲',
      )
    return true
  }
  nextSite(s = 0) {
    return this.mode === 'field' ? this.objective : nextNode(this, s)
  }
  fieldStatus() {
    return this.encounter ? fieldStatus(this) : null
  }
  fieldDispatch(side) {
    // Match-level AI pacing in a fictional game. Opponent sees only its
    // normal intel; no hidden-state access or spawned counterattack units.
    if (!side || this.queue.some((q) => q.side === side)) return
    const c = this.command[side],
      o = this.orders[side]
    const delay = this.scenario.difficulty === 'hard' ? 25 : this.scenario.difficulty === 'standard' ? 40 : 65
    const status = this.fieldStatus()
    if (
      !o.reserve &&
      (this.t >= delay || (status && status.opponentInitial - status.opponent >= 2)) &&
      !c.fieldReserveReleased
    ) {
      c.fieldReserveReleased = true
      this.order({ reserve: true }, side)
      this.log(side, '遭遇战 · 第二批游戏单位加入交战', 1)
    }
    if (this.t < (c.fieldNext || 0)) return
    c.fieldNext = this.t + delay
    // Use the same general camera-visible contact information as other modes.
    const visible = this.intel[side].filter((e) => !e.disabled && e.confidence >= 0.55 && this.t - e.time < 8)
    const target = visible[0] || this.objective
    if (d(o.goal, target) > 7) {
      this.order({ mission: 'take', group: 'all', goal: copy(target), style: 'auto' }, side)
      this.log(side, '遭遇战 · 更新行动目标', 1)
    }
  }
  direct(s) {
    if (this.mode === 'field') return this.fieldDispatch(s)
    controlPolicy(this, s)
    const cmd = this.command[s],
      o = this.orders[s]
    if (o.mission === 'withdraw') {
      if (s && this.staff[s].operations) this.staff[s].operations.front = null
      // A withdrawal is a short regroup. Surviving defenders return to contested areas.
      if (
        s &&
        cmd.retreat != null &&
        this.t - cmd.retreat > 14 &&
        cmd.link > 0.3 &&
        cmd.morale > 0.42 &&
        this.units.some((u) => u.side === s && active(u) && u.ammo >= 3 && u.suppression < 0.45) &&
        !this.queue.some((q) => q.side === s)
      )
        this.order(
          {
            group: 'all',
            mission: 'take',
            goal: copy(
              this.objectives.find((p) => !this.network[s].online.includes(p.code)) || this.objective,
            ),
            style: 'smoke',
          },
          s,
        )
      return
    }
    const groups = this.plans[s].groups
    if (!s) {
      const next = this.nextSite(s)
      for (const g of groups) {
        if (
          !g.auto ||
          d(g.goal, next) < 0.1 ||
          !this.objectives.some(
            (p) => (p.taken || this.network[s].policy.modes[p.code] !== 'take') && d(p, g.goal) < 5,
          )
        )
          continue
        g.goal = copy(next)
        if ((o.group === 'all' && g === groups[0]) || o.group === g.key) o.goal = copy(next)
        for (const id of g.ids) {
          const u = this.units[id - 1]
          Object.assign(u, { nextPlan: 0, rounded: false, waypoint: null, endpoint: null })
        }
      }
      return
    }
    // Initial platoon posts hold until a real plan reaches them.
    // Lost radio links retain the last known assignment.
    opposing(this, s)
  }
  strategy(s) {
    if (armyStep(this, s)) return
    if (this.mode === 'field') return this.fieldDispatch(s)
    if (!s || this.orders[s].mission === 'withdraw') this.direct(s)
    const c = this.command[s],
      o = this.orders[s],
      predicate = (p) => this.units.find((u) => u.side === s && live(u) && p(u))
    if (this.queue.some((q) => q.side === s)) return
    const reserve = predicate((u) => u.role === 'reserve'),
      hq = predicate((u) => u.role === 'hq'),
      contact = this.intel[s].filter((e) => !e.disabled && e.confidence > 0.5 && this.t - e.time < 8)
    const enemyNear = contact.some((e) => this.objectives.some((site) => d(e, site) < 15))
    const losses = this.stats[s].killed + this.stats[s].wounded
    const bad =
      c.strength <= 4 ||
      c.morale < 0.41 ||
      (!hq && c.strength <= 5) ||
      (losses >= 8 && c.strength <= 6 && enemyNear)
    const need = (this.t > (s ? 49 : 38) && enemyNear) || c.strength < 7 || this.t > 76
    const action = selectStrategic({
      withdraw: o.mission === 'withdraw',
      enemy: s === 1,
      critical:
        bad &&
        this.t > 57 &&
        (!reserve || o.reserve) &&
        !c.regrouped &&
        (c.strength <= 4 || c.morale < 0.41 || this.network[s].online.length === 3),
      needReserves: false,
      reservesReady: reserve && !o.reserve,
      nodeDanger: false,
      canPush: false,
    })
    if (action === 'stopLoss') {
      c.regrouped = true
      this.order({ mission: 'withdraw', group: 'all', style: 'smoke', goal: copy(this.bases[s]) }, s)
      note(
        this,
        s,
        '止损',
        '全线脱离',
        '可用兵力 ' + c.strength + ' · 士气 ' + Math.round(c.morale * 100) + '%',
        '确认后撤至集结区',
      )
      this.log(s, '兵力低于止损线 · 预备队掩护撤出', 2)
      if (hq && !this.staff[s].quiet) leave(this, hq, 'radio')
    } else if (s) {
      if (o.mission !== 'withdraw') this.direct(s)
    } else if (!s && need && !o.reserve && reserve && !c.reserveTip && o.mission !== 'withdraw') {
      if (!c.reserveOverride) {
        this.order({ reserve: true }, s)
        this.log(s, '接敌加剧 · 预备队前出支援', 1)
      }
      c.reserveTip = true
    }
    if (
      !s &&
      !c.counterObserved &&
      contact.some((e) => e.role === 'reserve' && this.objectives.some((site) => d(e, site) < 26))
    ) {
      c.counterObserved = true
      this.log(s, '预备队接敌 · 注意敌军反击', 2)
    }
  }
  plan(u) {
    const s = u.side,
      F = col(s),
      o = this.orders[s],
      c = this.command[s],
      doctr = this.doctrine[s],
      r = this.resources[s]
    const g = this.groupFor(u)
    const reroute = s && g.mission === 'take' && u.defense
    const reserveOrder = u.role === 'reserve' && this.network[s].policy.reserve !== 'auto'
    const waypoint = reserveOrder || current(this, u) ? null : this.routePoint(u, g)
    const hold = !reserveOrder && g.mission !== 'withdraw' && u.departure > this.t
    const goal = waypoint || u.postGoal || reroute || g.goal,
      base = this.bases[s],
      dist = d(u, goal)
    const local = u.seen.map((id) => this.units[id - 1]).filter((t) => live(t) && t.side !== s)
    const shared =
      u.link > B.link.sync
        ? this.intel[s].filter((e) => !e.disabled && e.confidence > 0.42 && this.t - e.time < 8)
        : []
    const threat = [...local, ...shared].sort((a, b) => d(a, u) - d(b, u))[0]
    const contact = local.length > 0,
      exposed = this.t - u.lastHit < 4,
      weak = u.tier !== '正常'
    u.cover = this.nav.cover(u, threat || { x: u.x + 35 * F, z: u.z })
    u.style =
      g.style !== 'auto'
        ? g.style
        : { maneuver: 'flank', preserve: 'smoke', fire: 'assault', fortify: 'steady' }[doctr] || 'steady'
    const lane = Math.sign(u.lane) || F,
      technical = ['recover', 'repair', 'capture'].includes(g.mission)
    // Recovery is hysteretic. A formation at the fatigue limit needs a halt,
    // never an endless sequence of exhausting retreats toward a map edge.
    u.resting = u.fatigue > 0.9 || (u.resting && u.fatigue > 0.51)
    const rout = u.morale < (doctr === 'preserve' ? 0.46 : 0.27) || u.suppression > 0.85 || u.resting
    const secured = dist < 7 && (fighter(u) || u.pressForward)
    const flanking = u.style === 'flank' && (u.slot === 1 || u.role === 'reserve')
    const byFire =
      u.style !== 'assault' &&
      (u.role === 'rifle' || u.role === 'reserve') &&
      contact &&
      dist > 9 &&
      Math.floor(this.t / 3.2 + u.slot) % 2 === 0 &&
      u.cover > 0.24
    const task = selectTactic({
      withdraw: g.mission === 'withdraw',
      node: u.role === 'hq' && !waypoint,
      delay: hold,
      reserve: u.role === 'reserve' && !o.reserve && (reserveOrder || (!waypoint && (g.auto || s === 1))),
      route: !!waypoint,
      supply: !u.ammo && u.maxAmmo && (r.ammo > 0 || hasSupply(this, u)),
      breakContact: rout || (u.role === 'apc' && u.hp < 29 && r.parts > 0),
      pinned:
        !vehicle(u) &&
        (u.suppression > 0.57 ||
          this.t - u.lastShift < 2.2 ||
          (exposed && u.cover < 0.16 && contact && u.style !== 'assault' && this.t - u.lastShift > 8)),
      covering: byFire,
      recon: u.role === 'scout' && !u.pressForward,
      standoff: (!fighter(u) && !u.pressForward) || g.mission === 'recon',
      secure: secured,
      flank: flanking && dist > 14 && !u.rounded,
    })
    let mark = goal,
      avoid = 0,
      state = '',
      why = '',
      pace = 1
    const rear = (depth, offset = 0) => P(goal.x - F * depth, goal.z + offset)
    switch (task) {
      case 'delay':
        mark = u
        state = '等待出发'
        why = '按计划延迟 ' + Math.ceil(u.departure - this.t) + ' 秒'
        break
      case 'route':
        mark = waypoint
        state = '按线机动'
        why = g.name + ' · 途经点 ' + (u.wayIndex + 1) + ' / ' + g.route.length
        pace = u.style === 'assault' ? 1.15 : 1
        break
      case 'retreat':
        mark = serviceBase(this, u, 'exit')
        if (mark === base || d(u, mark) < 5 || u.passedExit) {
          mark = P(base.x - F * (u.slot % 3), u.lane)
          u.passedExit = true
        }
        state = '有序撤退'
        why = '止损 · 向集结点后撤'
        pace = 1.35
        break
      case 'relay':
        mark = o.relocate
          ? P(base.x * 0.44 + goal.x * 0.56, goal.z * 0.42 - 6 * F)
          : g.route?.at(-1) || g.start || P(base.x - F * 2, -2 * F)
        state = '中继值守'
        why = '同步前线情报与指令'
        avoid = o.relocate ? 4 : 0
        break
      case 'reserve':
        mark = P(base.x, u.lane)
        state = '预备待命'
        why = '保持战力 · 保护后方指挥节点'
        break
      case 'resupply':
        if (unsafeHandoff(this, u)) {
          state = '脱离接触待补'
          why = '近敌或压制 · 先找掩体再交接'
          mark = P(u.x - F * 3.2, u.z + lane)
          avoid = 2
          pace = 1.12
          break
        }
        if (hasSupply(this, u) && (!r.ammo || d(u, base) > 7)) {
          const truck = this.units.find((v) => v.deliveryId === u.id && v.side === s && live(v))
          mark = truck && d(u, truck) < 9 ? truck : u
          state = '就地待补'
          why = truck ? '补给车前送中 · ' + Math.ceil(d(u, truck)) + ' 米' : '已报缺弹 · 待补给车调度'
          break
        }
        mark = serviceBase(this, u, 'depot')
        state = mark === base ? '后方取弹' : '前沿取弹'
        why = d(u, mark) < 7 ? '仓库就近补充' : mark === base ? '前送中断 · 返回仓库' : '转入 B 站补给'
        if (d(u, mark) < 7) {
          const amount = Math.min(u.maxAmmo, r.ammo)
          r.ammo -= amount
          u.ammo = amount
          this.log(s, u.name + '完成补充 · 消耗 ' + amount + ' 弹药')
          u.cool = this.t + 2
        }
        break
      case 'rally':
        if (u.resting && !exposed) {
          mark = u
          state = '就地轮休'
          why = '恢复体力 · 轮换警戒'
          break
        }
        if (!u.regroup || (this.t > u.regroup.until && exposed)) {
          const exit = serviceBase(this, u, 'exit')
          const back = Math.min(1, 5 / Math.max(0.01, d(u, exit)))
          u.regroup = { x: u.x + (exit.x - u.x) * back, z: u.z + (exit.z - u.z) * back, until: this.t + 12 }
        }
        mark = u.regroup
        avoid = 4
        state = vehicle(u) ? '倒车避险' : '脱离接触'
        why = vehicle(u) ? '车辆损伤 · 等待检修' : u.degrade + ' · 重整队形'
        pace = 1.16
        break
      case 'seek':
        mark = P(u.x - F * 1.4, u.z + lane * 1.2)
        avoid = 4.6
        state = '低姿转移'
        why = exposed ? '来袭火力 · 搜寻侧向掩体' : '射后转移 · 规避反击'
        if (this.t - u.lastShift > 8) u.lastShift = this.t
        pace = 1.26
        break
      case 'overwatch':
        mark = u
        state = '交替掩护'
        why = '压制威胁 · 掩护另一梯队'
        break
      case 'scout':
        mark = rear(
          contact || weak ? 14 : g.mission === 'recon' ? 1 : 6,
          lane * (g.mission === 'recon' ? 3 : 9),
        )
        avoid = 4
        state = contact ? '侦察报点' : '前出侦察'
        why = contact ? '回传目视目标 · 保持退路' : '沿遮蔽物建立观察哨'
        pace = 1.22
        break
      case 'baseFire': {
        let depth =
          { mg: 11, sniper: 18, at: 16, mortar: 36, fpv: 29, medic: 22, tow: 36, engineer: 24 }[u.role] || 18
        if (s && c.pressure && ['at', 'mg', 'scout'].includes(u.role) && u.morale > 0.42) {
          depth = Math.max(3, depth * (u.pressForward ? 0.48 : 0.8))
        }
        if (u.role === 'supply') {
          mark = g.route?.at(-1) || g.start || (u.supplyAmmo ? rear(24, 3 * lane) : P(base.x, base.z + 3))
          state = '补给待命'
          why = '低弹药或油料告急时自动前送'
          break
        }
        if (technical && u.role === 'engineer' && o.forward) depth = 3
        if (u.role === 'engineer' && !o.forward) depth = Math.max(36, Math.abs(goal.x - base.x) - 8)
        let offset = clamp(u.lane * 0.66, -10, 10)
        if (u.role === 'mortar' && u.lastShift > 0) offset = 8 * Math.sign(Math.cos(u.lastShift))
        if (u.role === 'sniper' && u.lastShift > 0) offset += Math.sin(u.lastShift) * 4
        mark = rear(depth + (weak ? 3 : 0), offset)
        avoid = 4.3
        state =
          {
            mg: '火力掩护',
            at: '反装甲警戒',
            sniper: '狙击观察',
            mortar: '间瞄待命',
            fpv: '空中监视',
            medic: '后送待命',
            engineer: '作业待命',
            tow: '拖救待命',
          }[u.role] || '外围警戒'
        why = weak ? u.degrade + ' · 缩短暴露' : '依托掩体支援机动分队'
        break
      }
      case 'secure':
        mark = rear(u.role === 'apc' ? 4 : u.slot === 1 ? 1 : -1, lane * (u.role === 'apc' ? 1 : 3))
        avoid = 2.2
        state = '据点警戒'
        why = '控制要点 · 掩护工兵与医疗'
        break
      case 'flank': {
        if (!u.waypoint || d(goal, u.flankGoal || base) > 2) {
          u.waypoint = rear(8, lane * (Math.abs(goal.z) > 10 ? 10 : 16))
          u.flankGoal = copy(goal)
        }
        mark = u.waypoint
        avoid = 2
        if (d(u, mark) < 4 || u.stuck > 8) u.rounded = true
        state = '侧翼包抄'
        why = '避开正面火线 · 形成交叉射界'
        break
      }
      default:
        mark = rear(
          g.mission === 'hold' ? 3 : technical ? 4 : u.role === 'apc' ? 4 : 1,
          (u.role === 'apc' ? 1 : 3) * lane,
        )
        avoid = g.mission === 'hold' || u.style === 'steady' ? 3 : 1.4
        state = technical
          ? nameOf[g.mission] + '警戒'
          : u.style === 'assault'
            ? '突击推进'
            : u.style === 'smoke'
              ? '烟幕推进'
              : '交替推进'
        why =
          g.mission === 'hold' ? '进入阵位 · 保持控制' : weak ? u.degrade + ' · 保守推进' : '依托地形接近目标'
    }
    if (
      (exposed || contact) &&
      !vehicle(u) &&
      ['seek', 'rally', 'retreat', 'advance', 'flank'].includes(task) &&
      (u.style === 'smoke' || task === 'retreat' || task === 'rally' || u.suppression > 0.54) &&
      u.link > 0.32 &&
      u.cover < 0.54
    ) {
      const p = P(u.x + F * 4, u.z)
      if (this.smoke(u, p)) this.log(s, u.name + ' · 开始封烟，等待展开')
    }
    if (u.role === 'hq' && o.relocate && d(u, mark) > 6) state = '中继转移'
    if (g.mission === 'recon' && u.role === 'scout' && dist < 8) state = '近距侦察'
    const drill = applyDrill(this, u, task, mark, pace, avoid)
    if (drill) ({ mark, pace, avoid, state, why } = drill)
    if (
      u.postGoal &&
      !waypoint &&
      ['flank', 'advance', 'secure', 'baseFire', 'scout', 'overwatch'].includes(task)
    ) {
      const code = u.postGoal.code
      const seal = this.network[s].policy.modes[code] === 'block'
      mark = P(goal.x - F * (seal ? 4 : 1), goal.z + lane * 1.5)
      avoid = 1.25
      state = seal ? '节点封锁' : '预备队接应'
      why = code + (seal ? ' · 警戒通路，阻断对方接网' : ' · 按指令前出支援')
    }
    if (task === 'relay' && u.relayPosition) {
      mark = u.relayPosition
      avoid = 0
    }
    const specific =
      task === 'retreat' || task === 'delay' || task === 'seek' || task === 'rally' ? null : guide(this, u)
    if (specific) {
      ;({ mark, pace, state, why } = specific)
      avoid = 0
    }
    if (task !== 'rally') u.regroup = null
    u.endpoint =
      mark === u
        ? copy(u)
        : avoid
          ? this.nav.seek(u, mark, threat || P(mark.x + F * 25, mark.z), avoid)
          : this.nav.free(mark, vehicle(u) ? 1.56 : 0.4)
    Object.assign(u, {
      task,
      state,
      reason: why,
      pace,
      nextPlan: specific
        ? this.t + 0.45
        : task === 'delay'
          ? u.departure
          : this.t + (task === 'route' ? 0.36 : (task === 'seek' ? 2.35 : 1.7) + (u.slot % 4) * 0.13),
    })
  }
  runUnit(u) {
    if (traverse(this, u, dt, note)) return
    const s = u.side,
      c = this.command[s],
      o = this.orders[s],
      before = copy(u)
    thinkMembers(this, u, dt)
    u.moving = false
    u.firing = this.t < u.flash
    u.posture = 'idle'
    const enemy = closeEnemy(this, u)
    if (enemy && (u.handoff || u.receiving)) stopHandoff(this, u, '近敌逼近')
    if (enemy && u.service) suspendForContact(this, u)
    tickAction(this, u, dt)
    const close = enemy && live(enemy) && defend(this, u, enemy)
    const eligible = supportRole(u) || ['rifle', 'reserve', 'mg', 'scout'].includes(u.role)
    const canServe = (!u.departure || this.t >= u.departure) && o.mission !== 'withdraw'
    const busy =
      enemy || (locked(u) && !u.action?.passive) || u.firing
        ? false
        : u.action?.id === 'handoff' ||
          (canServe &&
            (workIntent(this, u, dt) ||
              runNodeWork(this, u, dt) ||
              runWork(this, u, dt) ||
              buildWorkshop(this, u, dt))) ||
          (u.role === 'supply'
            ? canServe && resupply(this, u, dt)
            : eligible &&
              serviceAllowed(this, u) &&
              !u.nodeJob &&
              !u.constructId &&
              (canServe || u.carry || u.towId != null) &&
              support(this, u, dt))
    if (close) {
      u.posture = u.firing ? 'fire' : 'low'
      u.stuck = 0
    } else if (busy) {
      u.nextPlan = 0
      u.firing = false
      u.targetId = null
    } else {
      if (u.action?.passive) mirror(this, u, null)
      if (this.t >= u.nextPlan || !u.endpoint) this.plan(u)
      if (this.tick % 5 === u.id % 5 || u.aimAt == null || this.t >= u.aimAt) {
        const t = memberAim(this, u, this.acquire(u))
        u.targetId = t?.id || null
        u.aimAt = this.t + 0.58
      }
      const t = u.targetId ? this.units[u.targetId - 1] : null
      const can = t && t.side !== s && live(t) && inSector(u, t) && u.ammo && u.suppression < 0.86
      const ready =
        can &&
        this.t >= u.nextFire &&
        this.t >= u.cool &&
        ((this.nav.los(u, t) && d(u, t) <= weapons[this.weapon(u, t)][0]) ||
          memberSight(this, u, t, weapons[this.weapon(u, t)][0])) &&
        ((u.task !== 'retreat' && u.task !== 'seek') || d(u, t) < 9)
      if (!enemy && !t && !u.service) feintFire(this, u)
      if (u.role !== 'hq' && !u.service && (enemy || (u.task !== 'delay' && u.task !== 'retreat')))
        arm(this, u, enemy || t, ready)
      const destination = u.reloadAt && this.t < u.reloadDeadline ? u.reloadAt : u.endpoint
      const wantsMove =
        !u.servicing && !u.firing && this.t > u.cool && d(u, destination) > (u.role === 'hq' ? 1.1 : 0.36)
      if (!enemy) posture(this, u, wantsMove)
      const factor = motionFactor(this, u)
      const move = wantsMove && factor > 0
      if (move) {
        const boot =
          (u.paceFactor || 1) *
          B.movement.pace *
          (u.style === 'assault' ? 1.18 : u.style === 'steady' ? 0.89 : 1)
        const speed =
          (vehicle(u) ? B.movement.vehicle : boot) *
          (u.pace || 1) *
          (1 - u.fatigue * 0.29 - u.load * 0.21) *
          (u.tier === '正常' ? 1 : 0.84) *
          (u.training < 0.8 ? 0.85 : 1) *
          (u.role === 'apc' && u.hp < 48 ? 0.65 : 1) *
          (u.role === 'apc' && u.fuel < 0.25 ? 0.5 : 1)
        this.nav.move(u, destination, speed * factor * (u.filePace ?? 1), dt)
      }
      u.posture = selectPosture({
        evading: u.suppression > 0.83,
        ready: u.firing,
        move,
        pinned: u.suppression > 0.5,
        contact: can,
        covered: u.cover > 0.39,
      })
      if (!move && !u.firing && can) u.yaw = Math.atan2(t.x - u.x, t.z - u.z)
    }
    if (u.action?.pose && !u.firing) u.posture = u.action.pose
    u.moving = d(before, u) > 0.001
    const fast =
      u.moving &&
      d(before, u) > dt * 1.38 &&
      u.cover < 0.38 &&
      !u.carry &&
      u.members &&
      !['crawl', 'low', 'crouch'].includes(u.posture)
    u.runOpen = clamp((u.runOpen || 0) + dt * (fast ? 1 : -1.45), 0, 2.8)
    if (u.moving || u.firing || u.carry) {
      u.peeking = false
      u.peekOrigin = null
    }
    if (u.role === 'apc' && u.moving) u.fuel = Math.max(0, u.fuel - d(before, u) / 33)
    if (u.moving) u.yaw = Math.atan2(u.x - before.x, u.z - before.z)
    if (
      !busy &&
      u.moving &&
      ((current(this, u)?.kind === 'retreat' && vehicle(u)) ||
        (u.task === 'rally' && vehicle(u)) ||
        u.action?.id === 'reverse')
    )
      u.yaw += Math.PI
    if (!busy) u.stuck = !u.moving && u.endpoint && d(u, u.endpoint) > 3 ? (u.stuck || 0) + dt : 0
    const base = d(this.bases[s], u) < 10
    u.suppression = clamp(u.suppression - dt * (u.steadyFactor || 1) * (0.062 + 0.044 * u.cover))
    u.fatigue = clamp(
      u.fatigue +
        dt * (u.action && !u.action.passive ? u.action.fatigue : 0) +
        dt *
          (u.moving ? 0.0038 + 0.004 * u.load : u.firing ? 0.002 : u.resting ? -0.035 : -0.006) *
          (vehicle(u) ? 0.35 : 1),
    )
    const morale =
      (u.suppression > 0.24 ? -0.014 * u.suppression : this.t - u.lastHit > 5 ? 0.0034 * u.link : 0) +
      (base ? 0.009 : 0) +
      (u.task === 'rally' && this.t - u.lastHit > 4 ? 0.032 : 0) -
      (u.link < 0.27 ? 0.0016 : 0)
    u.morale = clamp(u.morale + dt * morale, 0.1, 0.99)
  }
  victory() {
    if (this.mode === 'field') {
      const outcome = encounterOutcome(this)
      if (outcome) {
        if (this.packs) returnPacks(this)
        this.result = outcome
        for (const b of this.staff)
          for (const h of b.history) if (h.before && !h.after) h.after = snapshot(this, b.side)
        this.log(-1, outcome.reason, 1)
      }
      return
    }
    const forced = this.command[0].retreat != null && this.t - this.command[0].retreat > 18
    const count = this.objectives.filter((o) => o.taken).length
    const defeated = !this.units.some((u) => !u.side && active(u))
    const eliminated = !this.units.some((u) => u.side && active(u))
    const linked = this.network[0].online.length
    const cut = linked === 2 && this.objectives.some((o) => !o.taken && o.blocked)
    const extra = markProgress(this) || missionWin(this)
    const clear = !!extra || linked === 3 || cut || (eliminated && linked >= 1)
    if (forced || clear || defeated || this.t >= this.limit) {
      const win = !forced && clear
      const reason = forced
        ? '主动脱离 · 保存剩余战力'
        : extra
          ? extra
          : linked === 3
            ? '三个功能节点全部接网'
            : cut
              ? '两处联网并封锁剩余节点'
              : win
                ? '敌方作战分队已瓦解'
                : defeated
                  ? '机动与火力分队失去战力'
                  : '行动超时 · 保持 ' + count + ' / 3 个据点'
      const partial =
        !win &&
        !forced &&
        !!linked &&
        (this.stats[0].deliveries > 0 || this.stats[0].evacuated > 0 || linked >= 2)
      if (this.packs) returnPacks(this)
      this.result = { win, partial, reason: partial ? '部分成功 · ' + reason + ' · 可带队继续' : reason }
      for (const b of this.staff)
        for (const h of b.history) if (h.before && !h.after) h.after = snapshot(this, b.side)
      this.log(-1, reason, 1)
    }
  }
  step() {
    if (this.result) return
    this.t = ++this.tick / 10
    drift(this, dt)
    this.smokes = this.smokes.filter((v) => v.end > this.t)
    upkeep(this)
    this.nav.update()
    this.deliver()
    updateSupport(this, dt)
    updateNodes(this)
    updateWorks(this)
    if (this.armies && this.tick % 10 === 0) armyTick(this)
    if (this.tick === 1 || this.tick % 5 === 0) {
      for (const s of [0, 1]) this.sense(s)
      rateServices(this)
      coordinateTeams(this)
      for (const s of [0, 1]) {
        this.strategy(s)
        this.coordinate(s)
      }
    }
    this.salvos()
    if (this.packs) updateHandoffs(this)
    // Rotate the first side each tick so a fixed role in the deployment list has no initiative privilege.
    const start = this.tick % this.units.length
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[(start + i) % this.units.length]
      if (live(u)) this.runUnit(u)
    }
    updateTraces(this)
    this.victory()
  }
}
