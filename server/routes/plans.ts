import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { LIMITS, type Meal } from '../../shared/config.ts'
import { addDays, todayIn } from '../../shared/dates.ts'
import { groceryLines } from '../../shared/groceries.ts'
import { type FoodData, nutrientsFor } from '../../shared/nutrition.ts'
import { calcPoints } from '../../shared/points.ts'
import type { GroceryLine, Plan, PlanItem, Recipe } from '../../shared/types.ts'
import { db, schema as s } from '../db/index.ts'
import { photosForRefs } from '../food/photos.ts'
import { getAccess, loadGoals, maskPlan, requireLog, requireManage, viewGoals } from '../lib/access.ts'
import { type AuthUser, requireUser } from '../lib/auth.ts'
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.ts'
import { amount, day, foodCore, meal, optTxt, parse, ref, txt, uuid } from '../lib/validate.ts'
import { visibleRecipes } from './foods.ts'

const idParam = z.object({ id: uuid })
type Row = typeof s.plans.$inferSelect

/** The recipes in a list of planned foods, by ref. Ones this user may no longer see are left out. */
async function recipesIn(u: AuthUser, rows: Row[]): Promise<Map<string, Recipe>> {
  const ids = [...new Set(rows.flatMap((r) => (r.ref?.startsWith('recipe:') ? r.ref.slice(7) : [])))]
  return new Map(ids.length ? (await visibleRecipes(u, ids)).map((r) => [`recipe:${r.id}`, r]) : [])
}
async function toItems(u: AuthUser, rows: Row[], recipes?: Map<string, Recipe>): Promise<PlanItem[]> {
  if (!rows.length) return []
  const [live, photos, logged] = await Promise.all([
    recipes ?? recipesIn(u, rows),
    photosForRefs(rows.map((r) => r.ref), u.id),
    db.select({ id: s.entries.planId }).from(s.entries).where(and(isNotNull(s.entries.planId), inArray(s.entries.planId, rows.map((r) => r.id)), isNull(s.entries.deletedAt))),
  ])
  const done = new Set(logged.map((r) => r.id))
  return rows.map((r) => {
    // A recipe that changed after it was planned uses its new numbers.
    const recipe = r.ref ? live.get(r.ref) : undefined
    const food = recipe ? { ...r.food, name: recipe.name, nutrients: recipe.perServing } : r.food
    const nutrients = nutrientsFor(food as FoodData, r.amount)!
    const p = calcPoints(nutrients)
    return {
      id: r.id,
      date: r.date,
      meal: r.meal as Meal,
      name: recipe?.name ?? r.name,
      brand: r.brand,
      ref: r.ref,
      amount: r.amount,
      food,
      zero: r.zero,
      nutrients,
      points: r.zero ? 0 : p.ok ? p.points : null,
      photo: (r.ref && photos.get(r.ref)) || null,
      done: done.has(r.id),
    }
  })
}
const rowsFor = (personId: string, from: string, to: string) =>
  db.select().from(s.plans).where(and(eq(s.plans.personId, personId), gte(s.plans.date, from), lte(s.plans.date, to))).orderBy(asc(s.plans.date), asc(s.plans.createdAt), asc(s.plans.id))
export const planFor = async (u: AuthUser, personId: string, from: string, to: string) => toItems(u, await rowsFor(personId, from, to))

const itemInput = z.object({ name: txt(200), brand: optTxt(80), ref: ref.nullish(), amount, food: foodCore, zero: z.boolean().default(false) })
const checkAmount = (food: Row['food'], a: Row['amount'], name: string) => {
  if (!nutrientsFor(food as FoodData, a)) throw badRequest(`The amount for ${name} cannot be used. Pick another unit.`)
}

