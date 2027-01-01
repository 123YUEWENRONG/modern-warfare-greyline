import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { Nav } from '../src/nav.js'
import { submitWorks, updateWorks, runWork, checkWork, remainingMaterial } from '../src/works.js'
import { enter, traverse } from '../src/approach.js'
import { support, updateSupport } from '../src/support.js'
import {
  applyCourier,
  concealedIntel,
  sweepConcealed,
  watchConcealed,
  exitGuarded,
  canFit,
  mountAccuracy,
  mountAccident,
  localRules,
} from '../src/irregular.js'

const role = (s, i, r) => s.units.find((u) => u.side === i && u.role === r && u.n)
const place = (u, x, z) => Object.assign(u, { x, z, link: 0.8, suppression: 0, moving: false })
const fixture = (side = 0) => {
  const s = new Sim({ seed: 8042, [side ? 'blueArmy' : 'redArmy']: 'irregular' })
  s.nextWorks = [Infinity, Infinity]
  s.map.obstacles = []
  s.map.trenches = []
  s.map.bridges = []
  for (const u of s.units) place(u, u.side ? 72 : -72, u.id - 15)
  s.nav = new Nav(s)
  return s
}
const line = { kind: 'tunnel', x: -10, z: 41, tx: 10, tz: 41 }
const trap = { kind: 'trap', x: -2, z: 41, tx: 2, tz: 41 }
const point = (x, z) => ({ x, z })
function finish(s, side, order) {
  const u = place(role(s, side, 'engineer'), order.x, order.z)
  const check = checkWork(s, side, order)
  assert(check.ok, check.reason)
  const after = remainingMaterial(s, side, [order])
  submitWorks(s, side, [order])
  assert.equal(s.material[side], after)
  const w = s.works.at(-1)
  for (let i = 0; i < 500 && w.status !== 'done'; i++) {
    s.t = ++s.tick / 10
    updateWorks(s)
    runWork(s, u, 0.1)
  }
  assert.equal(w.status, 'done', w.reason)
  place(u, -31, 29)
  return w
}

