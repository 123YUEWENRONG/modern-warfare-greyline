import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { Nav } from '../src/nav.js'
import { checkWork, damageWorks, initWorks, runWork, submitWorks, updateWorks } from '../src/works.js'
import { buildWorks } from '../src/worksView.js'
const line = { kind: 'wire', x: 0, z: -3, tx: 0, tz: 3 }
const unit = (side, role = 'rifle') => ({
  x: -9,
  z: 0,
  id: side + 1,
  side,
  n: 3,
  role,
  name: '先锋',
  sight: 18,
  link: 1,
  training: 1,
  morale: 1,
  suppression: 0,
  load: 0.25,
  fatigue: 0,
  seen: [],
})
function field(side = 0) {
  const s = {
    tick: 0,
    t: 0,
    map: { obstacles: [] },
    units: [],
    orders: [{ forward: true }, { forward: true }],
    smokes: [],
    intel: [[], []],
  }
  initWorks(s)
  s.nav = new Nav(s)
  assert.ok(checkWork(s, side, line).ok)
  submitWorks(s, side, [line])
  return s
}
function built(s) {
  Object.assign(s.works[0], { progress: 1, status: 'done' })
  s.workRevision++
  s.nav.update()
}
function step(s, side, role) {
  const u = { ...unit(side, role), x: 0 }
  s.nav.move(u, { x: 1, z: 0 }, 2, 0.1)
  return u.x
}
test('铁丝网需施工队沿线作业，竣工后双方步兵过网减速，车辆通行，摧毁后恢复', () => {
  const s = field()
  const engineer = { ...unit(0, 'engineer'), x: 0, z: -3 }
  s.units = [engineer]
  assert.equal(s.material[0], 42)
  assert.equal(s.works[0].seconds, 7)
  for (let i = 0; i < 150 && s.works[0].status !== 'done'; i++) {
    s.t = ++s.tick / 10
    s.nav.update()
    updateWorks(s)
    runWork(s, engineer, 0.1)
    if (i === 10) {
      assert.ok(s.works[0].progress > 0)
      assert.equal(step(s, 1), 0.2)
    }
  }
  assert.equal(s.works[0].status, 'done')
  s.units = []
  s.nav.update()
  for (const side of [0, 1]) {
    assert.equal(step(s, side), 0.06)
    assert.equal(step(s, side, 'apc'), 0.2 * 0.93)
  }
  damageWorks(s, { x: 0, z: 0 }, 3, 45)
  assert.equal(s.works[0].status, 'destroyed')
  s.nav.update()
  assert.equal(step(s, 0), 0.2)
})
test('已通报的铁丝网可绕行，失联观察不能给对方黑板通报', () => {
  for (const side of [0, 1]) {
    const s = field(side),
      other = 1 - side
    const detour = (team, role) => s.nav.plan(unit(team, role), { x: 9, z: 0 }).some((p) => Math.abs(p.z) > 3)
    built(s)
    assert.equal(detour(side), true)
    assert.equal(detour(side, 'apc'), false)
    assert.equal(detour(other), false)
    assert.ok(s.nav.cost(0, 0, side) > s.nav.cost(0, 0, other))
    s.units = [{ ...unit(other), link: 0 }]
    updateWorks(s)
    s.nav.update()
    assert.equal(detour(other), false)
    s.t = 1
    s.units[0].link = 1
    updateWorks(s)
    s.nav.update()
    assert.equal(detour(other), true)
  }
})
test('迷雾下仅显示已观察的网段，爆炸后撤下模型', () => {
  const scene = new T.Scene()
  const fieldworks = buildWorks(scene)
  const s = field(1)
  built(s)
  fieldworks.sync(s, (p) => p.z < 0)
  const root = scene.getObjectByName('FieldWorks')
  const groups = root.children[0].children.filter((c) => c.isGroup)
  assert.equal(groups.length, 3)
  assert.equal(groups.filter((g) => g.visible).length, 1)
  assert.ok(groups[0].children[0].count > 10)
  damageWorks(s, { x: 0, z: 0 }, 2, 100)
  fieldworks.sync(s)
  assert.equal(root.children.length, 0)
  fieldworks.dispose()
})
