import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { plot } from '../src/plot.js'
import { Sound } from '../src/audio.js'
import { cards } from '../src/atoms.js'
import { poseSquad } from '../src/motion.js'
import { buildModels } from '../src/models.js'
import { World } from '../src/world.js'
import { memberRoster } from '../src/actionsUI.js'

const group = (more = {}) => ({ id: 3, side: 0, n: 4, x: 0, z: 0, yaw: 0, role: 'rifle', ...more })
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const walk = (sim, u, cache, dt = 1 / 30) => {
  sim.t += dt
  return poseSquad(cache, sim, u, dt)
}

test('A squad follows individual tracks, checks its flanks and takes turns stopping', () => {
  const s = { t: 0 },
    u = group({ moving: true, seen: [1] }),
    cache = new Map()
  let moving = 0,
    overwatch = 0,
    planted = 0,
    last = null
  for (let i = 0; i < 240; i++) {
    if (i % 3 === 0) u.z += 0.16
    const actors = walk(s, u, cache)
    const speeds = actors.map((a) => a.speed)
    if (Math.min(...speeds) > 0.85) moving++
    if (Math.min(...speeds) < 0.3 && Math.max(...speeds) > 1.15) overwatch++
    if (last) {
      for (let j = 0; j < u.n; j++) {
        const a = actors[j]
        if (a.speed > 0.8 && a.feet.some((f, k) => f.lift < 0.002 && dist(f, last[j][k]) < 0.001)) planted++
      }
    }
    last = actors.map((a) => a.feet.map((f) => ({ ...f })))
  }
  assert.ok(moving > 8 && overwatch > 22)
  assert.ok(planted > 175)
  const members = cache.get(u.id).members
  assert.ok(members.every((a) => dist(a, u) < 4.5))
  assert.ok(new Set(members.map((a) => a.phase.toFixed(2))).size >= 3)
  // A new target must not spin a stationary formation around its commander.
  u.moving = false
  for (let i = 0; i < 60; i++) walk(s, u, cache)
  const before = members.map((a) => ({ ...a }))
  u.yaw = Math.PI
  for (let i = 0; i < 50; i++) walk(s, u, cache)
  for (let i = 0; i < u.n; i++) {
    assert.ok(dist(before[i], members[i]) < 0.1)
    assert.ok(Math.abs(Math.cos(members[i].yaw) - Math.cos(before[i].yaw)) > 1)
  }
})

test('Covered members alternate looking over the parapet, peeking around a wall and ducking', () => {
  const s = { t: 0, map: { obstacles: [{ kind: 'wall', x: 0, z: 1, w: 3, d: 0.45, h: 2, hp: 100 }] } },
    u = group({ cover: 0.93, posture: 'crouch' }),
    cache = new Map()
  let peeks = 0,
    lifts = 0
  for (let i = 0; i < 320; i++) {
    if (i === 160) s.map.obstacles[0].h = 0.93
    const squad = walk(s, u, cache)
    if (i < 160 && squad.some((a) => Math.abs(a.peek) > 0.74) && squad.some((a) => Math.abs(a.peek) < 0.08))
      peeks++
    if (i > 160 && squad.some((a) => a.lift > 0.78 && a.stance < 0.44)) lifts++
  }
  assert.ok(peeks > 25 && lifts > 25)
  u.firing = true
  u.lastShot = s.t
  const members = walk(s, u, cache)
  assert.ok(members[0].recoil > 0.5)
  assert.ok(members.some((a) => !a.shoot))
  u.lastHit = s.t
  walk(s, u, cache, 0.16)
  assert.ok(members.every((a) => a.duck > 0.6))
  u.posture = 'crawl'
  for (let i = 0; i < 24; i++) walk(s, u, cache)
  assert.ok(members.every((a) => a.prone > 0.85 && Math.abs(a.peek) < 0.01))
})

test('A stretcher stays level and at a fixed separation even while turning', () => {
  const s = { t: 0 },
    u = group({ role: 'medic', n: 2, carry: 'stretcher', moving: true }),
    cache = new Map()
  for (let i = 0; i < 90; i++) {
    if (i < 25) u.z += 0.05
    else u.x += 0.05
    const [a, b] = walk(s, u, cache)
    assert.ok(Math.abs(dist(a, b) - 2.368) < 1e-6)
    assert.equal(a.bob, b.bob)
    assert.equal(a.yaw, b.yaw)
    assert.equal(a.shoot, false)
  }
  const before = structuredClone(cache.get(u.id).members)
  assert.deepEqual(walk(s, u, cache, 0), before)
})

