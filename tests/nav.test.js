import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Nav } from '../src/nav.js'
import { makeMap } from '../src/map.js'

function sandbox(map = { obstacles: [] }) {
  const sim = { map, t: 0, units: [], craters: [], smokes: [], intel: [[], []] }
  sim.nav = new Nav(sim)
  return sim
}
const point = (x, z) => ({ x, z })
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const wall = (x, z, w, d, h = 2) => ({ x, z, w, d, h, hp: 30, kind: 'wall' })
const sampleWrecks = () =>
  [
    [-16, 6],
    [1, -5],
    [18, -5],
    [-31, 9],
    [-9, 21],
    [30, 15],
  ].map(([x, z], i) => ({ id: i + 100, x, z, disabled: true, role: 'apc', n: 0 }))
const goals = [
  [0, 0],
  [18, -19],
  [22, 20],
  [-47, 0],
  [47, 0],
]
function randomPoints() {
  let seed = 0
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  return () => point(rand() * 162 - 81, rand() * 108 - 54)
}

test('高墙遮断视线，破坏后可通行。烟幕仅在有效期内遮挡', () => {
  const o = wall(0, 0, 1, 12)
  const s = sandbox({ obstacles: [o] })
  const a = point(-5, 0),
    b = point(5, 0)
  assert.equal(s.nav.los(a, b), false)
  assert.equal(s.nav.clear(a, b), false)
  assert(s.nav.cover(point(-1.4, 0), b) > s.nav.cover(point(-1.4, 0), a))
  o.hp = 0
  s.nav.update()
  assert.equal(s.nav.los(a, b), true)
  assert.equal(s.nav.clear(a, b), true)
  s.smokes.push({ x: 0, z: 0, r: 2, end: 3 })
  assert.equal(s.nav.los(a, b), false)
  assert.equal(s.nav.los(a, b, true), true)
  s.t = 3.1
  assert.equal(s.nav.los(a, b), true)
})
test('未通报的威胁不会改变对方威胁图，失去作战能力的单位不会投射威胁', () => {
  const s = sandbox()
  const c = { id: 25, x: 0, z: 0, confidence: 0.93 }
  s.intel[0].push(c)
  s.t = 1
  s.nav.update()
  assert(s.nav.cost(3, 0, 0) > s.nav.cost(3, 0, 1))
  c.disabled = true
  s.t = 2
  s.nav.update()
  assert.equal(s.nav.cost(3, 0, 0), s.nav.cost(3, 0, 1))
})
test('阻断后原地待机，墙体破坏后恢复任务，途中绕过新增残骸', () => {
  const o = wall(0, 0, 0.38, 120)
  const s = sandbox({ obstacles: [o] })
  const u = { x: -8, z: 0, role: 'rifle', side: 0, n: 3, id: 1 }
  s.units.push(u)
  const goal = point(13, 0)
  let arrived = false
  for (let i = 0; i < 400 && !arrived; i++) {
    s.t = i * 0.1
    if (i === 80) o.hp = 0
    if (i === 100) s.units.push({ id: 2, role: 'apc', x: 6, z: 0, n: 0, disabled: true })
    s.nav.update()
    const before = point(u.x, u.z)
    arrived = s.nav.move(u, goal, 2, 0.1)
    if (i < 80) {
      assert(!arrived)
      assert(u.x < 0)
    }
    assert(s.nav.clear(before, u))
    assert(distance(before, u) < 0.202)
  }
  assert(arrived)
  assert(distance(u, goal) < 0.1)
})
test('步兵可通过窄巷，装甲与拖车在相同边界约束下不可通过', () => {
  const s = sandbox({ obstacles: [wall(0, -30, 2, 57), wall(0, 30, 2, 57)] })
  const a = point(-8, 0),
    b = point(8, 0)
  assert(s.nav.clear(a, b, 0.33))
  assert(!s.nav.clear(a, b, 1.69))
  assert.equal(s.nav.plan({ ...a, role: 'rifle', side: 0 }, b).at(-1).x, 8)
  assert(s.nav.plan({ ...a, role: 'tow', towId: 9, side: 0 }, b).at(-1).x < 0)
})
test('三种障碍布局中 1200 条固定种子路线均到达合法目标且所有路径段无碰撞', () => {
  const random = randomPoints()
  for (let stage = 0; stage < 3; stage++) {
    const s = sandbox(makeMap(stage))
    s.units.push(...sampleWrecks())
    s.nav.update()
    for (let i = 0; i < 400; i++) {
      const armor = i % 2,
        r = armor ? 1.46 : 0.33
      const u = { ...s.nav.free(random(), r + 0.02), role: armor ? 'apc' : 'rifle', side: 0 }
      const goal = s.nav.free(random(), r + 0.02)
      const route = s.nav.plan(u, goal)
      let a = u
      for (const b of route) {
        assert(s.nav.clear(a, b, r))
        a = b
      }
      assert(distance(a, goal) < 0.2)
    }
  }
})
function maneuver(stage) {
  const s = sandbox(makeMap(stage))
  s.units.push(...sampleWrecks())
  s.nav.update()
  const random = randomPoints(),
    [x, z] = goals[stage]
  for (let i = 0; i < 36; i++) {
    const armor = i % 3 === 0,
      r = armor ? 1.46 : 0.33,
      side = i % 2
    const u = {
      ...s.nav.free(point((side ? 1 : -1) * (42 + (i % 9)), i - 18), r + 0.02),
      role: armor ? 'apc' : 'rifle',
      side,
      id: i,
      n: 2,
      r,
    }
    const p = random()
    u.goal = s.nav.free(point(x + p.x / 15, z + p.z / 10), r + 0.02)
    s.units.push(u)
  }
  const teams = s.units.filter((u) => u.n)
  for (let tick = 0; tick < 900; tick++) {
    s.t = tick * 0.1
    if (tick === 160) s.smokes.push({ x: -4, z: 4, r: 6, end: 24 })
    if (tick === 210) s.map.obstacles[0].hp = 0
    if (tick % 40 === 0)
      s.intel = [0, 1].map((side) =>
        teams.filter((u) => u.side === 1 - side).map((u) => ({ x: u.x, z: u.z, confidence: 0.7 })),
      )
    s.nav.update()
    for (const u of teams) {
      if (u.arrived) continue
      const a = point(u.x, u.z)
      if (s.nav.move(u, u.goal, 2.4, 0.1)) u.arrived = tick
      u.yaw = Math.atan2(u.x - a.x, u.z - a.z)
      assert(s.nav.clear(a, u, u.r))
      assert(distance(a, u) < 0.241)
    }
    if (teams.every((u) => u.arrived)) break
  }
  assert(teams.every((u) => u.arrived && distance(u, u.goal) < 0.18))
  return teams.map((u) => u.arrived)
}
test('36 支编队在拥堵、动态火力、烟幕与爆破情况下能抵达，抵达时刻可复现', () => {
  for (let stage = 0; stage < 3; stage++) assert.deepEqual(maneuver(stage), maneuver(stage))
})
test('只避让本方通报的落区，通信降级时沿用原计划', () => {
  const goal = point(9, 0)
  for (const side of [0, 1])
    for (const link of [0.1, 0.9]) {
      const s = sandbox()
      s.impacts = [{ origin: { side }, aim: point(0, 0), p: point(1, -1), t: 3, type: 'mortar' }]
      const u = { x: -9, z: 0, side: 0, id: 9, link, role: 'rifle' }
      for (let tick = 0; tick < 30; tick++) {
        s.t = tick * 0.1
        s.nav.move(u, goal, 2, 0.1)
      }
      if (!side && link > 0.38) {
        assert(u.x <= -7.4)
        assert.match(u.replan, /避让友军/)
      } else assert(u.x > -4.2)
      s.t = 3.1
      const x = u.x
      s.nav.move(u, goal, 2, 0.1)
      assert(u.x > x)
    }
})

