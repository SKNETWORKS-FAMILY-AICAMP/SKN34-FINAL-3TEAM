// README 그림을 HTML 원본에서 다시 찍는다(Chrome 필요, frontend/web에 npm install 뒤).
// 사용법: node docs/assets/readme/diagrams/shot.mjs learning-loop erd-overview ...
// 그림은 .canvas 2배 크기로 같은 폴더에, erd-overview는 .wrap 1.5배로 ../erd-overview.png에 저장한다.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const here = new URL('.', import.meta.url)
const { chromium } = createRequire(new URL('../../../../frontend/web/package.json', here))('playwright')
const b = await chromium.launch({ channel: 'chrome' })
for (const k of process.argv.slice(2)) {
  const erd = k === 'erd-overview'
  const p = await b.newPage({ viewport: { width: erd ? 5900 : 2400, height: 1400 }, deviceScaleFactor: erd ? 1.5 : 2 })
  p.on('pageerror', (e) => console.log('페이지 오류', k, e.message))
  await p.goto(new URL(k + '.html', here).href)
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(800)
  const out = fileURLToPath(new URL(erd ? '../erd-overview.png' : k + '.png', here))
  const el = p.locator(erd ? '.wrap' : '.canvas')
  await el.screenshot({ path: out, omitBackground: !erd })
  const bb = await el.boundingBox()
  console.log(k, Math.round(bb.width * (erd ? 1.5 : 2)), 'x', Math.round(bb.height * (erd ? 1.5 : 2)))
  await p.close()
}
await b.close()
