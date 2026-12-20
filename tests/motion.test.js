import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { plot } from '../src/plot.js'
import { Sound } from '../src/audio.js'
import { cards } from '../src/atoms.js'
import { poseSquad } from '../src/motion.js'
import { buildModels } from '../src/models.js'
import { World } from '../src/world.js'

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
