import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { canFire } from '../src/field.js'
import { kits, updateHandoffs } from '../src/kit.js'

const field = { difficulty: 'hard', redForce: 'field', blueForce: 'field' }
const first = (s, side) => s.units.find((u) => u.side === side && u.role === 'rifle')
const spare = (s, side) => s.units.reduce((n, v) => n + (v.side === side && v.n ? v.spareAmmo || 0 : 0), 0)
const count = (u) => u.members.reduce((n, m) => n + m.ammo, 0)
const damage = (u) => u.members.reduce((n, m) => n + 100 - m.hp, 0)

test('出发携行 · 默认不动库存，轻装降低弹量和负重，车辆不使用步兵行装', () => {
  const s = new Sim({ ...field, redKit: 'light', blueKit: 'unknown' })
  const a = first(s, 0),
    b = first(s, 1)
  assert.equal(b.kit, 'standard')
  assert.equal(a.kit, 'light')
  assert.equal(a.maxAmmo, 18)
  assert.equal(count(a), a.maxAmmo)
  assert.ok(a.paceFactor > b.paceFactor && a.load < b.load)
  assert.equal(s.resources[0].ammo, s.resources[1].ammo)
  for (const u of s.units) {
    if (!u.members) assert.equal(u.kit, undefined)
    else assert.ok(kits[u.kit].hint && u.ammo === count(u) && u.mag <= u.ammo)
  }
})

test('仓库每队最多发四份，重复部署不再扣减，幸存队伍余弹才归库', () => {
  const s = new Sim({ ...field, redKit: 'ammo', resources: { ammo: 7 } })
  assert.equal(spare(s, 0), 7)
  assert.equal(s.resources[0].ammo, 0)
  const [u, v] = s.units
  assert.equal(u.spareAmmo, 4)
  assert.equal(v.spareAmmo, 3)
  s.deploy(s.plans[0])
  assert.equal(spare(s, 0), 7)
  u.n = 0
  s.t = s.limit
  s.victory()
  assert.equal(spare(s, 0), 0)
  assert.equal(s.resources[0].ammo, 3)
  s.victory()
  assert.equal(s.resources[0].ammo, 3)
})

function duel(side, kit, armor = false) {
  const s = new Sim({ ...field, redKit: kit, blueKit: kit })
  const a = first(s, side),
    b = first(s, 1 - side)
  for (const u of s.units) if (u !== a && u !== b) u.n = 0
  Object.assign(a, { x: -15, z: 0, seen: [b.id], ammoType: armor ? '穿甲' : '通用' })
  Object.assign(b, { x: -3, z: 0 })
  s.nav.cover = () => 0
  s.rng = () => 0.1
  s.t = 6
  assert.ok(s.shot(a, b))
  return { s, a, b }
}

function pair(side) {
  const s = new Sim({ ...field, redKit: 'ammo', blueKit: 'ammo' })
  const [a, b] = s.units.filter((u) => u.side === side && u.role === 'rifle')
  for (const u of s.units) if (u.side === side && u !== a && u !== b) u.n = 0
  const off = side ? 1 : -1
  Object.assign(a, { x: 15 * off, z: 0, departure: 0 })
  Object.assign(b, { x: 18 * off, z: 0, departure: 0, ammo: 0, mag: 0 })
  s.tick = 5
  s.t = 0.5
  return { s, a, b }
}

for (const side of [0, 1]) {
  test('实射 · 单人护板只减一次伤，不防穿甲、爆炸和格斗 · ' + side, () => {
    const { s, a, b } = duel(side, 'plate')
    const untreated = damage(duel(side, 'standard').b)
    assert.ok(Math.abs(damage(b) - untreated * 0.4) < 1e-6)
    assert.equal(s.stats[b.side].plateHits, 1)
    assert.equal(b.plates, b.n - 1)
    assert.ok(s.events.some((e) => e.uid === b.id && e.memberId && e.title.includes('护板破损')))
    // Present the same wearer for the second shot. The selected shooter can change.
    for (const m of b.members) if (m.plate) m.x += 15
    assert.ok(s.shot(a, b))
    assert.equal(s.stats[b.side].plateHits, 1)
    assert.ok(Math.abs(damage(b) - untreated * 1.4) < 1e-6)
    const other = duel(side, 'plate', true)
    other.s.hit(other.b, 4, other.a, true)
    other.s.hit(other.b, 4, other.a)
    assert.equal(other.b.plates, other.b.n)
    assert.equal(other.s.stats[other.b.side].plateHits, 0)
  })
  test('现场交接 · 双方停步占手，结算后受援队仍需换匣，背囊与自用弹分账 · ' + side, () => {
    const { s, a, b } = pair(side)
    const load = a.load,
      own = a.ammo
    updateHandoffs(s)
    assert.equal(a.handoff.targetId, b.id)
    assert.equal(b.receiving, a.id)
    for (let i = 0; i < 13; i++) {
      s.step()
      assert.equal(canFire(a), false)
      assert.ok(!a.moving && !b.moving)
      assert.equal(a.spareAmmo, 4)
      assert.equal(b.ammo, 0)
    }
    s.step()
    assert.equal(s.stats[side].sharedAmmo, 4)
    assert.equal(a.ammo, own)
    assert.equal(a.spareAmmo, 0)
    assert.ok(a.load < load)
    assert.equal(count(b), 4)
    assert.equal(b.mag, 0)
    assert.equal(b.action.id, 'reload')
    const chain = s.events.filter((e) => e.title === '战地分弹')
    assert.equal(chain.length, 2)
    assert.equal(chain[0].chain, chain[1].chain)
    assert.equal(chain[1].kind, 'success')
  })
  test('受压、受伤、已获前送补给、位置变化均取消交接 · ' + side, () => {
    for (const mode of ['受压', '受伤', '补给', '分离']) {
      const { s, a, b } = pair(side)
      updateHandoffs(s)
      s.t = 1.9
      s.tick = 19
      if (mode === '受压') b.suppression = 0.6
      if (mode === '受伤') s.hit(a, 3)
      if (mode === '补给') b.ammo = b.maxAmmo
      if (mode === '分离') a.z += 8
      updateHandoffs(s)
      assert.equal(s.stats[side].sharedAmmo, 0)
      assert.equal(a.spareAmmo, 4)
      assert.ok(!b.receiving && !a.handoff && !b.action && !a.action)
      assert.equal(b.ammo, mode === '补给' ? b.maxAmmo : 0)
      assert.ok(s.events.some((e) => e.title === '战地分弹' && e.kind === 'interrupt'))
    }
  })
}
test('不能隔墙递弹，不能同时向同一人交接，无法给地下或接管单位递弹', () => {
  const { s, a, b } = pair(0)
  const c = s.units[2]
  Object.assign(c, { x: a.x, z: a.z, n: 2, departure: 0 })
  const clear = s.nav.clear
  s.nav.clear = () => false
  updateHandoffs(s)
  assert.ok(!b.receiving)
  s.nav.clear = clear
  for (const key of ['manual', 'transit', 'carry']) {
    b[key] = true
    updateHandoffs(s)
    assert.ok(!b.receiving)
    b[key] = null
  }
  updateHandoffs(s)
  assert.ok(b.receiving)
  assert.equal([a, c].filter((v) => v.handoff).length, 1)
})
