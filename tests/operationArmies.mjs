// Two complete campaign routes, without orders during battle.
// Keep the regular mirror on river first. Change armies between missions on quarry first.
import assert from 'node:assert/strict'
import { Sim } from '../src/sim.js'
import { fresh, procurement, after } from '../src/campaign.js'
import { beginOperation, setSector, ending } from '../src/operation.js'

for (const first of ['river', 'quarry']) {
  let c = beginOperation({
    ...fresh(337),
    redArmy: 'regular',
    blueArmy: 'regular',
    redForce: 'field',
    blueForce: 'field',
    redPack: 0,
    bluePack: 0,
    difficulty: 'standard',
    doctrine: 'fortify',
    scale: 'large',
  })
  for (let n = 0; n < 4; n++) {
    if (first === 'quarry') {
      c.redArmy = ['barrage', 'irregular', 'barrage', 'regular'][n]
      c.blueArmy = ['irregular', 'barrage', 'regular', 'irregular'][n]
      c.doctrine = ['fire', 'maneuver', 'fire', 'fortify'][n]
    }
    if (n === 1) assert(setSector(c, first))
    if (n)
      for (const j of [0, 1, 4, 3]) {
        const [, , price, can, use] = procurement(c)[j]
        if (can && price <= c.points) {
          use()
          c.points -= price
        }
      }
    const s = new Sim(c)
    s.deploy(structuredClone(s.plans[0]))
    const a = s.units.filter((u) => !u.side && u.members).flatMap((u) => u.members)
    const returning = a.filter((m) => m.tours > 0).length
    assert.equal(new Set(a.map((m) => m.serial)).size, a.length)
    if (n > 0) assert(returning > 0)
    for (const r of c.roll) if (r.dead || r.wait) assert(!a.some((m) => m.serial === r.serial))
    let pairs = [0, 0],
      shift = [0, 0],
      check = [0, 0]
    while (!s.result && s.tick < s.limit * 10) {
      s.step()
      s.effects.length = 0
      for (const u of s.units) {
        if (!u.members || !u.n) continue
        if (u.fileTeam) pairs[u.side]++
        for (const m of u.members)
          if (m.hp > 0) {
            if (m.mode === 'shift') shift[u.side]++
            if (m.mode === 'check') check[u.side]++
            assert(Number.isFinite(m.x + m.z))
          }
      }
    }
    assert(s.result)
    console.log(
      [
        first,
        n + 1,
        c.theater,
        s.t,
        s.result.reason,
        returning + '/' + a.length,
        s.stats[0].killed,
        s.stats[0].evacuated,
        pairs.join('/'),
        shift.join('/'),
        check.join('/'),
      ].join(' | '),
    )
    c = after(c, s, false)
    assert.equal(c.history.length, n + 1)
  }
  assert(c.finished)
  assert.equal(new Set(c.history.map((h) => h.theater)).size, 4)
  console.log(ending(c).title, ending(c).score)
}
