import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { begin } from '../src/atoms.js'
import { canFire, tickAction, motionFactor } from '../src/field.js'
import { closeEnemy, defend } from '../src/contact.js'
import { resupply } from '../src/logistics.js'

function scene() {
  const s = new Sim({ theater: 'river', climate: 'clear' })
  const pair = [0, 1].map((side) => s.units.find((u) => u.side === side && u.role === 'rifle'))
  for (const u of pair)
    Object.assign(u, { x: u.side ? 1 : -1, z: 0, ammo: 0, mag: 0, nextFire: 0, departure: 25 })
  return { s, pair }
}
function step(s, units, n) {
  for (let i = 0; i < n; i++) {
    s.t = ++s.tick / 10
    for (const u of units) if (u.n) s.runUnit(u)
  }
}
test('双方等待出发、失联、空弹时，仍能目视格斗，消耗体力，不产生弹壳或射击', () => {
  const { s, pair } = scene()
  s.rng = () => 0.12
  for (const u of pair) {
    u.link = 0
    u.tier = '自保'
  }
  step(s, pair, 1)
  for (const u of pair) {
    assert.equal(u.action.id, 'melee')
    assert.equal(u.action.hands, 2)
    assert.equal(canFire(u), false)
  }
  step(s, pair, 14)
  for (const u of pair) {
    assert(u.hp < 100)
    assert(u.fatigue > 0)
    assert.equal(s.stats[u.side].shots, 0)
    assert.equal(u.ammo, 0)
    assert(s.events.some((e) => e.uid === u.id && e.kind === 'success' && e.atom === 'melee' && e.chain))
  }
  assert(s.effects.some((f) => f.type === 'melee' && f.hit))
  assert(!s.traces.some((e) => e.kind === 'casing'))
})
test('相距两米时有弹先射击，出发延迟、探头与远方威胁不能造成停火', () => {
  const { s, pair } = scene()
  for (const u of pair) {
    Object.assign(u, { mag: 3, ammo: 5, cover: 0.5 })
    assert(begin(s, u, 'peek'))
  }
  step(s, pair, 4)
  for (const u of pair) {
    assert.equal(s.stats[u.side].shots, 1)
    assert.equal(u.mag, 2)
    assert.equal(u.ammo, 4)
    assert(s.events.some((e) => e.uid === u.id && e.kind === 'interrupt' && e.atom === 'peek'))
  }
})
test('格斗落点重新检查，脱离范围、实墙、车辆与搬运中的双手不会被绕过', () => {
  const {
    s,
    pair: [a, b],
  } = scene()
  a.carry = 'back'
  assert.equal(closeEnemy(s, a), null)
  a.carry = null
  b.role = 'apc'
  assert.equal(closeEnemy(s, a), null)
  b.role = 'rifle'
  const los = s.nav.los.bind(s.nav)
  s.nav.los = () => false
  assert.equal(closeEnemy(s, a), null)
  s.nav.los = los
  assert(defend(s, a, b))
  b.x = 5
  tickAction(s, a, 2)
  assert.equal(b.hp, 100)
  assert(s.events.some((e) => e.kind === 'fail' && e.atom === 'melee' && e.reason.includes('脱离')))
  b.x = 1
  s.nav.clear = () => false
  assert.equal(defend(s, a, b), false)
  assert(!a.action)
})
test('敌人贴身打断换弹，未完成的换弹不能凭空增加弹匣余量', () => {
  const {
    s,
    pair: [a],
  } = scene()
  a.ammo = 8
  assert(begin(s, a, 'reload'))
  step(s, [a], 1)
  assert.equal(a.action.id, 'melee')
  assert.equal(a.mag, 0)
  assert.equal(a.ammo, 8)
  assert(s.events.some((e) => e.atom === 'reload' && e.kind === 'interrupt'))
})
test('补给双方在交火中保留库存，确认安全后再计时交接', () => {
  for (const side of [0, 1]) {
    const { s, pair } = scene()
    const a = pair[side],
      b = pair[1 - side]
    const v = s.units.find((u) => u.side === side && u.role === 'supply')
    Object.assign(v, {
      x: side ? 4 : -4,
      z: 0,
      staged: true,
      supplyAmmo: 55,
      deliveryId: a.id,
      deliverySince: 0,
    })
    a.seen = [b.id]
    assert.equal(closeEnemy(s, a), b)
    for (let k = 1; k <= 24; k++) {
      s.t = k / 10
      resupply(s, v, 0.1)
    }
    assert.equal(v.transfer, 0)
    assert.equal(a.ammo, 0)
    assert.equal(v.supplyAmmo, 55)
    assert.equal(s.events.filter((e) => e.title === '交接暂缓').length, 1)
    b.z = 22
    a.unsafeUntil = s.t + 1.6
    for (let k = 25; k <= 66; k++) {
      s.t = k / 10
      resupply(s, v, 0.1)
      if (k <= 50) assert.equal(a.ammo, 0)
    }
    assert.equal(a.ammo, a.maxAmmo)
    assert.equal(a.ammo + v.supplyAmmo, 55)
    assert.equal(a.mag, 0)
    assert.equal(s.stats[side].deliveries, 1)
  }
})
test('普通步行在脱离射击后提速，压制、疲劳和负重削弱加速，匍匐与搬运不额外加速', () => {
  const {
    s,
    pair: [a],
  } = scene()
  s.t = 6
  a.lastShot = 5.8
  const fire = motionFactor(s, a)
  s.t = 8
  const safe = motionFactor(s, a)
  assert(safe >= 1.3 * fire)
  for (const prop of ['load', 'fatigue', 'suppression']) {
    const old = a[prop]
    a[prop] = 0.8
    assert(motionFactor(s, a) < safe)
    a[prop] = old
  }
  a.carry = 'drag'
  assert.equal(motionFactor(s, a), fire)
  a.carry = null
  assert(begin(s, a, 'lowCrawl'))
  assert(motionFactor(s, a) < 0.5)
})
