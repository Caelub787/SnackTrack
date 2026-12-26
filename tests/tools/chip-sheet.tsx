/** Makes contact sheets of Chip. Use: npx tsx tests/tools/chip-sheet.tsx outDir scene:frames ... */
import { createRequire } from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import React from 'react'
import { ChipSvg } from '../../web/src/chip/ChipSvg.tsx'
import { SCENES, type SceneName } from '../../web/src/chip/scenes.ts'

const { chromium } = createRequire(import.meta.url)('@playwright/test')
const [out, ...jobs] = process.argv.slice(2)
const browser = await chromium.launch()
for (const [n, job] of jobs.entries()) {
  const parts = job.split(',').map((j) => j.split(':') as [SceneName, string?])
  let html = ''
  for (const [name, count] of parts) {
    const s = SCENES[name]
    const k = Number(count ?? 1)
    for (let i = 0; i < k; i++) {
      const t = k === 1 ? s.still : (s.dur * i) / k
      html += `<div style="width:200px;height:212px;padding:26px 24px 4px;background:#fff8ec;border:1px solid #ddd;position:relative">${renderToStaticMarkup(<ChipSvg pose={s.pose(t)} props={s.props?.(t) ?? {}} id={`c${name}${i}`} signText="Nothing yet" />)}<b style="position:absolute;left:5px;top:3px;font:12px sans-serif">${name} ${t.toFixed(2)}</b></div>`
    }
  }
  const page = await browser.newPage({ viewport: { width: 1510, height: 300 } })
  await page.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap;gap:0">${html}</body>`)
  await page.screenshot({ path: `${out}/sheet${n}.png`, fullPage: true })
  await page.close()
}
await browser.close()
void React
