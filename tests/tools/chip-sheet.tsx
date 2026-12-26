/**
 * Makes contact sheets of Chip, for checking poses by eye.
 * Use: npx tsx tests/tools/chip-sheet.tsx outDir job ...
 * A job is a list like `eat:12,idle` (12 moments of eat, then the still of idle) or `eat@1.2-2.4:10`.
 */
import { createRequire } from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import React from 'react'
import { ChipSvg } from '../../web/src/chip/ChipSvg.tsx'
import { SCENES, type SceneName } from '../../web/src/chip/scenes.ts'

const { chromium } = createRequire(import.meta.url)('@playwright/test')
const [out, ...jobs] = process.argv.slice(2)
const W = Number(process.env.TILE ?? 200)
const browser = await chromium.launch()
await Promise.all(jobs.map(async (job, n) => {
  let html = ''
  for (const part of job.split(',')) {
    const [, name, from, to, count] = /^(\w+)(?:@([\d.]+)-([\d.]+))?(?::(\d+))?$/.exec(part)! as unknown as [string, SceneName, string?, string?, string?]
    const s = SCENES[name]
    const k = Number(count ?? 1)
    const a = from ? Number(from) : 0
    const b = to ? Number(to) : s.dur
    for (let i = 0; i < k; i++) {
      const t = k === 1 && !from ? s.still : a + ((b - a) * i) / (from ? Math.max(1, k - 1) : k)
      html += `<div style="width:${W}px;height:${W * 1.06}px;padding:${W * 0.13}px ${W * 0.12}px ${W * 0.02}px;background:${process.env.BG ?? '#fff8ec'};border:1px solid #ddd;position:relative">${renderToStaticMarkup(<ChipSvg pose={s.pose(t)} props={s.props?.(t) ?? {}} id={`c${name}${i}`} signText="Nothing yet" />)}<b style="position:absolute;left:5px;top:3px;font:12px sans-serif;color:#888">${name} ${t.toFixed(2)}</b></div>`
    }
  }
  const page = await browser.newPage({ viewport: { width: Math.floor(1500 / W) * W + 10, height: 300 } })
  await page.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap;gap:0">${html}</body>`)
  await page.screenshot({ path: `${out}/sheet${n}.png`, fullPage: true })
  await page.close()
}))
await browser.close()
void React
