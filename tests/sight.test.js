import test from 'node:test'
import assert from 'node:assert/strict'
import { drawSight } from '../src/sight.js'
import { makeMap } from '../src/map.js'
import { Nav } from '../src/nav.js'

const squad = Object.freeze({
  id: 1,
  x: 0,
  z: 0,
  side: 0,
  n: 3,
  sight: 32,
  suppression: 0,
  maxAmmo: 23,
  ammo: 18,
})
const east = { x: 20, z: 0 }
function fixture() {
  const noop = () => {}
  const points = []
  const ctx = {
    beginPath: noop,
    lineTo: (x, y) => points.push({ x, y }),
    moveTo: (x, y) => points.push({ x, y }),
    fill: noop,
    setLineDash: noop,
    stroke: noop,
    save: noop,
    restore: noop,
    fillRect: noop,
    fillText: noop,
    measureText: (s) => ({ width: s.length * 7 }),
  }
  const world = {
    w: 1024,
    h: 640,
    fog: true,
    visibleCue: () => false,
    inSight: () => false,
    project: ({ x, z }) => ({ x: 500 + x * 6, y: 310 + z * 4 }),
  }
  const s = {
    map: { obstacles: [] },
    smokes: [],
    weapon: () => 'rifle',
    tick: 1,
    t: 0,
    get units() {
      throw Error('视界工具不需要读取全场单位')
    },
    get works() {
      throw Error('视界工具不需要读取施工列表')
    },
    get traces() {
      throw Error('视界工具不需要读取痕迹')
    },
  }
  return { s, world, ctx, points }
}
test('现场视界按本队状态预估，不显示敌方、地道内、失能单位和缺弹射程', () => {
  const b = fixture()
  assert.deepEqual(drawSight(b, squad), { sight: 32, range: 25, blockedAt: null })
  assert.ok(b.points.some((p) => p.x < 500))
  b.points.length = 0
  drawSight(b, squad, null, east)
  // Undo the orthographic projection and check the +/-45 degree arc.
  assert.ok(b.points.every((p) => Math.abs(p.y - 310) / 4 <= (p.x - 500) / 6 + 1e-6))
  assert.ok(b.points.some((p) => Math.abs((p.y - 310) / 4 - (p.x - 500) / 6) < 1e-6 && p.x > 550))
  for (const patch of [{ side: 1 }, { transit: true }, { disabled: true }, { n: 0 }])
    assert.equal(drawSight(b, { ...squad, ...patch }), null)
  assert.equal(drawSight(b, { ...squad, ammo: 0 }).range, 0)
  assert.ok(drawSight(b, { ...squad, suppression: 0.8 }).sight < 32)
})
test('瞄向挡墙、低矮掩体、已知烟幕和视野外损坏的差异；同一帧复用采样', () => {
  const b = fixture()
  const wall = { x: 11, z: 0, w: 2, d: 3, h: 3, hp: 200, kind: 'house' }
  b.s.map.obstacles = [wall, { ...wall, x: 5, h: 1.6 }, { ...wall, x: 3, kind: 'water' }]
  b.s.smokes = [{ x: 6, z: 0, r: 3, end: 4 }]
  const view = () => drawSight(b, squad, null, east)
  assert.equal(view().blockedAt, 10)
  b.world.visibleCue = () => true
  assert.equal(view().blockedAt, 10)
  b.s.tick++
  assert.equal(view().blockedAt, 6 - 3 * 0.88)
  b.s.t = 5
  b.s.tick++
  wall.hp = 0
  assert.equal(view().blockedAt, 10)
  b.world.inSight = () => true
  b.s.tick++
  assert.equal(view().blockedAt, null)
})
test('方向与遮挡深度吻合导航视线，三张地图包含烟幕与反方向', () => {
  const b = fixture()
  b.world.fog = false
  b.s.smokes = [{ x: 5, z: -1, r: 4.2, end: 5 }]
  let matched = 0
  for (const mapName of ['village', 'quarry', 'river']) {
    const map = makeMap(0, mapName)
    const nav = new Nav({ map, smokes: b.s.smokes, units: [], craters: [], t: 0 })
    b.s.map = map
    b.s.tick++
    const p = nav.free({ x: -6, z: -2 })
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 24
      const along = (d) => ({ x: p.x + d * Math.cos(a), z: p.z + d * Math.sin(a) })
      const { blockedAt } = drawSight(b, squad, p, along(32))
      assert.equal(blockedAt == null, nav.los(p, along(32)))
      if (blockedAt != null) {
        assert.equal(nav.los(p, along(blockedAt - 0.01)), true)
        assert.equal(nav.los(p, along(blockedAt + 0.01)), false)
        matched++
      }
    }
  }
  assert.ok(matched > 50)
})
