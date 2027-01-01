// Optional secondary objectives apply only to an asymmetric timeout draw.
// Neither commander's contact selection has access to the other side's counters.
export const assignments = {
  regular: {
    text: '投入预编坦克，完成两次补给交接',
    goals: [
      ['reinforce', '装甲投入', 1],
      ['deliveries', '交接', 2],
    ],
  },
  barrage: {
    text: '完成两次火箭齐射和一次补给交接',
    goals: [
      ['barrage', '齐射', 2],
      ['deliveries', '交接', 1],
    ],
  },
  irregular: {
    text: '回收两批物资，后送一人',
    goals: [
      ['scavenge', '回收', 2],
      ['evacuated', '后送', 1],
    ],
  },
}
export const useAssignments = (s) =>
  !!(s.armies && s.mode === 'field' && s.missionTie && s.armies[0].id !== s.armies[1].id)
export function measure(s, side) {
  const a = s.armies[side],
    rule = assignments[a.id]
  const progress = rule.goals.map(([key, label, target]) => ({
    label,
    target,
    value: a.counts[key] ?? s.stats[side][key] ?? 0,
  }))
  return {
    done: progress.every((p) => p.value >= p.target),
    text: progress.map((p) => p.label + ' ' + p.value + '/' + p.target).join('　'),
  }
}
export function decideTimeout(s) {
  if (!useAssignments(s)) return null
  const [own, enemy] = [measure(s, 0), measure(s, 1)]
  if (own.done === enemy.done) return null
  return {
    win: own.done,
    draw: false,
    partial: false,
    reason:
      '时间结束 · 双方战力差不足 10 个百分点，仅' +
      (own.done ? '红方' : '蓝方') +
      '完成保障任务（' +
      (own.done ? own : enemy).text +
      '）',
  }
}
