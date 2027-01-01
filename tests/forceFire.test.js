import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Sim } from '../src/sim.js'
import { fireCards, selectProgram, travelPoint } from '../src/forceFire.js'
import { renderProgram } from '../src/forceFireArt.js'

const get = (s, i, role) => s.units.find((v) => v.side === i && v.role === role && v.n && !v.disabled)
function support(id, side, channel = 'mortar', manual = false) {
  const s = new Sim({ mode: 'field', seed: 239, redArmy: id, blueArmy: id })
  s.t = 20
  s.tick = 200
  s.armies[side].tech = id === 'regular' ? 2 : 0
  s.armies[side].policy = 'push'
  Object.assign(s.resources[side], { shells: 7, fuel: 5, drones: 3, parts: 3 })
  const target = get(s, 1 - side, channel === 'mortar' ? 'rifle' : 'hq')
  s.orders[side].fire = manual ? 'manual' : 'auto'
  s.report(side, target, '观察员', 0.96)
  s.coordinate(side)
  const q = s.requests[0]
  assert(q?.type === channel, q?.text || '未形成请求')
  return { s, q, target, r: s.resources[side], u: s.units[q.unitId - 1] }
}
function authorize(s, q) {
  s.t = q.ready + 0.1
  s.tick = Math.round(s.t * 10)
  s.salvos()
}

for (const side of [0, 1]) {
  test('双方技术、资源、优先级控制支援选择，普通组仍可执行原有请求 ' + side, () => {
    const { s, r } = support('regular', side)
    const a = s.armies[side]
    assert.equal(selectProgram(s, side, 'mortar', true, 1, false), 'longGun')
    assert.equal(selectProgram(s, side, 'fpv', true, 1, false), 'rotor')
    a.tech = 1
    assert.equal(selectProgram(s, side, 'fpv', true, 1, false), '')
    a.tech = 2
    a.policy = 'save'
    assert.equal(selectProgram(s, side, 'mortar', true, 1, false), '')
    assert.equal(selectProgram(s, side, 'mortar', false, 0, false), null)
    a.id = 'barrage'
    a.policy = 'auto'
    r.shells = 2
    assert.equal(selectProgram(s, side, 'mortar', true, 1, false), '')
    a.id = 'irregular'
    r.parts = 0
    assert.equal(selectProgram(s, side, 'fpv', true, 1, true), null)
  })

  test('齐射消耗三份库存且落点来自己方报告，分波生效 ' + side, () => {
    const { s, q, target, r } = support('barrage', side, 'mortar', true)
    assert.equal(q.program, 'barrage')
    assert.match(q.text, /火箭齐射.*3 炮弹/)
    const old = { x: q.x, z: q.z }
    target.x += 18
    s.resolve(q.id, true)
    authorize(s, q)
    assert.equal(s.impacts.length, 3)
    assert.equal(r.shells, 4)
    assert.deepEqual(
      s.impacts.map((v) => v.aim),
      [old, old, old],
    )
    assert.equal(s.armies[side].counts.barrage, 1)
    s.t = s.impacts[0].t
    s.salvos()
    assert.equal(s.impacts.length, 2)
    assert.equal(s.craters.length, 1)
  })

  test('支援发射复核命令、设施、友军、时效、资源、链路；失败不扣费 ' + side, () => {
    for (const why of ['deny', 'facility', 'danger', 'stale', 'supply', 'link']) {
      const { s, q, r, u } = support('regular', side, 'fpv', true)
      assert.equal(q.program, 'rotor')
      if (why === 'facility') s.armies[side].tech = 1
      if (why === 'danger') Object.assign(get(s, side, 'scout'), { x: q.x + 5, z: q.z })
      if (why === 'supply') r.fuel = 1
      if (why === 'stale') s.intel[side][0].time -= 10
      if (why === 'link') u.link = 0.01
      s.resolve(q.id, why !== 'deny')
      const snapshot = { ...r }
      authorize(s, q)
      assert.equal(s.impacts.length, 0, why)
      assert.deepEqual(r, snapshot, why)
      assert.equal(s.armies[side].counts.fireAbort, 1, why)
    }
  })

  test('地面无人机沿可达路径运动，电子反制要求本地观察与实际带宽 ' + side, () => {
    const { s, q, r, u } = support('irregular', side, 'fpv')
    assert.equal(q.program, 'rover')
    s.rng = () => 0.5
    authorize(s, q)
    const f = s.impacts[0]
    assert(f?.path.length > 1)
    assert.equal(r.drones, 2)
    assert.equal(r.parts, 2)
    assert.deepEqual(travelPoint(f.path, 0), { x: u.x, z: u.z })
    const peer = 1 - side,
      defender = get(s, peer, 'engineer')
    s.staff[peer].ew = true
    s.band[peer] = 2
    Object.assign(get(s, peer, 'hq'), { deployed: true, hp: 100 })
    s.t = f.start + f.duration * 0.4
    const pos = travelPoint(f.path, 0.4)
    Object.assign(defender, pos, { suppression: 0, link: 1 })
    s.salvos()
    assert.equal(s.band[peer], 1)
    assert.equal(s.impacts.length, 0)
    assert.equal(s.armies[peer].counts.intercept, 1)
    assert.equal(s.armies[side].counts.fireLoss, 1)
    assert(s.traces.some((t) => t.kind === 'fpv'))
  })
}
test('简易火箭故障扣除实物且自毁可能波及操作组', () => {
  const { s, q, u, r } = support('irregular', 0)
  assert.equal(q.program, 'scrap')
  s.rng = () => 0
  authorize(s, q)
  assert.equal(s.impacts.length, 0)
  assert.equal(r.shells, 6)
  assert(s.armies[0].counts.fireLoss)
  assert(s.events.some((e) => e.title === '简易火箭失效' && e.result.includes('自毁')))
  assert(u.suppression > 0)
})
test('直升机与远程炮兵依靠各自操作组，不重复扣取无人机', () => {
  for (const [channel, id] of [
    ['mortar', 'longGun'],
    ['fpv', 'rotor'],
  ]) {
    const { s, q, r } = support('regular', 0, channel)
    assert.equal(q.program, id)
    authorize(s, q)
    assert.equal(s.impacts[0].program, id)
    assert.equal(r.shells, 7 - fireCards[id].cost.shells)
    assert.equal(r.drones, 3)
    assert.equal(r.fuel, 5 - (fireCards[id].cost.fuel || 0))
  }
})
test('五种支援投影视图均可离线绘制，射程更新与渲染解耦', () => {
  const world = {
    particles: [],
    beamGeo: new T.BoxGeometry(1, 1, 1),
    spawn(obj, life, update) {
      this.particles.push({ obj, life, update })
    },
  }
  for (const program of Object.keys(fireCards)) {
    const f = {
      start: 2,
      duration: 6,
      path: [
        { x: 0, z: 0, length: 0 },
        { x: 5, z: 0, length: 5 },
        { x: 5, z: 5, length: 10 },
      ],
    }
    const before = structuredClone(f)
    const e = { program, side: 0, x: 0, z: 0, tx: 5, tz: 5, t: 2, flight: f }
    renderProgram(world, e)
    assert.equal(world.particles.length, program === 'rotor' ? 2 : 1)
    for (const p of world.particles) {
      assert(p.life > 0 && p.flight)
      for (const t of [0, 0.5, 1]) {
        p.update(p.obj, t)
        assert(p.obj.position.toArray().every(Number.isFinite))
      }
      p.obj.userData.release()
    }
    assert.deepEqual(f, before)
    world.particles = []
  }
  world.beamGeo.dispose()
})
test('炮班交替使用一个冷却窗口，库存不足自动改为单发', () => {
  const { s, q, u, r } = support('barrage', 0)
  authorize(s, q)
  const reserve = s.units.find((v) => v.side === 0 && v.role === 'mortar' && v !== u)
  assert(reserve)
  const mark = get(s, 1, 'rifle')
  s.report(0, mark, '观察员', 0.99)
  s.coordinate(0)
  assert.equal(s.requests.length, 0)
  r.shells = 2
  s.t = s.command[0].fireReady + 1
  s.report(0, mark, '观察员', 0.99)
  s.coordinate(0)
  assert.equal(s.requests[0].unitId, reserve.id)
  assert.equal(s.requests[0].program, undefined)
  authorize(s, s.requests[0])
  assert.equal(r.shells, 1)
})