test('Model visibility filters wrecks, casualties, shadows, cable endpoints and cargo', () => {
  const scene = new T.Scene(),
    models = buildModels(scene, 0)
  const t = group({ role: 'tow', towId: 4, n: 1 })
  const s = {
    t: 0,
    units: [
      t,
      group({ id: 4, side: 1, role: 'apc', wreck: true, n: 0 }),
      group({
        id: 5,
        side: 1,
        role: 'supply',
        supplyAmmo: 64,
        supplyFuel: 3,
        task: 'unload',
        deliveryId: 4,
        transfer: 0.66,
      }),
    ],
    casualties: [{ x: 1, z: 2, side: 1, id: 8 }],
  }
  const counts = () => Object.fromEntries(scene.children[0].children.map((m) => [m.name, m.count]))
  const before = structuredClone(s)
  models.sync(s, 0.1)
  assert.equal(counts().rope, 4)
  assert.equal(counts().loadcase, 8)
  assert.equal(counts().fuelcan, 3)
  assert.equal(counts().stain, 1)
  assert.deepEqual(s, before)
  models.sync(s, 0.1, (u) => u.side === 0)
  for (const [key, n] of Object.entries(counts()))
    if (n) assert.ok(['vehicletow0false', 'occlusion', 'wheel0false'].includes(key), key)
  assert.equal(counts().occlusion, 1)
  models.sync(s, 0.1, () => false)
  assert.ok(Object.values(counts()).every((n) => n === 0))
  models.reset()
  models.dispose()
  assert.equal(scene.children.length, 0)
})

test('Large battalions render every hand and boot without exhausting a batch', () => {
  const scene = new T.Scene(),
    models = buildModels(scene, 0)
  const units = Array.from({ length: 26 }, (_, i) =>
    group({ id: i + 1, n: 4, x: i, side: i % 2, moving: true }),
  )
  const s = { t: 0, units, casualties: [] }
  models.sync(s, 0.1)
  for (const batch of scene.children[0].children) {
    if (batch.name === 'hand' || batch.name === 'boot') assert.equal(batch.count, 208)
    assert.ok(batch.instanceMatrix.array.every(Number.isFinite), batch.name)
  }
  models.dispose()
})

test('A casualty descends from the lost position and disappears under fog', () => {
  const scene = new T.Scene(),
    models = buildModels(scene)
  const u = group({ id: 1, n: 1, role: 'scout' }),
    s = { units: [u], casualties: [], t: 0 }
  models.sync(s, 0.1)
  u.n = 0
  s.casualties.push({ id: 1001, side: 0, source: 1, x: 0.5, z: 0.3, at: 0.05 })
  const height = () => {
    const mesh = scene.children[0].children.find((m) => m.name === 'body0patient')
    if (!mesh?.count) return 0
    const matrix = new T.Matrix4()
    mesh.getMatrixAt(0, matrix)
    return matrix.elements[13]
  }
  s.t = 0.1
  models.sync(s, 0.1)
  const first = height()
  s.t = 0.41
  models.sync(s, 0.31)
  const mid = height()
  s.t = 1.16
  models.sync(s, 0.75)
  assert.ok(first > mid && mid > height() && height() > 0.12)
  models.sync(s, 0, () => false)
  assert.equal(height(), 0)
  models.dispose()
})

