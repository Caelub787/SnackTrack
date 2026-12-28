import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { LIMITS } from '../../shared/config.ts'
import { addDays, todayIn, weekStart } from '../../shared/dates.ts'
import { ageOn, isProtected, RING_COLORS, type RingKey } from '../../shared/goals.ts'
import { MOVE_KEYS } from '../../shared/health.ts'
import { emptyNutrients, NUTRIENT_KEYS, nutrientsFor, type FoodData, type Nutrients } from '../../shared/nutrition.ts'
import { DAY_KEYS, SHARE_KEYS, seesNumbers, type Share, type ShareKey } from '../../shared/sharing.ts'
import { calcPoints } from '../../shared/points.ts'
import type { Day, Entry, Progress } from '../../shared/types.ts'
import { db, schema as s } from '../db/index.ts'
import { getAccess, loadGoals, maskedTotals, maskEntry, maskPlan, requireFamily, requireLog, requireManage, toPerson, viewGoals } from '../lib/access.ts'
import { disconnect } from '../health/google.ts'
import { photosForRefs } from '../food/photos.ts'
import { requireUser } from '../lib/auth.ts'
import { planFor } from './plans.ts'
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.ts'
import { amount, day, foodCore, goalsInput, meal, nutrients, optTxt, parse, ref, settingsInput, txt, uuid, zone } from '../lib/validate.ts'

const idParam = z.object({ id: uuid })
const dayParam = z.object({ id: uuid, date: day })
/** "See what my family sees" asks with ?as=family. */
const asFamily = (req: { query: unknown }) => (req.query as { as?: string }).as === 'family'

type EntryRow = typeof s.entries.$inferSelect
export const toEntry = (r: EntryRow): Entry => ({
  id: r.id,
  date: r.date,
  meal: r.meal as Entry['meal'],
  name: r.name,
  brand: r.brand,
  ref: r.ref,
  amount: r.amount,
  food: r.food,
  nutrients: { ...emptyNutrients(), ...r.nutrients },
  points: r.points,
  pointsMode: r.pointsMode,
  createdAt: r.createdAt.toISOString(),
  planId: r.planId,
})

const entryInput = z.object({
  id: uuid,
  date: day,
  meal,
  name: txt(200),
  brand: optTxt(80),
  ref: ref.nullish(),
  amount: amount.nullish(),
  /** Numbers for a product. The server works out the amount again from these. */
  food: foodCore.nullish(),
  /** Numbers for a quick add. */
  nutrients: nutrients.nullish(),
  points: z.number().int().min(0).max(1000).nullish(),
  pointsMode: z.enum(['auto', 'manual', 'zero']).default('auto'),
  /** The planned food this came from. */
  planId: uuid.nullish(),
})

/** Nutrition and points for one entry, always worked out here and never trusted from the phone. */
export function computeEntry(b: { food?: Omit<FoodData, 'ingredients' | 'allergens'> | null; amount?: z.infer<typeof amount> | null; nutrients?: Nutrients | null; points?: number | null; pointsMode: 'auto' | 'manual' | 'zero' }) {
  let n: Nutrients
  if (b.food && b.amount) {
    const x = nutrientsFor(b.food as FoodData, b.amount)
    if (!x) throw badRequest('That amount cannot be used for this food. Pick another unit.')
    n = x
  } else n = b.nutrients ?? emptyNutrients()
  if (b.pointsMode === 'manual') return { nutrients: n, points: b.points ?? null }
  if (b.pointsMode === 'zero') return { nutrients: n, points: 0 }
  const p = calcPoints(n)
  return { nutrients: n, points: p.ok ? p.points : null }
}

