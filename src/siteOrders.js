// Build a radio order from the latest transmitted intent. Do not mutate
// network membership or move any formations until the simulation receives it.
import { policySummary, nodeStatus } from './nodeUI.js'
import { btn, pct, icon } from './ui.js'
const labels = { take: '夺取', block: '封锁', drop: '放弃' }
const pending = (s) => s.queue.filter((q) => !q.side && q.patch.policy).at(-1)
export function sitePlan(s, code, act = '') {
  const last = pending(s)
  const policy = structuredClone(last?.patch.policy || s.network[0].policy)
  const initial = JSON.stringify(policy)
  if (act === 'first') {
    policy.sequence = code + policy.sequence.replace(code, '')
    policy.modes[code] = 'take'
  } else if (labels[act]) {
    policy.modes[code] = act
    if (act === 'drop' && policy.reserve === code) policy.reserve = 'hold'
  } else if (act === 'reserve') policy.reserve = policy.reserve === code ? 'hold' : code
  const [reason, ok] = policySummary(policy)
  return { policy, last, why: !ok ? reason : act && initial === JSON.stringify(policy) ? '已是当前计划' : '' }
}

export function siteBar(s, site) {
  const { code, act } = site,
    o = s.objectives.find((v) => v.code === code)
  const { policy, last, why } = sitePlan(s, code, act)
  const b = s.staff[0],
    mode = s.network[0].policy.modes[code],
    seal = mode === 'block' ? b[code] : null
  const reading = seal
    ? seal.status + ' ' + pct(seal.value)
    : o.online
      ? { A: '覆盖 ' + pct(b.cover), B: '吞吐 ' + pct(b.flow), C: '后送 ' + pct(b.capacity) }[code]
      : nodeStatus(o)
  const buttons = [
    ['first', '先攻'],
    ['take', '夺取'],
    ['block', '封锁'],
    ['drop', '放弃'],
    ['reserve', policy.reserve === code && !act ? '撤预备队' : '预备队'],
  ]
  const hint = act
    ? why ||
      {
        first:
          '优先夺取，自动组依次转向 ' +
          [...policy.sequence].filter((k) => policy.modes[k] === 'take').join(' → '),
        take: '恢复夺取，按原顺序安排清场和接网',
        block: '停止本站服务，派驻警戒兵力，封锁可能失效',
        drop: '撤销值守和自动任务，本站停止服务',
        reserve:
          policy.reserve === code ? '抽调预备队前往 ' + code + '，其他方向将缺少增援' : '撤回预备队并留守',
      }[act] +
        '　·　带宽 1 · 预计 ' +
        (s.estimate() - s.t).toFixed(1) +
        ' 秒'
    : last
      ? '节点改令在途 · ' + (last.waiting || Math.max(0, last.eta - s.t).toFixed(1) + ' 秒')
      : '目前 ' +
        labels[mode] +
        '　·　优先顺序 ' +
        [...policy.sequence].join(' → ') +
        '　·　预备队 ' +
        ({ auto: '自主', hold: '留守' }[policy.reserve] || policy.reserve)
  return (
    '<div class="q-head"><strong>' +
    code +
    ' · ' +
    o.name +
    '</strong><span class="q-state">' +
    o.label +
    ' · ' +
    reading +
    '</span>' +
    btn('nodes', '完整计划') +
    btn('site/close', icon('close', 16), 'q-icon', '返回战场') +
    '</div>' +
    '<div class="q-row">' +
    buttons.map(([id, label]) => btn('site/' + id, label, id === act ? 'lit' : '')).join('') +
    btn('site/send', '下令', 'primary', '确认节点调整', !act || why ? 'disabled' : '') +
    '</div>' +
    '<div class="q-foot">' +
    hint +
    '</div>'
  )
}
