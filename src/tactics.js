// Unit decisions use a per-side radio board plus the unit's own current sightings.
// No path from a received trace or a stale contact to a direct-fire target.
import { event } from './atoms.js'
import { weapons } from './doctrine.js'

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const pt = ({ x, z }) => ({ x, z })
const clamp = (x, l = 0, h = 1) => Math.max(l, Math.min(h, x))
const live = (u) => u && u.n > 0 && !u.disabled && !u.wreck && !u.transit
const line = (u) => ['rifle', 'reserve', 'mg', 'scout', 'at', 'sniper', 'apc'].includes(u.role)
const mobile = (u) => ['rifle', 'reserve', 'scout'].includes(u.role)
const gain = (u, p, m) => {
  const k = Math.min(1, m / Math.max(0.01, dist(u, p)))
  return { x: u.x + (p.x - u.x) * k, z: u.z + (p.z - u.z) * k }
}
const danger = (s, u) => u.suppression > 0.23 || s.t - u.lastHit < 3.5 || u.seen.length > 0
const maintenance = (u) => ['reload', 'jam', 'switchAmmo', 'barrel', 'smoke'].includes(u.action?.id)
const value = { hq: 10, mortar: 9, sniper: 9, mg: 8, at: 7, fpv: 7, scout: 5 }
const weight = (o) => value[o.role] || 1
const active = (s, u) =>
  live(u) &&
  !u.manual &&
  !u.directive?.active &&
  !(u.departure > s.t) &&
  !u.nodeJob &&
  !u.constructId &&
  !u.service &&
  !u.servicing &&
  !u.carry &&
  !u.towId &&
  (u.role !== 'reserve' ||
    s.orders[u.side].reserve ||
    (s.network[u.side].policy.reserve !== 'hold' && !s.groupFor(u).auto))

function radio(s, u, hq) {
  if (!live(hq)) return 0
  const screened = u !== hq && !s.nav.los(u, hq, true)
  return clamp(
    u.link * (0.68 + 0.32 * u.morale) * (0.65 + (0.35 * hq.hp) / 100) -
      (hq.deployed === false ? 0.08 : 0) -
      (screened ? 0.06 : 0) -
      (s.command[u.side].ew ? 0.08 : 0) -
      u.suppression * 0.12,
  )
}
function direct(s, a, b) {
  return dist(a, b) <= 9 && s.nav.los(a, b) && a.morale > 0.23 && b.morale > 0.23
}
function canShare(s, a, b) {
  return (a.radioQuality >= 0.35 && b.radioQuality >= 0.35) || direct(s, a, b)
}
function observed(s, u) {
  const marks = []
  for (const id of u.seen) {
    const v = s.units[id - 1]
    if (!live(v) || v.side === u.side) continue
    // Only the sense pass may contribute IDs. Copy values, never retain enemy references.
    marks.push({
      id,
      role: v.role,
      ...pt(v),
      time: s.t,
      source: u.name,
      observer: u.id,
      confidence: clamp(0.89 + 0.1 * u.training - 0.25 * u.suppression),
    })
  }
  return marks
}
function transmit(s, net, units) {
  const hq = units.find((u) => u.role === 'hq')
  const packets = new Map()
  net.online = 0
  for (const old of net.reports) {
    const confidence = old.confidence - (s.command[net.side].ew ? 0.1 : 0.055)
    if (s.t - old.time < 5 && confidence > 0.32) packets.set(old.id, { ...old, confidence })
  }
  for (const u of units) {
    u.radioQuality = radio(s, u, hq)
    u.localReports = observed(s, u)
    if (u.radioQuality < 0.35) continue
    net.online++
    // Weak links skip frames. Report confidence decays on the board during outages.
    if (u.radioQuality < 0.55 && (Math.floor(s.t * 2) + u.slot) % 3) continue
    for (const mark of u.localReports) {
      const confidence = mark.confidence * (0.65 + 0.35 * u.radioQuality)
      const prior = packets.get(mark.id)
      if (!prior || prior.confidence < confidence) packets.set(mark.id, { ...mark, confidence })
    }
  }
  net.reports = [...packets.values()]
}
function note(s, net, u, code, kind, title, reason, result, chain = '', delay = 6) {
  const key = u.id + '-' + code
  if ((net.notices[key] ?? -1) > s.t) return
  net.notices[key] = s.t + delay
  event(s, u, kind, title, reason, result, chain)
}
function select(s, net, u, p) {
  const prior = u.drill
  if (!p) {
    if (prior && prior.mode !== 'normal') u.nextPlan = 0
    u.drill = null
    return
  }
  p.score = clamp(Math.round(p.score), 0, 100)
  const changed = prior?.mode !== p.mode || prior?.chain !== p.chain || prior?.name !== p.name
  if (changed && (prior || p.mode !== 'normal')) u.nextPlan = 0
  if (changed && p.mode !== 'normal' && !p.chain) {
    note(
      s,
      net,
      u,
      'drill',
      p.mode === 'evade' ? 'counter' : 'team',
      p.name + ' · ' + p.score + ' 分',
      p.reason,
      p.targetId ? '按本组射界复核' : '服从任务地域',
      '',
      12,
    )
  }
  u.drill = { ...p, until: s.t + 0.65 }
}
function near(u, box, width) {
  return Math.abs(box.x - u.x) <= box.w / 2 + width && Math.abs(box.z - u.z) <= box.d / 2 + width
}

