import path from 'node:path'
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { defineConfig, type Plugin } from 'vite'
import { ChipSvg } from './web/src/chip/ChipSvg.tsx'
import { SPLASH_CSS, SPLASH_POSE, splashHtml } from './web/src/chip/splash.ts'
import { APP_NAME } from './shared/config.ts'

/** Draws the first loading scene into the page, so Chip moves before any of our code has loaded. */
const splash = (): Plugin => ({
  name: 'splash',
  transformIndexHtml: {
    // After Vite, which would take the style out.
    order: 'post',
    handler: (html) =>
    html
      .replaceAll('%APP%', APP_NAME)
      .replace('<!--splash-style-->', `<style>${SPLASH_CSS}</style>`)
      .replace('<!--splash-->', splashHtml(APP_NAME, renderToStaticMarkup(createElement(ChipSvg, { pose: SPLASH_POSE, props: {}, id: 'splash' })))),
  },
})

/** Lists the built files for the service worker, so the app opens without a connection. */
const workerFiles = (): Plugin => ({
  name: 'worker-files',
  apply: 'build',
  generateBundle(_o, bundle) {
    const files = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !/\.(map|wasm)$/.test(f) && !/(cyrillic|vietnamese|latin-ext)/.test(f))
    this.emitFile({ type: 'asset', fileName: 'assets-list.json', source: JSON.stringify(files.map((f) => `/${f}`)) })
  },
})

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwind(), splash(), workerFiles()],
  resolve: { alias: { '@shared': path.resolve('shared') } },
  build: { outDir: '../dist/web', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0 },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
})
