import type { FastifyRequest } from 'fastify'
import { HttpError } from './errors.ts'

/** Render sits behind Cloudflare, which sets this header itself. X-Forwarded-For can start with something the caller made up. */
export const clientIp = (req: FastifyRequest) => String(req.headers['cf-connecting-ip'] ?? req.ip)

/** Small in memory counters. There is only one server, so this is enough. */
const hits = new Map<string, { n: number; reset: number }>()

export function limit(key: string, max: number, windowMs: number, text = 'Too many tries. Please wait a few minutes and try again.') {
  const now = Date.now()
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
  const h = hits.get(key)
  if (!h || h.reset < now) {
    hits.set(key, { n: 1, reset: now + windowMs })
    return
  }
  if (++h.n > max) throw new HttpError(429, 'slow_down', text)
}
export const clearLimit = (key: string) => hits.delete(key)
export const clearAllLimits = () => hits.clear()
