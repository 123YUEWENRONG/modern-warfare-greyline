// No simulation handle enters this estimator. A missing observation is
// uncertainty. Only a repeated, dated sighting can establish a pattern.
export const thresholds = {
  quality: 0.56,
  gap: 3,
  stationary: 12,
  isolated: 6,
  casualty: 9,
  broken: 10,
  route: 5,
  window: 7,
  screen: 11,
  prepare: 6,
}
const cfg = thresholds
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const at = ({ x, z }) => ({ x, z })
const fighters = new Set(['rifle', 'reserve', 'scout', 'sniper', 'mg', 'at', 'apc'])
const key = (e) => (e.role === 'patient' ? 'w' + e.id : 'u' + e.id)
const near = (p, rows) => rows.reduce((a, b) => (dist(p, a) < dist(p, b) ? a : b))
const watch = (e) => e.activity === '警戒' || e.activity === '封锁'
const strength = (e) => fighters.has(e.role) && !e.disabled
export function readings() {
  return { tracks: {}, windows: [], lanes: [], last: -1 }
}
export const explanation = {
  drawn: ['佯攻后发现警戒队转向', '复核旧阵位是否仍有人接替。', '复查原警戒地段'],
  unchanged: ['佯攻后阵位仍未改变', '换防或改变位置，避免固守同一射界。', '绕开固定射界'],
  fixed: ['同一警戒队长期未换防', '换防或改变警戒位置，接替期间留人观察。', '绕开正面警戒，从侧面接近'],
  still: ['同一阵位反复出现', '改线或移至新掩体，牵制敌方侦察。', '试探固定阵位侧后'],
  alone: ['持续未见附近友邻', '缩短与友邻的间隔或派队接应，减少孤立时间。', '试探孤立分队'],
  route: ['运输车重复经过同一路段', '给补给车改线或补上伴随护卫，会占用一支分队。', '绕入已观测的运输路段'],
  patient: ['伤员持续滞留，未见接应', '安排后送与警戒，必要时转移接应点。', '搜索附近的接应路线'],
  broken: ['受损指挥站长期未恢复', '调工兵抢修或另架临时中继，需备件和作业时间。', '从失效中继侧翼穿插'],
}
export function interpret(book, observations, t, link = 1) {
  if (t <= book.last) return book.windows
  book.last = t
  const fresh = observations.filter((e) => e.confidence >= cfg.quality && t - e.time <= 0.6 && e.time <= t)
  const escorts = fresh.filter(strength)
  const next = []
  for (const e of fresh) {
    const id = key(e),
      prev = book.tracks[id]
    if (prev && prev.last >= e.time) continue
    const continued = prev && e.time - prev.last <= cfg.gap
    const guarded = escorts.some((v) => v.id !== e.id && dist(e, v) <= cfg.screen)
    const anchored = continued && dist(prev.anchor, e) < 3.8 && prev.disabled === !!e.disabled
    const tr = (book.tracks[id] = {
      ...at(e),
      last: e.time,
      disabled: !!e.disabled,
      anchor: anchored ? prev.anchor : at(e),
      since: anchored ? prev.since : e.time,
      watch: watch(e) && anchored && prev.watch != null ? prev.watch : watch(e) ? e.time : null,
      lone: guarded ? null : continued && prev.lone != null ? prev.lone : e.time,
    })
    const age = e.time - tr.since
    const lone = tr.lone != null ? e.time - tr.lone : 0
    const add = (kind, weight, duration, position = e) => {
      const confidence = Math.min(
        0.96,
        e.confidence * (0.52 + 0.48 * link) * Math.min(1, 0.77 + duration * 0.019),
      )
      next.push({
        kind,
        id: e.id,
        ref: id,
        ...at(position),
        confidence,
        score: weight * confidence,
        age: duration,
        time: e.time,
        source: e.source,
      })
    }
    if (e.role === 'supply' && !e.disabled) {
      const lanes = book.lanes
      // A return to a previously left cell, not a truck waiting to load.
      for (const cell of lanes) if (dist(cell, e) > 8) cell.away = true
      let cell = lanes.find((p) => dist(p, e) < 4)
      if (!cell) lanes.push((cell = { ...at(e), first: e.time, last: e.time, visits: 1 }))
      if (cell.away && e.time - cell.last >= cfg.route) {
        cell.visits++
        cell.away = false
      }
      cell.last = e.time
      if (cell.visits >= 2 && !guarded) add('route', 8, e.time - cell.first, cell)
      else if (age > cfg.stationary && !guarded) add('still', 4, age)
    } else if (
      e.role === 'patient' &&
      age >= cfg.casualty &&
      !fresh.some((v) => !v.disabled && (v.role === 'medic' || v.activity === '接应') && dist(e, v) < 7)
    )
      add('patient', 5, age)
    else if (
      e.role === 'hq' &&
      e.disabled &&
      age >= cfg.broken &&
      !fresh.some((v) => v.role === 'engineer' && dist(e, v) < 6)
    )
      add('broken', 7, age)
    else if (strength(e)) {
      if (tr.watch != null && e.time - tr.watch >= cfg.stationary) add('fixed', 7, e.time - tr.watch)
      else if (age >= cfg.stationary && !guarded) add('still', 6, age)
      else if (lone >= cfg.isolated && e.role !== 'apc') add('alone', 6, lone)
    }
  }
  // A positive counter-observation supersedes the old inference immediately.
  const touched = new Set(fresh.map(key))
  for (const v of book.windows)
    if (!v.chain && !touched.has(v.ref) && t - v.time < cfg.window) {
      if (
        fresh.some(
          (e) => dist(e, v) < cfg.screen && (strength(e) || e.role === 'medic' || e.role === 'engineer'),
        )
      )
        continue
      next.push({ ...v, score: v.score * 0.78, confidence: v.confidence * 0.78 })
    }
  book.lanes = book.lanes.filter((v) => t - v.last < 55).slice(-48)
  for (const [id, v] of Object.entries(book.tracks)) if (t - v.last > 15) delete book.tracks[id]
  book.windows = next.filter((w) => w.confidence > 0.31).sort((a, b) => b.score - a.score)
  return book.windows
}

