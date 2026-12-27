import { existsSync } from 'node:fs'
import path from 'node:path'
import compress from '@fastify/compress'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import serveStatic from '@fastify/static'
import { sql } from 'drizzle-orm'
import Fastify from 'fastify'
import { db, schema as s } from './db/index.ts'
import { env } from './env.ts'
import { checkCsrf, checkOrigin, loadAuth } from './lib/auth.ts'
import { HttpError } from './lib/errors.ts'
import { adminRoutes } from './routes/admin.ts'
import { clientIp } from './lib/limits.ts'
import { authRoutes } from './routes/auth.ts'
import { familyRoutes } from './routes/families.ts'
import { foodRoutes } from './routes/foods.ts'
import { healthRoutes } from './routes/health.ts'
import { peopleRoutes } from './routes/people.ts'
import { photoRoutes } from './routes/photos.ts'
import { planRoutes } from './routes/plans.ts'

/** These work without a session, so they have no CSRF token. The origin check covers them. */
const PUBLIC = new Set(['/api/auth/signup', '/api/auth/login', '/api/auth/verify', '/api/auth/forgot', '/api/auth/reset'])

export async function buildApp(opts: { webDir?: string; quiet?: boolean } = {}) {
  const app = Fastify({ trustProxy: true, bodyLimit: 512 * 1024, logger: opts.quiet ? false : { level: 'warn' }, routerOptions: { maxParamLength: 200 } })

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        // The barcode reader is WebAssembly.
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Product pictures load straight from Open Food Facts.
        imgSrc: ["'self'", 'data:', 'blob:', 'https://images.openfoodfacts.org'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'", new URL(env.offUrl).origin],
        mediaSrc: ["'self'", 'blob:'],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: env.isProd ? { maxAge: 31536000 } : false,
  })
  await app.register(cookie)
  await app.register(compress, { global: true, threshold: 1024 })
  await app.register(rateLimit, {
    global: true,
    max: 400,
    timeWindow: '1 minute',
    keyGenerator: clientIp,
    allowList: (req) => !req.url.startsWith('/api/') || req.url === '/api/health',
    errorResponseBuilder: () => new HttpError(429, 'slow_down', 'Too many requests. Please wait a minute.'),
  })

  app.decorateRequest('auth', null)
  app.addHook('onRequest', async (_req, reply) => {
    reply.header('permissions-policy', 'camera=(self), microphone=(), geolocation=(), payment=()')
  })
  app.addHook('preHandler', async (req, reply) => {
    if (!req.url.startsWith('/api/') || req.url === '/api/health') return
    reply.header('cache-control', 'no-store')
    const changes = req.method !== 'GET' && req.method !== 'HEAD'
    if (changes) checkOrigin(req)
    req.auth = await loadAuth(req)
    if (changes && req.auth && !PUBLIC.has(req.url.split('?')[0]!)) checkCsrf(req, req.auth)
  })

  app.setErrorHandler(async (err: any, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.code, message: err.message })
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: 'bad_request', message: 'That request could not be read.' })
    const route = `${req.method} ${req.routeOptions.url ?? 'unknown'}`
    // Only the kind of error is kept. Database messages can hold what a person typed.
    const code = err.cause?.code ?? err.code
    const note = `${err.name ?? 'Error'}${code ? ` ${code}` : ''}`
    req.log.error({ route, note, at: String(err.stack ?? '').split('\n').find((l) => l.includes('/server/'))?.trim() }, 'request failed')
    const down = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', '57P01', '08006'].includes(code) || /timeout exceeded when trying to connect/.test(`${err.message} ${err.cause?.message}`)
    if (!down) {
      await db.insert(s.errorLog).values({ route, message: note.slice(0, 200) }).catch(() => {})
      await db.execute(sql`delete from error_log where id in (select id from error_log order by at desc offset 500)`).catch(() => {})
    }
    return reply.status(down ? 503 : 500).send({ error: down ? 'database_down' : 'server_error', message: down ? 'The database is waking up. Please try again in a moment.' : 'Something broke on our side. Please try again.' })
  })

  // Never touches the database, so Neon can sleep.
  app.get('/api/health', async () => ({ ok: true }))
  await app.register(authRoutes)
  await app.register(peopleRoutes)
  await app.register(familyRoutes)
  await app.register(foodRoutes)
  await app.register(photoRoutes)
  await app.register(planRoutes)
  await app.register(healthRoutes)
  await app.register(adminRoutes)

  const web = opts.webDir ?? path.resolve('dist/web')
  const hasWeb = existsSync(path.join(web, 'index.html'))
  if (hasWeb) {
    await app.register(serveStatic, {
      root: web,
      cacheControl: false,
      setHeaders: (res, file) => {
        const forever = file.includes(`${path.sep}assets${path.sep}`)
        res.header('cache-control', forever ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
  }
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'not_found', message: 'That was not found.' })
    // The web app shows its own 404 page.
    if (hasWeb && req.method === 'GET' && !/\.[a-z0-9]{2,5}($|\?)/i.test(req.url)) return reply.header('cache-control', 'no-cache').sendFile('index.html')
    return reply.status(404).send('Not found')
  })
  return app
}
