import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { poseSquad } from '../src/motion.js'
import { buildModels } from '../src/models.js'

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
