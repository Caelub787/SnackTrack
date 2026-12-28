import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { LIMITS } from '../../shared/config.ts'
import { todayIn } from '../../shared/dates.ts'
import { SHARE_ALL } from '../../shared/sharing.ts'
import type { FamilyDetail, FamilyMemberCard } from '../../shared/types.ts'
import { db, schema as s, type Db } from '../db/index.ts'
import { familyAccess, getAccess, isMine, photoFor, requireFamily, viewGoals } from '../lib/access.ts'
import { requireUser } from '../lib/auth.ts'
import { newCode } from '../lib/crypto.ts'
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.ts'
import { clientIp, limit } from '../lib/limits.ts'
import { parse, txt, uuid } from '../lib/validate.ts'

/** Takes a user, and the profiles they look after, out of a family. Hands over or removes the family if needed. */
async function leaveFamily(tx: Db, familyId: string, userId: string) {
  const theirs = await tx.select({ id: s.people.id }).from(s.people).where(sql`${s.people.userId} = ${userId} or ${s.people.managedBy} = ${userId}`)
  if (theirs.length)
    await tx.delete(s.familyMembers).where(and(eq(s.familyMembers.familyId, familyId), inArray(s.familyMembers.personId, theirs.map((t) => t.id))))
  await tx.update(s.recipes).set({ familyId: null }).where(and(eq(s.recipes.familyId, familyId), eq(s.recipes.userId, userId)))
  const [f] = await tx.select().from(s.families).where(eq(s.families.id, familyId))
  if (f?.ownerId !== userId) return
  const [next] = await tx
    .select({ userId: s.people.userId })
    .from(s.familyMembers)
    .innerJoin(s.people, eq(s.people.id, s.familyMembers.personId))
    .where(and(eq(s.familyMembers.familyId, familyId), sql`${s.people.userId} is not null`))
    .orderBy(asc(s.familyMembers.joinedAt))
    .limit(1)
  if (next?.userId) await tx.update(s.families).set({ ownerId: next.userId }).where(eq(s.families.id, familyId))
  else await tx.delete(s.families).where(eq(s.families.id, familyId))
}
export async function leaveAllFamilies(tx: Db, userId: string) {
  const list = await tx
    .select({ id: s.familyMembers.familyId })
    .from(s.familyMembers)
    .innerJoin(s.people, eq(s.people.id, s.familyMembers.personId))
    .where(eq(s.people.userId, userId))
  for (const f of list) await leaveFamily(tx, f.id, userId)
}

async function findInvite(code: string) {
  const [i] = await db
    .select({ familyId: s.families.id, name: s.families.name })
    .from(s.familyInvites)
    .innerJoin(s.families, eq(s.families.id, s.familyInvites.familyId))
    .where(and(eq(s.familyInvites.code, code), isNull(s.familyInvites.revokedAt), gt(s.familyInvites.expiresAt, new Date())))
  if (!i) throw new HttpError(404, 'bad_invite', 'That invite does not work. It may be old or turned off. Ask for a new one.')
  return i
}
const codeParam = z.object({ code: z.string().transform((c) => c.toUpperCase().replace(/[^A-Z0-9]/g, '')).pipe(z.string().min(6).max(12)) })
const idParam = z.object({ id: uuid })

