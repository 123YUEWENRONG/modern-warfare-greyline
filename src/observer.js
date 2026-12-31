// Observer camera only. The camera reads a red team's visible actions and
// never writes to orders, awareness, random numbers or the simulated clock.
import { $, btn, pct, names } from './ui.js'
import { cards } from './atoms.js'
import { sectors, taskProgress } from './operation.js'
export function observerBar() {
  return (
    '<div id="op-status" hidden></div><section id="observe">' +
    '<div><b></b><p></p></div>' +
    btn('watchStep', '换人', 'ghost') +
    btn('watchUnit', '换队', 'ghost') +
    btn('watch', '返回指挥', 'primary') +
    '</section>'
  )
}
export function statusLine(b) {
  const s = b.s,
    el = $('#op-status')
  el.hidden = !s.operation && s.scenario.mission === 'normal'
  if (!el.hidden) el.textContent = (s.operation ? sectors[s.theater].title + '　·　' : '') + taskProgress(s)
}
const eligible = (u) =>
  u?.members && !u.side && u.n && !u.disabled && !u.transit && u.members.some((p) => p.hp > 0)
function pick(b) {
  const list = b.s.units.filter(eligible)
  const at = list.findIndex((u) => u.id === b.selected)
  return list[(at + 1) % list.length]
}
function change(b, u) {
  b.selected = u.id
  b.intelId = null
  b.watch.id = u.members.find((p) => p.hp > 0).id
  b.watch.u = u
  b.watch.snap = true
  b.nextHud = -1
}
export function toggleWatch(b, key) {
  const w = b.world,
    lens = b.watch
  if (key === 'watchUnit' && lens) {
    const next = pick(b)
    if (next) change(b, next)
    return
  }
  if (key === 'watchStep' && lens) {
    const group = lens.u.members.filter((p) => p.hp > 0)
    if (group.length) lens.id = group[(group.findIndex((p) => p.id === lens.id) + 1) % group.length].id
    return
  }
  if (lens) {
    b.watch = null
    w.followPerson = null
    w.frameId = null
    $('#battle').classList.remove('watching')
    w.angle = lens.angle
    w.pitch = lens.pitch
    w.zoom = lens.zoom
    w.focus = { ...lens.origin }
    w.moveTo = null
    if (!eligible(lens.u)) b.selected = null
    b.deck.refresh()
    return
  }
  if (b.aim || b.deck.active || b.s.staff[0].direct || b.hide) return
  let u = b.s.units[b.selected - 1]
  if (!eligible(u)) u = pick(b)
  if (!u) return b.app.toast('当前没有可跟拍的步兵')
  b.site = null
  b.watch = { origin: { ...w.focus }, angle: w.angle, pitch: w.pitch, zoom: w.zoom }
  change(b, u)
  w.opening = false
  w.moveTo = null
  w.zoom = w.w < w.h ? 8.8 : w.h < 530 ? 14 : 12
  $('#battle').classList.add('watching')
  b.deck.refresh()
}
export function watchFrame(b, dt) {
  const f = b.watch,
    u = f.u,
    w = b.world
  if (!eligible(u) || b.s.staff[0].direct) {
    toggleWatch(b, 'watch')
    b.app.toast('分队已离开地表视野或无法继续跟拍')
    return
  }
  const m = u.members.find((p) => p.id === f.id && p.hp > 0) || u.members.find((p) => p.hp > 0)
  f.id = m.id
  w.followPerson = m
  // Increase the elevation only when tall cover between lens and subject
  // would mask the selected member. No sight queries about hostile units.
  let pitch = 0.63
  const dx = Math.sin(w.angle),
    dz = Math.cos(w.angle)
  for (const o of b.s.map.obstacles) {
    if (!o.hp || o.h < 1.65 || Math.abs(o.x - m.x) > o.w * 0.5 + 10 || Math.abs(o.z - m.z) > o.d * 0.5 + 10)
      continue
    const ax = dx || 0.00001,
      az = dz || 0.00001
    const x = (o.x - m.x) / ax,
      z = (o.z - m.z) / az,
      rx = (o.w * 0.5) / Math.abs(ax),
      rz = (o.d * 0.5) / Math.abs(az)
    const near = Math.max(0.05, x - rx, z - rz)
    if (near < Math.min(x + rx, z + rz)) pitch = Math.max(pitch, Math.min(1.32, Math.atan2(o.h + 0.35, near)))
  }
  const k = f.snap ? 1 : 1 - Math.exp(-dt * 8)
  w.pitch += (pitch - w.pitch) * (f.snap ? 1 : 1 - Math.exp(-dt * (pitch > w.pitch ? 6 : 2)))
  const lift = 0.7 / Math.tan(w.pitch)
  w.focus.x += (m.x - dx * lift - w.focus.x) * k
  w.focus.z += (m.z - dz * lift - w.focus.z) * k
  f.snap = false
  const partner = m.partnerId && u.members.find((p) => p.id === m.partnerId && p.hp > 0)
  const action = cards[u.action?.id]?.name
  const head =
    u.name +
    ' · ' +
    (u.tradeName || names[u.role]) +
    '　' +
    m.name +
    '　' +
    m.state +
    (action ? '　/　' + action : '')
  const detail =
    (partner ? (m.fileGuard ? '掩护 ' : '跟进 ') + partner.name + '　' : '') +
    (m.reason || u.reason || '') +
    '　余弹 ' +
    m.ammo +
    '　体力 ' +
    pct(1 - m.fatigue) +
    '　压制 ' +
    pct(m.suppression)
  if (f.head !== head) $('#observe b').textContent = f.head = head
  if (f.detail !== detail) $('#observe p').textContent = f.detail = detail
}