export async function peopleRoutes(app: FastifyInstance) {
  /* ---------- profiles without a login ---------- */
  app.post('/api/people', async (req) => {
    const u = requireUser(req)
    const b = parse(z.object({ name: txt(40), timeZone: zone, color: z.number().int().min(0).max(5).default(0), birthDate: day.nullish(), familyId: uuid.nullish() }), req.body)
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(s.people).where(eq(s.people.managedBy, u.id))
    if (n!.n >= LIMITS.maxManagedProfiles) throw badRequest(`You can look after up to ${LIMITS.maxManagedProfiles} profiles.`)
    if (b.familyId) await requireFamily(u, b.familyId)
    const p = await db.transaction(async (tx) => {
      const [p] = await tx.insert(s.people).values({ managedBy: u.id, name: b.name, timeZone: b.timeZone, color: b.color }).returning()
      await tx.insert(s.goals).values({ personId: p!.id, birthDate: b.birthDate ?? null })
      if (b.familyId) await tx.insert(s.familyMembers).values({ familyId: b.familyId, personId: p!.id })
      return p!
    })
    return toPerson(p, u)
  })

  app.patch('/api/people/:id', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    const b = parse(
      z.object({
        name: txt(40).optional(),
        color: z.number().int().min(0).max(5).optional(),
        timeZone: zone.optional(),
        settings: settingsInput.optional(),
        share: z.object(Object.fromEntries(SHARE_KEYS.map((k) => [k, z.boolean().optional()])) as Record<ShareKey, z.ZodOptional<z.ZodBoolean>>).optional(),
        // An app that was not updated yet still sends these. They must keep hiding things.
        shareWeight: z.boolean().optional(),
        shareNotes: z.boolean().optional(),
        shareDiary: z.boolean().optional(),
        familyCanLog: z.boolean().optional(),
      }),
      req.body,
    )
    const { settings, share: picked, shareWeight, shareNotes, shareDiary, ...rest } = b
    const share: Partial<Share> = {
      ...(shareDiary !== undefined && { foods: shareDiary, points: shareDiary, calories: shareDiary, nutrients: shareDiary, water: shareDiary, plan: shareDiary, goals: shareDiary }),
      ...(shareDiary === false && { notes: false }),
      ...(shareWeight !== undefined && { weight: shareWeight }),
      ...(shareNotes !== undefined && { notes: shareNotes }),
      ...picked,
    }
    const [p] = await db
      .update(s.people)
      // Added in the database, so two quick taps never undo each other.
      .set({ ...rest, settings: { ...person.settings, ...settings }, share: sql`${s.people.share} || ${JSON.stringify(share)}::jsonb` })
      .where(eq(s.people.id, person.id))
      .returning()
    return toPerson(p!, u)
  })

  app.delete('/api/people/:id', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    if (person.userId) throw badRequest('Use Delete account for your own profile.')
    await disconnect([person.id])
    await db.delete(s.people).where(eq(s.people.id, person.id))
    return { ok: true }
  })

  /* ---------- goals ---------- */
  app.get('/api/people/:id/goals', async (req) => {
    const u = requireUser(req)
    const { person, access } = await getAccess(u, parse(idParam, req.params).id)
    const v = viewGoals(await loadGoals(person.id), person, access)
    const [w] = access.weight ? await db.select().from(s.weights).where(eq(s.weights.personId, person.id)).orderBy(desc(s.weights.date)).limit(1) : []
    return { ...v, access, latestWeightKg: v.protected ? null : (w?.kg ?? null) }
  })
  /** Colors are saved by themselves, so picking one never saves half finished goals. */
  app.put('/api/people/:id/goal-colors', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    const b = parse(z.object({ key: z.enum(['points', 'water', ...MOVE_KEYS, ...NUTRIENT_KEYS] as [RingKey, ...RingKey[]]), color: z.enum(RING_COLORS) }), req.body)
    const goalColors = { ...(await loadGoals(person.id)).goalColors, [b.key]: b.color }
    await db.update(s.goals).set({ goalColors }).where(eq(s.goals.personId, person.id))
    return { goalColors }
  })
  app.put('/api/people/:id/goals', async (req) => {
    const u = requireUser(req)
    const { person, access } = await requireManage(u, parse(idParam, req.params).id)
    const b = parse(goalsInput, req.body)
    const today = todayIn(person.timeZone)
    if (b.birthDate && (b.birthDate > today || ageOn(b.birthDate, today) > 120)) throw badRequest('Please check the birth date.')
    // Calories in the nutrient list are the same thing as the daily calories, so there is only ever one number.
    // Only the low end of a range stays in the list.
    const calories = b.nutrientGoals.filter((n) => n.key === 'calories')
    const most = calories.find((n) => n.kind !== 'min') ?? (b.dailyCalories === null && !isProtected(b, today) ? calories[0] : undefined)
    if (most) {
      const top = most.kind === 'range' ? most.to! : most.amount
      if (b.dailyCalories === null && (top < 500 || top > 10000)) throw badRequest('Daily calories need to be between 500 and 10000.')
      b.dailyCalories ??= Math.round(top)
      b.nutrientGoals = b.nutrientGoals.flatMap((n) => (n !== most ? [n] : n.kind === 'range' ? [{ key: n.key, kind: 'min' as const, amount: n.amount }] : []))
    }
    const max = b.dailyCalories
    if (max !== null) b.nutrientGoals = b.nutrientGoals.filter((n) => n.key !== 'calories' || n.amount < max)
    if (isProtected(b, today)) {
      if (b.goal === 'lose' || b.targetWeightKg !== null || b.dailyCalories !== null) throw new HttpError(400, 'protected', 'Weight goals and calorie limits are only for people 18 and older. Please talk to your doctor.')
      b.dailyPoints = null
      b.weeklyExtraPoints = 0
      if (b.moveGoals) b.moveGoals = { ...b.moveGoals, active: null, extra: 'off' }
      b.targetDate = null
    } else if (b.goal === 'lose' && !b.birthDate) throw new HttpError(400, 'need_age', 'Please add your birth date first. Weight loss goals are only for age 18 and up.')
    if (!b.pregnant) b.stage = null
    await db
      .insert(s.goals)
      .values({ personId: person.id, ...b })
      .onConflictDoUpdate({ target: s.goals.personId, set: b })
    return viewGoals(await loadGoals(person.id), person, access)
  })

  /* ---------- diary ---------- */
  app.get('/api/people/:id/day/:date', async (req): Promise<Day> => {
    const u = requireUser(req)
    const p = parse(dayParam, req.params)
    const { person, access } = await getAccess(u, p.id, asFamily(req))
    const today = todayIn(person.timeZone)
    if (!DAY_KEYS.some((k) => access[k])) throw new HttpError(403, 'not_shared', `${person.name} keeps their day private.`)
    if (!access.past && p.date < today) throw new HttpError(403, 'not_shared', `${person.name} keeps past days private.`)
    const start = weekStart(p.date)
    const byPerson = <T extends { personId: any; date: any }>(t: T) => and(eq(t.personId, person.id), eq(t.date, p.date))
    const [rows, water, note, weight, g, week] = await Promise.all([
      db.select().from(s.entries).where(and(byPerson(s.entries), isNull(s.entries.deletedAt))).orderBy(asc(s.entries.createdAt)),
      db.select({ ml: sql<number>`coalesce(sum(${s.waterLogs.ml}), 0)::int` }).from(s.waterLogs).where(byPerson(s.waterLogs)),
      access.notes ? db.select().from(s.dayNotes).where(byPerson(s.dayNotes)) : [],
      access.weight ? db.select().from(s.weights).where(byPerson(s.weights)) : [],
      loadGoals(person.id),
      db
        .select({ date: s.entries.date, points: sql<number>`coalesce(sum(${s.entries.points}), 0)::int` })
        .from(s.entries)
        .where(and(eq(s.entries.personId, person.id), gte(s.entries.date, start), lte(s.entries.date, addDays(start, 6)), isNull(s.entries.deletedAt)))
        .groupBy(s.entries.date),
    ])
    const v = viewGoals(g, person, access)
    const budget = v.goals.dailyPoints
    const seeWeek = access.points && access.past
    if (!seeWeek) v.goals.weeklyExtraPoints = 0
    const [photos, plan] = await Promise.all([access.foods ? photosForRefs(rows.map((r) => r.ref), u.id) : new Map<string, never>(), access.plan ? planFor(u, person.id, p.date, p.date) : []])
    const entries = rows.map(toEntry)
    return {
      person: { id: person.id, name: person.name, color: person.color },
      date: p.date,
      today,
      access,
      entries: access.foods ? entries.map((e) => ({ ...maskEntry(e, access), photo: (e.ref && photos.get(e.ref)) || null })) : [],
      ...(!access.foods && { totals: maskedTotals(entries, access) }),
      // Something planned for today but logged on another day is done, so it is left out here.
      plan: plan.map((x) => maskPlan(x, access)).filter((x) => !x.done || rows.some((r) => r.planId === x.id)),
      waterMl: access.water ? Math.max(0, water[0]!.ml) : 0,
      note: note[0]?.text ?? null,
      weightKg: weight[0]?.kg ?? null,
      goals: v.goals,
      protected: v.protected,
      weekExtraUsed: budget === null || !seeWeek ? 0 : week.reduce((t, d) => t + Math.max(0, d.points - budget), 0),
      weekPoints: seeWeek ? week : [],
    }
  })

  app.post('/api/people/:id/entries', async (req) => {
    const u = requireUser(req)
    const { person, access } = await requireLog(u, parse(idParam, req.params).id)
    const { entries: list } = parse(z.object({ entries: z.array(entryInput).min(1).max(50) }), req.body)
    const out: Entry[] = []
    const planIds = list.flatMap((b) => b.planId ?? [])
    const own = new Set(planIds.length ? (await db.select({ id: s.plans.id }).from(s.plans).where(and(eq(s.plans.personId, person.id), inArray(s.plans.id, planIds)))).map((r) => r.id) : [])
    for (const b of list) {
      const { food, ...rest } = b
      const c = computeEntry(b)
      const [row] = await db
        .insert(s.entries)
        .values({ ...rest, ref: b.ref ?? null, amount: b.amount ?? null, food: food ?? null, planId: b.planId && own.has(b.planId) ? b.planId : null, ...c, personId: person.id, loggedBy: u.id })
        .onConflictDoNothing()
        .returning()
      if (row) out.push(toEntry(row))
      else {
        // Sent before, for example when the phone lost signal while waiting for the answer.
        const [old] = await db.select().from(s.entries).where(and(eq(s.entries.id, b.id), eq(s.entries.personId, person.id)))
        if (!old) throw new HttpError(409, 'id_taken', 'That entry could not be saved. Please try again.')
        out.push(maskEntry(toEntry(old), access))
      }
    }
    return { entries: out }
  })

  async function findEntry(req: any) {
    const u = requireUser(req)
    const { id } = parse(idParam, req.params)
    const [e] = await db.select().from(s.entries).where(eq(s.entries.id, id))
    if (!e) throw notFound('That entry')
    // Strangers get the same "not found" answer from here.
    const { person, access } = await getAccess(u, e.personId)
    if (!access.foods || (!access.past && e.date < todayIn(person.timeZone))) throw notFound('That entry')
    if (!access.log) throw forbidden('You can look at this diary but not change it.')
    return { e, access }
  }
  app.patch('/api/entries/:id', async (req) => {
    const { e, access } = await findEntry(req)
    const b = parse(
      z.object({
        meal: meal.optional(),
        date: day.optional(),
        amount: amount.optional(),
        points: z.number().int().min(0).max(1000).nullish(),
        pointsMode: z.enum(['auto', 'manual', 'zero']).optional(),
        /** Fills in values the label did not list, for this entry only. */
        food: foodCore.optional(),
        nutrients: nutrients.optional(),
        name: txt(200).optional(),
      }),
      req.body,
    )
    // Someone who cannot see all the numbers can move a food or change how much, and the saved numbers are kept.
    if (!seesNumbers(access)) b.food = b.nutrients = b.points = b.pointsMode = undefined
    const next = {
      food: e.food ? (b.food ?? e.food) : null,
      amount: b.amount ?? e.amount,
      nutrients: b.nutrients ?? e.nutrients,
      points: b.points === undefined ? e.points : b.points,
      pointsMode: b.pointsMode ?? e.pointsMode,
    }
    const [row] = await db
      .update(s.entries)
      .set({ meal: b.meal ?? e.meal, date: b.date ?? e.date, name: b.name ?? e.name, food: next.food, amount: next.amount, pointsMode: next.pointsMode, ...computeEntry(next) })
      .where(eq(s.entries.id, e.id))
      .returning()
    return maskEntry(toEntry(row!), access)
  })
  app.delete('/api/entries/:id', async (req) => {
    const { e } = await findEntry(req)
    await db.update(s.entries).set({ deletedAt: new Date() }).where(eq(s.entries.id, e.id))
    // Undo is offered right away, so older deleted rows can go for good.
    await db.delete(s.entries).where(and(eq(s.entries.personId, e.personId), isNotNull(s.entries.deletedAt), lte(s.entries.deletedAt, new Date(Date.now() - 864e5))))
    return { ok: true }
  })
  app.post('/api/entries/:id/restore', async (req) => {
    const { e, access } = await findEntry(req)
    const [row] = await db.update(s.entries).set({ deletedAt: null }).where(eq(s.entries.id, e.id)).returning()
    return maskEntry(toEntry(row!), access)
  })

  app.post('/api/people/:id/copy-day', async (req) => {
    const u = requireUser(req)
    const { person, access } = await requireLog(u, parse(idParam, req.params).id)
    const b = parse(z.object({ from: day, to: day, meal }), req.body)
    if (!access.past && b.from < todayIn(person.timeZone)) throw forbidden(`${person.name} keeps past days private.`)
    const rows = await db.select().from(s.entries).where(and(eq(s.entries.personId, person.id), eq(s.entries.date, b.from), eq(s.entries.meal, b.meal), isNull(s.entries.deletedAt)))
    if (rows.length)
      await db.insert(s.entries).values(rows.map((r) => ({ ...r, id: crypto.randomUUID(), date: b.to, planId: null, loggedBy: u.id, createdAt: new Date() })))
    return { copied: rows.length }
  })

  app.post('/api/people/:id/water', async (req) => {
    const u = requireUser(req)
    const { person, access } = await requireLog(u, parse(idParam, req.params).id)
    if (!access.water) throw forbidden(`${person.name} keeps their water private.`)
    const b = parse(z.object({ id: uuid, date: day, ml: z.number().int().min(-5000).max(5000) }), req.body)
    await db.insert(s.waterLogs).values({ ...b, personId: person.id }).onConflictDoNothing()
    return { ok: true }
  })
  app.put('/api/people/:id/note/:date', async (req) => {
    const u = requireUser(req)
    const p = parse(dayParam, req.params)
    const { person } = await requireManage(u, p.id)
    const { text } = parse(z.object({ text: optTxt(2000) }), req.body)
    if (!text) await db.delete(s.dayNotes).where(and(eq(s.dayNotes.personId, person.id), eq(s.dayNotes.date, p.date)))
    else await db.insert(s.dayNotes).values({ personId: person.id, date: p.date, text }).onConflictDoUpdate({ target: [s.dayNotes.personId, s.dayNotes.date], set: { text } })
    return { ok: true }
  })
  app.put('/api/people/:id/weight/:date', async (req) => {
    const u = requireUser(req)
    const p = parse(dayParam, req.params)
    const { person } = await requireManage(u, p.id)
    const { kg } = parse(z.object({ kg: z.number().min(1).max(500).nullable() }), req.body)
    if (kg === null) await db.delete(s.weights).where(and(eq(s.weights.personId, person.id), eq(s.weights.date, p.date)))
    else await db.insert(s.weights).values({ personId: person.id, date: p.date, kg }).onConflictDoUpdate({ target: [s.weights.personId, s.weights.date], set: { kg } })
    return { ok: true }
  })

  /* ---------- progress ---------- */
  app.get('/api/people/:id/progress', async (req): Promise<Progress> => {
    const u = requireUser(req)
    const { person, access } = await getAccess(u, parse(idParam, req.params).id)
    const food = access.past && (access.points || access.calories)
    if (!food && !access.weight) throw new HttpError(403, 'not_shared', `${person.name} keeps their progress private.`)
    const { days } = parse(z.object({ days: z.coerce.number().int().min(7).max(366).default(30) }), req.query)
    const today = todayIn(person.timeZone)
    const from = addDays(today, 1 - days)
    const [rows, w, g] = await Promise.all([
      food
        ? db
            .select({
              date: s.entries.date,
              calories: sql<number | null>`sum((${s.entries.nutrients} ->> 'calories')::float8)`,
              points: sql<number | null>`sum(${s.entries.points})::int`,
              n: sql<number>`count(*)::int`,
            })
            .from(s.entries)
            .where(and(eq(s.entries.personId, person.id), gte(s.entries.date, from), lte(s.entries.date, today), isNull(s.entries.deletedAt)))
            .groupBy(s.entries.date)
        : [],
      access.weight ? db.select({ date: s.weights.date, kg: s.weights.kg }).from(s.weights).where(and(eq(s.weights.personId, person.id), gte(s.weights.date, from))).orderBy(asc(s.weights.date)) : null,
      loadGoals(person.id),
    ])
    const by = new Map(rows.map((r) => [r.date, r]))
    const list = food
      ? Array.from({ length: days }, (_, i) => {
          const date = addDays(from, i)
          const r = by.get(date)
          return { date, calories: access.calories ? (r?.calories ?? null) : null, points: access.points ? (r?.points ?? null) : null, entries: r?.n ?? 0 }
        })
      : []
    const weeks = new Map<string, typeof list>()
    for (const d of list) weeks.set(weekStart(d.date), [...(weeks.get(weekStart(d.date)) ?? []), d])
    // Only days with food count, so a missed day does not pull the average down.
    const avg = (v: (number | null)[]) => {
      const x = v.filter((n): n is number => n !== null)
      return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null
    }
    return {
      person: { id: person.id, name: person.name },
      days: list,
      weeks: [...weeks].map(([start, d]) => ({ start, calories: avg(d.map((x) => x.calories)), points: avg(d.map((x) => x.points)), daysLogged: d.filter((x) => x.entries > 0).length })),
      weights: w,
      ...viewGoals(g, person, access),
      access,
    }
  })

  /* ---------- zero point list ---------- */
  app.get('/api/people/:id/zero', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    return db.select({ ref: s.zeroFoods.ref, name: s.zeroFoods.name, zero: s.zeroFoods.zero }).from(s.zeroFoods).where(eq(s.zeroFoods.personId, person.id)).orderBy(s.zeroFoods.name)
  })
  app.put('/api/people/:id/zero', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    const b = parse(z.object({ ref, name: txt(200), zero: z.boolean().nullable() }), req.body)
    if (b.zero === null) await db.delete(s.zeroFoods).where(and(eq(s.zeroFoods.personId, person.id), eq(s.zeroFoods.ref, b.ref)))
    else
      await db
        .insert(s.zeroFoods)
        .values({ personId: person.id, ref: b.ref, name: b.name, zero: b.zero })
        .onConflictDoUpdate({ target: [s.zeroFoods.personId, s.zeroFoods.ref], set: { zero: b.zero, name: b.name } })
    return { ok: true }
  })
}
