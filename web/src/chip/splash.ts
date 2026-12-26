import { REST, type Pose } from './rig.ts'

/**
 * The opening screen. The page draws it with CSS alone, so it moves before any script has loaded.
 * The app then draws the same screen with the live Chip. Both use the page's own clock (`--t`),
 * so nothing starts over when the app takes it from the page.
 */
export const SPLASH_POSE: Pose = { ...REST, mOpen: 0.5, mW: 17, smile: 0.9, browY: 1, hRx: 92, hRy: -92, hRr: -30, gR: 0, blush: 0.9 }
export const SPLASH_LINE = 'Opening the bag...'
export const SPLASH_WAKE = 'The server was asleep. Waking it up takes about a minute.'
/** Chips that float up behind him: place across the screen, seconds to cross it, head start, size. */
export const SPLASH_BITS: [x: number, secs: number, start: number, size: number][] = [
  [6, 11, -2, 0.9],
  [19, 14, -9, 0.6],
  [33, 10, -6, 1.1],
  [48, 15, -12, 0.7],
  [63, 12, -4, 1],
  [77, 16, -10, 0.6],
  [90, 11, -7, 0.85],
]
export const bitStyle = ([x, d, w, s]: (typeof SPLASH_BITS)[number]) => `left:${x}%;--d:${d}s;--w:${w}s;--s:${s}`

const D = 'calc(var(--w,0s) + var(--t,0s))'
export const SPLASH_CSS = `
.splash{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:0 20px 6vh;background:#191026;color:#fbf4ff;font:700 16px/1.4 'Nunito Variable',system-ui,sans-serif;text-align:center;overflow:hidden}
.splash>*{position:relative;z-index:1}
.splash .sp-glow{position:absolute;z-index:0;left:50%;top:50%;width:440px;height:440px;margin:-290px 0 0 -220px;border-radius:50%;background:radial-gradient(circle,rgba(31,196,178,.38),rgba(31,196,178,0) 66%);animation:sp-glow 2.8s ${D} ease-in-out infinite}
.splash .sp-bits{position:absolute;inset:0;z-index:0}
.sp-bits i{position:absolute;bottom:-40px;width:26px;height:20px;border-radius:55% 45% 52% 48%/62% 55% 45% 38%;background:#ffc93f;border:3px solid #e9992b;opacity:.85;animation:sp-rise var(--d) ${D} linear infinite}
.sp-chip{width:210px;height:194px;transform-origin:50% 95%;animation:sp-hop .75s calc(.1s + var(--t,0s)) cubic-bezier(.3,1.5,.5,1) backwards,sp-bob 1.1s calc(.9s + var(--t,0s)) infinite}
.live .sp-chip{animation:none}
.sp-chip [data-arm=R]{transform-box:fill-box;transform-origin:4% 92%;animation:sp-arm .5s ease-in-out infinite alternate}
.sp-chip [data-name=mouth]{transform-box:fill-box;transform-origin:50% 40%;animation:sp-chew 2.2s ease-in-out infinite}
.sp-chip [data-name=face]{animation:sp-look 2.2s ease-in-out infinite}
.sp-word{display:flex;margin-top:4px;font:800 38px/1.1 'Lilita One','Nunito Variable',system-ui,sans-serif;font-synthesis:none;letter-spacing:.01em;color:#7ff0dc}
.sp-word span{display:inline-block;animation:sp-pop .5s calc(.3s + var(--i)*.05s + var(--t,0s)) cubic-bezier(.3,1.7,.5,1) backwards,sp-wave 2.6s calc(1.4s + var(--i)*.09s + var(--t,0s)) ease-in-out infinite}
.sp-line{min-height:23px}
.sp-bar{width:210px;height:8px;margin-top:10px;border-radius:9px;background:#35264d;overflow:hidden;opacity:0;animation:sp-in .4s calc(4.5s + var(--t,0s)) forwards}
.sp-bar i{display:block;height:100%;border-radius:9px;background:#1fc4b2;transform-origin:0 50%;transform:scaleX(0);animation:sp-fill 60s calc(4.5s + var(--t,0s)) cubic-bezier(.15,.7,.3,1) forwards}
.sp-wake{max-width:290px;margin:0;font-weight:600;font-size:15px;color:#c2b2d6;opacity:0;animation:sp-in .4s calc(4.5s + var(--t,0s)) forwards}
@keyframes sp-in{to{opacity:1}}
@keyframes sp-glow{0%,100%{transform:scale(.92)}50%{transform:scale(1.08)}}
@keyframes sp-rise{from{transform:translateY(0) rotate(0) scale(var(--s))}to{transform:translateY(-118vh) rotate(500deg) scale(var(--s))}}
@keyframes sp-hop{from{transform:translateY(46vh) scale(.7,1.2)}}
@keyframes sp-bob{0%,100%{transform:scale(1.03,.96)}50%{transform:scale(.98,1.03) translateY(-3px)}}
@keyframes sp-arm{from{transform:rotate(-9deg)}to{transform:rotate(13deg)}}
@keyframes sp-chew{0%,100%{transform:none}50%{transform:scale(1.06,1.12)}}
@keyframes sp-look{0%,100%{transform:none}40%{transform:translate(2px,1px)}70%{transform:translate(-1px,-1px)}}
@keyframes sp-pop{from{transform:translateY(26px) scale(0)}}
@keyframes sp-wave{0%,30%,100%{transform:none}15%{transform:translateY(-7px)}}
@keyframes sp-fill{to{transform:scaleX(.95)}}
@media (prefers-reduced-motion:reduce){.splash .sp-bits,.splash .sp-glow{display:none}.sp-chip,.sp-chip *,.sp-word span{animation:none!important}}
`
/** What the page shows inside the opening screen. `chip` is the still drawing of him. */
export const splashHtml = (name: string, chip: string) =>
  `<i class="sp-glow"></i><div class="sp-bits">${SPLASH_BITS.map((b) => `<i style="${bitStyle(b)}"></i>`).join('')}</div>` +
  `<div class="sp-chip">${chip}</div>` +
  `<b class="sp-word" aria-hidden="true">${[...name].map((c, i) => `<span style="--i:${i}">${c}</span>`).join('')}</b>` +
  `<span class="sp-line">${SPLASH_LINE}</span><div class="sp-bar"><i></i></div><p class="sp-wake">${SPLASH_WAKE}</p>`