test('河面阻止移动但不遮挡观察，三座桥梁均可通行，中央桥受阻可改道', () => {
  const map = makeMap(0, 'river')
  const s = sandbox(map)
  const { nav } = s
  assert.equal(nav.los(point(-10, -10), point(10, -10)), true)
  assert.equal(nav.clear(point(-10, -10), point(10, -10)), false)
  const waterOnly = sandbox({ obstacles: map.obstacles.filter((o) => o.kind === 'water') })
  assert.equal(waterOnly.nav.cover(point(10, -10), point(-10, -10)), 0)
  const start = { ...point(-25, 0), side: 0, role: 'supply' },
    end = point(25, 0)
  const crossing = (path) => path.find((p) => Math.abs(p.x) < 5)?.z
  for (const z of [-27, 0, 27]) {
    const span = nav.plan({ ...start, z }, point(25, z))
    assert(Math.abs(crossing(span) - z) < 5)
    assert(distance(span.at(-1), point(25, z)) < 0.01)
  }
  map.obstacles.push(wall(0, 0, 3, 14))
  nav.update()
  const diversion = nav.plan(start, end)
  assert(Math.abs(crossing(diversion)) >= 22)
  assert(distance(diversion.at(-1), end) < 0.01)
})

test('两张地图均可从两岸抵达全部据点，补给车和拖车利用完整桥宽并避开水域', () => {
  for (const theater of ['village', 'river']) {
    const { nav } = sandbox(makeMap(0, theater))
    const goals =
      theater === 'river'
        ? [
            [0, 0],
            [20, -27],
            [23, 27],
            [12, 16],
          ]
        : [
            [0, 0],
            [18, -19],
            [22, 20],
          ]
    for (const side of [0, 1])
      for (const [role, r] of [
        ['rifle', 0.33],
        ['supply', 1.46],
        ['tow', 1.69],
      ]) {
        const x = (side ? 1 : -1) * (theater === 'river' ? 62 : 47)
        for (const g of goals) {
          const start = { ...nav.free(point(x, 0), r + 0.02), role, side, towId: role === 'tow' ? 4 : null }
          const end = nav.free(point(...g), r + 0.02)
          const path = nav.plan(start, end)
          let p = start
          for (const next of path) {
            assert(nav.clear(p, next, r))
            p = next
          }
          assert(distance(p, end) < 0.02)
        }
      }
  }
})

test('推演预览可以重算路线，不改动执行中的队形、时钟或随机种子', () => {
  const s = sandbox(makeMap(0, 'river')),
    nav = s.nav
  const u = { x: -52, z: 0, role: 'supply', side: 0, n: 3, id: 1 }
  const goal = point(62, -27)
  s.seed = 34334
  s.units.push(u)
  nav.move(u, goal, 3, 0.1)
  const original = structuredClone(u),
    before = nav.plan(u, goal)
  nav.plan({ ...u, role: 'rifle' }, point(0, 27))
  assert.deepEqual(nav.plan(u, goal), before)
  assert.deepEqual(u, original)
  assert.equal(s.t, 0)
  assert.equal(s.seed, 34334)
})
