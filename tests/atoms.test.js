import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { cards, begin, cancel, advance } from '../src/atoms.js'
import { canFire, arm, tickAction, posture, signature } from '../src/field.js'
import { drift, resolveImpact } from '../src/reactions.js'
const pick = (s, role, side = 0) => s.units.find((u) => u.side === side && u.role === role && u.n)
function finish(s, u) {
  assert(u.action)
  u.action.roll = 1
  for (let i = 0; i < 90 && u.action; i++) {
    s.t = ++s.tick / 10
    tickAction(s, u, 0.1)
  }
}
test('每个动作都能查到代价、前提、中断时点、影响和有效的降级动作', () => {
  assert(Object.keys(cards).length >= 36)
  for (const c of Object.values(cards)) {
    assert(c.name && c.pre && c.fail && c.cost && c.pose && c.icon && cards[c.fallback])
    assert(c.breaks.length && c.breaks.every((t) => t > 0 && t < 1))
    assert(Number.isFinite(c.hands + c.load + c.noise + c.seconds + c.exposure + c.link + c.fatigue + c.speed))
    assert('trace' in c && c.seconds > 0 && !(c.hands === 2 && c.fire))
  }
})
test('双方受压中断换弹，重新装填只转入已有弹药。卡壳和占手阻止扳机动作', () => {
  const s = new Sim()
  for (const side of [0, 1]) {
    const u = pick(s, 'rifle', side)
    Object.assign(u, { ammo: 4, mag: 0, cover: 0.7 })
    arm(s, u, null, false)
    assert.equal(u.action.id, 'reload')
    advance(s, u, 0.13)
    u.suppression = 0.92
    assert.equal(advance(s, u, 0.04), null)
    const a = advance(s, u, 0.99)
    assert.equal(a.outcome, 'interrupt')
    assert.equal(a.reason, '受压制')
    assert.equal(u.mag, 0)
    assert.equal(u.ammo, 4)
    u.suppression = 0
    arm(s, u, null, false)
    finish(s, u)
    assert.equal(u.mag, 4)
    assert.equal(u.ammo, 4)
    u.jammed = true
    assert(!canFire(u))
    assert(!begin(s, u, 'short'))
    arm(s, u, null, false)
    assert.equal(u.action.id, 'jam')
    finish(s, u)
    assert(canFire(u))
    u.carry = 'back'
    assert.equal(begin(s, u, 'single'), false)
  }
})
test('长点射消耗两份，过热后换管再射。切换弹种需时，不能在开始时生效', () => {
  const s = new Sim({ theater: 'river' })
  const gun = pick(s, 'mg'),
    target = pick(s, 'rifle', 1)
  Object.assign(gun, { x: -4, z: 0, ammo: 5, mag: 4, heat: 0.8, seen: [target.id] })
  Object.assign(target, { x: 4, z: 0 })
  arm(s, gun, target, true)
  assert.equal(gun.action.id, 'long')
  assert.equal(gun.ammo, 5)
  finish(s, gun)
  assert.equal(gun.ammo, 3)
  assert.equal(gun.mag, 2)
  assert(s.traces.some((e) => e.kind === 'casing'))
  gun.firing = false
  gun.jammed = false
  arm(s, gun, target, true)
  assert.equal(gun.action.id, 'barrel')
  assert(!canFire(gun))
  finish(s, gun)
  assert(gun.heat < 0.1)
  const at = pick(s, 'at')
  arm(s, at, pick(s, 'apc', 1), true)
  assert.equal(at.action.id, 'switchAmmo')
  assert.equal(at.ammoType, '通用')
  finish(s, at)
  assert.equal(at.ammoType, '穿甲')
})
test('节点依序架设与伪装，转移时解除隐蔽，失联会在中断点停止跃进', () => {
  const s = new Sim()
  const h = pick(s, 'hq')
  posture(s, h, false)
  assert.equal(h.action.id, 'setup')
  finish(s, h)
  assert(h.deployed)
  const normal = signature(h)
  posture(s, h, false)
  assert.equal(h.action.id, 'camo')
  finish(s, h)
  assert(signature(h) < normal)
  h.endpoint = { x: 0, z: 0 }
  posture(s, h, true)
  assert.equal(h.action.id, 'relocate')
  assert(!h.deployed && !h.camouflaged)
  const u = pick(s, 'rifle')
  assert(begin(s, u, 'bound'))
  u.link = 0.01
  assert.equal(advance(s, u, 0.8).reason, '链路中断')
  assert(!begin(s, u, 'bound'))
  u.link = 1
  u.load = 0.91
  assert(!begin(s, u, 'bound'))
})
test('中断封烟不扣库存，展开后风偏触发重算。来袭无人机受干扰与烟幕反制', () => {
  const s = new Sim({ climate: 'rain' })
  const a = pick(s, 'rifle')
  const count = s.resources[0].smoke
  assert(s.smoke(a, a))
  cancel(s, a, '改令')
  assert.equal(s.resources[0].smoke, count)
  s.command[0].smokeReady = 0
  assert(s.smoke(a, a))
  finish(s, a)
  assert.equal(s.resources[0].smoke, count - 1)
  a.endpoint = { x: 0, z: 0 }
  for (let i = 0; i < 65; i++) {
    s.t += 0.1
    drift(s, 0.1)
  }
  assert(s.smokes[0].drifted)
  assert(s.events.some((e) => e.title === '烟幕风偏'))
  const p = s.smokes[0]
  a.warnChain = 'def-demo'
  pick(s, 'hq').deployed = true
  s.command[0].ew = true
  s.band[0] = 2
  resolveImpact(s, { type: 'fpv', origin: pick(s, 'fpv', 1), chain: 'demo', p })
  assert.equal(s.band[0], 1)
  assert(s.events.some((e) => e.title === '低空威胁解除'))
  assert(s.traces.some((e) => e.kind === 'fpv'))
})