test('Action poses have finite transforms, interruptible grips and independent covering partners', () => {
  const scene = new T.Scene()
  const models = buildModels(scene, 0)
  const units = Object.keys(cards).map((id, i) =>
    group({
      id: i + 1,
      role: ['setup', 'camo', 'relocate'].includes(id) ? 'hq' : id === 'barrel' ? 'mg' : 'rifle',
      n: 3,
      x: i,
      moving: !!cards[id].speed,
      action: { id, progress: 0.5 },
      carry: ['drag', 'rope', 'back', 'shoulder', 'stretcher'].includes(id) ? id : null,
    }),
  )
  const s = { t: 0, units, casualties: [] }
  models.sync(s, 0.1)
  const visible = scene.children[0].children.filter((m) => m.count)
  for (const b of visible) assert.ok(b.instanceMatrix.array.every(Number.isFinite), b.name)
  for (const k of ['mag', 'probe', 'barrel', 'canister', 'net'])
    assert.ok(
      visible.some((m) => m.name === k),
      k,
    )
  const u = units.find((u) => u.action.id === 'reload'),
    cache = new Map()
  const [a, b] = walk(s, u, cache)
  assert.ok(a.grip > 0.9 && !a.shoot && !b.grip && b.aim > 0.8)
  u.action = { id: 'duck' }
  for (let i = 0; i < 20; i++) walk(s, u, cache)
  assert.equal(a.motionId, null)
  assert.ok(a.duck > 0.8)
  models.dispose()
})

test('Far zoom shows only friendly equipment states and reported clues', () => {
  const text = []
  const ctx = new Proxy(
    { fillText: (t) => text.push(t), measureText: (t) => ({ width: t.length * 9 }) },
    { get: (o, k) => o[k] ?? (() => {}) },
  )
  const a = group({ x: 120, z: 216, action: { id: 'reload' }, load: 0.88 })
  const e = group({ id: 4, side: 1, x: 230, z: 152, action: { id: 'disarm' }, jammed: true })
  const clues = [[{ kind: 'rut', x: 407, z: 218, error: 5, confidence: 0.54 }], []]
  const s = {
    t: 5,
    units: [a, e],
    objectives: [],
    clues,
    get traces() {
      throw Error('Ground truth leaked')
    },
  }
  const world = {
    w: 720,
    h: 360,
    zoom: 112,
    ppm: 4,
    near: [a],
    visible: () => true,
    known: [],
    angle: 0,
    project: (p) => ({ x: p.x, y: p.z }),
  }
  const b = { ctx, s, world, pending: {}, layer: 'actions' }
  plot(b)
  assert.ok(text.includes('重') && text.includes('换') && text.some((t) => t.includes('泥泞车辙 54%')))
  assert.ok(!text.includes('排') && !text.includes('卡'))
  text.length = 0
  b.layer = 'base'
  plot(b)
  assert.ok(!text.some((t) => t.includes('车辙')) && text.includes('换'))
  text.length = 0
  a.jammed = true
  a.action = { id: 'melee', progress: 0.45 }
  plot(b)
  assert.ok(text.includes('搏') && !text.includes('卡'))
})

test('Melee pivots the stock forward between the lead files, keeping both hands attached and partners covering', () => {
  const scene = new T.Scene()
  const models = buildModels(scene, 0)
  const units = [0, 1].map((side) =>
    group({
      id: side + 1,
      n: 2,
      side,
      z: 2.1 * side,
      yaw: Math.PI * side,
      action: { id: 'melee', targetId: 2 - side, progress: 0, duration: 0.82 },
      lastShot: 0,
      firing: true,
    }),
  )
  const s = { t: 0, units, casualties: [] }
  const cache = new Map()
  const local = (mesh, i, x = 0, y = 0, z = 0) => {
    const m = new T.Matrix4()
    scene.children[0].children.find((v) => v.name === mesh).getMatrixAt(i, m)
    return new T.Vector3(x, y, z).applyMatrix4(m)
  }
  let windup
  for (let step = 0; step <= 20; step++) {
    const dt = 0.82 / 20
    s.t = step * dt
    for (const u of units) u.action.progress = step / 20
    const before = structuredClone(s)
    models.sync(s, dt)
    const [lead, guard] = poseSquad(cache, s, units[0], dt, units[1])
    assert.ok(lead.motionId === 'melee' && !lead.shoot && !guard.shoot && !guard.grip && guard.aim >= 0.8)
    for (const [i, sign] of [
      [0, -1],
      [1, 1],
    ]) {
      const hand = local('hand', i)
      const grip = local('riflerifle', 0, 0, -0.036, sign === 1 ? -0.111 : 0.194)
      assert.ok(hand.distanceTo(grip) < 0.001 && hand.distanceTo(local('upper0', i)) < 0.62)
    }
    const stock = local('riflerifle', 0, 0, 0, -0.423)
    if (step === 7) windup = stock
    if (step === 20) {
      assert.ok(stock.z - windup.z > 0.8 && stock.x - windup.x < -0.4)
      assert.ok(stock.distanceTo(local('body1rifle', 0, 0, 0.43, 0.135)) < 0.34)
    }
    assert.deepEqual(s, before)
  }
  units[0].action = null
  for (let i = 0; i < 20; i++) walk(s, units[0], cache)
  assert.equal(cache.get(1).members[0].motionId, null)
  models.dispose()
})