// Timed phases are shared only by pairs which can still communicate.
// Deliberately short windows avoid freezing a squad in a permanent covering role.
function pairUp(s, units) {
  const pairs = new Map()
  for (const u of units) {
    if (!mobile(u) || !active(s, u) || !u.ammo || pairs.has(u.id) || u.suppression > 0.74) continue
    const mate = units
      .filter(
        (v) =>
          v !== u &&
          mobile(v) &&
          active(s, v) &&
          v.ammo &&
          v.suppression < 0.74 &&
          !pairs.has(v.id) &&
          v.groupKey === u.groupKey &&
          dist(u, v) < 17 &&
          canShare(s, u, v),
      )
      .sort((a, b) => dist(u, a) - dist(u, b))[0]
    if (mate) {
      pairs.set(u.id, mate)
      pairs.set(mate.id, u)
    }
  }
  return pairs
}

function assess(s, net, u, mate) {
  const g = s.groupFor(u)
  if (!line(u) || !active(s, u)) return null
  const side = u.side,
    F = side ? -1 : 1,
    lane = Math.sign(u.lane) || F
  const link = u.radioQuality >= 0.35
  const goal = u.defense || g.goal
  const gap = dist(u, goal)
  const choices = []
  const add = (name, mode, score, reason, point, targetId) => {
    if (point) point = s.nav.free(point, u.role === 'apc' ? 1.6 : 0.42)
    choices.push({ name, mode, score, reason, point, targetId })
  }
  const local = u.localReports
  const contacts = local.length
    ? local
    : link
      ? net.reports.filter((e) => s.t - e.time < 2 && e.confidence > 0.55 && dist(u, e) < 28)
      : []
  const threat = contacts.slice().sort((a, b) => dist(a, u) - dist(b, u))[0]
  const inRange = local.filter((mark) => dist(u, mark) <= weapons[s.weapon(u, mark)][0])
  const fire = !!inRange.length,
    dangerNow = danger(s, u)
  const exhausted = u.fatigue > 0.8 || u.morale < 0.38 || u.load > 0.75
  const vigor = 12 * (1 - u.fatigue) - 7 * u.suppression - 4 * u.load + u.training * 3 + u.morale * 4
  const trigger = Math.floor(s.t * 2)
  const waypoint = (g.route?.length ?? 0) > (u.wayIndex || 0)
  const mission = g.mission === 'withdraw'
  const style = g.style === 'auto' ? u.style : g.style
  const strong = style === 'assault'
  const base = s.bases[side]
  const back = gain(u, base, 5)
  if (u.droneWarningUntil > s.t && !u.carry) {
    add(
      '反无人机规避',
      'evade',
      100,
      '本组收到近距无人机告警',
      s.nav.seek(u, { x: u.x - 1.5 * F, z: u.z + 3 * lane }, threat, 2.5),
    )
  }
  if (!u.ammo || maintenance(u) || u.resting || u.suppression > 0.8 || waypoint) {
    add('保持原令', 'normal', 95, waypoint ? '途经点优先' : '恢复战斗力优先')
  } else if (mission) {
    if (mate && dangerNow && !exhausted) {
      const guard = u.id < mate.id === (Math.floor(s.t / 2) % 2 === 0)
      add(
        guard ? '交替后撤 · 断后' : '交替后撤 · 撤出',
        guard ? 'cover' : 'withdraw',
        83,
        '与' + mate.name + '保持接力',
        guard ? undefined : back,
        threat?.id,
      )
    } else add('脱离接触', 'normal', 64, '按撤出任务执行')
  } else {
    add('按令推进', 'normal', 40 + vigor + (strong ? 8 : 0), link ? '保持队形和作战地域' : '失联时沿用本地任务')
    if (
      mobile(u) &&
      !exhausted &&
      gap > 9 &&
      g.mission !== 'hold' &&
      (!u.defense || s.command[side].pressure)
    ) {
      if (mate && threat) {
        const guard = u.id < mate.id === (Math.floor(s.t / 3) % 2 === 0)
        const label = '与' + mate.name + '交替，' + (guard ? '保障搭档通过' : '利用掩护移动')
        add(
          guard ? '交替掩护' : '交替推进',
          guard ? 'cover' : 'bound',
          52 + vigor + (u.cover > 0.23 && guard ? 5 : 0),
          label,
          undefined,
          threat.id,
        )
      }
      if (threat && link) {
        const phase = (trigger + u.slot * 5) % 34
        if (phase < 6 && (style === 'flank' || u.role === 'scout'))
          add(
            '侧翼绕后',
            'flank',
            61 + vigor,
            '正面接敌，侧翼有可达通路',
            { x: u.x + 3.4 * F, z: u.z + lane * 3.8 },
            threat.id,
          )
        if (mate && u.role === 'rifle' && phase >= 14 && phase < 22 && style === 'flank') {
          const feint = phase < 19
          add(
            feint ? '佯攻牵制' : '佯攻脱离',
            feint ? 'bound' : 'withdraw',
            64 + vigor,
            '配合' + mate.name + '侧向接近',
            feint ? undefined : gain(u, base, 2),
            threat.id,
          )
        }
      }
      if (!fire && s.smokes.some((q) => dist(q, u) < 7 && q.end > s.t))
        add('封烟转移', 'bound', 62 + vigor, '现有烟幕遮蔽观察线')
      if (!fire && threat && strong) add('压制后机动', 'bound', 60 + vigor, '同组报告敌情，未进入直射范围')
    }
    if (dangerNow && threat && u.suppression > 0.48) {
      add(
        '受压脱离',
        'withdraw',
        78 + 16 * u.suppression,
        '压制上升，转入后方近掩体',
        s.nav.seek(u, back, threat, 2),
      )
    }
    if (fire && threat) {
      if (u.role === 'mg' || u.role === 'apc') {
        const offset = net.reports.find(
          (e) => link && e.id === threat.id && e.observer !== u.id && s.t - e.time < 1.1,
        )
        add(
          offset ? '交叉火力' : '压制掩护',
          'cover',
          58 + vigor * 0.55 + (offset ? 7 : 0),
          offset ? offset.source + '也已确认接触' : '射界内存在威胁',
          undefined,
          threat.id,
        )
      }
      if (u.role === 'sniper') {
        const priority = inRange.slice().sort((a, b) => weight(b) - weight(a))[0]
        add('搜索高威胁目标', 'cover', 66 + u.cover * 6, '本组目视复核', undefined, priority.id)
      }
    }
    if (mobile(u) && !exhausted && !fire && !u.defense && g.mission !== 'hold') {
      const clues = link ? [...(s.clues?.[side] || []), ...(u.clues || [])] : u.clues || []
      const clue = clues.find(
        (q) => q.confidence > 0.46 && s.t - q.time < 7 && dist(q, u) < 9 && dist(q, goal) < gap,
      )
      if ((clue || threat) && (trigger + u.slot * 3) % 20 < 5) {
        const p = clue || threat
        const trench = s.map.trenches.find((t) => near(u, t, 2.2))
        const building = s.nav
          .local(u.x, u.z)
          .find((t) => (t.kind === 'house' || t.kind === 'factory') && near(u, t, 2.6))
        if (trench) {
          const point = {
            x: clamp(p.x, trench.x - trench.w / 2, trench.x + trench.w / 2),
            z: clamp(p.z, trench.z - trench.d / 2, trench.z + trench.d / 2),
          }
          add('沿壕搜索', 'search', 72, '核查壕内死角', gain(u, point, 3))
        } else if (building) {
          // Buildings in this slice are solid. Sweep the corner and threshold,
          // never claim an interior kill or move through a collision volume.
          const corner = {
            x: building.x + Math.sign(u.x - building.x) * (building.w / 2 + 0.8),
            z: building.z + Math.sign(p.z - building.z) * (building.d / 2 + 0.8),
          }
          add('清房 · 检查出入口', 'search', 71, '建筑遮挡，切角确认门窗外侧', gain(u, corner, 2.8))
        } else if (clue)
          add('搜索警戒', 'search', 60 + 5 * clue.confidence, '只发现痕迹，先核实再接敌', gain(u, clue, 3.2))
      }
    }
    if (
      !fire &&
      u.cover > 0.27 &&
      gap < 8 &&
      (g.mission === 'hold' || u.role === 'sniper' || !link || u.role === 'scout')
    ) {
      add('伪装隐蔽', 'hide', 69 + u.cover * 7, link ? '掩体内静默警戒' : '中继不稳，就地缩小暴露')
    }
  }
  choices.sort((a, b) => b.score - a.score)
  const win = choices[0]
  win.alternative = choices[1]?.name
  return win
}