test('地面无人机取消无通路出动，不凭空跨越地形；途中通路被堵则损失库存', () => {
  const a = support('irregular', 0, 'fpv')
  a.s.nav.plan = () => []
  authorize(a.s, a.q)
  assert.equal(a.s.impacts.length, 0)
  assert.equal(a.r.parts, 3)
  assert.equal(a.r.drones, 3)
  const { s, q, r } = support('irregular', 0, 'fpv')
  s.rng = () => 0.5
  authorize(s, q)
  assert.equal(s.impacts.length, 1)
  s.nav.clear = () => false
  s.t += 0.1
  s.salvos()
  assert.equal(s.impacts.length, 0)
  assert.equal(r.drones, 2)
  assert.equal(r.parts, 2)
  assert(s.events.some((e) => e.reason === '前路被阻'))
})

test('仅受到干扰不能触发主动反制，烟幕能遮断空中支援', () => {
  const { s, q } = support('regular', 0, 'fpv')
  s.rng = () => 0.1
  authorize(s, q)
  const f = s.impacts[0],
    peer = 1
  s.command[peer].ew = true
  s.staff[peer].ew = false
  s.band[peer] = 2
  s.orders[peer].roe = 'return'
  Object.assign(get(s, peer, 'hq'), { deployed: true, hp: 100, ...f.p })
  s.t = f.t - 1
  s.salvos()
  assert(f.warned)
  assert.equal(s.band[peer], 2)
  s.smokes.push({ ...f.p, r: 5 })
  s.t = f.t
  s.salvos()
  assert.equal(s.impacts.length, 0)
  assert.equal(s.craters.length, 0)
  assert(s.events.some((e) => e.reason === '烟幕遮断'))
})
test('拦截消耗观察组的实弹，移动目标不会变成永久共享情报', () => {
  const { s, q } = support('irregular', 0, 'fpv')
  s.rng = () => 0.5
  authorize(s, q)
  const f = s.impacts[0]
  const guard = get(s, 1, 'mg')
  Object.assign(guard, travelPoint(f.path, 0.4), { nextFire: 0, link: 1 })
  s.orders[1].roe = 'free'
  const stock = guard.ammo
  const intel = structuredClone(s.intel[1])
  s.t = f.start + f.duration * 0.4
  s.rng = () => 0.01
  s.salvos()
  assert.equal(guard.ammo, stock - 1)
  assert.equal(s.armies[1].counts.intercept, 1)
  assert.deepEqual(s.intel[1], intel)
  assert.equal(s.impacts.length, 0)
})
