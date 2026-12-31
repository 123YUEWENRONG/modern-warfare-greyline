// Service ratings are physical. Staff recommendations see only own reports.
import { distance as d, living, current, rules, note, percent, snapshot, point } from './command.js'
import { leave } from './traces.js'
export const serviceRules = {
  stable: 0.66,
  weak: 0.4,
  cutRatio: 1.4,
  rotationPenalty: 0.35,
  escortRange: 11,
  escortProtection: 0.24,
  serviceFloor: 0.15,
  minCoverage: 0.45,
  restTime: 7,
  restCooldown: 55,
  restBedTime: 12,
  reportWindow: 12,
  observationCycle: 5,
  dangerLimit: 5,
}
const cfg = serviceRules
const clamp = (v) => Math.min(1, Math.max(0, v))
const role = (units, r) => units.find((u) => u.role === r)
const threats = (s, i, p, r) =>
  s.intel[i]
    .filter((e) => !e.disabled && s.t - e.time < cfg.reportWindow && d(e, p) < r)
    .reduce((n, e) => n + e.confidence, 0)
const body = (s, i) => s.units.filter((u) => living(u) && u.side === i)
export function blockade(s, o, side, near, power, valid) {
  const b = s.staff[side],
    old = b[o.code],
    list = near[side].filter(valid)
  const smoke = s.smokes.some((q) => d(q, o) < q.r + 2)
  const w = list.sort(
    (a, c) => Number(c.id === b.shifts[o.code]?.id) - Number(a.id === b.shifts[o.code]?.id) || c.n - a.n,
  )[0]
  const since = w?.id === old?.id ? (old?.since ?? s.t) : s.t
  const age = s.t - since
  const fort = w && s.works.some((a) => a.side === side && a.status === 'done' && d(a, w) < 8)
  const strong = w
    ? clamp(
        0.33 +
          w.n * 0.066 +
          w.link * 0.23 +
          (fort ? 0.17 : 0) +
          0.1 * (list.length - 1) -
          w.suppression * 0.59 -
          w.fatigue * 0.23 -
          (s.command[side].ew ? 0.12 : 0) -
          clamp((age - rules.shift) / 50) * cfg.rotationPenalty -
          (w.ammo <= 2 ? 0.18 : 0) -
          (0.19 * power[1 - side]) / Math.max(1, power[side]),
      )
    : 0
  const cut = power[1 - side] > power[side] * cfg.cutRatio
  const value = smoke || cut ? 0 : strong
  const status = cut ? '被切断' : value < cfg.weak ? '失效' : value < cfg.stable ? '削弱' : '稳固'
  const reason = smoke
    ? '烟幕遮蔽观察扇区'
    : cut
      ? '警戒线失去控制'
      : !w
        ? near[side].length
          ? '检查弹药、射界、链路和压制'
          : '等待警戒队就位'
        : age > rules.shift
          ? '哨位疲劳，建议交接'
          : w.ammo <= 2
            ? '余弹过低'
            : w.suppression > 0.22
              ? '受压制'
              : s.command[side].ew
                ? '电子干扰'
                : fort
                  ? '工事支撑'
                  : '维持观察与通信'
  b[o.code] = { value, status, reason, id: w?.id, since }
  if (old?.status !== status)
    note(s, side, '封锁', o.code + ' 警戒线 · ' + status, reason, '强度 ' + percent(value), w)
  if (w && value >= cfg.weak) {
    w.fatigue = clamp(w.fatigue + 0.0009)
    if (w.id === b.shifts[o.code]?.id) {
      s.network[side].posts[o.code] = w.id
      b.shifts[o.code].old = null
    }
    return w
  }
  return null
}
export function damageService(s, p, r) {
  for (const b of s.staff) {
    b.posts = b.posts.filter((site) => {
      if (d(site, p) > r) return true
      note(s, b.side, '中断', '临时中继受损', '近处爆炸', '停止转发')
      return false
    })
  }
  s.hazards.push({ ...point(p), clear: false, known: [], r: 3.2 })
}
export function convoyRisk(s, v) {
  const i = v.side,
    t = s.staff[i],
    leg = current(s, v)
  const escort = s.units.find(
    (a) =>
      living(a) &&
      a.side === i &&
      current(s, a)?.kind === 'escort' &&
      a.directive.subject === v.id &&
      d(a, v) < cfg.escortRange &&
      a.ammo > 0,
  )
  const points = [v, ...(leg?.route?.slice(leg.idx) || []), s.units[v.deliveryId - 1] || v]
  const path = [...points]
  for (let j = 1; j < points.length; j++)
    for (let a = 0.2; a < 1; a += 0.2)
      path.push({
        x: a * points[j].x + (1 - a) * points[j - 1].x,
        z: a * points[j].z + (1 - a) * points[j - 1].z,
      })
  const danger = s.intel[i]
    .filter((a) => !a.disabled && s.t - a.time < 11 && path.some((p) => d(a, p) < 12))
    .reduce((v, e) => v + e.confidence, 0)
  t.risk = clamp(
    danger * 0.27 +
      (v.link < 0.3 ? 0.18 : 0) +
      (s.hazards.some((h) => !h.clear && h.known.includes(i) && path.some((p) => d(h, p) < 4)) ? 0.35 : 0) -
      (escort ? cfg.escortProtection : 0),
  )
  t.escort = escort?.id
}
export function rateServices(s) {
  if (s.tick % 10 && s.tick !== 1) return
  for (const b of s.staff) {
    const i = b.side,
      n = s.network[i],
      units = body(s, i)
    const hq = role(units, 'hq'),
      truck = role(units, 'supply'),
      medic = role(units, 'medic')
    const r = s.resources[i],
      cmd = s.command[i],
      last = b.previous
    b.posts = b.posts.filter((v) => v.until > s.t)
    b.batteries = clamp(
      b.batteries + (b.ew ? -0.029 : b.quiet ? 0.014 : n.depot && r.fuel ? 0.007 : n.relay ? -0.0035 : 0.001),
    )
    b.beds = b.beds.filter((t) => s.t < t)
    for (const h of s.hazards)
      if (!h.clear && !h.known.includes(i) && units.some((u) => d(u, h) < 14 && s.nav.los(u, h, true)))
        h.known.push(i)
    if (truck) convoyRisk(s, truck)
    else {
      b.risk = 1
      b.escort = null
    }
    const antenna = hq?.deployed && hq.hp > 0
    const screened = n.relay && hq && !s.nav.los(hq, n.relay, true)
    const exposure = hq && !hq.camouflaged && s.t - hq.lastHit < 10
    b.cover =
      n.relay && hq
        ? clamp(
            (0.36 + 0.4 * b.batteries + (antenna ? 0.22 : 0)) *
              (cmd.ew ? 0.58 : 1) *
              (screened ? 0.87 : 1) *
              (b.quiet ? 0.28 : 1) *
              (exposure ? 0.64 : 1) *
              (hq.hp / 100),
          )
        : 0
    b.flow =
      n.depot && truck && (r.ammo || truck.supplyAmmo)
        ? clamp(
            (1 - b.risk * 0.75) *
              (truck.link < 0.3 ? 0.3 : 1) *
              (truck.hp / 100) *
              (current(s, truck)?.kind === 'stop' ? 0 : 1),
          )
        : 0
    b.capacity = n.exit
      ? clamp(
          ((2 - b.beds.length) / 2) *
            (medic ? 1 : 0.52) *
            (r.med ? 1 : 0.55) *
            (1 - clamp(threats(s, i, n.exit, 13) * 0.25)),
        )
      : 0
    b.coverWhy = !n.relay
      ? '待接网或受损'
      : !hq
        ? '通信组失能'
        : b.quiet
          ? '静默，压低发射功率'
          : !antenna
            ? '天线尚未架设'
            : cmd.ew
              ? '电子干扰'
              : exposure
                ? '天线暴露受击'
                : screened
                  ? '地形遮蔽'
                  : '天线工作中'
    b.flowWhy = !truck
      ? '补给车失能'
      : !n.depot
        ? '基地发车'
        : b.risk > 0.55
          ? '道路有接触报告'
          : truck.link < 0.3
            ? '调度断联'
            : truck.state
    b.medWhy = !n.exit
      ? '回基地移交'
      : b.beds.length >= 2
        ? '接应位占满'
        : !medic
          ? '缺医疗兵'
          : !r.med
            ? '药品耗尽'
            : '空位 ' + (2 - b.beds.length) + ' / 2'
    const cuts = Object.keys(n.cuts || {}).filter((key) => n.cuts[key].cut)
    if (cuts.some((key) => key.includes('A')) && n.relay) {
      b.cover *= 0.78
      b.coverWhy = '联络路中断 · 中继受限'
    }
    if (cuts.some((key) => key.includes('B')) && n.depot) {
      b.flow *= 0.58
      b.flowWhy = '联络路中断 · 转运绕行'
    }
    if (cuts.some((key) => key.includes('C')) && n.exit) {
      b.capacity *= 0.65
      b.medWhy = '联络路中断 · 警戒不足'
    }
    b.backlog = s.casualties.filter((c) => c.side === i && !c.evacuated && !c.dead).length
    b.held = b.cover >= cfg.minCoverage ? b.held + 1 : 0
    b.isolation = n.online.length && !s.network[1 - i].depot && !s.network[1 - i].relay ? b.isolation + 1 : 0
    const canRest = (u) =>
      n.exit &&
      b.capacity > 0.2 &&
      d(u, n.exit) < 6 &&
      !u.carry &&
      !u.firing &&
      !u.seen.length &&
      u.suppression < 0.29 &&
      (u.fatigue > 0.34 || u.morale < 0.69 || current(s, u)?.kind === 'rally') &&
      !(u.nextRegroup > s.t)
    for (const u of units) if (!canRest(u)) u.regroupTicks = 0
    if (n.exit && b.capacity > 0.2) {
      for (const u of units)
        if (canRest(u)) {
          u.regroupTicks = (u.regroupTicks || 0) + 1
          if (u.regroupTicks < cfg.restTime) continue
          if (!r.med) break
          r.med--
          u.fatigue = clamp(u.fatigue - 0.23)
          u.morale = clamp(u.morale + 0.12)
          const a = Math.min(r.ammo, Math.max(0, u.maxAmmo - u.ammo), 4)
          u.ammo += a
          r.ammo -= a
          u.nextRegroup = s.t + cfg.restCooldown
          u.regroupTicks = 0
          b.rested++
          b.beds.push(s.t + cfg.restBedTime)
          note(s, i, '完成', '接应站重整', '消耗医疗品 1 · 弹药 ' + a, '缓解疲劳，恢复士气', u)
          break
        }
    }
    if (last) {
      for (const [k, name] of Object.entries({ A: '通信覆盖', B: '补给吞吐', C: '后送容量' })) {
        const value = { A: b.cover, B: b.flow, C: b.capacity }[k]
        if (last[k] > cfg.serviceFloor !== value > cfg.serviceFloor || Math.abs(value - last[k]) > 0.48)
          note(
            s,
            i,
            '保障',
            k + ' ' + name,
            { A: b.coverWhy, B: b.flowWhy, C: b.medWhy }[k],
            percent(last[k]) + ' → ' + percent(value),
          )
      }
    }
    // The movement estimate only compares two reports. Never consult the
    // enemy's orders, reserve flag or live coordinates in the staff view.
    if (s.tick % (10 * cfg.observationCycle) === 0) {
      const reports = s.intel[i].filter(
        (e) => !e.disabled && e.confidence >= 0.5 && s.t - e.time < cfg.observationCycle,
      )
      b.trends = reports.map((e) => {
        const old = b.previousReports?.find((v) => v.id === e.id)
        const site = [...s.objectives].sort((a, c) => d(a, e) - d(c, e))[0]
        const shift = old ? d(old, site) - d(e, site) : 0
        const motion = shift > 4 ? '正接近' : shift < -4 ? '正远离' : old && d(e, old) > 5 ? '侧向移动' : '活动'
        return { ...e, motion, site: site.code }
      })
      b.previousReports = reports.map((e) => ({ ...e }))
    }
    b.previous = snapshot(s, i)
    for (const code of 'ABC') if (n.policy.modes[code] !== 'block') delete b[code]
    b.alerts = advise(s, i, units)
  }
}
export function advise(s, i, units = body(s, i)) {
  const n = s.network[i],
    b = s.staff[i],
    r = s.resources[i],
    cmd = s.command[i]
  const list = []
  const add = (weight, title, reason, choice, u, code) =>
    list.push({ weight, title, reason, choice, uid: u?.id, code })
  for (const o of s.mode === 'field' ? [] : s.objectives) {
    const k = o.code,
      mode = n.policy.modes[k],
      risk = threats(s, i, o, 19)
    if (mode === 'drop') continue
    if (mode === 'block' && b[k]) {
      const a = b[k]
      add(
        38 + (1 - a.value) * 49,
        k + ' 封锁' + a.status,
        a.reason,
        '派新哨交接会抽走一路机动兵力。',
        s.units[a.id - 1],
        k,
      )
    } else if (o.owner === i && (o.broken || o.contested)) {
      add(
        95,
        k + ' ' + o.label + '中断',
        o.broken ? '设施受损，等待现场检查' : '警戒区遭到争夺',
        '派工兵并留人警戒，或放弃本站以腾出人手。',
        null,
        k,
      )
    } else if (o.operation?.side === i && o.operation.paused)
      add(80, k + ' ' + o.name + '受阻', o.operation.reason, '改为就地抢通可节省等待，但步兵作业慢。', null, k)
    else if (risk > 0.38)
      add(
        Math.min(91, 44 + 13 * risk),
        k + ' ' + o.name + '接敌',
        '附近有尚未过期的接触报告',
        '转移预备队会减少后方保护，烟幕也会遮住己方射界。',
        null,
        k,
      )
  }
  const danger = units
    .map((u) => ({
      u,
      r:
        u.suppression * 0.6 +
        (1 - u.morale) * 0.3 +
        (s.t - u.lastHit < 4 ? 0.34 : 0) +
        (u.link < 0.25 ? 0.18 : 0) +
        (u.ammo === 0 && u.maxAmmo ? 0.28 : 0),
    }))
    .sort((a, b) => b.r - a.r)[0]
  if (danger?.r > 0.14)
    add(
      46 + Math.min(52, danger.r * 53),
      danger.u.name + ' 承压',
      danger.u.degrade + ' · 压制 ' + percent(danger.u.suppression),
      '调整撤退路线可保全人员，原方向会出现空缺。',
      danger.u,
    )
  const truck = role(units, 'supply')
  if (!truck) {
    const disabled = s.units.some((v) => v.side === i && v.role === 'supply' && !v.wreck && v.disabled)
    add(
      90,
      '前送补给中断',
      disabled ? '补给车失能，货物留在车上' : '已无可出动的补给车',
      disabled ? '抽调工兵抢修会推迟其他作业，临时改为自行回库。' : '保留余弹或缩短战线。缺弹分队需自行回库。',
      null,
      'B',
    )
  } else if (b.risk > 0.19)
    add(
      55 + b.risk * 35,
      '前送路线风险 ' + percent(b.risk),
      b.escort ? '已有护卫，路线仍受威胁' : '缺少随行护卫或道路受阻',
      '调整拐点会增加里程，护卫需离开原阵位。',
      truck,
      'B',
    )
  if (n.relay && b.batteries < 0.32)
    add(
      78,
      '通信电量 ' + percent(b.batteries),
      b.ew ? '干扰机正在消耗供电' : '远端覆盖逐渐缩小',
      '静默充电将降低链路，维持补给站和油料也能恢复电量。',
      role(units, 'hq'),
      'A',
    )
  if (truck && r.ammo + truck.supplyAmmo < 18)
    add(
      72,
      '机动弹药余量 ' + (r.ammo + truck.supplyAmmo),
      '仓库 ' + r.ammo + ' · 车载 ' + truck.supplyAmmo,
      '限制交战或改为谨慎接敌，压制能力也会下降。',
      truck,
      'B',
    )
  if (b.backlog)
    add(
      Math.min(94, 54 + b.backlog * 10),
      '待后送 ' + b.backlog + ' 人',
      b.medWhy + ' · 医疗品 ' + r.med,
      '指定伤员和接应站，搬运将占用一个分队。',
      role(units, 'medic'),
      'C',
    )
  if (cmd.ew || cmd.link < 0.58 || (b.cover > 0 && b.cover < 0.46))
    add(
      75,
      '链路衰减 ' + percent(cmd.link),
      cmd.ew ? '电磁环境恶化' : b.coverWhy,
      '移站需要收拢和重新架设，临时中继消耗 1 备件。',
      role(units, 'hq'),
      'A',
    )
  if (b.pressure > 0.42)
    add(
      83,
      '指挥负荷 ' + percent(b.pressure),
      '其他方向延迟与保守执行增加',
      '提前解除干预能释放并发名额，注意力逐渐恢复。',
    )
  const approval = s.requests
    .filter((q) => q.side === i && q.decision == null)
    .sort((a, b) => a.expires - b.expires)[0]
  if (approval)
    add(
      96,
      '火力待决 · 余 ' + Math.max(0, Math.ceil(approval.expires - s.t)) + ' 秒',
      approval.text,
      '在收发记录中复核。修正需传递时间，超时保留库存。',
    )
  if (!list.length) add(20, '当前态势稳定', '尚未发现紧急断点', s.mode === 'field' ? '可加速推演，参见顶部胜负条件。' : '可加速推演。接敌后复核首攻方向，保留预备队。')
  return list.sort((a, b) => b.weight - a.weight).slice(0, cfg.dangerLimit)
}
export function missionWin(s) {
  const b = s.staff[0],
    n = s.network[0]
  switch (s.scenario.mission) {
    case 'signal':
      return b.held >= rules.hold && n.online.length >= 2 && n.relay ? '通信覆盖持续达标，第二站联通' : ''
    case 'convoy':
      return b.arrivals >= 2 && b.loads && n.depot ? '前送装载与两次交接完成' : ''
    case 'aid':
      return b.patients >= 2 && b.rested && n.exit ? '后送与重整完成' : ''
    case 'isolate': {
      if (b.isolation < rules.close || !n.online.length) return ''
      const isolated = s.objectives.find((o) => !o.online)
      const prisoners = body(s, 1).filter(
        (u) => (!isolated || d(u, isolated) < 16) && !['hq', 'supply', 'tow', 'apc'].includes(u.role),
      )
      for (const u of prisoners) {
        u.surrendered = true
        u.disabled = true
        u.state = '放下武器'
        leave(s, u, 'prisoner')
      }
      note(
        s,
        1,
        '中断',
        '通信与补给线崩溃',
        '孤立 ' + rules.close + ' 秒',
        '停止抵抗 ' + prisoners.length + ' 队',
      )
      return '对方指挥与补给网络瓦解 · ' + prisoners.length + ' 队停止抵抗'
    }
  }
  return ''
}
