import { decideTimeout } from './assignments.js'
// Independent video-game encounter rules. Landmarks never give points or
// alter the match result. Counts are abstract live combat squads, not personnel.
export const encounterRules = Object.freeze({ threshold: 0.2, required: 15, drawMargin: 0.1 })
const alive = (u) => !!(u.n && !u.disabled && !u.wreck && !u.abandoned)
const scoring = (u) => ['rifle', 'reserve', 'apc', 'scout', 'sniper', 'mg', 'at'].includes(u.role)
const count = (s, side) => s.units.filter((u) => u.side === side && scoring(u) && alive(u)).length
export function initEncounter(s) {
  s.encounter = { initial: [count(s, 0), count(s, 1)], candidate: null, since: null }
}
export function fieldStatus(s) {
  const a = s.encounter,
    { threshold, required } = encounterRules
  const own = count(s, 0),
    opponent = count(s, 1)
  const ownRatio = own / Math.max(1, a.initial[0]),
    opponentRatio = opponent / Math.max(1, a.initial[1])
  const candidate =
    ownRatio <= threshold && opponentRatio <= threshold
      ? 'draw'
      : opponentRatio <= threshold
        ? 'winning'
        : ownRatio <= threshold
          ? 'losing'
          : 'engage'
  return {
    own,
    opponent,
    ownInitial: a.initial[0],
    opponentInitial: a.initial[1],
    ownRatio,
    opponentRatio,
    phase: candidate,
    hold: candidate !== 'engage' && a.candidate === candidate ? Math.min(required, s.t - a.since) : 0,
    required,
    threshold,
    remaining: Math.max(0, s.limit - s.t),
  }
}
export function encounterOutcome(s) {
  const f = fieldStatus(s),
    a = s.encounter
  if (a.candidate !== f.phase) {
    a.candidate = f.phase
    a.since = s.t
  }
  const forced = s.command[0].retreat != null && s.t - s.command[0].retreat >= 18
  if (forced) return { win: false, partial: false, reason: '主动结束交战 · 我方已选择撤离' }
  if (f.phase !== 'engage' && s.t - a.since >= f.required) {
    const draw = f.phase === 'draw',
      win = f.phase === 'winning'
    return {
      win,
      draw,
      partial: false,
      reason: draw
        ? '双方战力均低于结算线，平局'
        : win
          ? '对方可行动战斗组降至 20% 及以下，持续 15 秒'
          : '我方可行动战斗组降至 20% 及以下，持续 15 秒',
    }
  }
  if (s.t >= s.limit) {
    const delta = f.ownRatio - f.opponentRatio,
      draw = Math.abs(delta) < encounterRules.drawMargin
    if (draw) {
      const decision = decideTimeout(s)
      if (decision) return decision
    }
    return {
      win: !draw && delta > 0,
      draw,
      partial: false,
      reason: draw
        ? '时间结束 · 双方剩余战力差不足 10 个百分点，平局'
        : '时间结束 · 按双方剩余战斗组比例结算',
    }
  }
  return null
}