const jobName = {
  escort: '后送掩护',
  route: '路线警戒',
  tow: '拖曳警戒',
  security: '作业警戒圈',
  salvage: '缴获检查掩护',
  relay: '中继抢修',
  winch: '牵引解困',
  sniper: '狙击复核',
  mortar: '观察修正',
}
const fallback = {
  escort: '就地止血，缩短搬运段',
  route: '短程拖拽，择机通过',
  tow: '拖救车自行避险',
  security: '工兵按威胁暂停作业',
  salvage: '就地检查，必要时放弃物资',
  relay: '沿用分队末次指令',
  winch: '停止牵引，保留挂接',
  sniper: '改由观察员复核',
  mortar: '取消修正，侦察撤离',
}
const responder = { relay: 'engineer', winch: 'engineer', sniper: 'sniper', mortar: 'mortar' }
const face = { sniper: '狙击组', mortar: '炮组', relay: '工兵', winch: '工兵' }

function refuse(s, net, q, reason) {
  const { from, key, chain } = q
  net.denied++
  event(s, from, 'reject', jobName[key] + ' · P' + q.priority, reason, fallback[key], chain)
  net.retry[chain] = s.t + (q.observation ? 0.5 : 4)
  if (q.observation) {
    q.observation.stage = key === 'sniper' ? 'mortar' : 'exit'
    q.observation.started = s.t
  }
}
function finish(s, net, job, kind, why, result) {
  const u = s.units[job.from - 1],
    v = s.units[job.to - 1]
  if (v.correction?.chain === job.chain) v.correction = null
  if (v.winchRequest?.chain === job.chain) v.winchRequest = null
  if (v.relayRequest?.chain === job.chain) v.relayRequest = null
  if (u.escortId === job.to) {
    u.coveredUntil = 0
    u.escortId = null
  }
  job.done = true
  event(s, u, kind, job.name, why, result, job.chain)
  net.retry[job.chain] =
    s.t + (job.key === 'sniper' || job.key === 'mortar' ? 0.25 : kind === 'success' ? 1.5 : 4)
}
function fireStage(s, net, job, ok, why) {
  const obs = net.observation
  const stage = job.key === 'sniper' ? 'mortar' : 'exit'
  finish(
    s,
    net,
    job,
    ok ? 'success' : 'interrupt',
    why,
    stage === 'mortar' ? '观察员重新核实落点' : '侦察组离开观察位',
  )
  if (obs && obs.chain === job.chain) {
    obs.stage = stage
    obs.started = s.t
  }
}
function reportContact(s, net, scout, out) {
  if (!scout) return
  const t = s.t
  if (!net.observation && t >= net.scoutReady && active(s, scout) && scout.localReports.length) {
    const high = scout.localReports
      .slice()
      .sort((a, b) => weight(b) - weight(a) || dist(scout, a) - dist(scout, b))[0]
    net.observation = {
      id: high.id,
      scoutId: scout.id,
      chain: '观察 · ' + scout.id + '/' + s.tick,
      stage: 'sniper',
      started: t,
      point: pt(high),
    }
    event(
      s,
      scout,
      'team',
      '侦察报点',
      weight(high) > 5 ? '本组目视高威胁接触' : '确认局部接触',
      '请求精确火力复核',
      net.observation.chain,
    )
  }
  const obs = net.observation
  if (!obs || net.jobs.some((j) => !j.done && j.chain === obs.chain)) return
  if (!active(s, scout) || s.orders[scout.side].mission === 'withdraw') {
    event(s, scout, 'interrupt', '中止引导', '侦察组另有任务', '取消协同', obs.chain)
    net.observation = null
    net.scoutReady = t + 9
    return
  }
  const mark = scout.localReports.find((p) => p.id === obs.id)
  if (!mark && obs.stage !== 'exit') {
    event(s, scout, 'degrade', '丢失目视接触', '先前报点不能代替持续观察', '取消引导', obs.chain)
    obs.stage = 'exit'
    obs.started = t
  }
  if (obs.stage === 'exit') {
    if (!obs.exiting) {
      obs.exiting = true
      obs.exitPoint = gain(scout, s.bases[scout.side], 4)
      if (danger(s, scout)) {
        const smokePoint = gain(scout, obs.point, 3.2)
        screen(s, net, scout, smokePoint, obs.chain)
      }
      event(s, scout, 'team', '侦察撤离', '观察窗口结束', '退向近处掩体', obs.chain)
    }
    if (t - obs.started >= 2.5) {
      net.observation = null
      net.scoutReady = t + 14
    }
    return
  }
  obs.point = pt(mark)
  out.push({
    from: scout,
    key: obs.stage,
    chain: obs.chain,
    priority: obs.stage === 'sniper' ? 75 : 78,
    observation: obs,
    target: mark,
  })
}
function screen(s, net, helper, p, chain) {
  if ((helper.lastTeamSmoke ?? -100) + 12 > s.t) return
  helper.lastTeamSmoke = s.t
  const side = helper.side
  const reason = !s.resources[side].smoke
    ? '烟幕耗尽'
    : s.command[side].smokeReady > s.t
      ? '投放冷却'
      : s.band[side] < 2
        ? '保留指令带宽'
        : helper.suppression > 0.55
          ? '压制过强'
          : helper.radioQuality < 0.35
            ? '协同断链'
            : s.smokes.some((q) => dist(p, q) < 5)
              ? '已有烟幕覆盖'
              : null
  const ok = !reason && s.smoke(helper, p)
  if (ok && helper.action?.id === 'smoke') helper.action.chain = chain
  event(
    s,
    helper,
    ok ? 'team' : 'degrade',
    ok ? '封烟掩护' : '封烟改案',
    reason || (ok ? '具备投放窗口' : '双手占用或投放受阻'),
    ok ? '等待烟幕生效' : '改用掩体和直射警戒',
    chain,
  )
}

