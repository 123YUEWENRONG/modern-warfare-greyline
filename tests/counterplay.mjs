// Compare starting rosters with the same seed and deployment.
import { Sim } from '../src/sim.js'
import { fresh } from '../src/campaign.js'

const cases = [
  ['quarry', 'hard', 'ridge'],
  ['quarry', 'hard', 'guard'],
]
if (process.argv.includes('--all'))
  cases.push(
    ['village', 'training', 'ridge'],
    ['river', 'training', 'ridge'],
    ['quarry', 'training', 'ridge'],
    ['village', 'standard', 'coast'],
    ['river', 'hard', 'field'],
  )
console.log(
  '地图 | 难度 | 蓝方 | 时长 | 多线秒数 | 佯攻任务 | 佯攻耗弹 | 射击 | 卡壳 | 冲锋中弹 | 榴弹 | 地道 | 红方结果',
)
for (const [theater, difficulty, blueForce] of cases) {
  const s = new Sim({ ...fresh(337), theater, scale: 'large', difficulty, blueForce })
  s.deploy(structuredClone(s.plans[0]))
  while (!s.result && s.t < s.limit) {
    s.step()
    s.effects.length = 0
  }
  const { ticks, chains, rounds } = s.staff[1].pressureStats
  const sum = (k) => s.stats.reduce((n, v) => n + v[k], 0)
  console.log(
    [
      theater,
      difficulty,
      blueForce,
      s.t,
      ticks / 10,
      chains,
      rounds,
      sum('shots'),
      sum('jams'),
      sum('rushHits'),
      sum('grenades'),
      s.map.tunnels.length,
      s.result?.reason,
    ].join(' | '),
  )
}
