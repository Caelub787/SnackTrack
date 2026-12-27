import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { env } from '../env.ts'

/** Locks text before it goes in the database. `owner` ties it to one row, so it cannot be moved to another. */
const key = () => Buffer.from(hkdfSync('sha256', env.sessionSecret, '', 'snacktrack stored tokens', 32))

export function lock(text: string, owner: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv).setAAD(Buffer.from(owner))
  return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64url')
}
/** Null when it was changed, or SESSION_SECRET is not the same any more. */
export function unlock(locked: string, owner: string): string | null {
  try {
    const b = Buffer.from(locked, 'base64url')
    const d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(owner))
    d.setAuthTag(b.subarray(-16))
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}
