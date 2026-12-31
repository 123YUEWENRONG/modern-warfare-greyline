import { sitePlan } from '../src/siteOrders.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { actions } from '../src/command.js'
import { choices, draft, preview, shortcuts, applyStroke, validPoint } from '../src/quick.js'
import { checkWork } from '../src/works.js'

const setup = () => new Sim({ theater: 'quarry', seed: 337, scale: 'large' })
const step = (s, t) => {
  for (let i = 0; i < t; i++) {
    s.step()
    s.effects.length = 0
  }
}
const field = (s) => {
  const u = s.units[0],
    v = s.units[4],
    d = draft(u.id, 'pair')
  d.subject = v.id
  applyStroke(d, [
    { x: -39, z: -2 },
    { x: -35, z: -7 },
    { x: -26, z: 3 },
  ])
  return { u, v, d }
}
test('现场指挥 · 仅显示本职工具，预览不写入战斗和库存', () => {
  const s = setup()
  const snap = () => JSON.stringify([s.resources, s.queue, s.staff[0].history, s.material, s.tick, s.band])
  const before = snap()
  for (const u of s.units.filter((v) => !v.side && v.n)) {
    const list = shortcuts(u)
    assert.ok(list.includes('build'))
    assert.equal(list.includes('supply'), u.role === 'supply')
    assert.equal(list.includes('drone'), u.role === 'fpv')
    for (const k of list) {
      if (!['pair', 'build'].includes(k)) assert.ok(actions[k].roles.includes(u.role))
      const d = draft(u.id, k)
      preview(s, u, d)
      assert.equal(d.route.length, 0)
    }
  }
  assert.equal(snap(), before)
})
test('触控拖线只保留八点，点选阵位与射向和拖动画扇形等效', () => {
  const p = draft(1, 'move'),
    a = draft(1, 'cover'),
    b = draft(1, 'cover')
  const path = Array.from({ length: 38 }, (_, i) => ({ x: i - 36, z: i % 2 ? 6 : -6 }))
  applyStroke(p, path)
  assert.equal(p.route.length, 8)
  assert.deepEqual(p.route.at(-1), path.at(-1))
  applyStroke(a, path)
  applyStroke(b, [path[0]])
  applyStroke(b, [path.at(-1)])
  assert.deepEqual(a, b)
  assert.equal(validPoint({ x: 0, z: 101 }), false)
  const s = setup()
  assert.equal(preview(s, s.units[0], a).why, '')
  b.route[1] = b.route[0]
  assert.match(preview(s, s.units[0], b).why, /射向/)
})
test('双队掩护跃进 · 独立传令，扣除两条命令预算，可按同一输入重放', () => {
  function run() {
    const s = setup(),
      { u, v, d } = field(s)
    const q = preview(s, u, d)
    assert.equal(q.why, '')
    assert.deepEqual(
      q.directives.map((o) => o.kind),
      ['cover', 'move'],
    )
    assert.deepEqual([q.slots, q.cost], [2, 37])
    for (const directive of q.directives) s.order({ directive })
    assert.equal(s.queue.filter((e) => !e.side).length, 2)
    assert.equal(u.directive, undefined)
    step(s, 55)
    assert.equal(v.directive.kind, 'cover')
    assert.equal(u.directive.kind, 'move')
    assert.ok(u.directive.start > v.directive.start + 3)
    assert.ok(s.staff[0].attention < 70)
    return [u.directive, v.directive, s.staff[0].history, s.band, s.material]
  }
  assert.deepEqual(run(), run())
})
test('不会征用失联、已接令、缺弹或敌方分队，带宽不足提示排队', () => {
  const s = setup(),
    { u, v, d } = field(s)
  s.band[0] = 1
  assert.ok(preview(s, u, d).delayed)
  const list = () => choices(s, u, d)
  assert.ok(list().includes(v))
  assert.ok(list().every((t) => !t.side && t !== u))
  v.link = 0
  assert.ok(!list().includes(v))
  v.link = 1
  const stock = v.ammo
  v.ammo = 0
  assert.ok(preview(s, u, d).why)
  v.ammo = stock
  s.order({ directive: { ...draft(v.id, 'guard'), route: [{ x: -20, z: 0 }] } })
  assert.ok(!list().includes(v))
  assert.ok(preview(s, u, d).why)
})
test('传令后掩护队受压，自保拒绝只影响其本人，机动命令仍能抵达', () => {
  const s = setup(),
    { u, v, d } = field(s)
  for (const directive of preview(s, u, d).directives) s.order({ directive })
  for (let i = 0; i < 50; i++) {
    v.suppression = 1
    step(s, 1)
  }
  assert.ok(!v.directive)
  assert.equal(u.directive.kind, 'move')
  assert.ok(s.staff[0].history.some((e) => e.uid === v.id && e.status === '拒绝'))
})
test('现场施工 · 传令前留出材料，独立工单不重写编组、路线与节点策略', () => {
  const s = setup()
  step(s, 1)
  const u = s.units[0],
    d = draft(u.id, 'build')
  d.work = 'wire'
  for (let x = -58; x < 0; x++) {
    d.route = [
      { x, z: -15 },
      { x: x + 6, z: -15 },
    ]
    if (!preview(s, u, d).why) break
  }
  const v = preview(s, u, d)
  assert.equal(v.why, '')
  const before = structuredClone(s.plans[0])
  const initial = s.material[0]
  s.order({ construction: [v.work] })
  assert.equal(s.material[0], initial)
  assert.match(preview(s, u, d).why, /重叠/)
  step(s, 41)
  assert.equal(s.material[0], initial - v.cost)
  assert.deepEqual(s.plans[0], before)
  assert.ok(s.works.some((w) => !w.side && w.kind === 'wire'))
  assert.equal(checkWork(s, 0, v.work).ok, false)
})
test('狙击优先目标仅限本方近期高置信报告，过期情报不能用', () => {
  const s = setup(),
    u = s.units.find((v) => v.role === 'sniper' && !v.side)
  const d = draft(u.id, 'focus'),
    e = s.units.find((v) => v.side)
  d.subject = e.id
  s.intel[0] = []
  assert.ok(preview(s, u, d).why)
  s.intel[0].push({ id: e.id, time: 0, confidence: 0.9, x: 0, z: 0 })
  assert.equal(preview(s, u, d).why, '')
  s.t = 15
  assert.ok(preview(s, u, d).why)
})

test('节点现场改令 · 待传计划叠加、保留最后一个夺取目标、放弃时撤预备队', () => {
  const s = setup()
  const active = structuredClone(s.network[0].policy)
  const first = sitePlan(s, 'B', 'first')
  assert.equal(first.policy.sequence, 'BAC')
  assert.equal(first.why, '')
  s.order({ policy: first.policy })
  const reserve = sitePlan(s, 'B', 'reserve')
  assert.equal(reserve.policy.sequence, 'BAC')
  assert.equal(reserve.policy.reserve, 'B')
  s.order({ policy: reserve.policy })
  const drop = sitePlan(s, 'B', 'drop')
  assert.equal(drop.policy.reserve, 'hold')
  s.order({ policy: drop.policy })
  const block = sitePlan(s, 'C', 'block')
  s.order({ policy: block.policy })
  assert.match(sitePlan(s, 'A', 'block').why, /至少保留/)
  assert.deepEqual(s.network[0].policy, active)
  step(s, 105)
  assert.deepEqual(s.network[0].policy.modes, { A: 'take', B: 'drop', C: 'block' })
  assert.equal(s.network[0].policy.reserve, 'hold')
})