function supportCalls(s, net, units, out) {
  const side = net.side,
    origin = s.bases[side]
  const hq = s.units.find((v) => v.side === side && v.role === 'hq')
  if (hq) {
    const state = !live(hq)
      ? '离线'
      : hq.hp < 60
        ? '受损'
        : hq.moving
          ? '转移'
          : hq.deployed === false
            ? '架设'
            : s.command[side].ew
              ? '干扰'
              : '在线'
    if (state !== net.relay) {
      net.relay = state
      net.relayId ??= '中继 · ' + hq.id + '/' + s.tick
      event(
        s,
        hq,
        state === '在线' ? 'success' : 'tier',
        '指挥节点 · ' + state,
        '同步组数 ' + net.online + ' / ' + units.length,
        state === '在线' ? '恢复情报同步' : '未连接的小组独立判断',
        net.relayId,
      )
      if (state === '在线') net.relayId = null
    }
    if ((hq.wreck || hq.hp < 60) && !hq.responding)
      out.push({ from: hq, chain: net.relayId, key: 'relay', priority: hq.wreck ? 98 : 89 })
  }
  for (const u of units) {
    if (u.role === 'tow' && u.bogged && !u.responding) {
      out.push({ from: u, key: 'winch', chain: u.service?.chain || '解困 · ' + u.id, priority: 94 })
      continue
    }
    if (!u.service || dist(origin, u) < 9) continue
    const mode = u.service.kind
    const chain = u.service.chain || '支援 · ' + u.id + '/' + u.assistId
    const risk = danger(s, u)
    const evacuated = !!u.carry
    const key =
      mode === 'wound'
        ? evacuated
          ? 'route'
          : 'escort'
        : u.role === 'tow' || u.towId
          ? 'tow'
          : mode === 'loot' || chain.startsWith('缴获')
            ? 'salvage'
            : 'security'
    const priority = s.orders[side].priority
    const urgent =
      key === 'escort' || key === 'route'
        ? priority === 'medical'
        : key === 'salvage'
          ? priority === 'loot'
          : priority === 'repair'
    const score =
      { route: 78, escort: 74, security: 67, tow: 61, salvage: 46 }[key] + (urgent ? 9 : 0) + (risk ? 11 : 0)
    // Approach alone when a routine job is well inside friendly territory.
    if (!risk && !(evacuated || u.towId || u.work > 0 || u.action?.passive)) continue
    out.push({ from: u, key, priority: score, chain })
  }
}

