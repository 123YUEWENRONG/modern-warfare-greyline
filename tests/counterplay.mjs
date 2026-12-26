// Reproduce the comparison in STATUS.md. Run from the project root with
// node tests/counterplay.mjs or add --all to include both other maps.
import { Sim } from '../src/sim.js'
import { fresh } from '../src/campaign.js'

function run(theater, difficulty, intervene = false) {
  const s = new Sim({ ...fresh(337), scale: 'large', theater, difficulty })
  s.deploy(structuredClone(s.plans[0]))
  const scout = s.units.find((u) => !u.side && u.role === 'scout')
  if (intervene) {
    s.order({
      directive: {
        uid: scout.id,
        kind: 'probe',
        route: [{ x: 1, z: -15 }],
        approach: 'tunnel',
        screen: true,
        seconds: 60,
      },
    })
  }
  while (!s.result && s.tick < 4200) {
    s.step()
    s.effects.length = 0
  }
  const { ticks, chains, rounds } = s.staff[1].pressureStats
  console.log(
    [theater, difficulty, intervene ? '一次改令' : '默认', s.t, ticks / 10, chains, rounds, s.result.reason].join(' | '),
  )
  if (intervene)
    for (const e of s.staff[0].history.filter((e) => e.uid === scout.id && e.t <= 40))
      console.log(' ', e.t, e.title, e.reason)
}
console.log('地图 | 难度 | 红方 | 时长 | 多线秒数 | 佯攻开火任务 | 耗弹 | 红方结果')
run('quarry', 'hard')
run('quarry', 'hard', true)
if (process.argv.includes('--all')) {
  for (const theater of ['quarry', 'village', 'river']) run(theater, 'training')
  for (const theater of ['village', 'river']) run(theater, 'hard')
}
