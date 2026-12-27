import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { fresh } from '../src/campaign.js'
import { memory, assess, opposing, picture, serviceValue } from '../src/opposition.js'
import { upkeep, point, rules } from '../src/command.js'
import { feintFire, tickAction } from '../src/field.js'
import { friendly, hostile, paperColors, tapeColors } from '../src/factions.js'

const get = (s, role, i = 1) => s.units.find((u) => u.side === i && u.role === role && u.n)
const ready = (opts = {}) => {
  const s = new Sim({ difficulty: 'hard', scale: 'large', ...opts })
  s.t = 20
  s.tick = 200
  get(s, 'hq').deployed = true
  return s
}
const send = (s, u, kind, route) => {
  s.order({ directive: { uid: u.id, kind, code: 'A', seconds: 45, route } }, u.side)
  s.t = s.queue.at(-1).eta + 0.01
  s.deliver()
  upkeep(s)
  assert.equal(u.directive?.kind, kind)
}
const view = (s) =>
  picture(
    s,
    1,
    s.units.filter((u) => u.side === 1 && u.n),
  )
const frame = () => ({
  sites: ['A', 'B', 'C'].map((code, k) => ({
    code,
    x: 4,
    z: (k - 1) * 28,
    observed: true,
    online: true,
    support: 1,
  })),
  link: 1,
  t: 10,
  base: { x: 49, z: 0 },
  reports: [],
  clues: [],
})
const mark = (p, id = 1, role = 'rifle', time = 10) => ({ ...point(p), id, role, time, confidence: 0.9 })

