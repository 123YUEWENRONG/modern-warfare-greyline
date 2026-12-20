import test from 'node:test'
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'

function advance(s, until) {
  while (s.tick < Math.round(until * 10) && !s.result) s.step()
}
const role = (s, side, key) => s.units.find((u) => u.side === side && u.role === key && u.n > 0)

test('在途命令仅在确认后交付指定编组，时间窗到期恢复主任务', () => {
  const s = new Sim()
  const mission = { mission: 'hold', goal: { x: -8, z: 5 }, window: 30, group: 'vanguard' }
  s.order(mission)
  const { eta } = s.queue[0]
  assert(eta > 0)
  advance(s, eta - 0.1)
  assert.equal(s.orders[0].mission, 'take')
  advance(s, eta + 0.1)
  assert.equal(s.sectors[0].vanguard.mission, 'hold')
  assert.deepEqual(s.sectors[0].vanguard.goal, mission.goal)
  assert.equal(s.sectors[0].support.mission, 'take')
  advance(s, eta + 30.2)
  assert.equal(s.sectors[0].vanguard.mission, 'take')
  assert.equal(s.orders[0].window, 0)
})

test('指挥节点丢失增加延迟，低士气触发自保和脱离接触', () => {
  for (const side of [0, 1]) {
    const s = new Sim()
    const u = role(s, side, 'rifle')
    s.sense(side)
    s.order({ style: 'steady' }, side)
    const eta = s.queue.pop().eta,
      link = u.link
    s.hit(role(s, side, 'hq'), 200)
    u.morale = 0.14
    s.sense(side)
    s.order({ style: 'steady' }, side)
    assert(s.queue[0].eta > eta)
    assert(u.link < link)
    assert.equal(u.tier, '自保')
    s.plan(u)
    assert.equal(u.task, 'rally')
  }
})

// Use one fresh infantry report far from all friendlies. Real request code,
// safety check and inventory run, without moving the target during the test.
function call(side, fire) {
  const s = new Sim()
  s.t = 20
  s.tick = 200
  s.orders[side].fire = fire
  const target = role(s, 1 - side, 'rifle')
  s.report(side, target, '观察员', 0.95)
  s.coordinate(side)
  return s
}
for (const side of [0, 1]) {
  test((side ? '东' : '西') + '侧自动与人工批准消耗弹药，过期、否决、停火、友军靠近时不发射', () => {
    for (const mode of ['auto', 'approve', 'timeout', 'deny', 'off', 'danger']) {
      const s = call(side, mode === 'auto' || mode === 'off' ? mode : 'manual')
      const bag = s.resources[side],
        before = bag.shells
      if (mode === 'off') {
        assert.equal(s.requests.length, 0)
        continue
      }
      const req = s.requests[0]
      assert.equal(req.side, side)
      assert.equal(req.type, 'mortar')
      assert.equal(req.decision, mode === 'auto' ? true : null)
      s.salvos()
      assert.equal(s.impacts.length, 0)
      if (mode === 'danger') Object.assign(role(s, side, 'scout'), { x: req.x, z: req.z })
      if (['deny', 'approve', 'danger'].includes(mode)) s.resolve(req.id, mode !== 'deny')
      s.t = mode === 'timeout' ? req.expires + 0.1 : req.ready + 0.1
      s.salvos()
      const shots = Number(mode === 'auto' || mode === 'approve')
      assert.equal(s.impacts.length, shots, mode)
      assert.equal(s.requests.length, 0)
      assert.equal(before - bag.shells, shots)
    }
  })
}

test('敌军符合止损条件后按延迟撤退，玩家主动撤退可在结算前取消', () => {
  const s = new Sim()
  s.t = 60
  s.tick = 600
  s.orders[1].reserve = true
  s.command[1].strength = 2
  s.strategy(1)
  assert.equal(s.queue[0].patch.mission, 'withdraw')
  assert.equal(s.command[1].retreat, null)
  s.order({ mission: 'withdraw' })
  advance(s, 64)
  assert(s.command.every((c) => c.retreat > 60))
  s.order({ mission: 'take' })
  advance(s, 83)
  assert.equal(s.command[0].retreat, null)
  assert.equal(s.result, null)
  s.order({ mission: 'withdraw' })
  advance(s, 109)
  assert.equal(s.result?.win, false)
  assert.match(s.result.reason, /脱离/)
})

test('固定时钟、种子和改令可复现全场，消费特效队列不改变战果', () => {
  function run(consume) {
    const s = new Sim({ seed: 337 })
    while (!s.result && s.tick <= s.limit * 10) {
      if (s.tick === 380) s.order({ reserve: true, style: 'auto' })
      if (s.tick === 510) s.order({ priority: 'medical' })
      s.step()
      if (consume) s.effects.length = 0
    }
    assert(s.result)
    assert(s.stats.every((n) => n.shots > 0))
    for (const r of s.resources) assert(Object.values(r).every((v) => Number.isFinite(v) && v >= 0))
    assert(s.units.every((u) => Number.isFinite(u.x + u.z + u.morale + u.fatigue + u.load)))
    const { result, stats, resources, logs, rand, t, casualties, objective } = s
    return {
      result,
      stats,
      resources,
      logs,
      rand,
      t,
      casualties,
      objective,
      poses: s.units.map((u) => [u.x, u.z, u.n, u.state]),
    }
  }
  assert.deepEqual(run(true), run(false))
})

test('带宽耗尽按阵营先入先出，旧指令不得覆盖后续改令', () => {
  const s = new Sim()
  const expected = Array.from({ length: 12 }, (_, x) => x)
  for (const x of expected) s.order({ mission: 'hold', goal: { x, z: 0 } })
  s.order({ mission: 'hold', goal: { x: 7, z: 21 } }, 1)
  advance(s, 2)
  assert.equal(s.orders[1].goal.z, 21)
  assert(s.queue.length > 0)
  advance(s, 28)
  const receipts = s.logs.filter((l) => l.side === 0 && l.text.startsWith('已确认 · 坚守'))
  const delivered = receipts.map((l) => Number(l.text.match(/\((\d+),0\)/)[1]))
  assert.deepEqual(delivered, expected)
  assert.equal(s.orders[0].goal.x, 11)
})
