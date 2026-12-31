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

for (const side of [0, 1]) {
  test('双方都能交替掩护。射界、体力或武器失效会改派或放慢 · ' + side, () => {
    const { s, u, v, think } = drill(side)
    v.x = side ? -11 : 11
    const step = () => {
      u.x += side ? -0.09 : 0.09
      think()
    }
    step()
    assert.ok(u.fileTeam)
    const first = u.fileTeam.guardId
    const holder = u.members.find((m) => m.id === first)
    const runner = u.members.find((m) => m.id === u.fileTeam.runnerId)
    assert.equal(holder.partnerId, runner.id)
    assert.equal(runner.partnerId, holder.id)
    assert.equal(holder.mode, 'guard')
    assert.equal(runner.mode, 'bound')
    assert.equal(holder.moving, false)
    assert.equal(u.filePace, 1)
    holder.suppression = 0.89
    step()
    assert.ok(u.fileTeam && u.fileTeam.guardId !== first)
    assert.equal(holder.mode, 'seek')
    const officers = new Set()
    for (let i = 0; i < 32; i++) {
      step()
      if (u.fileTeam) officers.add(u.fileTeam.guardId)
    }
    assert.ok(officers.size >= 2)
    u.jammed = true
    step()
    assert.equal(u.fileTeam, null)
    assert.ok(!u.members.some((m) => m.partnerId))
    assert.ok(u.filePace < 1)
    assert.ok(s.events.some((e) => e.kind === 'degrade' && e.title.endsWith('组内掩护中断')))
    u.jammed = false
    s.orders[side].roe = 'return'
    v.x = side ? -15 : 15
    step()
    assert.equal(u.fileTeam, null)
    assert.equal(memberAim(s, u, v), null)
    u.task = 'retreat'
    step()
    assert.equal(u.filePace, 1)
  })
  test('失去目视后仅记方向，不会跟踪躲进迷雾的目标或凭旧瞄准开火 · ' + side, () => {
    const { s, u, v, think } = drill(side)
    think()
    const m = u.members.find((m) => m.targetId === v.id)
    const snapshot = structuredClone(m.memory)
    assert.equal(snapshot.x, v.x)
    u.seen.length = 0
    v.x += side ? -3 : 3
    think(12)
    assert.equal(m.mode, 'check')
    assert.equal(m.targetId, null)
    assert.deepEqual(m.memory, snapshot)
    assert.equal(memberAim(s, u, v), null)
    assert.equal(memberShooter(s, u, v), null)
    // Weapons with an observer can still use a current, precise mark. A
    // broken link, expired mark or opaque smoke cancels that confirmation.
    u.role = 'mg'
    u.link = 1
    s.intel[side].push({ id: v.id, confidence: 0.91, time: s.t })
    assert.ok(memberShooter(s, u, v))
    u.link = 0
    assert.equal(memberShooter(s, u, v), null)
    u.link = 1
    const ray = s.nav.los
    s.nav.los = () => false
    assert.equal(memberShooter(s, u, v), null)
    s.nav.los = ray
    think(46)
    assert.equal(m.memory, null)
    assert.equal(m.mode, 'watch')
    assert.equal(memberShooter(s, u, v), null)
  })
  test('跨队友军穿越射界时暂停，找到可达侧位再射击 · ' + side, () => {
    const { s, u, v, think } = drill(side)
    const m = u.members[0]
    u.n = 1
    for (const p of u.members.slice(1)) p.hp = 0
    initMembers(s, u)
    v.x = side ? -10 : 10
    const friend = s.units.find((q) => q !== u && q.side === side && q.members)
    Object.assign(friend, { x: 0, z: 1.6 })
    for (const p of friend.members) Object.assign(p, { x: 0, z: 2.1 })
    // His body, not the allied formation marker, is blocking the shot.
    Object.assign(friend.members[0], { x: 0, z: 0 })
    assert.equal(memberShooter(s, u, v), null)
    const stock = u.ammo
    think()
    assert.equal(m.mode, 'shift')
    assert.equal(memberShooter(s, u, v), null)
    assert.equal(m.posture, 'low')
    think(16)
    assert.ok(Math.abs(m.z) > 0.45)
    assert.equal(memberShooter(s, u, v), m)
    assert.equal(u.ammo, stock)
    assert.ok(s.events.some((e) => e.memberId === m.id && e.title.endsWith('侧移换位')))
  })
}
test('失去侧移通路时等待，队友离开后恢复，绝不隔墙换位', () => {
  const { s, u, v, think } = drill()
  const [m, blocker] = u.members
  u.n = 2
  for (const p of u.members.slice(2)) p.hp = 0
  Object.assign(m, { x: -4, z: 0 })
  Object.assign(blocker, { x: -2, z: 0 })
  s.nav.clear = () => false
  s.nav.los = () => true
  s.nav.cover = () => 0
  think(15)
  assert.equal(m.state, '等待净空')
  assert.equal(m.z, 0)
  assert.equal(m.x, -4)
  blocker.z = 1.2
  think(6)
  assert.notEqual(m.state, '等待净空')
})
test('清晰视野下射向队中心，实体掩体后的队员不会受直射伤害', () => {
  const { s, u, v } = drill()
  v.lastShot = s.t
  v.lastShotTarget = u.id
  s.nav.los = (a, b) => b === u
  const before = u.members.map((p) => p.hp)
  const result = memberHit(s, u, 71, v, true)
  assert.equal(result.protected, true)
  assert.deepEqual(
    u.members.map((p) => p.hp),
    before,
  )
  const p = u.members[2]
  s.nav.los = (a, b) => b === u || b === p
  memberHit(s, u, 71, v, true)
  assert.equal(p.hp, 29)
})
test('医疗组赶来途中就地止血，到场时交接，避免重复扣药', () => {
  const { s, u, think, lose } = drill()
  const loss = lose()
  const med = s.units.find((q) => q.side === u.side && q.role === 'medic')
  const c = {
    id: 2106,
    source: u.id,
    memberId: loss.memberId,
    side: u.side,
    x: loss.x,
    z: loss.z,
    responding: med.id,
    enRoute: true,
  }
  s.casualties.push(c)
  u.seen = []
  const stock = s.resources[u.side].med
  think(12)
  const helper = u.members.find((m) => m.mode === 'aid')
  assert.ok(helper)
  assert.ok(u.members.some((m) => m.state === '掩护急救'))
  c.enRoute = false
  think()
  assert.ok(!u.members.some((m) => m.mode === 'aid'))
  assert.equal(s.resources[u.side].med, stock)
  assert.ok(s.events.some((e) => e.memberId === helper.id && e.reason === '救护分队到场'))
})
test('负伤队员有实际移动与耐力代价，接触中掩护者接替失败进一步减速', () => {
  function travel(hp) {
    const { s, u, v, think } = drill()
    const m = u.members[0]
    m.hp = hp
    m.x -= 1.4
    const start = m.x
    v.x = 14
    u.jammed = true
    u.x += 0.23
    think()
    return { step: m.x - start, fatigue: m.fatigue, pace: u.filePace }
  }
  const hurt = travel(32),
    healthy = travel(100)
  assert.ok(hurt.step < healthy.step)
  assert.ok(hurt.fatigue > healthy.fatigue)
  assert.ok(hurt.pace < healthy.pace)
})

test('倒退入掩体时身体保持观察方向，不能被跃进或行进朝向覆盖', () => {
  const { u, think, v } = drill()
  u.action = { id: 'reverse' }
  u.fileHeading = -Math.PI / 2
  u.yaw = Math.PI / 2
  for (let i = 0; i < 12; i++) {
    u.x -= 0.14
    think()
  }
  assert.equal(u.fileTeam, null)
  assert.ok(u.members.some((m) => m.moving && m.mode === 'move' && m.posture === 'low'))
  for (const m of u.members) assert.ok(Math.sin(m.yaw) * (v.x - m.x) + Math.cos(m.yaw) * (v.z - m.z) > 0)
})