test('Melee only plays a nearby visible hit or miss, with no weapon flash', () => {
  const sounds = []
  const player = new Sound()
  player.ctx = { currentTime: 0 }
  player.mode = 'battle'
  player._play = (clip) => sounds.push(clip)
  const fx = { type: 'melee', x: 0, z: 0, tx: 1, tz: 0, side: 1, fromId: 1, hit: true }
  const w = {
    s: { units: [{ id: 1, side: 1 }] },
    sound: player,
    w: 240,
    fog: true,
    focus: { x: 0, z: 0 },
    project: () => ({ x: 125 }),
    visibleCue: () => false,
    inSight: () => true,
    puff: () => sounds.push('dust'),
  }
  World.prototype.fx.call(w, fx)
  player.event(fx, 0, 50)
  assert.deepEqual(sounds, [])
  w.visibleCue = () => true
  World.prototype.fx.call(w, fx)
  assert.deepEqual(sounds, ['stock', 'dust'])
  player.ctx.currentTime++
  World.prototype.fx.call(w, { ...fx, hit: false })
  assert.deepEqual(sounds, ['stock', 'dust', 'swing'])
})

test('Equipment audio is local, friendly, rate limited and distinct from fire cadence', () => {
  const sounds = []
  const player = new Sound()
  player.ctx = { currentTime: 0 }
  player.mode = 'battle'
  player._play = (clip) => sounds.push(clip)
  player.event({ type: 'act', action: 'reload', side: 1 })
  player.event({ type: 'act', action: 'reload', side: 0 }, 0, 70)
  assert.equal(sounds.length, 0)
  player.event({ type: 'act', action: 'reload', side: 0 })
  player.event({ type: 'act', action: 'jam', side: 0 })
  assert.deepEqual(sounds, ['clip'])
  for (const [burst, n] of [
    ['single', 1],
    ['short', 3],
    ['long', 5],
  ]) {
    player.ctx.currentTime++
    sounds.length = 0
    player.event({ type: 'shot', burst })
    assert.equal(sounds.length, n)
  }
})

function individuals(n = 4) {
  return Array.from({ length: n }, (_, slot) => ({
    slot,
    id: 101 + slot,
    name: '尖刀·0' + (slot + 1),
    x: slot - 1.5,
    z: 0,
    yaw: 0,
    hp: 100,
    mode: 'guard',
    state: '交替掩护',
    reason: '同伴机动',
    ammo: 4,
    cover: 0.5,
    morale: 0.84,
    suppression: 0,
    fatigue: 0.1,
  }))
}

test('单兵使用本人站位、朝向与后坐。伤亡后幸存者保留各自步态', () => {
  const members = individuals()
  const u = group({ members, firing: true, lastShot: 1, action: { id: 'bound' } })
  const cache = new Map(),
    s = { t: 1 }
  Object.assign(members[0], { mode: 'bound', moving: true })
  Object.assign(members[1], { mode: 'seek', posture: 'crawl', suppression: 0.75 })
  Object.assign(members[2], { mode: 'fire', posture: 'fire', lastShot: s.t, firing: true, yaw: 1.53 })
  const first = walk(s, u, cache)
  assert.deepEqual(
    first.map((a) => a.shoot),
    [false, false, true, false],
  )
  assert.equal(first[2].yaw, 1.53)
  assert.ok(first[1].prone > 0.9 && first[0].prone < 0.1)
  assert.deepEqual(
    first.map((a) => a.x),
    members.map((m) => m.x),
  )
  const survivor = first[2]
  members[1].hp = 0
  u.n--
  const after = walk(s, u, cache)
  assert.strictEqual(after[1], survivor)
  assert.deepEqual(
    after.map((a) => a.memberId),
    [101, 103, 104],
  )
  assert(!cache.get(u.id).byId.has(102))
})

