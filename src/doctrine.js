// Tables for the offline tactical layer. Distances are in map metres, time in simulated seconds.
// Prioritised selectors are deliberately reevaluated, not latched: incoming danger always preempts work.
function selector(table) {
  const rules = table.sort((a, b) => b[0] - a[0])
  return (ctx) => {
    for (const [, test, action] of rules) if (test(ctx)) return action(ctx)
  }
}
const always = () => true
export const selectStrategic = selector([
  [100, (b) => b.withdraw, () => 'withdraw'],
  [95, (b) => b.critical && b.enemy, () => 'stopLoss'],
  [80, (b) => b.reservesReady && b.needReserves && b.enemy, () => 'reinforce'],
  [75, (b) => b.nodeDanger && b.enemy, () => 'relocate'],
  [70, (b) => b.canPush && b.enemy, () => 'counter'],
  [1, always, () => 'continue'],
])
export const selectTactic = selector([
  [100, (c) => c.support, () => 'busy'],
  [98, (c) => c.disabled, () => 'disabled'],
  [95, (c) => c.withdraw, () => 'retreat'],
  [94, (c) => c.delay, () => 'delay'],
  [92, (c) => c.node, () => 'relay'],
  [90, (c) => c.reserve, () => 'reserve'],
  [88, (c) => c.supply, () => 'resupply'],
  [85, (c) => c.breakContact, () => 'rally'],
  [80, (c) => c.pinned, () => 'seek'],
  [79, (c) => c.route, () => 'route'],
  [78, (c) => c.covering, () => 'overwatch'],
  [75, (c) => c.recon, () => 'scout'],
  [74, (c) => c.standoff, () => 'baseFire'],
  [72, (c) => c.secure, () => 'secure'],
  [70, (c) => c.flank, () => 'flank'],
  [1, always, () => 'advance'],
])
export const selectPosture = selector([
  [99, (c) => c.evading, () => 'crawl'],
  [90, (c) => c.ready, () => 'fire'],
  [80, (c) => c.move && c.pinned, () => 'low'],
  [75, (c) => c.move, () => 'walk'],
  [65, (c) => c.contact || c.covered, () => 'crouch'],
  [1, always, () => 'idle'],
])
export const balance = {
  link: {
    radius: 125,
    jamRadius: 23,
    jamStrength: 0.33,
    noNode: 0.24,
    fallback: 0.33,
    sync: 0.38,
    fire: 0.48,
  },
  morale: { panic: 29, cautious: 53, regain: 0.34, nearLoss: 7.5, hit: 8, recover: 11 },
  support: { maxAge: 6, safe: 8.5, fpvSafe: 4, shellTime: 3.7, fpvTime: 2.9, cooldown: 22 },
  watch: { fresh: 1.2, expiry: 26, decay: 0.033, scout: 39, standard: 26, close: 9 },
  movement: { pace: 1.75, run: 2.55, crawl: 0.63, vehicle: 3.65 },
  order: { nominal: 1.4, delay: 6, gap: 1.5, maxWait: 12 },
  objective: { radius: 9, required: 16 },
}
// Per-profile engagement envelope, cycle period, hit likelihood, damage, near miss effect and threat score.
export const weapons = {
  carbine: [20, 1.79, 0.32, 31, 7, 2],
  light: [28, 2.37, 0.3, 32, 6, 2],
  heavyRifle: [30, 3.24, 0.32, 44, 9, 3],
  rifle: [25, 2.6, 0.29, 36, 7, 2],
  scout: [22, 3.2, 0.3, 32, 6, 3],
  sniper: [42, 5.9, 0.56, 72, 10, 7],
  mg: [31, 2.8, 0.26, 41, 15, 6],
  at: [33, 8.8, 0.53, 61, 21, 7],
  armor: [34, 3.9, 0.31, 53, 21, 9],
  pistol: [13, 4, 0.19, 27, 4, 1],
}
