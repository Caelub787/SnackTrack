/* Keeps the app itself on the phone. Food and diary data never go in here. */
const SHELL = 'shell-v2'
const STATIC = ['/', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png']

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const c = await caches.open(SHELL)
      const files = await (await fetch('/assets-list.json', { cache: 'no-store' })).json()
      const have = new Set((await c.keys()).map((r) => new URL(r.url).pathname))
      await c.addAll([...STATIC.map((u) => new Request(u, { cache: 'reload' })), ...files.filter((f) => !have.has(f))])
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== SHELL) await caches.delete(k)
      await self.clients.claim()
    })(),
  )
})

/** Gets the newest page in the background, with the files it needs, and drops old ones. */
async function refresh() {
  const c = await caches.open(SHELL)
  const page = await fetch('/', { cache: 'no-store' })
  // A sleeping server can answer with a waiting page. Only our own page is kept.
  const html = page.ok ? await page.clone().text() : ''
  if (!html.includes('id="root"')) return
  const old = await (await c.match('/'))?.text()
  if (old === html) return
  const list = await fetch('/assets-list.json', { cache: 'no-store' })
  if (!list.ok) return
  const files = await list.json()
  const have = new Set((await c.keys()).map((r) => new URL(r.url).pathname))
  await c.addAll(files.filter((f) => !have.has(f)))
  // The logo and icons keep their names when they change, so they are fetched again with each new version.
  await c.addAll(STATIC.filter((u) => u !== '/').map((u) => new Request(u, { cache: 'reload' })))
  await c.put('/', page)
  // The files of the version that is open now are kept until the next change.
  const keep = new Set([...STATIC, ...files, ...(old?.match(/\/assets\/[\w.-]+/g) ?? [])])
  for (const r of await c.keys()) {
    const p = new URL(r.url).pathname
    if (!keep.has(p) && !p.endsWith('.wasm') && Date.now() - Date.parse((await c.match(r)).headers.get('date') ?? 0) > 7 * 864e5) await c.delete(r)
  }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (e.request.mode === 'navigate') {
    // Opens from the phone right away, then looks for a newer version.
    e.respondWith(
      caches.match('/').then((hit) => {
        if (!hit) return fetch(e.request)
        e.waitUntil(refresh().catch(() => {}))
        return hit
      }),
    )
    return
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(
      (hit) =>
        hit ??
        fetch(e.request).then((r) => {
          if (r.ok && url.pathname.startsWith('/assets/')) {
            const copy = r.clone()
            e.waitUntil(caches.open(SHELL).then((c) => c.put(e.request, copy)))
          }
          return r
        }),
    ),
  )
})
