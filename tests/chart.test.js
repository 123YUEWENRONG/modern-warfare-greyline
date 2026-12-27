import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chart } from '../src/chart.js'
import { makeMap } from '../src/map.js'

// Record only the foreground primitives. The base map remains offscreen and
// can be cached between calls just like in a browser.
function canvas() {
  const log = []
  const gradient = { addColorStop() {} }
  const el = { width: 0, height: 0, clientWidth: 820, clientHeight: 550, log }
  const context = new Proxy(
    {
      canvas: el,
      fillRect(x, y, w, h) {
        log.push(['rect', x, y, w, h, this.fillStyle])
      },
      fillText(t, x, y) {
        log.push(['label', t, x, y])
      },
      arc(x, y, r) {
        log.push(['circle', x, y, r])
      },
      lineTo(x, y) {
        log.push(['line', x, y])
      },
      drawImage() {
        log.push(['image'])
      },
      createRadialGradient() {
        return gradient
      },
    },
    {
      get(o, k) {
        return k in o ? o[k] : () => {}
      },
    },
  )
  el.getContext = () => context
  return el
}
function render(t) {
  globalThis.window = { devicePixelRatio: 2 }
  globalThis.document = { createElement: canvas }
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
  })
  const el = canvas()
  return (mode, s, data) => {
    el.log.length = 0
    chart(el, mode, s, data)
    assert.deepEqual([el.width, el.height], [1640, 1100])
    return [...el.log]
  }
}

test('推演底图不泄露单位和标记，简报、战报、缩略图同时显示三个据点', (t) => {
  const draw = render(t)
  for (const theater of ['village', 'river']) {
    const s = { map: makeMap(0, theater) }
    assert.deepEqual(draw('plan', s), [['image']])
    for (const mode of ['brief', 'report', 'mini']) {
      const labels = draw(mode, s)
        .filter(([k]) => k === 'label')
        .map(([, v]) => v)
      for (const code of ['A', 'B', 'C']) assert(labels.includes(code))
      if (mode !== 'mini') assert(labels.includes(theater === 'river' ? '北岸泵站' : '北侧粮站'))
    }
  }
})
test('缩略图服从当前视线，过期情报、未传入视线和隐藏雾层均不会泄露敌人位置', (t) => {
  const draw = render(t)
  const enemy = { id: 92, side: 1, n: 3, x: 60, z: 30 }
  const ally = { id: 1, side: 0, n: 3, x: -65, z: 42 }
  const s = { map: makeMap(0, 'river'), units: [ally], intel: [[], []] }
  for (const shade of [true, false]) {
    s.units = [ally]
    s.intel[0] = []
    const baseline = draw('mini', s, { fog: true, shade })
    assert.equal(baseline.filter(([k]) => k === 'image').length, shade ? 2 : 1)
    s.units.push(enemy)
    s.intel[0] = [{ ...enemy, x: 54, z: 35, confidence: 1 }]
    assert.deepEqual(draw('mini', s, { fog: true, shade, selected: enemy.id }), baseline)
    assert.deepEqual(draw('mini', s, { fog: true, shade, visible: () => false }), baseline)
    const observed = draw('mini', s, { fog: true, shade, visible: (u) => u === enemy })
    assert.notDeepEqual(observed, baseline)
    if (!shade) assert.deepEqual(observed, draw('mini', s, { fog: false }))
  }
})
test('编组行军线覆盖边界，坐标与战场缩略图的点击投影一致', (t) => {
  const draw = render(t)
  const s = { map: makeMap(0, 'river') }
  const commands = draw('mini', s, {
    routes: [
      {
        points: [
          { x: -132, z: -88 },
          { x: 0, z: 0 },
          { x: 132, z: 88 },
        ],
      },
    ],
  })
  const line = commands.filter(([k]) => k === 'line').slice(0, 3)
  assert.deepEqual(line, [
    ['line', 0, 0],
    ['line', 275, 170],
    ['line', 550, 340],
  ])
})