test('单兵战争迷雾遮住同组掩体后的队员，近旁伤亡从原编号的位置倒下', () => {
  const scene = new T.Scene(),
    models = buildModels(scene, 0)
  const members = individuals()
  const u = group({ id: 1, side: 1, members })
  const s = { units: [u], casualties: [], t: 0 }
  const mesh = (name) => scene.children[0].children.find((v) => v.name === name)
  models.sync(
    s,
    0.1,
    () => true,
    (v, a) => a.x < 0,
  )
  assert.equal(mesh('hand').count, 4)
  assert.equal(mesh('occlusion').count, 2)
  models.sync(s, 0.1)
  assert.equal(mesh('hand').count, 8)
  members[1].hp = 0
  u.n--
  s.casualties.push({ source: 1, id: 1001, memberId: members[1].id, side: 1, x: -0.5, z: 0, at: 0.1 })
  s.t = 0.11
  models.sync(s, 0.01)
  const m = new T.Matrix4()
  mesh('body1patient').getMatrixAt(0, m)
  assert.ok(Math.abs(m.elements[12] + 0.5) < 0.08)
  assert.equal(mesh('hand').count, 8)
  models.dispose()
})

test('堑壕作业中双手和工兵铲同轴，搭档保持警戒，停止作业会放下工具', () => {
  const scene = new T.Scene(),
    models = buildModels(scene, 0)
  const members = individuals(2)
  members[0].mode = 'work'
  const u = group({
    id: 1,
    n: 2,
    members,
    role: 'engineer',
    job: 'construct',
    constructKind: 'trench',
    work: 0.4,
    action: { id: 'construct' },
  })
  const s = { units: [u], casualties: [], t: 0 }
  const mesh = (name) => scene.children[0].children.find((v) => v.name === name)
  const at = (name, i, y) => {
    const m = new T.Matrix4()
    mesh(name).getMatrixAt(i, m)
    return new T.Vector3(0, y, 0).applyMatrix4(m)
  }
  const heights = []
  for (let k = 0; k <= 16; k++) {
    s.t += 0.1
    models.sync(s, 0.1)
    assert.equal(mesh('spade').count, 1)
    assert.ok(at('hand', 0, 0).distanceTo(at('spade', 0, 0.415)) < 0.001)
    assert.ok(at('hand', 1, 0).distanceTo(at('spade', 0, 0.76)) < 0.001)
    heights.push(at('spade', 0, 0).y)
  }
  assert(Math.max(...heights) - Math.min(...heights) > 0.38)
  u.job = null
  u.action = null
  models.sync(s, 0.1)
  assert.equal(mesh('spade').count, 0)
  models.dispose()
})

test('单兵状态只显示我方，目标类型需指挥官已确认，支持按编号查询行动记录', () => {
  const members = individuals(2)
  members[0].targetId = 2
  const s = {
    units: [
      group({ members, name: '尖刀', id: 1, n: 2 }),
      group({ id: 2, n: 1, side: 1, name: '敌营', role: 'apc', members: individuals(1) }),
    ],
    events: [{ uid: 1, memberId: 101, side: 0 }],
  }
  assert(!memberRoster(s, 0).includes('敌营'))
  const card = memberRoster(s, 1)
  assert(card.includes('尖刀·02') && card.includes('交替掩护') && card.includes('history/101'))
  assert(!card.includes('观察步战车'))
  assert(memberRoster(s, 1, [{ id: 2, role: 'apc' }]).includes('观察步战车'))
})

test('低帧率也保留步相差异，收枪与据枪由各人接敌状态决定', () => {
  const members = individuals()
  for (const m of members) Object.assign(m, { moving: true, mode: 'bound', cover: 0 })
  const u = group({ members }),
    s = { t: 0 },
    cache = new Map()
  for (let i = 0; i < 30; i++) {
    for (const m of members) m.z += 0.29
    walk(s, u, cache, 0.1)
  }
  const actors = cache.get(u.id).members
  assert(new Set(actors.map((a) => a.phase.toFixed(2))).size >= 3)
  assert(actors.every((a) => a.cradle > 0.65))
  assert(Math.max(...actors.map((a) => a.holdHeight)) - Math.min(...actors.map((a) => a.holdHeight)) > 0.2)
  Object.assign(members[0], { moving: false, mode: 'fire', firing: true, lastShot: s.t })
  Object.assign(members[1], { moving: false, mode: 'seek', suppression: 0.59, posture: 'low' })
  Object.assign(members[2], { moving: false, mode: 'seek', posture: 'crawl' })
  let palm = 0
  for (let n = 0; n < 18; n++) {
    walk(s, u, cache, 1 / 30)
    palm = Math.max(palm, actors[2].plant)
  }
  assert(actors[0].aim > 0.97 && actors[0].cradle < 0.1)
  assert(actors[1].tuck > 0.9 && actors[1].kneel > 0.72)
  assert(palm > 0.9)
})

