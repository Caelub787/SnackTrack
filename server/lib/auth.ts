import { hash, verify } from '@node-rs/argon2'
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { LIMITS } from '../../shared/config.ts'
import { db, schema as s, type Db } from '../db/index.ts'
import { env } from '../env.ts'
import { csrfFor, newToken, safeEqual, sha256 } from './crypto.ts'
import { HttpError } from './errors.ts'

export const COOKIE = env.isProd ? '__Host-snacktrack' : 'snacktrack'

// The library default is Argon2id. These are the OWASP numbers and fit in Render's small memory.
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 }
export const hashPassword = (p: string) => hash(p, ARGON)
let dummy: Promise<string> | null = null
/** Takes the same time whether or not the account exists. */
export async function checkPassword(stored: string | undefined, password: string) {
  dummy ??= hashPassword('nobody has this password')
  const ok = await verify(stored ?? (await dummy), password)
  return ok && stored !== undefined
}

export interface AuthUser {
  id: string
  email: string
  isAdmin: boolean
  verified: boolean
  personId: string
  sessionId: string
}
declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthUser | null
  }
}

export async function startSession(reply: FastifyReply, userId: string) {
  const token = newToken()
  const expiresAt = new Date(Date.now() + LIMITS.sessionDays * 864e5)
  await db.insert(s.sessions).values({ id: sha256(token), userId, expiresAt })
  await db.delete(s.sessions).where(and(eq(s.sessions.userId, userId), lt(s.sessions.expiresAt, new Date())))
  reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, secure: env.isProd, sameSite: 'lax', expires: expiresAt })
}
export function clearCookie(reply: FastifyReply) {
  reply.clearCookie(COOKIE, { path: '/', httpOnly: true, secure: env.isProd, sameSite: 'lax' })
}

export async function loadAuth(req: FastifyRequest): Promise<AuthUser | null> {
  const token = req.cookies[COOKIE]
  if (!token) return null
  const sessionId = sha256(token)
  const [row] = await db
    .select({ id: s.users.id, email: s.users.email, isAdmin: s.users.isAdmin, v: s.users.emailVerifiedAt, personId: s.people.id })
    .from(s.sessions)
    .innerJoin(s.users, eq(s.users.id, s.sessions.userId))
    .innerJoin(s.people, eq(s.people.userId, s.users.id))
    .where(and(eq(s.sessions.id, sessionId), gt(s.sessions.expiresAt, new Date())))
  if (!row) return null
  return { id: row.id, email: row.email, isAdmin: row.isAdmin, verified: !!row.v, personId: row.personId, sessionId }
}

export function requireUser(req: FastifyRequest): AuthUser {
  if (!req.auth) throw new HttpError(401, 'signed_out', 'Please sign in.')
  return req.auth
}
export function requireAdmin(req: FastifyRequest): AuthUser {
  const u = requireUser(req)
  if (!u.isAdmin) throw new HttpError(403, 'forbidden', 'Only the admin can do that.')
  return u
}

export function checkOrigin(req: FastifyRequest) {
  const origin = req.headers.origin
  if (!origin) return
  let host: string
  try {
    host = new URL(origin).host
  } catch {
    throw new HttpError(403, 'bad_origin', 'That request came from another site.')
  }
  if (host !== req.headers.host && host !== new URL(env.appUrl).host) throw new HttpError(403, 'bad_origin', 'That request came from another site.')
}
export function checkCsrf(req: FastifyRequest, auth: AuthUser) {
  const sent = req.headers['x-csrf-token']
  if (typeof sent !== 'string' || !safeEqual(sent, csrfFor(auth.sessionId))) throw new HttpError(403, 'csrf', 'Please reload the page and try again.')
}

export async function createToken(userId: string, kind: 'verify' | 'reset', conn: Db = db) {
  const token = newToken()
  const ms = kind === 'reset' ? LIMITS.resetMinutes * 6e4 : LIMITS.verifyHours * 36e5
  // Only the newest link of each kind works.
  await conn.delete(s.tokens).where(and(eq(s.tokens.userId, userId), eq(s.tokens.kind, kind)))
  await conn.insert(s.tokens).values({ hash: sha256(token), userId, kind, expiresAt: new Date(Date.now() + ms) })
  return token
}
/** Marks the link as used in one step, so it can never work twice. */
export async function useToken(token: string, kind: 'verify' | 'reset', conn: Db = db): Promise<string | null> {
  const [row] = await conn
    .update(s.tokens)
    .set({ usedAt: new Date() })
    .where(and(eq(s.tokens.hash, sha256(token)), eq(s.tokens.kind, kind), isNull(s.tokens.usedAt), gt(s.tokens.expiresAt, new Date())))
    .returning({ userId: s.tokens.userId })
  return row?.userId ?? null
}
/** The secret part sits after the # so it never reaches server logs. */
export const linkFor = (kind: 'verify' | 'reset', token: string) => `${env.appUrl}/${kind === 'reset' ? 'reset' : 'verify'}#${token}`

export async function markVerified(userId: string, conn: Db = db) {
  await conn
    .update(s.users)
    .set({ emailVerifiedAt: sql`coalesce(${s.users.emailVerifiedAt}, now())`, ...(env.adminEmail ? { isAdmin: sql`${s.users.isAdmin} or ${s.users.email} = ${env.adminEmail}` } : {}) })
    .where(eq(s.users.id, userId))
}
