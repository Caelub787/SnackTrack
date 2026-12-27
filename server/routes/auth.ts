import { and, eq, ne, or } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { APP_NAME } from '../../shared/config.ts'
import type { Me } from '../../shared/types.ts'
import { db, schema as s } from '../db/index.ts'
import { aiReady, emailReady, env, googleReady } from '../env.ts'
import { disconnect } from '../health/google.ts'
import { toPerson } from '../lib/access.ts'
import * as A from '../lib/auth.ts'
import { csrfFor } from '../lib/crypto.ts'
import { sendEmail } from '../lib/email.ts'
import { badRequest, HttpError } from '../lib/errors.ts'
import { clientIp, clearLimit, limit } from '../lib/limits.ts'
import { email, parse, password, txt, zone } from '../lib/validate.ts'
import { leaveAllFamilies } from './families.ts'

const MIN = 60_000

async function sendVerify(userId: string, to: string) {
  if (!emailReady()) return false
  const token = await A.createToken(userId, 'verify')
  return sendEmail(to, `Confirm your email for ${APP_NAME}`, ['Tap the button to confirm your email. The link works for 48 hours.'], { text: 'Confirm my email', url: A.linkFor('verify', token) })
}

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/signup', async (req, reply) => {
    limit(`signup:${clientIp(req)}`, 10, 60 * MIN)
    const b = parse(z.object({ email, password, name: txt(40), timeZone: zone }), req.body)
    const [old] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, b.email))
    if (old) throw new HttpError(409, 'email_taken', 'That email already has an account. Try signing in.')
    const passwordHash = await A.hashPassword(b.password)
    const userId = await db
      .transaction(async (tx) => {
        const [u] = await tx.insert(s.users).values({ email: b.email, passwordHash }).returning({ id: s.users.id })
        const [p] = await tx.insert(s.people).values({ userId: u!.id, name: b.name, timeZone: b.timeZone, color: Math.floor(Math.random() * 6) }).returning({ id: s.people.id })
        await tx.insert(s.goals).values({ personId: p!.id })
        return u!.id
      })
      .catch((e: any) => {
        if ((e?.cause?.code ?? e?.code) === '23505') throw new HttpError(409, 'email_taken', 'That email already has an account. Try signing in.')
        throw e
      })
    await A.startSession(reply, userId)
    await sendVerify(userId, b.email)
    return { ok: true }
  })

  app.post('/api/auth/login', async (req, reply) => {
    limit(`login:${clientIp(req)}`, 30, 15 * MIN)
    const b = parse(z.object({ email, password: z.string().min(1).max(200) }), req.body)
    limit(`login:${b.email}`, 10, 15 * MIN)
    const [u] = await db.select().from(s.users).where(eq(s.users.email, b.email))
    if (!(await A.checkPassword(u?.passwordHash, b.password))) throw new HttpError(401, 'bad_login', 'That email and password do not match.')
    clearLimit(`login:${b.email}`)
    await A.startSession(reply, u!.id)
    return { ok: true }
  })

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.auth) await db.delete(s.sessions).where(eq(s.sessions.id, req.auth.sessionId))
    A.clearCookie(reply)
    return { ok: true }
  })

  app.post('/api/auth/verify', async (req) => {
    limit(`verify:${clientIp(req)}`, 30, 15 * MIN)
    const { token } = parse(z.object({ token: z.string().min(20).max(100) }), req.body)
    const userId = await A.useToken(token, 'verify')
    if (!userId) throw badRequest('That link is old or was already used. You can send a new one from Settings.', 'bad_token')
    await A.markVerified(userId)
    return { ok: true }
  })

  app.post('/api/auth/resend', async (req) => {
    const u = A.requireUser(req)
    limit(`resend:${u.id}`, 4, 60 * MIN)
    if (u.verified) return { sent: false }
    return { sent: await sendVerify(u.id, u.email) }
  })

  app.post('/api/auth/forgot', async (req) => {
    limit(`forgot:${clientIp(req)}`, 10, 60 * MIN)
    const b = parse(z.object({ email }), req.body)
    limit(`forgot:${b.email}`, 4, 60 * MIN)
    if (emailReady()) {
      const [u] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, b.email))
      if (u) {
        const token = await A.createToken(u.id, 'reset')
        // Not awaited, so the answer takes the same time for every email.
        void sendEmail(b.email, `Reset your ${APP_NAME} password`, ['Tap the button to pick a new password. The link works once and lasts 1 hour.', 'If you did not ask for this, you can ignore it.'], {
          text: 'Pick a new password',
          url: A.linkFor('reset', token),
        })
      }
    }
    return { ok: true, emailReady: emailReady() }
  })

  app.post('/api/auth/reset', async (req, reply) => {
    limit(`reset:${clientIp(req)}`, 20, 60 * MIN)
    const b = parse(z.object({ token: z.string().min(20).max(100), password }), req.body)
    const passwordHash = await A.hashPassword(b.password)
    const userId = await db.transaction(async (tx) => {
      const id = await A.useToken(b.token, 'reset', tx)
      if (!id) return null
      await tx.update(s.users).set({ passwordHash }).where(eq(s.users.id, id))
      await tx.delete(s.sessions).where(eq(s.sessions.userId, id))
      return id
    })
    if (!userId) throw badRequest('That link is old or was already used. Ask for a new one.', 'bad_token')
    await A.startSession(reply, userId)
    return { ok: true }
  })

  app.post('/api/auth/password', async (req) => {
    const u = A.requireUser(req)
    limit(`password:${u.id}`, 8, 15 * MIN)
    const b = parse(z.object({ current: z.string().max(200), password }), req.body)
    const [row] = await db.select({ h: s.users.passwordHash }).from(s.users).where(eq(s.users.id, u.id))
    if (!(await A.checkPassword(row?.h, b.current))) throw badRequest('Your current password is not right.')
    await db.update(s.users).set({ passwordHash: await A.hashPassword(b.password) }).where(eq(s.users.id, u.id))
    await db.delete(s.sessions).where(and(eq(s.sessions.userId, u.id), ne(s.sessions.id, u.sessionId)))
    return { ok: true }
  })

  app.get('/api/me', async (req): Promise<Me> => {
    const u = A.requireUser(req)
    const [rows, fams] = await Promise.all([
      db.select().from(s.people).where(eq(s.people.userId, u.id)),
      db
        .select({ id: s.families.id, name: s.families.name, ownerId: s.families.ownerId })
        .from(s.familyMembers)
        .innerJoin(s.families, eq(s.families.id, s.familyMembers.familyId))
        .where(eq(s.familyMembers.personId, u.personId))
        .orderBy(s.familyMembers.joinedAt),
    ])
    const managed = await db.select().from(s.people).where(eq(s.people.managedBy, u.id)).orderBy(s.people.createdAt)
    return {
      aiReady: aiReady(),
      googleReady: googleReady(),
      user: { id: u.id, email: u.email, verified: u.verified, isAdmin: u.isAdmin },
      csrf: csrfFor(u.sessionId),
      person: toPerson(rows[0]!, u),
      managed: managed.map((p) => toPerson(p, u)),
      families: fams.map((f) => ({ id: f.id, name: f.name, isOwner: f.ownerId === u.id })),
      emailReady: emailReady(),
    }
  })

  app.get('/api/export', async (req, reply) => {
    const u = A.requireUser(req)
    limit(`export:${u.id}`, 10, 60 * MIN)
    const people = [...(await db.select().from(s.people).where(eq(s.people.userId, u.id))), ...(await db.select().from(s.people).where(eq(s.people.managedBy, u.id)))]
    const out = []
    for (const p of people) {
      const own = <T extends { personId: any }>(t: T) => eq(t.personId, p.id)
      out.push({
        profile: p,
        goals: (await db.select().from(s.goals).where(own(s.goals)))[0] ?? null,
        diary: await db.select().from(s.entries).where(own(s.entries)).orderBy(s.entries.date),
        mealPlan: await db.select().from(s.plans).where(own(s.plans)).orderBy(s.plans.date),
        groceries: await db.select().from(s.groceries).where(own(s.groceries)),
        water: await db.select().from(s.waterLogs).where(own(s.waterLogs)),
        notes: await db.select().from(s.dayNotes).where(own(s.dayNotes)),
        weights: await db.select().from(s.weights).where(own(s.weights)),
        favorites: await db.select().from(s.favorites).where(own(s.favorites)),
        zeroPointList: await db.select().from(s.zeroFoods).where(own(s.zeroFoods)),
      })
    }
    const data = {
      app: APP_NAME,
      exportedAt: new Date().toISOString(),
      account: { email: u.email },
      people: out,
      recipes: await db.select().from(s.recipes).where(eq(s.recipes.userId, u.id)),
      myFoods: await db.select().from(s.privateFoods).where(eq(s.privateFoods.userId, u.id)),
      sharedProductEdits: await db.select().from(s.productVersions).where(eq(s.productVersions.userId, u.id)),
      families: await db
        .select({ name: s.families.name, joinedAt: s.familyMembers.joinedAt })
        .from(s.familyMembers)
        .innerJoin(s.families, eq(s.families.id, s.familyMembers.familyId))
        .where(eq(s.familyMembers.personId, u.personId)),
    }
    reply.header('content-disposition', `attachment; filename="${APP_NAME.toLowerCase()}-data.json"`)
    return reply.type('application/json').send(JSON.stringify(data, null, 2))
  })

  app.post('/api/account/delete', async (req, reply) => {
    const u = A.requireUser(req)
    limit(`delete:${u.id}`, 8, 15 * MIN)
    const b = parse(z.object({ password: z.string().max(200) }), req.body)
    const [row] = await db.select({ h: s.users.passwordHash }).from(s.users).where(eq(s.users.id, u.id))
    if (!(await A.checkPassword(row?.h, b.password))) throw badRequest('That password is not right.')
    const mine = await db.select({ id: s.people.id }).from(s.people).where(or(eq(s.people.userId, u.id), eq(s.people.managedBy, u.id)))
    await disconnect(mine.map((p) => p.id))
    await db.transaction(async (tx) => {
      await leaveAllFamilies(tx, u.id)
      // Shared products stay. The database clears this person's id from them.
      await tx.delete(s.users).where(eq(s.users.id, u.id))
    })
    A.clearCookie(reply)
    return { ok: true }
  })

  app.get('/api/config', async () => ({ emailReady: emailReady(), contactEmail: env.contactEmail }))
}