// Allocate the highest-priority feasible request first. A local gesture is a
// valid substitute for radio only for nearby escorts, never indirect fire.
function allocate(s, net, units, q) {
  const { key, from, chain, priority, target } = q
  const specialist = responder[key]
  const escort = !specialist
  const side = net.side
  const roster = units.filter(
    (v) =>
      v !== from && (specialist ? v.role === specialist : ['mg', 'rifle', 'reserve', 'scout'].includes(v.role)),
  )
  const deny = (why) => refuse(s, net, q, why)
  const parts = s.resources[side]
  if (key === 'relay' && parts.parts < (from.wreck ? 2 : 1)) return deny('备件不足')
  if (key === 'winch' && !parts.fuel) return deny('没有牵引燃料')
  if ((key === 'relay' || key === 'winch') && !s.orders[side].forward && dist(s.bases[side], from) > 20)
    return deny('工兵前出未授权')
  if (key === 'mortar') {
    if (s.orders[side].fire === 'off') return deny('间瞄授权关闭')
    if (!parts.shells) return deny('没有炮弹')
    if (!s.safe(side, target, 'mortar')) return deny('落区有友军')
  }
  if (!roster.length) return deny((face[key] || '警戒组') + '失能')
  const free = roster.filter(
    (v) => active(s, v) && !maintenance(v) && !net.jobs.some((j) => !j.done && j.to === v.id),
  )
  if (!free.length) return deny('可用分队被占用或尚未出发')
  const fit = free.filter(
    (v) =>
      v.suppression < 0.58 &&
      v.fatigue < 0.85 &&
      v.morale > 0.31 &&
      !(v.droneWarningUntil > s.t) &&
      ((!escort && key !== 'sniper') || v.ammo > 0),
  )
  if (!fit.length) return deny('压制、疲劳或弹药不足')
  const visible = fit.filter((v) =>
    escort
      ? dist(v, from) < 21 &&
        s.groupFor(v).mission !== 'withdraw' &&
        (s.groupFor(v).route?.length ?? 0) <= (v.wayIndex || 0)
      : key === 'sniper'
        ? dist(v, target) <= 42 && s.nav.los(v, target)
        : key === 'mortar'
          ? dist(v, target) > 13
          : true,
  )
  if (!visible.length)
    return deny(
      key === 'sniper'
        ? '狙击射线被遮挡或超距'
        : key === 'mortar'
          ? '距目标过近'
          : '附近小队受路线约束或距离过远',
    )
  const linked = visible.filter((v) =>
    key === 'relay' && from.wreck
      ? dist(from, v) < 12 || dist(from, s.bases[side]) < 8
      : (v.radioQuality >= 0.35 && from.radioQuality >= 0.35) ||
        ((escort || key === 'winch' || key === 'relay') && direct(s, v, from)),
  )
  if (!linked.length) return deny(s.command[side].ew ? '干扰阻断同步' : '通信不足且无法就近联络')
  const cost = (v) =>
    dist(v, from) + v.suppression * 11 + v.load * 4 + v.fatigue * 7 - (v.role === 'mg' ? 4 : 0)
  const to = linked.sort((a, b) => cost(a) - cost(b))[0]
  const local = (escort || key === 'winch' || key === 'relay') && direct(s, to, from)
  if (!local && key !== 'relay') {
    if (s.band[side] <= 1 || s.queue.some((v) => v.side === side) || (s.t < net.busyUntil && key !== 'mortar'))
      return deny('通信拥堵，保留指挥和火力带宽')
    if (!s.bandwidth(side)) return deny('没有可用带宽')
    net.busyUntil = s.t + 2
  }
  const job = {
    key,
    from: from.id,
    to: to.id,
    name: jobName[key],
    priority,
    chain,
    local,
    since: s.t,
    until: s.t + (key === 'sniper' ? 4 : key === 'mortar' ? 5 : escort ? 6 : 8),
    target: target?.id,
  }
  net.jobs.push(job)
  net.accepted++
  event(
    s,
    from,
    'team',
    job.name + ' · P' + priority,
    (local ? '就地联络' : '协同请求') + '获准',
    to.name + '接替',
    chain,
  )
  if (key === 'relay' || key === 'winch')
    to[key + 'Request'] = { id: from.id, ...pt(from), until: job.until, chain }
}

