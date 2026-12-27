import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { fresh, after, procurement } from '../src/campaign.js'

for (const theater of ['village', 'river', 'quarry']) {
  test(theater + ' · 加强规模能够全程自主作战，跨地图结转资源并清除旧部署', () => {
    const c = { ...fresh(), theater, scale: 'large' },
      s = new Sim(c)
    c.deployment = structuredClone(s.plans[0])
    const before = structuredClone(c)
    s.deploy(c.deployment)
    assert.equal(s.objectives.length, 3)
    assert.equal(s.map.theater, theater)
    assert.deepEqual(c.resources, s.resources[0])
    while (!s.result && s.tick <= s.limit * 10) s.step()
    if (['river', 'quarry'].includes(theater) && !s.result?.win) {
      assert.equal(s.result?.partial, true)
      assert.equal(s.t, s.limit)
      assert.ok(s.network[0].online.length >= 2)
    } else assert.equal(s.result?.win, true)
    assert(s.stats[0].deliveries > 0)
    assert.deepEqual(c, before)
    const next = after(c, s, false)
    assert(!next.deployment)
    assert.notEqual(next.theater, c.theater)
    assert.equal(next.history[0].theater, theater)
    assert.equal(next.history[0].partial, !!s.result.partial)
    assert.equal(next.history[0].wounded, s.stats[0].wounded)
    assert.equal(next.history[0].t, s.t)
    assert(next.experience > c.experience)
    assert.deepEqual(new Sim(next).resources[0], next.resources)
  })
}
test('可花费整备点和备件编入之前缴获的装甲车', () => {
  const c = fresh()
  c.garage = 0.7
  const parts = c.resources.parts
  const [, , cost, can, run] = procurement(c)[2]
  assert(can && cost <= c.points)
  run()
  assert.equal(c.resources.parts, parts - 2)
  assert.equal(c.secondArmor, 0.7)
  assert.equal(c.garage, 0)
  assert(!procurement(c)[2][3])
  assert(new Sim(c).units.find((u) => u.name === '玄武' && u.n === 1 && u.hp < 100))
})
test('工程任务仅更改获令编组的地域，工兵不得越过禁令接车', () => {
  const s = new Sim()
  s.order({ group: 'support', mission: 'capture', goal: { x: -16, z: 6 }, salvage: false })
  while (s.t < 38) s.step()
  assert.equal(s.sectors[0].vanguard.mission, 'take')
  assert.equal(s.sectors[0].support.mission, 'capture')
  assert.equal(s.stats[0].captured, 0)
})
