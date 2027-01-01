import { settle } from './operation.js'
// Campaign checkpoints store the deployment, then a timestamped command log.
// Restoring a checkpoint never feeds renderer state back into tactical choices.
const cap = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v))
const supply = { ammo: 180, parts: 6, med: 6, fuel: 20, shells: 5, drones: 2, smoke: 5 }
const relief = { ammo: 65, parts: 3, med: 2, fuel: 8, shells: 2, drones: 1, smoke: 2 }
export function fresh(seed = 337) {
  return {
    stage: 0,
    theater: 'village',
    scale: 'standard',
    redKit: 'standard',
    blueKit: 'standard',
    redForce: 'field',
    blueForce: 'ridge',
    sequence: 'ABC',
    difficulty: 'training',
    budget: 'normal',
    mission: 'normal',
    assist: false,
    seed,
    baseSeed: seed,
    doctrine: 'maneuver',
    strength: 1,
    morale: 0.9,
    armor: 1,
    tankHealth: 1,
    secondArmor: 0,
    hqHealth: 1,
    experience: 0,
    intel: 0,
    resources: { ...supply },
    points: 2,
    garage: 0,
    hospital: 0,
    history: [],
  }
}
export function procurement(c) {
  const r = c.resources
  return [
    [
      '补充兵员',
      '兵力补至满编，优先接回伤员',
      2,
      c.strength < 0.999 || (c.operation && c.hospital > 0),
      () => {
        c.strength = 1
        c.hospital = 0
        for (const r of c.roll || []) r.wait = 0
      },
    ],
    [
      '野战维修',
      '战车耐久 +50%，恢复中继',
      2,
      c.armor < 0.99 || c.hqHealth < 0.99 || (c.tankHealth ?? 1) < 0.99,
      () => {
        c.armor = cap(c.armor + 0.5)
        c.tankHealth = cap((c.tankHealth ?? 1) + 0.5)
        c.hqHealth = 1
      },
    ],
    [
      '混编车组',
      '启用缴获车辆，需 2 份备件',
      1,
      c.garage > 0 && !c.secondArmor && r.parts >= 2,
      () => {
        c.secondArmor = c.garage
        c.garage = 0
        r.parts -= 2
      },
    ],
    [
      '火力补给',
      '炮弹 +3，烟幕 +2，弹药 +50',
      1,
      r.shells < 10,
      () => {
        r.shells += 3
        r.smoke += 2
        r.ammo += 50
      },
    ],
    [
      '野战保障',
      '医疗 +4，备件 +3，燃料 +8',
      1,
      r.parts < 11,
      () => {
        r.med += 4
        r.parts += 3
        r.fuel += 8
      },
    ],
    [
      '前沿侦察',
      '初始情报 +40%，无人机 +1',
      1,
      c.intel < 1,
      () => {
        c.intel = cap(c.intel + 0.4)
        r.drones++
      },
    ],
    [
      '人员轮换',
      '士气补至 100%，经验 +10%',
      1,
      c.morale < 0.999,
      () => {
        for (const r of c.roll || []) r.strain = 0
        c.morale = 1
        c.experience = cap(c.experience + 0.1)
      },
    ],
  ]
}
export function after(c, s, debug) {
  const stats = s.stats[0],
    hq = s.units.find((u) => u.role === 'hq' && !u.side),
    tank = s.units.find((u) => u.name === '磐石' && !u.side)
  const other = s.units.filter(
    (u) =>
      u.role === 'apc' &&
      (!s.armies || u.variant !== 'tank') &&
      u !== tank &&
      !u.side &&
      u.n &&
      !u.disabled &&
      !u.wreck,
  )
  const copy = structuredClone(c),
    r = copy.resources
  for (let k in r) r[k] = cap(Math.floor(s.resources[0][k] + relief[k]), 0, supply[k] * 1.65)
  if (tank || s.armies?.[0].id !== 'irregular') copy.armor = cap((tank?.hp || 0) / 100)
  if (s.armies) {
    copy.carriedStock = true
    if (s.armies[0].id === 'regular')
      copy.tankHealth = cap(
        (s.units.find((u) => u.variant === 'tank' && u.name === '山岳' && !u.side)?.hp || 0) / 100,
      )
  }
  copy.garage = Math.max(c.garage, ...other.map((u) => cap(u.hp / 100, 0.34, 0.79)))
  copy.secondArmor = 0
  copy.hqHealth = cap((hq?.hp || 0) / 100, 0.25)
  copy.strength = cap(
    c.strength -
      (stats.killed + stats.wounded - 0.5 * stats.evacuated) / (c.scale === 'large' ? 61 : 37) +
      0.045,
    0.5,
  )
  copy.hospital += Math.max(0, stats.wounded - Math.floor(stats.evacuated / 2))
  copy.intel = cap(c.intel * 0.28 + stats.loot * 0.07 + stats.captured * 0.15)
  copy.experience = cap(c.experience + (s.result.win ? 0.18 : 0.09))
  copy.morale = cap(s.command[0].morale * 0.75 + 0.18, 0.52, 0.97)
  copy.points = Math.min(8, c.points + (s.result.win ? 4 : 3))
  copy.history.push({
    ...stats,
    win: s.result.win,
    partial: !!s.result.partial,
    t: s.t,
    debug,
    stage: s.stage,
    ...(s.armies
      ? { armies: s.armies.map((a) => ({ id: a.id, pack: a.pack, counts: { ...a.counts } })) }
      : {}),
    theater: c.theater,
  })
  delete copy.deployment
  delete copy.policy
  copy.stage = 0
  copy.theater =
    { village: 'river', river: 'quarry', quarry: 'yard', yard: 'village' }[c.theater] ?? 'village'
  copy.seed = c.baseSeed + copy.history.length * 101
  if (c.operation) settle(copy, s)
  return copy
}
