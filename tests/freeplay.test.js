import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { corners, movedPlan } from '../src/planner.js'
import { defaultPlan } from '../src/orders.js'

test('所有六种顺序均先攻选定目标，下一站遵循优先顺序，守军开局在场', () => {
  for (const theater of ['village', 'river', 'quarry'])
    for (const sequence of ['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA']) {
      const s = new Sim({ theater, sequence })
      const initial = s.units.length
      const data = defaultPlan(s)
      const first = s.nextSite()
      assert.equal(first.code, sequence[0])
      assert(data.groups.every((g) => g.goal.x === first.x && g.goal.z === first.z))
      for (const code of sequence) {
        const target = s.nextSite()
        assert.equal(target.code, code)
        s.direct(0)
        for (const group of s.plans[0].groups) assert.deepEqual(group.goal, { x: target.x, z: target.z })
        target.taken = true
        assert.equal(s.units.length, initial)
      }
    }
})
test('单组指定任务保留其他组路线，划线保留拐点并限制到八个节点', () => {
  const s = new Sim({ theater: 'river', sequence: 'CBA' })
  const p = defaultPlan(s)
  const original = structuredClone(p)
  const stroke = [
    { x: -14, z: 1 },
    { x: -11, z: 2 },
    { x: -10, z: 24 },
    { x: 13, z: 27 },
    { x: 21, z: 26 },
  ]
  p.groups[1].route = corners(stroke, 8)
  assert(p.groups[1].route.length >= 3)
  assert.deepEqual(p.groups[1].route.at(-1), stroke.at(-1))
  movedPlan(p, { group: 'a', goal: { x: 20, z: -27 }, mission: 'hold' })
  assert.deepEqual(p.groups[2], original.groups[2])
  assert.equal(p.groups[0].auto, false)
  assert.equal(p.groups[0].mission, 'hold')
  assert.equal(corners(stroke, 1).length, 1)
  assert(
    corners(
      Array.from({ length: 50 }, (_, i) => ({ x: i * 4, z: (i % 2) * 10 })),
      8,
    ).length <= 8,
  )
})