// Keep a request alive only while both ends have a viable local task. The
// service itself belongs to support.js; the board owns the escort, never the
// patient, salvage inventory or ammunition.
function maintain(s, net, j) {
  const a = s.units[j.from - 1],
    b = s.units[j.to - 1]
  const linked = a.radioQuality >= 0.35 && b.radioQuality >= 0.35
  const visible = direct(s, a, b)
  const combat = j.key === 'sniper' || j.key === 'mortar'
  const physical = j.key === 'relay' || j.key === 'winch'
  const stop = (reason) =>
    combat ? fireStage(s, net, j, false, reason) : finish(s, net, j, 'interrupt', reason, fallback[j.key])
  const completed = (why) => finish(s, net, j, 'success', why, '结束本轮协同')
  if (physical && j.key === 'relay' && live(a) && a.hp >= 60) return completed('中继已修复')
  if (physical && j.key === 'winch' && !a.bogged && live(a)) return completed('拖曳车恢复机动')
  if (!live(b) || b.side !== net.side) return stop('响应单位失能')
  if ((!live(a) && j.key !== 'relay') || a.side !== net.side) return stop('请求单位失能')
  if (a.service?.chain && a.service.chain !== j.chain && !physical) return stop('任务对象改变')
  if (s.orders[net.side].mission === 'withdraw' && !a.carry && !a.towId) return stop('指挥部转入撤出')
  if (j.key === 'sniper' && b.lastShotTarget === j.target && b.lastShot >= j.since)
    return fireStage(s, net, j, true, '狙击组已按射界完成射击')
  if (j.key === 'mortar' && b.lastCorrectionChain === j.chain)
    return fireStage(s, net, j, true, '观察修正已用于发射')
  if (physical) {
    // A technician already on site works from local information even if the
    // original relay was destroyed. There is no remote repair on this board.
    if (a.responding === b.id && b.assistId === a.id) return completed('工兵已接手现场任务')
    if (a.responding && a.responding !== b.id) return completed('已由其他工兵接手')
    if (j.until <= s.t || b.service) return stop(b.service ? '工兵正执行其他任务' : '工兵未能抵达')
    if (!s.orders[net.side].forward && dist(s.bases[net.side], a) > 20) return stop('撤销工兵前出许可')
    return
  }
  if (!active(s, b) || b.suppression > 0.72 || b.fatigue > 0.88 || b.morale < 0.28 || b.droneWarningUntil > s.t)
    return stop('响应组转为自保或已被占用')
  if (combat) {
    if (!linked) return stop('引导链路中断')
    const mark = a.localReports.find((m) => m.id === j.target)
    if (!mark) return stop('观察员丢失目视')
    if (j.until <= s.t) return stop(j.key === 'sniper' ? '狙击未获射击窗口' : '火力调度超出观察窗口')
    if (j.key === 'sniper') {
      if (!b.ammo || dist(b, mark) > 42 || !s.nav.los(b, mark)) return stop('弹药不足或射界受阻')
    } else {
      if (!s.resources[net.side].shells || s.orders[net.side].fire === 'off') return stop('间瞄授权或弹药不足')
      if (!s.safe(net.side, mark, 'mortar')) return stop('友军接近落区')
      b.correction = {
        until: Math.min(s.t + 0.65, j.until),
        point: pt(mark),
        targetId: j.target,
        chain: j.chain,
        observerId: a.id,
      }
    }
    return
  }
  if (!a.service) return completed('支援现场已解除')
  if (a.bogged) return stop('拖车陷车，重新请求解困')
  if (j.until <= s.t) return completed('警戒轮换到时')
  if (!linked && !visible) return stop('联络中断，已超出就地协同范围')
  if (maintenance(b) && b.action.id !== 'smoke') return stop('掩护组双手占用')
  if (!b.ammo || b.jammed || dist(a, b) > 25) return stop('警戒组超距或无法射击')
  const plan = s.groupFor(b)
  if (plan.mission === 'withdraw' || (plan.route?.length ?? 0) > (b.wayIndex || 0))
    return stop('警戒组收到新的机动任务')
  if (j.key === 'escort' && a.carry) {
    j.key = 'route'
    j.name = jobName.route
    event(s, a, 'team', '转入路线警戒', '搬运组已起行', b.name + '接替沿途警戒', j.chain)
  }
  if (!j.local && !linked && visible) {
    j.local = true
    event(s, b, 'degrade', j.name, '无线电受阻', '改用近距手势联络', j.chain)
  }
  const dangerNow = danger(s, a) || danger(s, b)
  if (!j.alarm && dangerNow) {
    j.alarm = true
    const threat = b.localReports[0] || a.localReports[0]
    const p = threat ? gain(a, threat, 3) : { x: a.x + (a.side ? -3 : 3), z: a.z }
    if (j.key === 'tow' || j.key === 'route')
      event(s, b, 'counter', '路线遇袭', '就近确认威胁', '掩护车队或搬运组通过', j.chain)
    screen(s, net, b, p, j.chain)
  }
  // An escort only helps the worker after arriving, or when the worker can
  // see that the escort is engaging a contact near their route.
  const guarding =
    (dist(a, b) < 10 && s.nav.los(a, b, true)) ||
    b.localReports.some((e) => dist(e, a) < 16 && s.t - b.lastShot < 2.6 && b.lastShotTarget === e.id)
  if (guarding) {
    a.escortId = b.id
    a.coveredUntil = s.t + 0.6
    if (!j.covered) {
      event(s, a, 'team', j.name + '到位', b.name + '已接应', '获得作业掩护', j.chain)
      j.covered = true
    }
  }
}

