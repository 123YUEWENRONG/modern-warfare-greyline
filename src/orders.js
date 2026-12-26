import { friendly } from './factions.js'
// Stable call signs. The UI edits a copy, then hands it to the fixed-tick simulation.
export const teams = [
  { key: 'a', name: '主攻', color: friendly },
  { key: 'b', name: '侧翼', color: '#8bdfaf' },
  { key: 'c', name: '火力', color: '#e2acff' },
  { key: 'd', name: '保障', color: '#f5ce73' },
]
export function defaultPlan(sim, side = 0) {
  const first = side ? sim.objective : sim.nextSite()
  const groups = teams.map(({ key, name }) => ({
    key,
    name,
    ids: [],
    route: [],
    auto: true,
    start: null,
    delay: 0,
    goal: { x: first.x, z: first.z },
    mission: sim.orders[side].mission,
    style: sim.orders[side].style,
  }))
  let infantry = 0
  for (const u of sim.units) {
    if (u.side !== side || u.wreck || u.abandoned) continue
    let i =
      u.role === 'rifle'
        ? infantry++ % 2
        : ['scout', 'sniper', 'reserve'].includes(u.role)
          ? 1
          : ['medic', 'engineer', 'tow', 'hq', 'supply'].includes(u.role)
            ? 3
            : ['mortar', 'mg', 'at', 'fpv'].includes(u.role)
              ? 2
              : 0
    groups[i].ids.push(u.id)
  }
  return { groups }
}