export async function planRoutes(app: FastifyInstance) {
  app.get('/api/people/:id/plan', async (req): Promise<Plan> => {
    const u = requireUser(req)
    const { person, access } = await getAccess(u, parse(idParam, req.params).id)
    if (!access.plan) throw new HttpError(403, 'not_shared', `${person.name} keeps their meal plan private.`)
    const { from, days } = parse(z.object({ from: day, days: z.coerce.number().int().min(1).max(31).default(7) }), req.query)
    const [items, g] = await Promise.all([planFor(u, person.id, from, addDays(from, days - 1)), loadGoals(person.id)])
    const { goals } = viewGoals(g, person, access)
    const today = todayIn(person.timeZone)
    return { today, dailyPoints: goals.dailyPoints, dailyCalories: goals.dailyCalories, items: items.filter((i) => access.past || i.date >= today).map((i) => maskPlan(i, access)) }
  })

  app.post('/api/people/:id/plan', async (req) => {
    const u = requireUser(req)
    const { person, access } = await requireLog(u, parse(idParam, req.params).id)
    if (!access.plan) throw forbidden(`${person.name} keeps their meal plan private.`)
    const b = parse(z.object({ items: z.array(itemInput).min(1, 'Pick a food first.').max(60), dates: z.array(day).min(1, 'Pick at least one day.').max(14), meal }), req.body)
    for (const i of b.items) checkAmount(i.food, i.amount, i.name)
    const today = todayIn(person.timeZone)
    if (b.dates.some((d) => d < addDays(today, -31) || d > addDays(today, 366))) throw badRequest('You can plan up to a year ahead.')
    await db.delete(s.plans).where(and(eq(s.plans.personId, person.id), lt(s.plans.date, addDays(today, -LIMITS.planKeepDays))))
    // One ms apart, so foods planned together keep their order.
    const now = Date.now()
    const rows = [...new Set(b.dates)].flatMap((date) => b.items.map((i, k) => ({ ...i, ref: i.ref ?? null, date, meal: b.meal, personId: person.id, createdAt: new Date(now + k) })))
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(s.plans).where(eq(s.plans.personId, person.id))
    if (n!.n + rows.length > LIMITS.plansPerPerson) throw badRequest('That is too much planned at once. Take some out first.')
    return { items: await toItems(u, await db.insert(s.plans).values(rows).returning()) }
  })

  async function findPlan(req: any) {
    const u = requireUser(req)
    const [p] = await db.select().from(s.plans).where(eq(s.plans.id, parse(idParam, req.params).id))
    if (!p) throw notFound('That planned food')
    const { access } = await getAccess(u, p.personId)
    if (!access.plan) throw notFound('That planned food')
    if (!access.log) throw forbidden('You can look at this plan but not change it.')
    return { u, p, access }
  }
  app.patch('/api/plan/:id', async (req) => {
    const { u, p, access } = await findPlan(req)
    const b = parse(z.object({ date: day.optional(), meal: meal.optional(), amount: amount.optional() }), req.body)
    if (b.amount) checkAmount(p.food, b.amount, p.name)
    const rows = await db.update(s.plans).set({ date: b.date ?? p.date, meal: b.meal ?? p.meal, amount: b.amount ?? p.amount }).where(eq(s.plans.id, p.id)).returning()
    if (!rows.length) throw notFound('That planned food')
    return maskPlan((await toItems(u, rows))[0]!, access)
  })
  app.delete('/api/plan/:id', async (req) => {
    const { p } = await findPlan(req)
    await db.delete(s.plans).where(eq(s.plans.id, p.id))
    return { ok: true }
  })

  /* ---------- groceries ---------- */
  const lineKey = z.string().min(1).max(220)
  app.get('/api/people/:id/groceries', async (req): Promise<{ lines: GroceryLine[] }> => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    const q = parse(z.object({ days: z.coerce.number().int().min(1).max(31).default(7), whole: z.enum(['0', '1']).default('1') }), req.query)
    const today = todayIn(person.timeZone)
    const [rows, saved] = await Promise.all([rowsFor(person.id, today, addDays(today, q.days - 1)), db.select().from(s.groceries).where(eq(s.groceries.personId, person.id)).orderBy(asc(s.groceries.createdAt))])
    const recipes = await recipesIn(u, rows)
    const items = await toItems(u, rows, recipes)
    const ticks = new Map(saved.filter((g) => g.name === null).map((g) => [g.key, new Set(g.planIds)]))
    return {
      lines: [
        // A line is ticked while everything it is for was planned when it was ticked. Planning more brings it back.
        ...groceryLines(items.filter((i) => !i.done), recipes, q.whole === '1').map((l) => ({ ...l, got: l.planIds.every((id) => ticks.get(l.key)?.has(id)) })),
        ...saved.filter((g) => g.name !== null).map((g) => ({ key: g.key, name: g.name!, brand: null, amounts: [], household: null, size: null, recipes: [], planIds: [], got: g.got, byHand: true })),
      ],
    }
  })
  app.post('/api/people/:id/groceries', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    const { name } = parse(z.object({ name: txt(120) }), req.body)
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(s.groceries).where(and(eq(s.groceries.personId, person.id), isNotNull(s.groceries.name)))
    if (n!.n >= LIMITS.groceriesByHand) throw badRequest('Your list is full. Clear the ticked things first.')
    await db.insert(s.groceries).values({ personId: person.id, key: `own:${crypto.randomUUID()}`, name })
    return { ok: true }
  })
  app.put('/api/people/:id/groceries/tick', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    const b = parse(z.object({ key: lineKey, got: z.boolean(), planIds: z.array(uuid).max(LIMITS.plansPerPerson).default([]) }), req.body)
    const mine = and(eq(s.groceries.personId, person.id), eq(s.groceries.key, b.key))
    if (b.key.startsWith('own:')) await db.update(s.groceries).set({ got: b.got }).where(mine)
    else {
      // Old ticks are for food that was eaten long ago.
      await db.delete(s.groceries).where(and(eq(s.groceries.personId, person.id), isNull(s.groceries.name), lt(s.groceries.createdAt, new Date(Date.now() - LIMITS.planKeepDays * 864e5))))
      if (b.got) await db.insert(s.groceries).values({ personId: person.id, key: b.key, got: true, planIds: b.planIds }).onConflictDoUpdate({ target: [s.groceries.personId, s.groceries.key], set: { planIds: b.planIds, createdAt: new Date() } })
      else await db.delete(s.groceries).where(mine)
    }
    return { ok: true }
  })
  app.post('/api/people/:id/groceries/clear', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    await db.delete(s.groceries).where(and(eq(s.groceries.personId, person.id), isNotNull(s.groceries.name), eq(s.groceries.got, true)))
    return { ok: true }
  })
}
