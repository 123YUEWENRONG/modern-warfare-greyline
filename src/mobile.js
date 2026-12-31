import { btn, icon } from './ui.js'

const compact = matchMedia(
  '(max-width: 960px), (max-height: 600px), (pointer: coarse) and (max-width: 1200px)',
)

// The briefing and report replace their entire contents when an option changes.
// Keep the active portion of the scrollable sheet in view after the update.
document.addEventListener(
  'click',
  (event) => {
    if (!compact.matches) return
    const action = event.target.closest('[data-act]')?.dataset.act || ''
    if (!/^(prepare|buy|doctrine|refund|report)(\/|$)/.test(action)) return
    const panel = event.target.closest('.backdrop')
    if (!panel?.scrollTop) return
    const y = panel.scrollTop
    requestAnimationFrame(() => {
      const next = document.querySelector('#game .backdrop')
      if (next && !panel.isConnected) next.scrollTop = y
    })
  },
  true,
)

const drawerButton = (pane, label, glyph, id) =>
  '<button type="button" data-pane="' +
  pane +
  '" aria-controls="' +
  id +
  '" aria-expanded="false">' +
  icon(glyph, 19) +
  label +
  '</button>'

// Reuse the regular action dispatcher. The map, orders and notifications have
// a single live DOM instance on both screen sizes, even mid-battle.
export function mountMobile(b) {
  const root = document.getElementById('battle')
  const hud = root.querySelector('.hud')
  const hint = root.querySelector('#hiddenHint button')
  const desktopHint = hint.textContent
  const speed = root.querySelector('.speedbar')
  const orders = root.querySelector('#orders')
  const map = root.querySelector('#map')
  map.parentElement.id = 'mini-panel'
  hud.insertAdjacentHTML(
    'beforeend',
    '<nav class="m-dock" aria-label="战场工具">' +
      btn('quick/pick', icon('army', 19) + '选队', 'q-phone') +
      drawerButton('orders', '指令', 'flag', 'orders') +
      btn('staff', icon('pulse', 19) + '参谋', 'm-staff') +
      btn('planner', icon('maneuver', 19) + '推演', 'm-plan') +
      (b.s.mode==='field'?'':btn('nodes', icon('pin', 19) + '节点', 'm-nodes')) +
      drawerButton('map', '地图', 'layers', 'mini-panel') +
      btn('logs', icon('radio', 19) + '通信') +
      btn('fieldHelp', icon('book', 19) + '手册') +
      '</nav>' +
      btn('aim', icon('pin', 15) + '轻触地面指定目标' + icon('close', 15), 'm-cancel') +
      '<button type="button" class="m-alert">' +
      icon('radio', 16) +
      '查看通报</button>',
  )
  speed.insertAdjacentHTML(
    'afterend',
    '<select class="m-rate" aria-label="推演速度">' +
      [...speed.querySelectorAll('[data-act^="rate/"]')]
        .map((button) => '<option value="' + button.dataset.act + '">' + button.innerText + '</option>')
        .join('') +
      '</select>',
  )
  const rate = root.querySelector('.m-rate')
  const syncRate = () => {
    rate.value = 'rate/' + b.rate
  }
  const syncAim = () => root.classList.toggle('m-aim', !!b.aim)
  syncRate()
  syncAim()
  rate.onchange = () => b.app.action(rate.value)
  // Both listeners are scoped to this battle's own nodes.
  new MutationObserver(syncRate).observe(speed, { childList: true })
  new MutationObserver(syncAim).observe(orders, { childList: true })

  // Keep the current row in reach when changing several orders on a short display.
  function keepRow(event) {
    if (!compact.matches) return
    const body = event.target.closest('.orderbody')
    if (!body?.scrollTop) return
    const top = body.scrollTop
    const tab = b.tab
    requestAnimationFrame(() => {
      const current = orders.querySelector('.orderbody')
      if (current && body !== current && tab === b.tab) current.scrollTop = top
    })
  }
  orders.addEventListener('click', keepRow)
  orders.addEventListener('change', keepRow)

  const buttons = [...root.querySelectorAll('[data-pane]')]
  function open(pane) {
    root.dataset.drawer = pane
    for (const bt of buttons) bt.setAttribute('aria-expanded', String(bt.dataset.pane === pane))
    if (pane && (b.selected != null || b.intelId != null)) b.act('clear')
    if (pane === 'orders' && b.collapsed) {
      b.collapsed = false
      b.orders()
    }
    // A previously hidden minimap needs measuring before the first tap.
    if (pane === 'map') b.hud()
    b.nextHud = -1
  }

  root.addEventListener('click', (event) => {
    if (!compact.matches) return
    const target = event.target
    const pane = target.closest('[data-pane]')?.dataset.pane
    if (pane) {
      b.app.sound.ui('click')
      open(pane === root.dataset.drawer ? '' : pane)
      return
    }
    if (target.closest('.m-alert')) {
      b.act('clear')
      open('')
      return
    }
    const action = target.closest('[data-act]')?.dataset.act.split('/')[0]
    if (action === 'collapse') {
      event.stopPropagation()
      open('')
      return
    }
    if (action === 'target' || action === 'resetCamera') b.act('clear')
    if (
      target === map ||
      [
        'staff',
        'quick',
        'correct',
        'planner',
        'nodes',
        'target',
        'follow',
        'aim',
        'homeGoal',
        'resetCamera',
        'hide',
      ].includes(action)
    )
      open('')
  })
  root.querySelector('#plot').addEventListener('pointerdown', () => {
    if (root.dataset.drawer) open('')
  })

  b.mobileResize = () => {
    const phone = compact.matches
    if (root.classList.contains('handheld') !== phone) {
      root.classList.toggle('handheld', phone)
      hint.textContent = phone ? '恢复界面' : desktopHint
      open('')
    }
  }
  b.mobileResize()
}