export async function familyRoutes(app: FastifyInstance) {
  app.post('/api/families', async (req) => {
    const u = requireUser(req)
    const b = parse(z.object({ name: txt(40) }), req.body)
    await checkRoom(u.personId)
    return db.transaction(async (tx) => {
      const [f] = await tx.insert(s.families).values({ name: b.name, ownerId: u.id }).returning()
      await tx.insert(s.familyMembers).values({ familyId: f!.id, personId: u.personId })
      return { id: f!.id }
    })
  })

  app.get('/api/families/:id', async (req): Promise<FamilyDetail> => {
    const u = requireUser(req)
    const { id } = parse(idParam, req.params)
    const f = await requireFamily(u, id)
    const rows = await db
      .select({ p: s.people, g: s.goals })
      .from(s.familyMembers)
      .innerJoin(s.people, eq(s.people.id, s.familyMembers.personId))
      .innerJoin(s.goals, eq(s.goals.personId, s.people.id))
      .where(eq(s.familyMembers.familyId, id))
      .orderBy(asc(s.familyMembers.joinedAt))
    const today = new Map(rows.map((r) => [r.p.id, todayIn(r.p.timeZone)]))
    const ids = rows.map((r) => r.p.id)
    const days = [...new Set(today.values())]
    const [eaten, water] = await Promise.all([
      db
        .select({ personId: s.entries.personId, date: s.entries.date, calories: sql<number | null>`sum((${s.entries.nutrients} ->> 'calories')::float8)`, points: sql<number | null>`sum(${s.entries.points})::int` })
        .from(s.entries)
        .where(and(inArray(s.entries.personId, ids), inArray(s.entries.date, days), isNull(s.entries.deletedAt)))
        .groupBy(s.entries.personId, s.entries.date),
      db
        .select({ personId: s.waterLogs.personId, date: s.waterLogs.date, ml: sql<number>`sum(${s.waterLogs.ml})::int` })
        .from(s.waterLogs)
        .where(and(inArray(s.waterLogs.personId, ids), inArray(s.waterLogs.date, days)))
        .groupBy(s.waterLogs.personId, s.waterLogs.date),
    ])
    const members = rows.map(({ p, g }): FamilyMemberCard => {
      const mine = isMine(u, p)
      const see = mine ? { manage: true, log: true, ...SHARE_ALL } : familyAccess(p)
      const t = today.get(p.id)!
      const e = eaten.find((x) => x.personId === p.id && x.date === t)
      const view = viewGoals(g, p, see)
      return {
        personId: p.id,
        name: p.name,
        color: p.color,
        photo: photoFor(see, p),
        managed: p.managedBy !== null,
        isOwner: p.userId === f.ownerId,
        isMe: p.userId === u.id,
        mine,
        today: t,
        calories: see.calories ? (e?.calories ?? 0) : null,
        points: see.points ? (e?.points ?? 0) : null,
        dailyCalories: view.goals.dailyCalories,
        dailyPoints: view.goals.dailyPoints,
        waterMl: see.water ? Math.max(0, water.find((x) => x.personId === p.id && x.date === t)?.ml ?? 0) : null,
        waterGoalMl: view.goals.waterMl || null,
        protected: view.protected,
        diet: view.goals.diet,
        allergens: view.goals.allergens,
        customIngredients: view.goals.customIngredients,
      }
    })
    const invites = await db
      .select({ id: s.familyInvites.id, code: s.familyInvites.code, expiresAt: s.familyInvites.expiresAt })
      .from(s.familyInvites)
      .where(and(eq(s.familyInvites.familyId, id), isNull(s.familyInvites.revokedAt), gt(s.familyInvites.expiresAt, new Date())))
      .orderBy(asc(s.familyInvites.createdAt))
    return { id: f.id, name: f.name, isOwner: f.isOwner, members, invites: invites.map((i) => ({ ...i, expiresAt: i.expiresAt.toISOString() })) }
  })

  app.patch('/api/families/:id', async (req) => {
    const u = requireUser(req)
    const f = await requireFamily(u, parse(idParam, req.params).id)
    if (!f.isOwner) throw forbidden('Only the owner can rename the family.')
    await db.update(s.families).set({ name: parse(z.object({ name: txt(40) }), req.body).name }).where(eq(s.families.id, f.id))
    return { ok: true }
  })

  app.post('/api/families/:id/invites', async (req) => {
    const u = requireUser(req)
    const f = await requireFamily(u, parse(idParam, req.params).id)
    limit(`invite:${u.id}`, 20, 36e5)
    const [i] = await db
      .insert(s.familyInvites)
      .values({ familyId: f.id, code: newCode(), createdBy: u.id, expiresAt: new Date(Date.now() + LIMITS.inviteDays * 864e5) })
      .returning()
    return { id: i!.id, code: i!.code, expiresAt: i!.expiresAt.toISOString() }
  })
  app.delete('/api/families/:id/invites/:inviteId', async (req) => {
    const u = requireUser(req)
    const p = parse(z.object({ id: uuid, inviteId: uuid }), req.params)
    const f = await requireFamily(u, p.id)
    await db.update(s.familyInvites).set({ revokedAt: new Date() }).where(and(eq(s.familyInvites.id, p.inviteId), eq(s.familyInvites.familyId, f.id)))
    return { ok: true }
  })

  app.get('/api/invites/:code', async (req) => {
    limit(`code:${clientIp(req)}`, 30, 15 * 6e4)
    const i = await findInvite(parse(codeParam, req.params).code)
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(s.familyMembers).where(eq(s.familyMembers.familyId, i.familyId))
    return { familyId: i.familyId, name: i.name, members: n!.n }
  })
  app.post('/api/invites/:code/join', async (req) => {
    const u = requireUser(req)
    limit(`code:${clientIp(req)}`, 30, 15 * 6e4)
    const i = await findInvite(parse(codeParam, req.params).code)
    await checkRoom(u.personId)
    await db.insert(s.familyMembers).values({ familyId: i.familyId, personId: u.personId }).onConflictDoNothing()
    return { id: i.familyId }
  })

  app.post('/api/families/:id/leave', async (req) => {
    const u = requireUser(req)
    const f = await requireFamily(u, parse(idParam, req.params).id)
    await db.transaction((tx) => leaveFamily(tx, f.id, u.id))
    return { ok: true }
  })
  app.post('/api/families/:id/transfer', async (req) => {
    const u = requireUser(req)
    const f = await requireFamily(u, parse(idParam, req.params).id)
    if (!f.isOwner) throw forbidden('Only the owner can hand over the family.')
    const b = parse(z.object({ personId: uuid }), req.body)
    const [p] = await db
      .select({ userId: s.people.userId })
      .from(s.familyMembers)
      .innerJoin(s.people, eq(s.people.id, s.familyMembers.personId))
      .where(and(eq(s.familyMembers.familyId, f.id), eq(s.people.id, b.personId)))
    if (!p) throw notFound('That person')
    if (!p.userId) throw badRequest('The new owner needs their own login.')
    await db.update(s.families).set({ ownerId: p.userId }).where(eq(s.families.id, f.id))
    return { ok: true }
  })

  /** Adds a profile without a login that you look after. */
  app.post('/api/families/:id/members', async (req) => {
    const u = requireUser(req)
    const f = await requireFamily(u, parse(idParam, req.params).id)
    const b = parse(z.object({ personId: uuid }), req.body)
    const { person } = await getAccess(u, b.personId)
    if (person.managedBy !== u.id) throw forbidden('You can only add profiles that you look after.')
    await db.insert(s.familyMembers).values({ familyId: f.id, personId: person.id }).onConflictDoNothing()
    return { ok: true }
  })
  app.delete('/api/families/:id/members/:personId', async (req) => {
    const u = requireUser(req)
    const p = parse(z.object({ id: uuid, personId: uuid }), req.params)
    const f = await requireFamily(u, p.id)
    const [t] = await db
      .select({ userId: s.people.userId, managedBy: s.people.managedBy })
      .from(s.familyMembers)
      .innerJoin(s.people, eq(s.people.id, s.familyMembers.personId))
      .where(and(eq(s.familyMembers.familyId, f.id), eq(s.people.id, p.personId)))
    if (!t) throw notFound('That person')
    if (t.userId === u.id) throw badRequest('Use Leave family for yourself.')
    if (!f.isOwner && t.managedBy !== u.id) throw forbidden('Only the owner can remove people.')
    if (t.userId)
      await db.transaction(async (tx) => {
        await leaveFamily(tx, f.id, t.userId!)
        // Old codes stop working, so a removed person cannot walk back in.
        await tx.update(s.familyInvites).set({ revokedAt: new Date() }).where(and(eq(s.familyInvites.familyId, f.id), isNull(s.familyInvites.revokedAt)))
      })
    else await db.delete(s.familyMembers).where(and(eq(s.familyMembers.familyId, f.id), eq(s.familyMembers.personId, p.personId)))
    return { ok: true }
  })
}

async function checkRoom(personId: string) {
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(s.familyMembers).where(eq(s.familyMembers.personId, personId))
  if (n!.n >= LIMITS.maxFamilies) throw badRequest(`You can be in up to ${LIMITS.maxFamilies} families.`)
}
