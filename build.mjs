import { build } from 'esbuild'
import fs from 'node:fs'
const read = (path) => fs.readFileSync(path, 'utf8'),
  b64 = (path) => fs.readFileSync(path).toString('base64')
const {
  outputFiles: [{ text }],
} = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  legalComments: 'none',
  target: 'es2020',
  write: false,
})
const css = [
  read('src/game.css'),
  read('src/mobile.css'),
  read('src/planner.css'),
  read('src/actions.css'),
  read('src/nodeUI.css'),
  read('src/staff.css'),
  read('src/deck.css'),
  read('src/operation.css'),
  read('src/army.css'),
]
  .join('\n')
  .replace('TITLE_FONT', 'data:font/woff;base64,' + b64('assets/title.woff'))
  .replace('COVER_IMAGE', 'data:image/webp;base64,' + b64('assets/cover.webp'))
const html =
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,maximum-scale=1,user-scalable=no"><title>现代战争 · 灰线 | GRAYLINE</title><meta name="theme-color" content="#11191c"><style>' +
  css +
  '</style></head><body><div id="game"></div><div id="modal"></div><div id="toast"></div><script>' +
  text.replaceAll('</script', '<\\/script') +
  '</script><!-- ' +
  (read('assets/three-license.txt') + '\n' + read('assets/font-license.txt')).replaceAll('--', '—') +
  ' --></body></html>'
const dest = process.argv[2] || 'dist/index.html'
fs.mkdirSync((await import('node:path')).dirname(dest), { recursive: true })
fs.writeFileSync(dest, html)
console.log(dest, html.length)
