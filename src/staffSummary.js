// Presentation only: derive the equipment ledger from units that are actually
// registered in the local simulation. Never create inventory or change orders here.
import { living } from './command.js'
import { names } from './ui.js'

const labels = {
  tank: '主战坦克',
  apc: '步兵战车',
  ifv: '步兵战车',
  at: '反装甲火箭筒组',
  mortar: '迫击炮组',
  fpv: '无人机组',
  mg: '机枪组',
  sniper: '狙击组',
  rifle: '步兵组',
  reserve: '预备队',
  scout: '侦察组',
  engineer: '工兵组',
  medic: '医疗组',
  tow: '拖救车',
  supply: '补给车',
  hq: '移动指挥所',
}

const groups = [
  ['armor', '装甲与车辆', ['tank', 'apc', 'ifv', 'armor', 'armored']],
  ['special', '专用装备', ['at', 'mortar', 'fpv', 'mg', 'sniper']],
  ['infantry', '步兵与侦察', ['rifle', 'reserve', 'scout']],
  ['support', '保障车辆与分队', ['supply', 'tow', 'hq', 'medic', 'engineer']],
]

export const fieldMode = (s) => s.mode === 'field' || s.scenario?.mode === 'field'
export const staffAvailable = (u) => !!u && living(u) && !u.abandoned
export const staffRole = (u) => {
  if (!u) return '未知分队'
  // Some formations specialize a vehicle without changing its parent role.
  if (u.variant === 'tank' || (u.role === 'apc' && u.equipment?.includes('坦克'))) return '主战坦克'
  return labels[u.role] || names[u.role] || '分队'
}
export const staffEquipment = (u) => {
  if (u.equipment) return u.equipment
  return labels[u.role] || names[u.role] || '标准装备'
}
export const staffReadiness = (u) => {
  if (u.staging) return u.hp < 18 ? '待整修' : '等待车间'
  if (u.abandoned) return '已放弃'
  if (u.wreck) return '损毁'
  if (!u.n) return '无人员'
  if (u.disabled) return '失能'
  return u.directive ? '指令执行中' : '可指挥'
}
// Pre-existing abandoned map wrecks have a nominal side for recovery rules
// but no initial deployment origin. Do not count them as issued equipment.
export const staffRosterUnits = (s) =>
  s.units.filter((u) => u.side === 0 && (staffAvailable(u) || u.origin != null || u.groupKey != null))
export function staffRosterGroups(s) {
  const own = staffRosterUnits(s)
  const result = groups.map(([key, name, roles]) => ({
    key,
    name,
    units: own.filter((u) => roles.includes(u.role)),
  }))
  const assigned = new Set(result.flatMap((g) => g.units))
  const unmatched = own.filter((u) => !assigned.has(u))
  if (unmatched.length) result.push({ key: 'other', name: '其他编制', units: unmatched })
  return result
    .filter((g) => g.units.length)
    .map((g) => {
      const units = [...g.units].sort(
        (a, b) => Number(staffAvailable(b)) - Number(staffAvailable(a)) || a.id - b.id,
      )
      return { ...g, units, ready: units.filter(staffAvailable).length }
    })
}