test('我红敌蓝在战场、纸图和模型识别带上保持一致', () => {
  for (const [a, b] of [[friendly, hostile], paperColors, tapeColors]) {
    const rgb = (x) => (typeof x === 'number' ? x : parseInt(x.slice(1), 16))
    assert.ok(rgb(a) >> 16 > (rgb(a) & 255))
    assert.ok(rgb(b) >> 16 < (rgb(b) & 255))
  }
})
test('未被观察的接管、注意力、私有命令、撤空与车辆位置均不改变蓝方命令', () => {
  const a = ready(),
    b = ready()
  b.band[0] = 0
  Object.assign(b.staff[0], { attention: 0, direct: { uid: 3 }, pressure: 1 })
  Object.assign(get(b, 'supply', 0), { manual: true, x: 47, z: 7 })
  b.network[0].policy.modes.B = 'drop'
  b.network[0].online = ['A']
  b.objectives[0].taken = true
  b.orders[0].reserve = true
  b.order({ directive: { kind: 'move', uid: 1, route: [point(b.objectives[0])] } })
  assert.deepEqual(view(a), view(b))
  for (const s of [a, b]) opposing(s)
  const plans = (s) =>
    s.queue.filter((q) => q.side).map(({ patch, eta, cost, slots }) => ({ patch, eta, cost, slots }))
  assert.ok(plans(a).length >= 3)
  assert.deepEqual(plans(a), plans(b))
})
test('有无线电证据才改变侧翼方向，过时痕迹无效，不能用痕迹直接申请打击', () => {
  const s = ready({ budget: 'strict' })
  const [, , c] = s.objectives
  s.clues[1] = [1, 2].map((id) => ({ ...point(c), id, kind: 'radio', time: s.t - 15, confidence: 0.75 }))
  assert.equal(assess(view(s), memory()).concentrated, false)
  s.clues[1].forEach((v) => (v.time = s.t))
  const v = assess(view(s), memory())
  assert.equal(v.concentrated, true)
  assert.equal(v.busy.code, c.code)
  assert.notEqual(v.flank.code, v.busy.code)
  s.coordinate(1)
  assert.equal(s.requests.length, 0)
  opposing(s)
  const d = s.queue.map((q) => q.patch.directive).filter(Boolean)
  assert.deepEqual(
    d.map((q) => q.kind),
    ['move', 'probe'],
  )
  assert.notEqual(d[0].code, d[1].code)
  assert.notEqual(d[1].code, c.code)
})
test('反复目视运输提高依赖评分，失去接触后沿近期路线搜索，不跟踪隐藏车辆', () => {
  const f = frame(),
    m = memory(),
    p = f.sites[1]
  f.reports = [{ ...mark(p, 7, 'supply'), activity: '转运' }]
  const first = assess(f, m).main
  assert.equal(first.code, 'B')
  const score = first.dependency
  f.t += 4.1
  Object.assign(f.reports[0], { time: f.t, x: 8 })
  const w = assess(f, m)
  assert.ok(w.main.dependency > score)
  f.t += 1
  f.reports = []
  const route = assess(f, m).main
  assert.deepEqual(route.aim, { x: 6, z: 0 })
  assert.match(route.why, /轨迹/)
  f.t += 20
  p.observed = false
  assert.notDeepEqual(assess(f, m).rows[1].aim, route.aim)
})
test('薄弱封锁可被试探，失去观察不能判为放弃，持续目视撤空才切断联络路', () => {
  const f = frame(),
    m = memory(),
    p = f.sites[0]
  f.reports = [{ ...mark(p), activity: '警戒' }]
  assert.equal(assess(f, m).rows[0].weak, true)
  f.t = 16
  f.reports = []
  p.observed = false
  const vacant = () => assess(f, m).rows[0]
  assert.equal(vacant().vacated, false)
  p.observed = true
  f.t = 18
  assert.equal(vacant().vacated, false)
  f.t = 19
  assert.equal(vacant().vacated, false)
  f.t = 20
  const cut = vacant()
  assert.ok(cut.vacated)
  assert.equal(cut.aim.z, -14)
  f.t++
  f.reports = [mark(p, 4, 'rifle', f.t)]
  assert.equal(vacant().vacated, false)
})
test('同一目视标准给双方保障目标加权，低置信、过期和失能目标不加权', () => {
  const s = ready(),
    p = s.objectives[1]
  for (const i of [0, 1]) {
    const report = mark(p, 1, 'rifle', s.t)
    for (const role of ['hq', 'supply', 'medic', 'engineer', 'relay', 'tow']) {
      const asset = { ...report, role }
      assert.ok(serviceValue(s, i, asset) > serviceValue(s, i, report))
      for (const stale of [{ time: 1 }, { confidence: 0.32 }, { disabled: true }])
        assert.equal(serviceValue(s, i, { ...asset, ...stale }), 0)
    }
  }
})
test('指挥所失能、士气崩溃或严重干扰时不再发令，途中断网能延迟并拒绝', () => {
  for (const failure of ['link', 'morale', 'hq']) {
    const s = ready()
    if (failure === 'hq') get(s, 'hq').n = 0
    else s.command[1][failure] = 0.14
    opposing(s)
    assert.equal(s.queue.length, 0)
    assert.equal(s.staff[1].history.at(-1).status, '降级')
  }
  const s = ready(),
    plan = structuredClone(s.plans[1])
  opposing(s)
  s.command[1].link = 0.15
  s.t = s.queue.at(-1).eta + 0.02
  s.deliver()
  assert.equal(s.queue[0].waiting, '指挥网中断')
  s.t += rules.wait + 2
  s.deliver()
  assert.equal(s.queue.length, 0)
  assert.deepEqual(s.plans[1], plan)
  assert.ok(!s.units.some((u) => u.directive))
  assert.ok(s.staff[1].history.some((e) => e.status === '拒绝'))
})
test('编组令不会偷放预备队，威胁升级后等待投入命令，弹药不足时收回', () => {
  const s = ready(),
    v = get(s, 'reserve')
  s.command[1].strength = 22
  opposing(s)
  s.t = s.queue[0].eta + 0.01
  s.deliver()
  s.plan(v)
  assert.equal(v.task, 'reserve')
  const r = ready(),
    reserve = get(r, 'reserve')
  r.intel[1] = Array.from({ length: 6 }, (_, i) => mark(r.objectives[0], i + 1, 'rifle', r.t))
  opposing(r)
  assert.equal(r.queue[0].patch.reserve, true)
  assert.equal(r.orders[1].reserve, false)
  r.t = r.queue[0].eta + 0.01
  r.deliver()
  assert.equal(r.orders[1].reserve, true)
  reserve.ammo = 1
  r.t += 25
  opposing(r)
  assert.equal(r.queue[0].patch.reserve, false)
  r.t = r.queue[0].eta + 0.01
  r.deliver()
  assert.equal(r.orders[1].reserve, false)
  assert.equal(r.network[1].policy.reserve, 'hold')
})
test('本站刚掉线时只在有力反击窗口内启用预备队', () => {
  for (const stale of [false, true]) {
    const s = ready(),
      m = (s.staff[1].operations = memory())
    assess(view(s), m)
    s.network[1].online = ['B', 'C']
    s.t += 1
    if (stale) {
      assess(view(s), m)
      s.t += 20
    }
    opposing(s)
    assert.equal(!!s.queue[0].patch.reserve, !stale)
  }
})
test('主攻受阻转佯攻，缺弹撤退，受威胁的指挥组优先转移', () => {
  for (const kind of ['retreat', 'feint', 'relocate']) {
    const s = ready()
    const u = get(s, kind === 'relocate' ? 'hq' : 'rifle')
    if (kind === 'relocate') u.lastHit = s.t
    else {
      send(s, u, 'move', [{ x: -31, z: 6 }])
      s.t += 13
      if (kind === 'retreat') u.ammo = 1
    }
    opposing(s)
    const intent = s.queue[0].patch.directive
    assert.equal(intent.uid, u.id)
    assert.equal(intent.kind, kind)
    assert.ok(s.queue[0].eta > s.t)
  }
})

