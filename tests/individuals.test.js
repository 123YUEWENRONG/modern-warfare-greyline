import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import {
  initMembers,
  thinkMembers,
  memberSight,
  memberAim,
  memberShooter,
  memberHit,
  memberFire,
} from '../src/individuals.js'

function drill(side = 0) {
  const s = new Sim({ theater: 'river', climate: 'clear', seed: 851 })
  const pick = (role, side) => s.units.find((v) => v.side === side && v.role === role && v.n)
  const u = pick('rifle', side)
  const v = pick('rifle', 1 - side)
  Object.assign(u, { x: side ? 3 : -3, z: 0, seen: [v.id] })
  Object.assign(v, { x: side ? -3 : 3, z: 0 })
  for (const a of [u, v]) initMembers(s, a)
  const think = (n = 1) => {
    for (let i = 0; i < n; i++) {
      s.t = ++s.tick / 10
      thinkMembers(s, u)
    }
  }
  const lose = (damage = 120) => {
    const result = memberHit(s, u, damage, v)
    u.hp = result.hp
    if (result.lost) u.n--
    return result
  }
  return { s, u, v, think, lose }
}
const cargo = (u) => u.members.reduce((n, m) => n + m.ammo, 0)
for (const side of [0, 1]) {
  test((side ? '东' : '西') + '侧射手须有个人射界，受压、疲劳或射界丢失时由同伴接替', () => {
    const { s, u, v, think } = drill(side)
    const [a, b, c] = u.members
    let visible = [a, b]
    s.nav.los = (p, q) => q !== v || visible.includes(p)
    a.suppression = 0.97
    c.fatigue = 0.99
    think()
    assert.deepEqual(a.seen, [v.id])
    assert.deepEqual(c.seen, [])
    assert.equal(a.mode, 'seek')
    assert.equal(c.mode, 'rest')
    assert(memberSight(s, u, v, 14))
    assert.equal(memberAim(s, u, v), v)
    assert.equal(memberShooter(s, u, v), b)
    visible = [a]
    assert.equal(memberShooter(s, u, v), null)
    assert(s.events.some((e) => e.kind === 'interrupt' && e.title === '单兵射界复核'))
    visible = []
    assert(!memberSight(s, u, v, 14))
    assert.equal(memberAim(s, u, v), null)
    assert.equal(s.stats[side].shots, 0)
  })
  test((side ? '东' : '西') + '侧长点射、补给、队员伤亡保持弹药总量一致，伤者保留身份', () => {
    const { s, u, v, think, lose } = drill(side)
    think()
    const shooter = memberShooter(s, u, v),
      before = shooter.ammo
    u.ammo -= 2
    memberFire(s, u, v, 2)
    assert.equal(shooter.ammo, before - 2)
    assert.equal(shooter.mode, 'fire')
    assert.equal(u.members.filter((m) => m.firing).length, 1)
    assert.equal(cargo(u), u.ammo)
    assert(s.events.some((e) => e.memberId === shooter.id && e.kind === 'action' && e.title.endsWith('开火')))
    const hurt = lose(42)
    assert(!hurt.lost && hurt.hp < 100)
    assert.equal(u.members.filter((m) => m.hp < 100).length, 1)
    const injured = u.members.find((m) => m.id === hurt.memberId)
    assert.equal(injured.hp, 58)
    const count = u.n
    const loss = lose()
    const casualty = u.members.find((m) => m.id === loss.memberId)
    assert(loss.lost)
    assert.equal(casualty.hp, 0)
    assert.equal(casualty.mode, 'down')
    assert.equal(cargo(u), u.ammo)
    assert.equal(count - 1, u.n)
    u.ammo += 2
    think(4)
    assert.equal(cargo(u), u.ammo)
    assert.equal(casualty.ammo, 0)
    assert(!casualty.moving && !casualty.firing)
  })
}
test('同组急救与警戒分工，压制中断不耗药，安全复工只扣一次', () => {
  const { s, u, think, lose } = drill()
  const loss = lose()
  const c = { id: 2105, source: u.id, side: u.side, memberId: loss.memberId, x: loss.x, z: loss.z, bleed: 55 }
  s.casualties.push(c)
  u.seen = []
  const count = s.resources[0].med
  think(10)
  const aid = u.members.filter((m) => m.mode === 'aid')
  assert.equal(aid.length, 1)
  assert(u.members.some((m) => m.mode === 'watch'))
  u.suppression = 0.89
  think(8)
  assert.equal(s.resources[0].med, count)
  assert(
    s.events.some((e) => e.kind === 'interrupt' && e.memberId === aid[0].id && e.title.endsWith('就地急救')),
  )
  u.suppression = 0
  think(92)
  assert(c.stable)
  assert.equal(s.resources[0].med, count - 1)
  assert(!u.members.some((m) => m.mode === 'aid'))
})
test('操作员双手忙时同伴能独立警戒；个人交战选择遵循本队交战规则', () => {
  const { s, u, v, think } = drill()
  Object.assign(u, { action: { id: 'construct', hands: 2 }, constructId: 48, job: 'construct', work: 0.21 })
  think()
  assert.equal(u.members[0].mode, 'work')
  assert(u.members.slice(1).some((m) => m.mode === 'guard'))
  assert.equal(memberShooter(s, u, v), null)
  u.action = null
  u.constructId = null
  u.job = null
  Object.assign(v, { x: 12, z: 0 })
  s.nav.los = () => true
  s.orders[0].roe = 'return'
  think()
  assert.equal(memberAim(s, u, v), null)
  u.lastHit = s.t
  assert.equal(memberAim(s, u, v), v)
})
test('桥面运动中个人交替掩护与机动，独立位置、精神与体力可重演', () => {
  function run() {
    const { s, u, v, think } = drill()
    const seed = s.rand
    v.x = 12
    u.x = -6
    initMembers(s, u)
    const frames = []
    let seen = false
    for (let i = 0; i < 64; i++) {
      u.x += 0.16
      const previous = u.members.map((m) => ({ x: m.x, z: m.z }))
      think()
      seen ||= u.members.some((m) => m.mode === 'guard') && u.members.some((m) => m.mode === 'bound')
      frames.push(
        u.members.map((m, j) => {
          assert(Number.isFinite(m.yaw + m.x + m.z + m.hp + m.morale + m.suppression + m.fatigue))
          assert(s.nav.clear(previous[j], m, 0.2))
          assert(Math.hypot(m.x - u.x, m.z - u.z) < 5)
          return [m.id, m.mode, m.x, m.z, m.fatigue, m.targetId, m.morale]
        }),
      )
    }
    assert(seen)
    assert(new Set(u.members.map((m) => m.fatigue)).size > 1)
    assert.equal(s.rand, seed)
    return frames
  }
  assert.deepEqual(run(), run())
})
