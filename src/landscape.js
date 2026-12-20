// Let the browser own rotation so visual and input coordinates always agree.
import { btn, icon } from './ui.js'
let pinned = false
export const rotateButton = () =>
  btn(
    'landscape',
    icon('expand', 15) + (pinned ? '自动旋转' : '横屏'),
    'rotate-play',
    pinned ? '恢复自动旋转' : '横屏游玩',
  )
function refresh() {
  for (const button of document.querySelectorAll('.rotate-play')) button.outerHTML = rotateButton()
}
export async function landscape(app) {
  const orientation = window.screen?.orientation
  if (pinned) {
    try {
      orientation?.unlock?.()
    } catch {}
    pinned = false
    refresh()
    return app.toast('已恢复自动旋转')
  }
  const root = document.documentElement
  if (!document.fullscreenElement && root.requestFullscreen) {
    try {
      await root.requestFullscreen({ navigationUI: 'hide' })
    } catch {}
  }
  if (orientation?.lock) {
    try {
      await orientation.lock('landscape')
      pinned = true
      refresh()
      return app.toast('已锁定横屏，可在设置中恢复自动旋转')
    } catch {}
  }
  app.toast(innerWidth > innerHeight ? '已处于横屏 · 随设备旋转' : '请关闭系统竖屏锁定，再将手机横放')
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && pinned) {
    try {
      window.screen.orientation.unlock()
    } catch {}
    pinned = false
    refresh()
  }
})