for (const side of [0, 1]) {
  test('地道 · ' + side + ' 方低成本施工，单向占用，真实堵口后退回，侦察不会暴露对端', () => {
    const s = fixture(side),
      other = 1 - side
    const low = checkWork(s, side, line),
      normal = checkWork(s, other, line)
    assert(low.cost < normal.cost && low.seconds < normal.seconds)
    const w = finish(s, side, line)
    const tube = s.map.tunnels[0]
    const observer = place(role(s, other, 'scout'), 12, 41)
    watchConcealed(s, w)
    assert.equal(w.known[other], false)
    assert.deepEqual(concealedIntel(s, other), [{ x: 10, z: 41, kind: 'tunnel', time: s.t }])
    const user = place(role(s, side, 'rifle'), -10, 41)
    const second = place(role(s, side, 'mg'), -10, 41)
    const cmd = () => ({ passage: tube.id, route: [tube.a, tube.b, point(15, 41)], idx: 0, chain: 'test' })
    const note = () => {}
    enter(s, user, cmd(), note)
    assert(user.transit && tube.busy)
    enter(s, second, cmd(), note)
    assert(!second.transit)
    assert(exitGuarded(s, user, tube.b))
    s.smokes = [{ ...tube.b, r: 4 }]
    assert(!exitGuarded(s, user, tube.b))
    s.smokes = []
    for (let i = 0; i < 500 && user.transit; i++) {
      s.t = ++s.tick / 10
      traverse(s, user, 0.1, note)
    }
    assert(!user.transit && !tube.busy)
    assert(Math.abs(user.x - tube.a.x) < 1)
    assert.equal(s.armies[side].counts.blocked, 1)
    assert.equal(sweepConcealed(s, observer), 0)
    const engineer = place(role(s, other, 'engineer'), 9, 41)
    assert.equal(sweepConcealed(s, engineer), 1)
    assert(tube.closed && w.status === 'destroyed')
    assert.deepEqual(concealedIntel(s, other), [])
  })
  test('简易陷阱 · ' + side + ' 方唯一可建，延迟、失效、误伤与排险均消耗工事', () => {
    const s = fixture(side),
      other = 1 - side
    assert(!checkWork(s, other, trap).ok)
    const w = finish(s, side, trap)
    const walker = place(role(s, other, 'scout'), 0, 41)
    watchConcealed(s, w)
    assert.equal(w.status, 'done')
    s.t += 4
    s.rng = () => 0
    watchConcealed(s, w)
    assert.equal(w.status, 'destroyed')
    assert.equal(walker.suppression, 0)
    place(walker, 30, 35)
    const next = finish(s, side, trap)
    const friend = place(role(s, side, 'scout'), 0, 41)
    let rolls = [0, 0.9]
    s.rng = () => rolls.shift() ?? 0.5
    s.t += 4
    watchConcealed(s, next)
    assert.equal(next.status, 'destroyed')
    assert(friend.suppression > 0)
    assert.equal(s.armies[side].counts.trapFriendly, 1)
    place(friend, -31, 35)
    const last = finish(s, side, trap)
    const engineer = place(role(s, other, 'engineer'), 5, 41)
    assert.equal(sweepConcealed(s, engineer), 1)
    assert.equal(last.status, 'destroyed')
    assert.equal(sweepConcealed(s, engineer), 0)
  })
  test('联络员 · ' + side + ' 方一次仅送一个过时观察，不追踪移动目标，途中失联丢件', () => {
    const s = fixture(side)
    const observer = place(role(s, side, 'rifle'), 0, 41)
    const runner = place(role(s, side, 'scout'), 2, 41)
    const mark = place(role(s, 1 - side, 'rifle'), 9, 41)
    observer.link = 0.13
    applyCourier(s, observer)
    assert.equal(observer.link, localRules.courierLink)
    assert(!s.armies[side].message)
    observer.seen = [mark.id]
    observer.link = 0.13
    applyCourier(s, observer)
    assert(s.armies[side].message)
    assert.equal(s.intel[side].length, 0)
    place(mark, 35, 24)
    s.t = 3.9
    applyCourier(s, runner)
    assert.equal(s.intel[side].length, 0)
    s.t = 4
    applyCourier(s, runner)
    assert.equal(s.intel[side].length, 1)
    const contact = s.intel[side][0]
    assert.equal(contact.x, 9)
    assert.equal(contact.time, 0)
    assert(contact.confidence < 0.5)
    s.t = 15
    observer.link = 0.1
    place(mark, 9, 41)
    applyCourier(s, observer)
    assert(s.armies[side].message)
    runner.suppression = 0.8
    s.t = 20
    applyCourier(s, runner)
    assert.equal(s.armies[side].counts.courierLost, 1)
    assert.equal(s.intel[side][0].time, 0)
  })
}