test('观察镜先举到眼前，开始移动会收镜，通信员使用背台与天线', () => {
  const scene = new T.Scene(),
    models = buildModels(scene)
  const member = individuals(1)[0]
  Object.assign(member, { mode: 'watch', cover: 0 })
  const u = group({ n: 1, role: 'scout', trade: 'observer', members: [member] })
  const s = { t: 0, units: [u, group({ n: 1, id: 4, role: 'scout', trade: 'signaller' })], casualties: [] }
  const mesh = (name) => scene.children[0].children.find((m) => m.name === name)
  models.sync(s, 0.1)
  assert.equal(mesh('viewer').count, 1)
  assert.equal(mesh('antenna').count, 1)
  const matrix = new T.Matrix4()
  mesh('viewer').getMatrixAt(0, matrix)
  const y = matrix.elements[13]
  member.moving = true
  member.mode = 'move'
  member.z += 0.22
  s.t += 0.1
  models.sync(s, 0.1)
  mesh('viewer').getMatrixAt(0, matrix)
  assert(matrix.elements[13] < y - 0.1)
  for (let i = 0; i < 6; i++) {
    s.t += 0.1
    models.sync(s, 0.1)
  }
  assert.equal(mesh('viewer').count, 0)
  models.dispose()
})

test('护板随个人损坏，分弹箱沿两人间移动，取消交接时立即回到背囊', () => {
  const scene = new T.Scene(),
    models = buildModels(scene)
  const u = group({
    id: 1,
    n: 1,
    kit: 'ammo',
    spareAmmo: 2,
    yaw: Math.PI / 2,
    handoff: { targetId: 2, progress: 0.49 },
    action: { id: 'handoff', progress: 0.49 },
  })
  const v = group({
    id: 2,
    n: 1,
    x: 1.92,
    yaw: -Math.PI / 2,
    kit: 'plate',
    plates: 1,
    receiving: 1,
    action: { id: 'handoff', progress: 0.49 },
  })
  const s = { t: 0, units: [u, v], casualties: [] }
  const mesh = (name) => scene.children[0].children.find((m) => m.name === name)
  const centre = () => {
    const m = new T.Matrix4()
    mesh('brick').getMatrixAt(0, m)
    return m.elements[12]
  }
  const snap = structuredClone(s)
  models.sync(s, 0.1)
  assert.deepEqual(s, snap)
  assert.equal(mesh('brick').count, 1)
  assert.equal(mesh('plate').count, 1)
  const from = centre()
  u.handoff.progress = u.action.progress = v.action.progress = 0.8
  s.t += 0.1
  models.sync(s, 0.1)
  assert(centre() > from + 0.44)
  v.plates = 0
  u.handoff = v.receiving = u.action = v.action = null
  s.t += 0.1
  models.sync(s, 0.1)
  assert.equal(mesh('plate').count, 0)
  assert.equal(mesh('brick').count, 1)
  assert(centre() < from - 0.4)
  models.dispose()
})

test('高墙后收拢枪口，低矮沙袋上沿压肩探视，受压即缩回', () => {
  const wall = { kind: 'wall', x: 0, z: 0.94, w: 2, d: 0.43, h: 2.5, hp: 100 }
  const s = { t: 0, map: { obstacles: [wall] } }
  const u = group({ n: 1, cover: 0.8, posture: 'low' })
  const cache = new Map()
  let folded = 0,
    braced = 0
  for (let i = 0; i < 120; i++) {
    const [a] = walk(s, u, cache, 0.05)
    folded = Math.max(folded, a.tuck)
    assert.equal(a.brace, 0)
  }
  wall.h = 1
  for (let i = 0; i < 120; i++) {
    const [a] = walk(s, u, cache, 0.05)
    braced = Math.max(braced, a.brace)
  }
  assert(folded > 0.92 && braced > 0.92)
  u.lastHit = s.t
  const [a] = walk(s, u, cache, 0.15)
  assert(a.duck > 0.8 && a.brace < 0.25)
})