function jobDrill(s, net, u, base) {
  const current = net.jobs.find((j) => !j.done && j.to === u.id)
  const obs = net.observation
  if (base?.mode === 'evade' || u.droneWarningUntil > s.t) return base
  if (u.id === obs?.scoutId && obs.exiting && active(s, u))
    return {
      mode: 'withdraw',
      name: '侦察撤离',
      score: 94,
      reason: '结束引导，退向近处掩体',
      point: obs.exitPoint,
      chain: obs.chain,
    }
  if (!current) return base
  const j = current,
    source = s.units[j.from - 1]
  if (j.key === 'relay' || j.key === 'winch') return base
  const drill = { name: j.name, score: j.priority, reason: source.name + '发起协同', chain: j.chain }
  if (j.key === 'mortar') return { ...drill, mode: 'normal', reason: '接收观察修正，等待火力授权' }
  if (j.key === 'sniper') return { ...drill, mode: 'cover', targetId: j.target }
  const sign = u.side ? -1 : 1
  const flank = (u.id + source.id) % 2 ? 1 : -1
  const route = j.key === 'tow' || j.key === 'route'
  const p = route ? gain(source, s.bases[u.side], 3) : { x: source.x + sign * 3.2, z: source.z }
  p.z += flank * (route ? 3.5 : 4)
  const target = u.localReports.slice().sort((a, b) => dist(a, source) - dist(b, source))[0]
  // A protected group can share a location. The guard still needs its own
  // current line of sight to select a target for direct fire.
  if (target && dist(target, u) < 22)
    return { ...drill, mode: 'cover', targetId: target.id, reason: '本组确认威胁，掩护' + source.name }
  return {
    ...drill,
    mode: 'guard',
    point: s.nav.free(gain(u, p, 12), 0.52),
    reason: '接应' + source.name + '，保持通路',
  }
}