// Separate views. The self audit cannot query opposing sensors. The opponent
// model consumes only delivered observations, never the audit or input log.
export function updateReadings(s, i, friends, note) {
  const b = s.staff[i],
    t = s.t,
    k = b.knowledge
  const reported = [...s.intel[i], ...k.patients]
  const self = friends
    .filter((u) => !u.transit)
    .map((u) => ({
      ...at(u),
      role: u.role,
      id: u.id,
      time: t,
      confidence: 1,
      activity: u.carry
        ? '接应'
        : u.state === '节点封锁'
          ? '封锁'
          : u.state === '据点警戒' || ['guard', 'seal'].includes(u.directive?.kind)
            ? '警戒'
            : null,
    }))
  for (const c of s.casualties)
    if (c.side === i && !c.dead && !c.evacuated && !c.carrierId)
      self.push({ ...at(c), role: 'patient', id: c.id, time: t, confidence: 1 })
  for (const u of s.units)
    if (u.side === i && u.role === 'hq' && (u.disabled || u.wreck))
      self.push({ ...at(u), role: 'hq', disabled: true, id: u.id, time: t, confidence: 1 })
  interpret(k.audit, self, t)
  if (s.command[i].link >= 0.24 && !b.quiet) interpret(k.readings, reported, t, s.command[i].link)
  else interpret(k.readings, [], t, 0)
  const reaction = evaluateTest(k, t, reported, b.quiet ? 0 : s.command[i].link)
  if (reaction) {
    k.reaction = reaction
    note(
      s,
      i,
      '评估',
      explanation[reaction.kind][0],
      reaction.source + ' · 同一分队多次目视，置信 ' + Math.round(100 * reaction.confidence) + '%',
      explanation[reaction.kind][2],
      null,
      reaction.chain,
    )
  }
  if (k.reaction) {
    const w = k.reaction
    const changed = reported.some(
      (v) =>
        strength(v) &&
        t - v.time <= 0.6 &&
        v.confidence > 0.55 &&
        (w.kind === 'drawn' ? dist(v, w) < 8 : v.id === w.id && dist(v, w) > 4),
    )
    if (changed || t - w.time >= 10 || b.quiet || s.command[i].link < 0.24) k.reaction = null
    else
      k.readings.windows = [
        {
          ...w,
          confidence: w.confidence * (1 - (t - w.time) * 0.07),
          score: w.score * (1 - (t - w.time) * 0.07),
        },
        ...k.readings.windows.filter((x) => x.ref !== w.ref),
      ]
  }
}
export function applyReads(rows, frame) {
  for (const read of frame.windows || []) {
    const row = near(read, rows)
    if (!row.read || read.score > row.read.score) row.read = read
  }
  for (const r of rows) {
    const w = r.read
    if (!w) continue
    const flank = Math.sign(w.x - frame.base.x) || -1
    r.bypass = ['fixed', 'still', 'broken', 'unchanged'].includes(w.kind)
    const offset = r.bypass ? 7 : w.kind === 'patient' ? 6 : 0
    r.intercept = { x: w.x + offset * flank, z: w.z + (r.bypass ? (w.z >= 0 ? -5 : 5) : 0) }
    r.gap += w.score
    r.score += w.score
    r.readReason =
      explanation[w.kind][0] +
      ' ' +
      Math.floor(w.age) +
      ' 秒 · 置信 ' +
      Math.round(w.confidence * 100) +
      '% · ' +
      explanation[w.kind][2]
  }
}

