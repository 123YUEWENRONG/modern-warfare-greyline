import test from 'node:test'
import assert from 'node:assert/strict'
import { structure } from '../src/harbor.js'
import { makeMap } from '../src/map.js'

for (const low of [true, false]) {
  test('河湾工业带 · 所有集装箱排与叠层均有有效颜色 · ' + (low ? '低画质' : '标准及高画质'), () => {
    const stacks = makeMap(0, 'river').obstacles.filter((o) => o.kind === 'containers')
    assert.ok(stacks.some((o) => o.d >= 12 && o.style === 1))
    for (const o of stacks) {
      const colors = []
      const batch = {
        box(x, y, z, w, h, d, color) {
          assert.ok(Number.isInteger(color) && color >= 0 && color <= 0xffffff,
            '无效箱体颜色，坐标 ' + [x, y, z])
          if (h === 2.27) colors.push(color)
        },
      }
      structure(batch, o, null, low)
      assert.equal(colors.length, Math.round(o.d / 2.5) + Number(o.h > 3))
      if (colors.length >= 5) assert.equal(colors[4], colors[0])
    }
  })
}