function createBoard(side) {
  return {
    side,
    online: 0,
    accepted: 0,
    denied: 0,
    reports: [],
    jobs: [],
    notices: {},
    retry: {},
    scoutReady: 0,
    busyUntil: 0,
  }
}

export function coordinateTeams(s) {
  if (!s.board) s.board = [createBoard(0), createBoard(1)]
  for (const net of s.board) {
    const all = s.units.filter((u) => u.side === net.side)
    const group = all.filter((u) => live(u) && !u.manual)
    for (const u of all)
      if (!live(u) || u.manual) {
        u.radioQuality = 0
        u.localReports = []
        u.drill = null
      }
    transmit(s, net, group)
    for (const j of net.jobs) maintain(s, net, j)
    net.jobs = net.jobs.filter((j) => !j.done)
    const requests = []
    supportCalls(s, net, group, requests)
    const scout = all.find((u) => u.role === 'scout')
    reportContact(s, net, scout, requests)
    requests.sort((a, b) => b.priority - a.priority || a.from.id - b.from.id)
    for (const q of requests) {
      if (net.retry[q.chain] > s.t || net.jobs.some((j) => !j.done && j.chain === q.chain)) continue
      if (q.observation && q.observation.stage === 'mortar' && s.command[net.side].fireReady > s.t + 4) {
        refuse(s, net, q, '迫击炮尚在冷却')
        continue
      }
      const before = net.jobs.length
      allocate(s, net, group, q)
      if (net.jobs.length > before) maintain(s, net, net.jobs.at(-1))
    }
    net.jobs = net.jobs.filter((j) => !j.done)
    const pairs = pairUp(s, group)
    for (const u of group) select(s, net, u, jobDrill(s, net, u, assess(s, net, u, pairs.get(u.id))))
  }
}