function rig(s) {
  const scene = new T.Scene()
  const models = buildModels(scene, 0)
  const mesh = (name) => scene.children[0].children.find((m) => m.name === name)
  const matrix = (name, i = 0) => {
    const m = new T.Matrix4()
    assert(mesh(name)?.count > i, name + ' ' + i)
    mesh(name).getMatrixAt(i, m)
    return m
  }
  return {
    sync(dt = 0.05, visible, people) {
      s.t += dt
      models.sync(s, dt, visible, people)
    },
    matrix,
    point: (name, i = 0, x = 0, y = 0, z = 0) => new T.Vector3(x,y,z).applyMatrix4(matrix(name,i)),
    count: (name) => mesh(name)?.count ?? 0,
    dispose: () => models.dispose(),
  }
}

test('横移和倒退时视线仍朝向目标，帧率变化不会令双脚交叉或一起滑行', () => {
  for (const dt of [1/30, 0.1]) {
    const m = {id:101,hp:100,yaw:0,mode:'shift',targetId:2,moving:true,x:0,z:0}
    const u = group({id:1,n:1,members:[m],moving:true})
    const s = {t:0, units:[u], casualties:[]}
    const r = rig(s)
    for (const [vx,vz] of [[1.9,0],[-1.9,0],[0,-1.6]]) {
      let last, planted = 0, samples = 0
      if(vz) {
        m.mode = 'move'
        u.action = { id:'reverse' }
      }
      for (let i=0;i<2.7/dt;i++) {
        u.x = m.x += dt*vx
        u.z = m.z += dt*vz
        r.sync(dt)
        if(i*dt<0.8) continue
        const dir = new T.Vector3(0,0,1).transformDirection(r.matrix('riflerifle'))
        assert(Math.abs(Math.atan2(dir.x,dir.z))<0.18)
        const feet = [r.point('boot'),r.point('boot',1)]
        assert(feet[0].x<feet[1].x && feet[0].distanceTo(feet[1])>0.14)
        if (last && feet.some((p,j)=>p.distanceTo(last[j])<0.001)) planted++
        samples++
        last = feet
      }
      assert(planted>samples*0.34,dt+'s '+vx+' '+planted+'/'+samples)
    }
    r.dispose()
  }
})

test('每秒十次的模拟更新不会在匀速时重复触发制动，真实急停仍有下沉', () => {
  const m = {id:101,hp:100,yaw:0,mode:'move',moving:true,x:0,z:0}
  const u = group({id:1,n:1,members:[m],moving:true}),s={t:0},cache=new Map()
  let a
  for(let i=0;i<75;i++){
    if(i%3===0){
      s.t+=0.1
      u.z = m.z += 0.28
    }
    a=poseSquad(cache,s,u,1/30)[0]
    if(i>30)assert(a.brake<0.01 && Math.abs(a.drive)<0.06)
  }
  m.moving = u.moving = false
  s.t+=0.1
  for(let i=0;i<3;i++)poseSquad(cache,s,u,1/30)
  assert(a.brake>0.68 && a.drive < -0.3)
})

test('搭档交替警戒有短手势，射击收手。受伤与疲劳独立改变步态和呼吸', () => {
  const members = individuals(2)
  for(const m of members)Object.assign(m,{cover:0,mode:'guard',targetId:5})
  members[0].partnerId = members[1].id
  const u=group({n:2,members}),s={t:0},cache=new Map()
  const [a,b]=walk(s,u,cache,0.03)
  for(let i=0;i<7;i++)walk(s,u,cache)
  assert(a.signal>0.9 && !b.signal)
  Object.assign(members[0],{mode:'fire',lastShot:s.t,posture:'fire',firing:true})
  walk(s,u,cache)
  assert(!a.signal && a.shoot)
  Object.assign(members[1],{hp:22,lastHit:s.t,fatigue:0.96})
  walk(s,u,cache,0.1)
  assert(Math.abs(b.stagger)>0.8 && !a.stagger)
  for(let i=0;i<26;i++)walk(s,u,cache,0.05)
  assert(b.limp>0.9 && b.strain>a.strain+0.5 && !a.limp && Math.abs(b.stagger)<0.01)
})

