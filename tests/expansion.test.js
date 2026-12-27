import assert from 'node:assert/strict'
import test from 'node:test'
import { Sim } from '../src/sim.js'
import { makeMap } from '../src/map.js'
import { Nav } from '../src/nav.js'
import { corps, crossingRisk, grenadier, knowsRange, wear } from '../src/formations.js'
import { fired } from '../src/field.js'
import { infiltration, traverse } from '../src/approach.js'
import { checkWork, submitWorks, updateWorks, runWork, damageWorks } from '../src/works.js'
import { note } from '../src/command.js'
import { poseSquad } from '../src/motion.js'
const get = (s, i, key) => s.units.find((u) => u.side === i && u.n && (u.trade === key || u.role === key))
const tube = { kind: 'tunnel', x: -34, z: -15, tx: -2, tz: -15 }
for (const theater of ['river', 'quarry', 'village']) {
  test(theater + ' · 新侧翼可通车，地道必须先施工', () => {
    const map = makeMap(0, theater)
    assert.deepEqual(map.tunnels, [])
    assert.equal(map.sites.filter(([, z]) => Math.abs(z) >= 60).length, 2)
    const nav = new Nav({ map, units: [], craters: [], smokes: [] })
    for (const sign of [-1, 1]) {
      const from = { x: -122, z: sign * (theater === 'river' ? 65 : 61), side: 0, role: 'tow', towId: 1 }
      const goal = { x: 122, z: from.z }
      const way = nav.plan(from, goal, 1.69)
      let pos = from
      for (const p of way) {
        assert.ok(nav.clear(pos, p, 1.69))
        pos = p
      }
      assert.ok(Math.hypot(pos.x - goal.x, pos.z - goal.z) < 2)
    }
    if (theater === 'river') {
      assert.equal(map.bridges.length, 5)
      assert.ok(!checkWork({ map }, 0, { kind: 'tunnel', x: -14, z: 53, tx: 14, tz: 53 }).ok)
      assert.ok(!nav.clear({ x: -15, z: 83 }, { x: 15, z: 83 }, 0.4))
    }
  })
}
test('不同阵营的射程、行进、受压恢复与新兵种人员特性分别作用于红蓝双方', () => {
  const kits = new Set(),
    pace = new Set()
  for (const k of Object.keys(corps)) {
    const s = new Sim({ redForce: k, blueForce: k, difficulty: 'hard' })
    for (const i of [0, 1]) {
      const u = get(s, i, 'rifle')
      kits.add(s.weapon(u, {}))
      pace.add(u.paceFactor)
      assert.equal(u.steadyFactor, corps[k].recover)
      assert.equal(s.units.filter((v) => v.side === i && v.trade).length, 4)
      assert.equal(s.weapon(get(s, i, 'assault'), {}), 'carbine')
      assert.equal(get(s, i, 'grenadier').grenades, 3)
      const ob = get(s, i, 'observer')
      ob.seen = [901]
      assert.equal(knowsRange(s, i, { id: 901, time: s.t }), true)
      ob.moving = true
      assert.equal(knowsRange(s, i, { id: 901, time: s.t }), false)
    }
  }
  assert.equal(kits.size, 4)
  assert.equal(pace.size, 4)
})
test('通信保障在本地消耗电量，静默、失联或转移不供电', () => {
  const s = new Sim()
  for (const i of [0, 1]) {
    const u = get(s, i, 'signaller')
    s.sense(i)
    assert.equal(u.cellPower, 119.5)
    u.moving = true
    s.sense(i)
    assert.equal(u.cellPower, 119.5)
    u.moving = false
    s.staff[i].quiet = true
    s.sense(i)
    assert.equal(u.cellPower, 119.5)
    s.staff[i].quiet = false
    u.link = 0
    s.sense(i)
    assert.equal(u.cellPower, 119.5)
  }
})
test('首发使用正常故障分布，泥泞与积热仍然提高风险', () => {
  const s = new Sim(),
    u = get(s, 0, 'rifle'),
    t = get(s, 1, 'rifle')
  let faults = 0
  const dry = wear(u, 0, false)
  for (let i = 0; i < 2000; i++) {
    Object.assign(u, { wearIndex: 0, volley: undefined, jammed: false, ammo: 10, mag: 6, heat: 0 })
    s.seed = i + 1
    fired(s, u, t, { id: 'single' })
    faults += +u.jammed
  }
  assert.ok(faults > 0 && faults < 22, '首发异常 ' + faults)
  assert.equal(s.stats[0].jams, faults)
  assert.ok(wear({ ...u, heat: 1 }, 1, true) > dry)
  assert.ok(wear({ ...u, heat: 4, fatigue: 1 }, 1, true) < 0.03)
})
for (const side of [0, 1]) {
  test('工兵从标线起点开挖、受压暂停、复工、打通、毁口撤回 · ' + side, () => {
    const s = new Sim({ theater: 'quarry' }),
      u = get(s, side, 'engineer')
    s.nextWorks = [1000, 1000]
    const w = side ? { ...tube, x: tube.tx, tx: tube.x } : tube
    Object.assign(u, { x: w.x, z: w.z, link: 1, training: 1 })
    assert.ok(checkWork(s, side, w).ok)
    assert.ok(!checkWork(s, side, { ...w, tx: -23 }).ok)
    assert.ok(!checkWork(s, side, { ...w, tx: w.x + 37 }).ok)
    submitWorks(s, side, [w])
    const job = s.works[0],
      n = s.material[side]
    assert.equal(n, 48 - job.cost)
    const step = () => {
      s.t = ++s.tick / 10
      updateWorks(s)
      runWork(s, u, 0.1)
    }
    for (let i = 0; i < 25; i++) step()
    assert.equal(job.status, 'building')
    assert.ok(job.progress > 0)
    assert.equal(s.map.tunnels.length, 0)
    const before = job.progress
    u.suppression = 0.9
    step()
    assert.equal(job.status, 'paused')
    assert.equal(job.progress, before)
    u.suppression = 0
    for (let j = 0; j < 1300 && !s.map.tunnels.length; j++) step()
    const tube1 = s.map.tunnels[0]
    assert.ok(tube1)
    assert.equal(job.status, 'done')
    assert.equal(s.material[side], n)
    assert.equal(u.x, w.x)
    const scout = get(s, side, 'scout'),
      end = tube1.b
    const path = infiltration(s, scout, end, 'via-1')
    assert.equal(path.passage, 1)
    assert.equal(infiltration(s, get(s, 1 - side, 'rifle'), end, 'via-1').passage, undefined)
    assert.equal(infiltration(s, get(s, side, 'apc'), end, 'via-1').passage, undefined)
    damageWorks(s, { x: -16, z: -15 }, 3, 500)
    assert.equal(job.status, 'done')
    scout.transit = { start: s.t, from: tube1.a, end, seconds: 12, id: 1, chain: 'proof' }
    s.t += 4
    traverse(s, scout, 0.1, note)
    damageWorks(s, end, 3, 500)
    assert.equal(tube1.closed, true)
    traverse(s, scout, 0.1, note)
    s.t += 6
    traverse(s, scout, 0.1, note)
    assert.equal(scout.transit, null)
    assert.ok(Math.abs(scout.x - w.x) < 1)
    assert.equal(infiltration(s, scout, end, 'via-1').passage, undefined)
  })
  test('榴弹在有掩体且友军安全时才动用，弹药有限 · ' + side, () => {
    const s = new Sim(),
      u = get(s, side, 'grenadier'),
      t = get(s, 1 - side, 'rifle')
    Object.assign(t, { x: 0, z: 0 })
    for (const v of s.units) if (v.side === side) Object.assign(v, { x: -21, z: 0 })
    assert.equal(grenadier(s, u, t, 21, 0.29), true)
    assert.equal(grenadier(s, u, t, 6, 0.5), false)
    Object.assign(get(s, side, 'medic'), { x: -2 })
    assert.equal(grenadier(s, u, t, 21, 0.29), false)
    u.grenades = 0
    assert.equal(grenadier(s, u, t, 21, 0.29), false)
  })
  test('强冲风险按地形和实际受火方向累积，低姿或有掩护能化解 · ' + side, () => {
    const s = new Sim(),
      u = get(s, side, 'rifle')
    const a = { x: u.x - 10, z: u.z, suppression: 0 }
    const b = { x: u.x, z: u.z - 10, suppression: 0 }
    assert.equal(crossingRisk(s, u, a, 0), 0)
    Object.assign(u, { runOpen: 2, posture: 'walk' })
    const risk = crossingRisk(s, u, a, 0)
    assert.ok(risk > 0.8)
    assert.ok(crossingRisk(s, u, b, 0) > risk)
    assert.equal(crossingRisk(s, u, a, 0.6), 0)
    u.posture = 'crawl'
    assert.equal(crossingRisk(s, u, a, 0), 0)
  })
}
test('走停时脚部交替承重，急停缓冲独立，渲染不改变模拟位置', () => {
  const s = new Sim(),
    u = get(s, 0, 'rifle'),
    cache = new Map(),
    weights = []
  let stop = 0
  for (let i = 0; i < 150; i++) {
    s.t += 1 / 60
    for (const m of u.members) {
      m.moving = i < 100
      if (m.moving) m.x += 0.044
    }
    const saved = u.members.map((m) => m.x)
    const a = poseSquad(cache, s, u, 1 / 60)
    assert.deepEqual(
      u.members.map((m) => m.x),
      saved,
    )
    weights.push(a[0].support)
    if (i > 100) stop = Math.max(stop, a[0].brake)
  }
  assert.ok(Math.min(...weights) < -0.3 && Math.max(...weights) > 0.3)
  assert.ok(stop > 0.15)
})

test('两军实射 · 同等命中下，持续站姿冲过开阔地比刚起步受伤更重', () => {
  function exchange(side, run) {
    const s = new Sim({ difficulty: 'hard', blueForce: 'field' }),
      u = get(s, side, 'rifle'),
      t = get(s, 1 - side, 'rifle')
    for (const v of s.units) if (v !== u && v !== t) v.n = 0
    Object.assign(u, { x: -15, z: 0, seen: [t.id] })
    Object.assign(t, { x: -3, z: 0, posture: 'walk', moving: true, runOpen: run })
    s.nav.cover = () => 0
    s.rng = () => 0.1
    s.t = 6
    assert.ok(s.shot(u, t))
    return t.members.reduce((n, m) => n + 100 - m.hp, 0)
  }
  for (const side of [0, 1]) assert.ok(exchange(side, 2) > exchange(side, 0))
})
