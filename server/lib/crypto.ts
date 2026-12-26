import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { env } from '../env.ts'

export const newToken = () => randomBytes(32).toString('base64url')
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const csrfFor = (sessionId: string) => createHmac('sha256', env.sessionSecret).update(`csrf:${sessionId}`).digest('base64url')
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
/** Easy to read out loud. No 0, O, 1, I or L. */
export function newCode(len = 8) {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  return Array.from({ length: len }, () => abc[randomInt(abc.length)]).join('')
}
