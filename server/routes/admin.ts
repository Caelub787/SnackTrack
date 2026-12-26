import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { LIMITS } from '../../shared/config.ts'
import { db, schema as s } from '../db/index.ts'
import { databaseMb } from '../food/usda.ts'
import { createToken, linkFor, requireAdmin } from '../lib/auth.ts'
import { badRequest, notFound } from '../lib/errors.ts'
import { email, parse, uuid } from '../lib/validate.ts'
import { editShared, productHistory } from './foods.ts'

const idParam = z.object({ id: uuid })

export async function adminRoutes(app: FastifyInstance) {
  app.get('/api/admin/overview', async (req) => {
    requireAdmin(req)
    const tables = await db.execute<{ name: string; mb: number; rows: number }>(
      sql`select c.relname as name, round(pg_total_relation_size(c.oid) / 1048576.0, 2)::float8 as mb, greatest(c.reltuples, 0)::bigint::float8 as rows from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by pg_total_relation_size(c.oid) desc limit 8`,
    )
    const [flags, errors, users] = await Promise.all([
      db.select().from(s.productFlags).where(isNull(s.productFlags.resolvedAt)).orderBy(desc(s.productFlags.createdAt)).limit(100),
      db.select().from(s.errorLog).orderBy(desc(s.errorLog.at)).limit(50),
      db.select({ n: sql<number>`count(*)::int` }).from(s.users),
    ])
    return { databaseMb: await databaseMb(true), maxMb: LIMITS.databaseMaxMb, planMb: LIMITS.databasePlanMb, tables: tables.rows, flags: flags.map(({ userId: _u, ...f }) => f), errors, users: users[0]!.n }
  })

  app.get('/api/admin/edits', async (req) => {
    requireAdmin(req)
    return db
      .select({
        productId: s.products.id,
        name: s.products.name,
        locked: s.products.locked,
        hidden: s.products.hidden,
        version: s.productVersions.version,
        current: sql<boolean>`${s.productVersions.version} = ${s.products.version}`,
        action: s.productVersions.action,
        at: s.productVersions.createdAt,
        by: s.people.name,
      })
      .from(s.productVersions)
      .innerJoin(s.products, eq(s.products.id, s.productVersions.productId))
      .leftJoin(s.people, eq(s.people.userId, s.productVersions.userId))
      .orderBy(desc(s.productVersions.createdAt))
      .limit(100)
  })
  app.get('/api/admin/products/:id/history', async (req) => {
    requireAdmin(req)
    return productHistory(parse(idParam, req.params).id)
  })

  /** Puts back the version before the current one. Undoing the first version hides the product. */
  app.post('/api/admin/products/:id/undo', async (req) => {
    const u = requireAdmin(req)
    const { id } = parse(idParam, req.params)
    const { version } = parse(z.object({ version: z.number().int().min(0).optional() }), req.body)
    const [p] = await db.select().from(s.products).where(eq(s.products.id, id))
    if (!p) throw notFound('That product')
    const target = version ?? p.version - 1
    if (target < 1) {
      await db.update(s.products).set({ hidden: true, updatedAt: new Date() }).where(eq(s.products.id, id))
      return { hidden: true }
    }
    const [v] = await db.select().from(s.productVersions).where(and(eq(s.productVersions.productId, id), eq(s.productVersions.version, target)))
    if (!v) throw notFound('That version')
    await editShared(u, p, v.data, 'undo', true)
    return { hidden: false }
  })
  app.post('/api/admin/products/:id/lock', async (req) => {
    requireAdmin(req)
    const { locked } = parse(z.object({ locked: z.boolean() }), req.body)
    const r = await db.update(s.products).set({ locked }).where(eq(s.products.id, parse(idParam, req.params).id)).returning({ id: s.products.id })
    if (!r.length) throw notFound('That product')
    return { ok: true }
  })
  app.post('/api/admin/flags/:id/resolve', async (req) => {
    requireAdmin(req)
    await db.update(s.productFlags).set({ resolvedAt: new Date() }).where(eq(s.productFlags.id, parse(idParam, req.params).id))
    return { ok: true }
  })
  app.post('/api/admin/reset-link', async (req) => {
    requireAdmin(req)
    const b = parse(z.object({ email }), req.body)
    const [t] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, b.email))
    if (!t) throw badRequest('No account uses that email.')
    return { url: linkFor('reset', await createToken(t.id, 'reset')) }
  })
  app.delete('/api/admin/errors', async (req) => {
    requireAdmin(req)
    await db.delete(s.errorLog)
    return { ok: true }
  })
}
