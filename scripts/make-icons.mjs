/** Draws the PNG icons from favicon.svg. Run `npm run icons` after changing the logo. */
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const dir = new URL('../web/public/', import.meta.url).pathname
const svg = readFileSync(`${dir}favicon.svg`, 'utf8')
const browser = await chromium.launch()
const page = await browser.newPage()
async function draw(file, w, h, share, bg) {
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${bg ?? 'transparent'}"><div style="width:${Math.min(w, h) * share}px;height:${Math.min(w, h) * share}px">${svg}</div></body>`)
  writeFileSync(dir + file, await page.screenshot({ omitBackground: !bg }))
}
const gold = 'radial-gradient(circle at 50% 40%,#ffd97a,#ffc23d)'
await draw('favicon-32.png', 32, 32, 1)
await draw('apple-touch-icon.png', 180, 180, 0.76, gold)
await draw('icon-192.png', 192, 192, 0.96)
await draw('icon-512.png', 512, 512, 0.96)
await draw('icon-maskable-512.png', 512, 512, 0.6, gold)
// The first picture an iPhone shows when the app opens from the home screen.
for (const [w, h] of [[750, 1334], [1170, 2532], [1179, 2556], [1206, 2622], [1290, 2796], [1320, 2868]]) await draw(`splash-${w}x${h}.png`, w, h, 0.42, '#fff8ec')
await browser.close()
