/**
 * Draws the logo and the PNG icons from the real Chip, so they always match him.
 * Run `npm run icons` after changing how he looks.
 */
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ChipSvg } from '../web/src/chip/ChipSvg.tsx'
import { COLORS, REST } from '../web/src/chip/rig.ts'

const { chromium } = createRequire(import.meta.url)('@playwright/test')
const dir = new URL('../web/public/', import.meta.url).pathname
const browser = await chromium.launch()
const page = await browser.newPage()

// The logo is his bag and face, with a happy look. Arms and legs are too small to read in a tab.
const pose = { ...REST, mOpen: 0.45, mW: 17, smile: 0.9, browY: 1, blush: 0.9 }
let whole = renderToStaticMarkup(createElement(ChipSvg, { pose, props: {}, id: 'logo' }))
for (const [k, v] of Object.entries(COLORS)) whole = whole.replaceAll(`var(--chip-${k}, ${v})`, v)
await page.setContent(`<body style="margin:0">${whole}</body>`)
const svg: string = await page.evaluate(() => {
  const el = document.querySelector('svg')!
  el.querySelectorAll('[data-arm],[data-name=legs],[data-part=shadow]').forEach((n) => n.remove())
  // Things that are parked out of view, such as loose chips and the sign.
  for (const n of [...el.querySelectorAll('path,ellipse,circle,rect,text,line')]) {
    if (n.closest('defs')) continue
    const m = (n as SVGGraphicsElement).getCTM()!
    const b = (n as SVGGraphicsElement).getBBox()
    const root = el.getScreenCTM()!.inverse().multiply((n as SVGGraphicsElement).getScreenCTM()!)
    const y = root.b * (b.x + b.width / 2) + root.d * (b.y + b.height / 2) + root.f
    if (y > 100 || !m || (b.width === 0 && b.height === 0)) n.remove()
  }
  for (let i = 0; i < 4; i++) el.querySelectorAll('g').forEach((g) => !g.children.length && g.remove())
  for (const n of [el, ...el.querySelectorAll('*')]) for (const a of [...n.attributes]) if (a.name.startsWith('data-') || ['class', 'style', 'aria-hidden', 'focusable', 'width', 'height'].includes(a.name)) n.removeAttribute(a.name)
  el.setAttribute('viewBox', '-80 -193 160 160')
  el.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  return el.outerHTML
})
writeFileSync(`${dir}favicon.svg`, svg + '\n')
// The app's own copy. The build gives it a new name each time it changes, so a phone never shows an old one.
writeFileSync('web/src/chip/logo.svg', svg + '\n')

async function draw(file: string, w: number, h: number, share: number, bg?: string) {
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${bg ?? 'transparent'}"><div style="width:${Math.min(w, h) * share}px;height:${Math.min(w, h) * share}px">${svg}</div></body>`)
  writeFileSync(dir + file, await page.screenshot({ omitBackground: !bg }))
}
// The same purple as the opening screen, so the icon and the first screen look like one thing.
const purple = '#191026'
await draw('favicon-32.png', 32, 32, 1)
await draw('apple-touch-icon.png', 180, 180, 0.8, purple)
await draw('icon-192.png', 192, 192, 1)
await draw('icon-512.png', 512, 512, 1)
await draw('icon-maskable-512.png', 512, 512, 0.62, purple)
// The first picture an iPhone shows when the app opens from the home screen.
for (const [w, h] of [[750, 1334], [1170, 2532], [1179, 2556], [1206, 2622], [1290, 2796], [1320, 2868]] as const) await draw(`splash-${w}x${h}.png`, w, h, 0.42, purple)
await browser.close()