// Use the same physical constraints as the player to rank threats to the rear.
export function protection(frame, own, net, cool, now) {
  const list = []
  function offer(p, title, value, subject) {
    if (!p || cool[title] > now) return
    const guard = own.filter((u) => strength(u) && u.ammo > 1 && u.suppression < 0.58 && dist(p, u) < 9)
    const reports = frame.reports.filter((e) => strength(e) && dist(e, p) < 21)
    const hit = subject && now - subject.lastHit < 4
    const risk = reports.reduce((n, e) => n + e.confidence * (1 - dist(p, e) / 23) * 3, 0) + (hit ? 2 : 0)
    if (!risk || guard.length >= 2 || (!hit && risk < 0.48 + guard.length * 0.95)) return
    list.push({
      title,
      p: at(p),
      subject: subject?.id,
      risk,
      value: (value * risk) / (1 + guard.length),
      code: near(p, frame.sites).code,
    })
  }
  for (const u of own)
    if (u.link > 0.3) {
      if (u.role === 'hq') offer(u, '指挥组', 5, u)
      if (u.role === 'supply') offer(u, '补给车', 4, u)
      if (u.role === 'medic' || u.carry) offer(u, '后送队', 3.5, u)
    }
  for (const [code, road] of Object.entries(net.cuts || {}))
    if (road.cut && !(cool[code + ' 通路'] > now))
      list.push({ title: code + ' 通路', p: at(road), risk: 2, value: 7, code: code[0] })
  offer(net.exit, '医疗接应点', 3.4)
  offer(net.depot, '前送站', 3.2)
  offer(net.relay, '通信站', 3.8)
  return list.sort((a, b) => b.value - a.value)[0]
}
export function posture(frame, own, stock, net) {
  const front = own.filter(strength)
  const poor = front.filter((u) => u.ammo < 3 || u.fatigue > 0.8).length
  const lowSupply =
    (front.length && poor >= front.length * 0.46) ||
    (!net.depot && stock.ammo < 10 && !own.some((u) => u.role === 'supply' && u.supplyAmmo >= 8))
  const reason = lowSupply ? '补给不足' : frame.morale < 0.49 ? '士气低落' : frame.link < 0.39 ? '通信受损' : ''
  return { limited: !!reason, reason }
}

// Fired demonstrations are probes of the other side's reaction. Compare
// matched sightings after contact. Lost tracks are not evidence of movement.
export function beginTest(s, u, t) {
  const k = s.staff[u.side].knowledge
  if (u.link < 0.4 || s.staff[u.side].quiet || !t.rounds || !t.point) return
  const contacts = s.intel[u.side].filter(
    (v) => strength(v) && v.confidence >= cfg.quality && s.t - v.time <= 2,
  )
  if (!contacts.length) return
  k.test = {
    chain: t.chain,
    start: s.t,
    mark: at(t.point),
    before: contacts.map((v) => ({ ...at(v), id: v.id })),
    samples: 0,
  }
}
export function evaluateTest(k, t, observations, link) {
  const test = k.test
  if (!test) return null
  const elapsed = t - test.start
  if (elapsed > 18) {
    k.test = null
    return null
  }
  if (elapsed < 6 || link < 0.35) return null
  const live = observations.filter(
    (v) => strength(v) && v.confidence >= cfg.quality && t - v.time <= 0.6 && v.time > test.start,
  )
  const pairs = test.before.map((p) => [p, live.find((v) => v.id === p.id)]).filter(([, v]) => v)
  if (!pairs.length) return null
  const pulled = pairs.find(
    ([p, v]) =>
      dist(p, test.mark) > 18 &&
      dist(v, test.mark) < 14 &&
      dist(v, test.mark) + 7 < dist(p, test.mark) &&
      !live.some((a) => dist(a, p) < cfg.screen),
  )
  const fixed = pairs.find(([p, v]) => dist(p, test.mark) < 17 && dist(v, p) < 3)
  if (!pulled && !fixed) {
    test.samples = 0
    return null
  }
  const [p, v] = pulled || fixed,
    kind = pulled ? 'drawn' : 'unchanged'
  if (test.kind !== kind || test.id !== v.id || t - test.last > 2) test.samples = 0
  if (test.last === v.time) return null
  test.samples++
  test.last = v.time
  test.kind = kind
  test.id = v.id
  if (test.samples < 3) return null
  k.test = null
  const confidence = v.confidence * (0.54 + 0.4 * link)
  return {
    kind,
    id: v.id,
    age: elapsed,
    time: t,
    confidence,
    score: confidence * (pulled ? 9 : 6),
    ...at(p),
    ref: 'probe' + test.chain,
    source: v.source,
    chain: test.chain,
  }
}