test('通信兵背台和指挥车桅杆始终使用不同的几何体',()=>{
  const units=[group({id:1,n:1,role:'hq',deployed:true}),group({id:2,n:1,role:'scout',trade:'signaller'})]
  for(const order of [units,[...units].reverse()]){
    const r=rig({t:0,units:order,casualties:[]})
    r.sync()
    assert.equal(r.count('antenna'),1)
    assert.equal(r.count('commandMast'),1)
    assert(r.point('commandMast').y>3 && r.point('antenna').y<2)
    r.dispose()
  }
})

test('抛绳从手边伸至伤员，迷雾遮挡任何一端或中断作业都要撤下绳索',()=>{
  const c={id:61,x:0,z:6,side:1}
  const line={id:61,x:c.x,z:c.z,tension:0.35}
  const m=individuals(1)[0]
  Object.assign(m,{mode:'work',x:0,z:0})
  const u=group({id:1,n:1,role:'medic',side:1,members:[m],action:{id:'rope',hands:2},job:'rope',service:{kind:'wound',line},assistId:61,work:0.1})
  const s={t:0,units:[u],casualties:[c]},r=rig(s)
  r.sync()
  const head=r.point('lineEnd')
  assert(head.z>1 && head.z<3 && head.y>1)
  line.tension=1
  r.sync()
  assert(r.point('lineEnd').distanceTo(new T.Vector3(c.x,0.29,c.z))<0.001)
  assert(r.count('rope')>=4)
  assert(r.point('rope',1).distanceTo(r.point('hand',1))<0.001)
  r.sync(0.05,v=>v!==c)
  assert.equal(r.count('rope')+r.count('lineEnd'),0)
  r.sync(0.05,()=>true,()=>false)
  assert.equal(r.count('rope')+r.count('lineEnd'),0)
  u.service=null
  u.action=null
  u.job=null
  r.sync()
  assert.equal(r.count('rope')+r.count('lineEnd'),0)
  r.dispose()
})

test('包扎时双手靠近伤处，伤员有呼吸，死亡后停止。抬落担架时四手与把手同高',()=>{
  const c={id:62,x:0.65,z:0.42,side:0}
  const members=individuals(2)
  for(const m of members)m.mode='work'
  const u=group({id:1,n:2,role:'medic',yaw:1.2,members,action:{id:'treat',hands:2},job:'treat',service:{kind:'wound'},assistId:62,work:0.72})
  const s={t:0,units:[u],casualties:[c]},r=rig(s)
  r.sync()
  assert.equal(r.count('dressing'),1)
  assert.equal(r.count('bandage'),0)
  assert(r.point('dressing').distanceTo(r.point('hand',1))<0.0001)
  const alive = r.point('head0',2)
  r.sync(0.35)
  assert(alive.distanceTo(r.point('head0',2))>0.001)
  c.dead=true
  r.sync()
  const still=r.point('head0',2)
  r.sync(0.35)
  assert(still.distanceTo(r.point('head0',2))<0.0001)
  c.dead=false
  c.stable=true
  u.job='load'
  u.action.id=u.service.mode='stretcher'
  for(const job of ['load','recover']){
    if(job==='recover') {
      c.carrierId=u.id
      u.job=job
      u.action.id='treat'
      u.carry='stretcher'
    }
    let first
    for(let i=0;i<=20;i++){
      u.work=0.05*i
      r.sync()
      if(job==='load' && i<10)continue
      assert.equal(r.count('dressing'),0)
      assert.equal(r.count('stretcher'),1)
      assert.equal(r.count('body0patient'),1)
      const y=r.point('stretcher').y
      first??=y
      assert(Math.abs(r.point('body0patient').y-y-0.169)<0.001)
      for(let j=0;j<4;j++) {
        const grip=r.point('stretcher',0,j%2?0.286:-0.286,0,j<2?1.184:-1.184)
        // Instance order is bearer, patient, second bearer.
        assert(grip.distanceTo(r.point('hand',j<2?j:j+2))<0.003)
      }
    }
    const delta=r.point('stretcher').y-first
    assert(job==='load'?delta>0.5:delta< -0.5)
  }
  r.dispose()
})
