/** Makes one page with every Chip animation. Use: node tests/tools/gallery.mjs out.html */
import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const logo = `data:image/svg+xml;base64,${readFileSync('web/public/favicon.svg').toString('base64')}`
const r = await build({ entryPoints: ['tests/tools/gallery.tsx'], bundle: true, write: false, minify: true, format: 'iife', jsx: 'automatic', charset: 'utf8', define: { LOGO: JSON.stringify(logo), 'process.env.NODE_ENV': '"production"' } })
const js = r.outputFiles[0].text.replaceAll('</script', '<\\/script')
writeFileSync(
  process.argv[2],
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Chip animations</title>
<meta name="claude:search" content="A gallery of every animation of Chip, the SnackTrack mascot, a purple bag of chips with a face, arms and legs. A switch at the top shows him in turquoise too. Tap an animation to see it big, or step through them with Back and Next. Also shows the still logo at small sizes.">
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lilita+One&family=Nunito:wght@500;700;800&display=swap">
<style>
:root{color-scheme:light;--main:#6a35d9;--edge:#4a1fa6}*{box-sizing:border-box;min-width:0}
body{margin:0;background:#fff8ec;color:#2b1b3d;font:600 16px/1.45 Nunito,system-ui,sans-serif;overflow-x:clip}
h1,h2,.bar b,.grid b{font-family:"Lilita One",Nunito,sans-serif;font-weight:400;line-height:1.1;margin:0}
header{background:#fbeed7;display:grid;grid-template-columns:auto 1fr;column-gap:14px;align-items:center;padding:20px max(16px,calc(50vw - 600px)) 0}
.looks{grid-column:1/-1;display:flex;gap:10px;margin-top:14px}
.looks button{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 16px 0 10px;border:3px solid #efdfc3;border-radius:999px;background:#fff;color:inherit;font:800 16px Nunito,sans-serif;cursor:pointer}
.looks button[aria-pressed=true]{border-color:var(--main)}.looks i{width:22px;height:22px;border-radius:50%;border:2.5px solid #2b1b3d}
header img{grid-row:span 2}h1{font-size:40px}header p{margin:0}
.stage{background:#fbeed7;padding:min(90px,17vw) 16px 20px}
.big{display:grid;place-items:center;min-height:min(370px,65vw)}
.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:560px;margin:14px auto 0;text-align:center}
.bar b{display:block;font-size:26px}
.bar button{min-height:52px;padding:0 20px;border:0;border-radius:18px;background:var(--main);color:#fff;font:800 17px Nunito,sans-serif;box-shadow:0 4px 0 var(--edge);cursor:pointer}
.bar button:active{transform:translateY(3px);box-shadow:none}
.note{margin:16px;padding:14px;border-radius:16px;background:#ffe7ad;text-align:center}
main{max-width:1232px;margin:0 auto;padding:10px 16px 60px}main>section{margin-top:30px}h2{font-size:28px}main p{margin:2px 0 12px;color:#5d4c6f}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(156px,1fr));gap:12px}
.grid button{display:flex;flex-direction:column;align-items:center;gap:2px;padding:40px 6px 14px;border:3px solid transparent;border-radius:24px;background:#fff;color:inherit;font:inherit;cursor:pointer;overflow:hidden}
.grid button[aria-pressed=true]{border-color:var(--main)}.grid b{font-size:18px;margin-top:8px;text-align:center}.grid span{font-size:14px;color:#5d4c6f}
.logos{display:flex;flex-wrap:wrap;align-items:end;gap:28px}figure{margin:0;text-align:center}figcaption{font-size:14px}
:focus-visible{outline:3px solid #2b1b3d;outline-offset:3px}
</style></head><body><div id="root"></div><script>${js}</script></body></html>`,
)
