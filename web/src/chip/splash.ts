import { REST, type Pose } from './rig.ts'

/** The light loading scene. It is one still drawing moved by CSS, so it needs no scripts. */
export const SPLASH_POSE: Pose = { ...REST, mOpen: 0.5, mW: 19, smile: 0.9, browY: 1, lookX: 0.4, hRx: 76, hRy: -66, handR: 'grip', cR: 1, blush: 0.9 }

export const SPLASH_CSS = `
.splash{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#fff8ec;color:#2b1b3d;font:800 18px/1.4 system-ui,sans-serif;text-align:center;opacity:0;animation:sp-in .2s .15s forwards}
.splash>div{width:210px;height:194px;animation:sp-bob 1.1s infinite;transform-origin:50% 95%}
.splash p{margin:0;font-weight:600;font-size:15px;opacity:0;animation:sp-in .3s 5s forwards}
.splash [data-arm=R],.splash [data-name=mouth]{transform-box:fill-box}
.splash [data-arm=R]{transform-origin:0 69%;animation:sp-arm 1.1s ease-in-out infinite}
.splash [data-name=mouth]{transform-origin:50% 40%;animation:sp-chew 2.2s ease-in-out infinite}
.splash [data-name=face]{animation:sp-look 2.2s ease-in-out infinite}
@keyframes sp-in{to{opacity:1}}
@keyframes sp-bob{0%,100%{transform:scale(1.03,.96)}50%{transform:scale(.98,1.03) translateY(-3px)}}
@keyframes sp-arm{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(13deg)}}
@keyframes sp-chew{0%,30%,100%{transform:none}42%,62%{transform:scale(.82,.4)}52%,72%{transform:scale(.95,.75)}84%{transform:scale(1.08,1.08)}}
@keyframes sp-look{0%,100%{transform:none}40%{transform:translate(2px,1px)}70%{transform:translate(-1px,-1px)}}
@media (prefers-color-scheme:dark){.splash{background:#191026;color:#fbf4ff}}
@media (prefers-reduced-motion:reduce){.splash>div,.splash>div *{animation:none!important}}
`