for (const i of [0, 1]) {
  test('佯攻使用个人和分队实弹，有限射界、受压和还击规则可阻止，空地不产生伤害 · ' + i, () => {
    const s = ready(),
      u = get(s, 'rifle', i)
    for (const v of s.units) if (v !== u && v.side === i) Object.assign(v, { x: 60, z: 30 })
    Object.assign(u, { x: 0, z: 0, nextFire: 0, cool: 0 })
    for (const m of u.members) Object.assign(m, { x: 0, z: 0 })
    const p = { x: i ? -7 : 7, z: 0 }
    send(s, u, 'feint', [p])
    const before = u.ammo,
      personal = () => u.members.reduce((n, v) => n + v.ammo, 0),
      sum = personal(),
      health = () => s.units.map((v) => v.hp),
      hp = health()
    s.nav.los = () => false
    assert.equal(feintFire(s, u), false)
    s.nav.los = () => true
    s.orders[i].roe = 'return'
    assert.equal(feintFire(s, u), false)
    s.orders[i].roe = 'free'
    u.suppression = 0.6
    assert.equal(feintFire(s, u), false)
    u.suppression = 0
    assert.equal(feintFire(s, u), true)
    assert.equal(u.ammo, before)
    for (let j = 0; j < 15; j++) {
      s.t += 0.1
      tickAction(s, u, 0.1)
    }
    assert.equal(u.ammo, before - 1)
    assert.equal(personal(), sum - 1)
    assert.equal(u.directive.rounds, 1)
    assert.equal(s.staff[i].pressureStats.chains, 1)
    assert.equal(s.stats[i].shots, 1)
    assert.deepEqual(health(), hp)
    assert.ok(s.traces.some((v) => v.side === i && v.kind === 'casing'))
    u.x = p.x
    s.t = u.directive.until - 1
    upkeep(s)
    assert.ok(u.directive.returning)
    u.x = 0
    upkeep(s)
    assert.equal(u.directive, null)
  })
  test('临时中继须目视并同步才列入火力计划，断开观察后复核过期取消 · ' + i, () => {
    const s = ready(),
      u = get(s, 'scout', i)
    s.nav.los = () => false
    const p = { x: 0, z: 0, id: -5, until: 90 }
    s.staff[1 - i].posts.push(p)
    for (const v of s.units) if (v.side === i) Object.assign(v, { x: 40, z: 0 })
    Object.assign(u, { x: 14, z: 0 })
    s.sense(i)
    assert.equal(s.staff[i].knowledge.posts.length, 0)
    s.staff[i].quiet = true
    s.nav.los = () => true
    s.sense(i)
    assert.equal(s.staff[i].knowledge.posts.length, 0)
    s.staff[i].quiet = false
    s.sense(i)
    assert.equal(s.staff[i].knowledge.posts[0]?.id, -5)
    s.intel[i] = []
    get(s, 'fpv', i).seen = []
    s.coordinate(i)
    assert.equal(s.requests[0]?.target, -5)
    const before = structuredClone(s.resources[i])
    s.t += 7
    s.nav.los = () => false
    s.sense(i)
    s.salvos()
    assert.equal(s.impacts.length, 0)
    assert.deepEqual(s.resources[i], before)
  })
}
test('固定种子整段实跑，计划须落到不同在场分队，未增援造兵，佯攻真实开火', () => {
  const s = new Sim({ ...fresh(337), theater: 'quarry', difficulty: 'hard', scale: 'large' })
  s.deploy(structuredClone(s.plans[0]))
  const team = s.units.filter((u) => u.side && u.n).map((u) => u.id)
  let concurrent = false
  while (s.tick < 550 && !s.result) {
    s.step()
    s.effects.length = 0
    const active = s.units.filter(
      (u) =>
        u.side &&
        u.n &&
        u.directive?.active &&
        !u.directive.returning &&
        ['move', 'feint', 'probe'].includes(u.directive.kind),
    )
    if (
      new Set(active.map((u) => u.directive.code)).size > 1 &&
      new Set(active.map((u) => u.directive.kind)).size > 1
    )
      concurrent = true
    assert.ok(active.every((u) => team.includes(u.id)))
  }
  assert.ok(concurrent)
  assert.ok(s.staff[1].pressureStats.ticks > 30)
  assert.ok(s.staff[1].pressureStats.rounds > 0)
  assert.ok(s.staff[1].history.some((v) => v.status === '佯攻'))
})