test('缴获车加装占用第二车组、库存和负重，节约时停止副枪，失稳会误伤', () => {
  const s = new Sim({ seed: 8042, redArmy: 'irregular' })
  for (const u of s.units) {
    if (u.abandoned) Object.assign(u, { wreck: true, disabled: false })
    else if (u.side) u.n = 0
    else if (u.role === 'apc') u.hp = 100
  }
  const v = s.units.find((a) => a.abandoned)
  Object.assign(v, {
    x: -16,
    z: 6,
    side: 1,
    hp: 19,
    n: 0,
    maxN: 1,
    disabled: true,
    wreck: false,
    role: 'apc',
  })
  Object.assign(s.orders[0], { salvage: true, forward: true, priority: 'combat' })
  Object.assign(s.resources[0], { parts: 6, ammo: 180, med: 6, fuel: 20 })
  s.rng = () => 0.5
  assert(canFit(s, 0, v))
  s.armies[0].policy = 'save'
  assert(!canFit(s, 0, v))
  s.armies[0].policy = 'auto'
  s.reserveCrew[0] = 1
  assert(!canFit(s, 0, v))
  s.reserveCrew[0] = 2
  const jobs = new Set()
  for (let i = 0; i < 1200 && !v.mount; i++) {
    s.t = ++s.tick / 10
    s.nav.update()
    s.band = [3, 3]
    if (v.side) s.report(0, v, '演习报点', 0.99)
    s.smokes = s.smokes.filter((a) => a.end > s.t)
    updateSupport(s, 0.1)
    for (const u of s.units) {
      if (u.side || u.n < 1 || !['tow', 'engineer', 'medic', 'rifle', 'scout', 'mg'].includes(u.role))
        continue
      const { x, z } = u
      u.cover = s.nav.cover(u)
      support(s, u, 0.1)
      u.moving = Math.hypot(x - u.x, z - u.z) > 0.0001
      if (u.moving) u.yaw = Math.atan2(u.x - x, u.z - z)
      jobs.add(u.state)
    }
  }
  assert(jobs.has('加装缴获副枪'))
  assert(v.mount && v.load >= 0.36)
  assert.equal(s.reserveCrew[0], 0)
  assert.equal(s.resources[0].ammo, 168)
  assert.equal(s.resources[0].parts, 3)
  v.moving = true
  assert(mountAccuracy(v) < localRules.mountBaseAim)
  const friend = role(s, 0, 'scout')
  place(v, 0, 41)
  place(friend, 2, 41)
  s.nav.los = () => true
  s.armies[0].policy = 'save'
  assert.equal(mountAccident(s, v, friend), false)
  const hp = friend.hp,
    ammo = v.ammo
  s.armies[0].policy = 'auto'
  s.rng = () => 0
  assert.equal(mountAccident(s, v, friend), true)
  assert.equal(v.ammo, ammo - 1)
  assert(friend.hp < hp)
})
test('借道传讯与步兵穿行争用同一容量，堵塞不泄漏出口情报', () => {
  const s = fixture(0)
  finish(s, 0, line)
  const tube = s.map.tunnels[0],
    observer = place(role(s, 0, 'rifle'), -11, 41)
  place(role(s, 0, 'scout'), 11, 41)
  const target = place(role(s, 1, 'rifle'), -13, 41)
  observer.seen = [target.id]
  observer.link = 0.1
  tube.busy = true
  applyCourier(s, observer)
  assert(!s.armies[0].message)
  assert.equal(observer.link, 0.1)
  tube.busy = false
  applyCourier(s, observer)
  assert.equal(tube.mailUntil, s.t + 6)
  const user = place(role(s, 0, 'mg'), -10, 41)
  const cmd = { passage: tube.id, route: [tube.a, tube.b, point(15, 41)], idx: 0, chain: 'test' }
  enter(s, user, cmd, () => {})
  assert(!user.transit)
  assert.equal(cmd.passage, null)
  tube.closed = true
  s.t += 6
  applyCourier(s, user)
  assert.equal(s.intel[0].length, 0)
  assert.equal(s.armies[0].counts.courierLost, 1)
})
test('非正规蓝方自主工事遵循同一带宽、传令和施工规则', () => {
  const s = fixture(1)
  const u = place(role(s, 1, 'engineer'), 23, 40)
  s.nextWorks[1] = 0
  s.band[1] = 0
  updateWorks(s)
  assert.equal(s.queue.length, 0)
  s.band[1] = 2
  updateWorks(s)
  const q = s.queue.find((q) => q.side === 1 && q.patch.construction)
  assert(q && q.eta > s.t)
  assert.equal(s.works.length, 0)
  assert.equal(s.material[1], 48)
  const [request] = q.patch.construction
  const predicted = checkWork(s, 1, request)
  assert.equal(request.kind, 'tunnel')
  s.t = q.eta + 0.1
  s.tick = Math.ceil(s.t * 10)
  s.deliver()
  assert.equal(s.material[1], 48 - predicted.cost)
  assert.equal(s.band[1], 1)
  assert.equal(s.works[0].status, 'queued')
  assert.equal(s.map.tunnels.length, 0)
  u.suppression = 0.86
  for (const alt of s.units.filter((v) => v.side && v.role === 'engineer')) alt.suppression = 0.86
  updateWorks(s)
  assert.equal(s.works[0].workerId, null)
})
