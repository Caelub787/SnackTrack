import { and, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { checkFood } from '../../shared/allergens.ts'
import { barcodeProblem, normalizeBarcode, normalizeDataBarcode } from '../../shared/barcode.ts'
import { LIMITS } from '../../shared/config.ts'
import { type Food, type FoodData, recipePerServing, nutrientsFor, sanityWarnings, emptyNutrients } from '../../shared/nutrition.ts'
import type { FoodView, LookupResult, Recipe } from '../../shared/types.ts'
import { db, schema as s } from '../db/index.ts'
import { findShared, loadRaw, lookupBarcode, patchFrom, pickData, resolveFood, saveOff, searchFoods, searchOff } from '../food/lookup.ts'
import { offPath, parseOff } from '../food/off.ts'
import { withPhoto, withPhotos } from '../food/photos.ts'
import { SourceDown } from '../food/usda.ts'
import { env } from '../env.ts'
import { familyAccess, isMine, personPhotoUrl, photoFor, requireFamily, requireManage } from '../lib/access.ts'
import { type AuthUser, requireUser } from '../lib/auth.ts'
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.ts'
import { limit } from '../lib/limits.ts'
import { amount, foodData, parse, ref, txt, uuid } from '../lib/validate.ts'

const refParam = z.object({ ref })

async function checkEditLimit(u: AuthUser) {
  if (u.isAdmin) return
  const [n] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.productVersions)
    .where(and(eq(s.productVersions.userId, u.id), gte(s.productVersions.createdAt, new Date(Date.now() - 36e5))))
  if (n!.n >= LIMITS.productEditsPerHour) throw new HttpError(429, 'slow_down', 'You have added a lot of products this hour. Please try again a bit later.')
}

type RecipeRow = typeof s.recipes.$inferSelect
export const toRecipe = (r: RecipeRow, u: AuthUser, ownerName: string): Recipe => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  servings: r.servings,
  items: r.items,
  familyId: r.familyId,
  mine: r.userId === u.id,
  ownerName,
  perServing: recipePerServing(r.items.map((i) => nutrientsFor(i.food, i.amount) ?? emptyNutrients()), r.servings),
})
export async function visibleRecipes(u: AuthUser, id?: string | string[]) {
  const rows = await db
    .select({ r: s.recipes, owner: s.people.name })
    .from(s.recipes)
    .innerJoin(s.people, eq(s.people.userId, s.recipes.userId))
    .where(
      and(
        Array.isArray(id) ? inArray(s.recipes.id, id) : id ? eq(s.recipes.id, id) : undefined,
        or(eq(s.recipes.userId, u.id), sql`${s.recipes.familyId} in (select family_id from family_members where person_id = ${u.personId})`),
      ),
    )
    .orderBy(desc(s.recipes.updatedAt))
  return rows.map((x) => toRecipe(x.r, u, x.owner))
}
const recipeFood = (r: Recipe): Food => ({
  ref: `recipe:${r.id}`,
  source: 'recipe',
  gtin: null,
  name: r.name,
  brand: r.mine ? null : `From ${r.ownerName}`,
  basis: 'serving',
  servingSize: null,
  servingUnit: null,
  household: null,
  nutrients: r.perServing,
  ingredients: r.items.map((i) => [i.name, i.food.ingredients].filter(Boolean).join(': ')).join('. ') || null,
  allergens: [...new Set(r.items.flatMap((i) => i.food.allergens ?? []))],
  zeroDefault: r.items.length > 0 && r.items.every((i) => i.zero),
})

export async function foodRoutes(app: FastifyInstance) {
  app.get('/api/lookup/:code', async (req): Promise<LookupResult & { fetchUrl?: string }> => {
    const u = requireUser(req)
    limit(`lookup:${u.id}`, 120, 6e5)
    const { code } = parse(z.object({ code: z.string().max(32) }), req.params)
    const q = parse(z.object({ format: z.string().max(20).optional(), browserTried: z.string().optional() }), req.query)
    const b = normalizeBarcode(code, q.format)
    if (!b.ok) throw badRequest(barcodeProblem(b), 'bad_barcode')
    const r = await lookupBarcode(b.gtin, u.id, { browserTried: !!q.browserTried })
    if (r.status === 'found') return { ...r, food: await withPhoto(r.food) }
    return r.status === 'try_browser' ? { ...r, fetchUrl: env.offUrl + offPath(b.gtin) } : r
  })

  /** The browser sends what Open Food Facts told it. Everything is read and checked again here. */
  app.post('/api/foods/off-result', async (req): Promise<LookupResult> => {
    const u = requireUser(req)
    limit(`offresult:${u.id}`, 20, 6e5)
    const b = parse(z.object({ gtin: z.string().regex(/^\d{14}$/), product: z.record(z.string(), z.unknown()) }), req.body)
    if (normalizeDataBarcode(b.gtin) !== b.gtin || normalizeDataBarcode(String(b.product.code ?? '')) !== b.gtin) throw badRequest('That product does not match the barcode.')
    const raw = parseOff(b.product)
    const ok = raw && foodData.safeParse(raw)
    if (!ok || !ok.success) throw badRequest('That product could not be read.')
    // Values that look wrong are still shown to this person with a warning, but are not saved for others.
    if (!sanityWarnings(ok.data).length) await saveOff(b.gtin, ok.data, false)
    return { status: 'found', food: await withPhoto({ ...ok.data, ref: `off:${b.gtin}`, source: 'off', gtin: b.gtin, zeroDefault: false }) }
  })

  app.get('/api/foods/search', async (req) => {
    const u = requireUser(req)
    const { q } = parse(z.object({ q: z.string().max(100).default('') }), req.query)
    return { foods: await withPhotos(await searchFoods(q, u.id)) }
  })
  app.post('/api/foods/search-more', async (req) => {
    const u = requireUser(req)
    limit(`more:${u.id}`, 12, 6e4)
    const { q } = parse(z.object({ q: txt(100, 2) }), req.body)
    try {
      return { foods: await withPhotos(await searchOff(q)) }
    } catch (e) {
      if (e instanceof SourceDown) throw new HttpError(503, 'source_down', 'Open Food Facts is busy right now. Please try again in a minute.')
      throw e
    }
  })

  app.get('/api/foods/list', async (req) => {
    const u = requireUser(req)
    const q = parse(z.object({ kind: z.enum(['recent', 'favorites', 'mine', 'shared']), personId: uuid.optional() }), req.query)
    const personId = q.personId ?? u.personId
    await requireManage(u, personId)
    if (q.kind === 'mine') {
      const ids = await db.select({ id: s.privateFoods.id }).from(s.privateFoods).where(eq(s.privateFoods.userId, u.id)).orderBy(desc(s.privateFoods.updatedAt)).limit(100)
      const made = await db.select({ id: s.products.id }).from(s.products).where(and(eq(s.products.createdBy, u.id), eq(s.products.hidden, false))).orderBy(desc(s.products.updatedAt)).limit(100)
      return { foods: await many([...ids.map((i) => `mine:${i.id}`), ...made.map((i) => `shared:${i.id}`)], u, false) }
    }
    if (q.kind === 'shared') {
      const ids = await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.hidden, false)).orderBy(desc(s.products.updatedAt)).limit(50)
      return { foods: await many(ids.map((i) => `shared:${i.id}`), u, false) }
    }
    if (q.kind === 'favorites') {
      const refs = await db.select({ ref: s.favorites.ref }).from(s.favorites).where(eq(s.favorites.personId, personId)).orderBy(desc(s.favorites.createdAt)).limit(100)
      return { foods: await many(refs.map((r) => r.ref), u, true) }
    }
    const recent = await db
      .select({ ref: s.entries.ref, at: sql`max(${s.entries.createdAt})` })
      .from(s.entries)
      .where(and(eq(s.entries.personId, personId), isNotNull(s.entries.ref), isNull(s.entries.deletedAt)))
      .groupBy(s.entries.ref)
      .orderBy(desc(sql`max(${s.entries.createdAt})`))
      .limit(30)
    return { foods: await many(recent.map((r) => r.ref!), u, true) }
  })
  async function many(refs: string[], u: AuthUser, resolve: boolean): Promise<Food[]> {
    const out: Food[] = []
    const seen = new Set<string>()
    for (const r of refs) {
      let f: Food | null
      if (r.startsWith('recipe:')) {
        const [x] = await visibleRecipes(u, r.slice(7))
        f = x ? recipeFood(x) : null
      } else f = resolve ? ((await resolveLight(r, u.id)) ?? null) : await loadRaw(r, u.id)
      if (f && !seen.has(f.ref)) {
        seen.add(f.ref)
        out.push({ ...f, ingredients: null })
      }
    }
    return withPhotos(out)
  }
  /** Like resolveFood, but never goes to an outside service. */
  async function resolveLight(r: string, userId: string) {
    const raw = await loadRaw(r, userId)
    if (!raw || raw.source === 'mine') return raw
    const [m] = await db
      .select({ id: s.privateFoods.id })
      .from(s.privateFoods)
      .where(and(eq(s.privateFoods.userId, userId), or(raw.gtin ? eq(s.privateFoods.gtin, raw.gtin) : undefined, inArray(s.privateFoods.baseRef, [r, ...(raw.baseRef ? [raw.baseRef] : [])]))))
    if (m) return loadRaw(`mine:${m.id}`, userId)
    return raw.source === 'shared' ? raw : ((await findShared(raw.gtin, [r])) ?? raw)
  }

  app.get('/api/foods/:ref', async (req): Promise<FoodView> => {
    const u = requireUser(req)
    const { ref } = parse(refParam, req.params)
    const q = parse(z.object({ personId: uuid.optional(), original: z.string().optional() }), req.query)
    const personId = q.personId ?? u.personId
    await requireManage(u, personId)
    let food: Food
    let hasShared = false
    if (ref.startsWith('recipe:')) {
      const [r] = await visibleRecipes(u, ref.slice(7))
      if (!r) throw notFound('That recipe')
      food = recipeFood(r)
    } else {
      const r = await resolveFood(ref, u.id)
      if (!r) throw notFound('That food')
      food = await withPhoto(r.food)
      hasShared = r.hasShared
    }
    const keys = [ref, food.ref, ...(food.baseRef ? [food.baseRef] : [])]
    const [fav, zero, folks] = await Promise.all([
      db.select().from(s.favorites).where(and(eq(s.favorites.personId, personId), inArray(s.favorites.ref, keys))),
      db.select().from(s.zeroFoods).where(and(eq(s.zeroFoods.personId, personId), inArray(s.zeroFoods.ref, keys))),
      db
        .selectDistinctOn([s.people.id], { id: s.people.id, p: s.people, diet: s.goals.diet, allergens: s.goals.allergens, custom: s.goals.customIngredients })
        .from(s.people)
        .innerJoin(s.goals, eq(s.goals.personId, s.people.id))
        .leftJoin(s.familyMembers, eq(s.familyMembers.personId, s.people.id))
        .where(or(eq(s.people.userId, u.id), eq(s.people.managedBy, u.id), sql`${s.familyMembers.familyId} in (select family_id from family_members where person_id = ${u.personId})`)),
    ])
    const addedSugar = nutrientsFor(food, { qty: 1, unit: 'serving' })?.addedSugar ?? null
    const check = (p: (typeof folks)[number]) => checkFood({ ...food, addedSugar }, { allergens: p.allergens, customIngredients: p.custom, diet: p.diet })
    const me = folks.find((p) => p.id === personId)!
    return {
      food,
      hasShared,
      favorite: fav.length > 0,
      zero: zero[0]?.zero ?? null,
      warnings: check(me),
      family: folks
        .filter((f) => f.id !== personId && (isMine(u, f.p) || familyAccess(f.p).diet))
        .map((f) => ({ personId: f.id, name: f.p.name, color: f.p.color, photo: isMine(u, f.p) ? personPhotoUrl(f.p) : photoFor(familyAccess(f.p), f.p), warnings: check(f) }))
        .filter((p) => p.warnings.warnings.length > 0),
    }
  })

  app.put('/api/foods/:ref/favorite', async (req) => {
    const u = requireUser(req)
    const { ref } = parse(refParam, req.params)
    const b = parse(z.object({ on: z.boolean(), personId: uuid.optional() }), req.body)
    const personId = b.personId ?? u.personId
    await requireManage(u, personId)
    if (b.on) await db.insert(s.favorites).values({ personId, ref }).onConflictDoNothing()
    else await db.delete(s.favorites).where(and(eq(s.favorites.personId, personId), eq(s.favorites.ref, ref)))
    return { ok: true }
  })

  /* ---------- add and fix products ---------- */
  app.post('/api/foods', async (req) => {
    const u = requireUser(req)
    const b = parse(z.object({ scope: z.enum(['everyone', 'mine']), barcode: z.string().max(32).nullish(), data: foodData }), req.body)
    let gtin: string | null = null
    if (b.barcode) {
      const n = normalizeBarcode(b.barcode)
      if (!n.ok) throw badRequest(barcodeProblem(n), 'bad_barcode')
      gtin = n.gtin
    }
    if (b.scope === 'mine') return { ref: await saveMine(u, gtin, null, b.data) }
    await checkEditLimit(u)
    const existing = gtin ? await db.select().from(s.products).where(eq(s.products.gtin, gtin)) : []
    if (existing[0] && !existing[0].hidden) throw new HttpError(409, 'exists', 'Someone already added this product. Open it to fix the numbers.')
    if (existing[0]) return { ref: await editShared(u, existing[0], b.data, 'edit') }
    return { ref: await createShared(u, gtin, null, b.data) }
  })

  app.put('/api/foods/:ref', async (req) => {
    const u = requireUser(req)
    const { ref } = parse(refParam, req.params)
    const b = parse(z.object({ scope: z.enum(['everyone', 'mine']), data: foodData }), req.body)
    if (ref.startsWith('recipe:')) throw badRequest('Open the recipe to change it.')
    const cur = await loadRaw(ref, u.id)
    if (!cur) throw notFound('That food')
    if (b.scope === 'mine') {
      if (cur.source === 'mine') {
        await db.update(s.privateFoods).set({ data: b.data, updatedAt: new Date() }).where(and(eq(s.privateFoods.id, ref.slice(5)), eq(s.privateFoods.userId, u.id)))
        return { ref }
      }
      return { ref: await saveMine(u, cur.gtin, cur.ref, b.data, cur.zeroDefault) }
    }
    await checkEditLimit(u)
    // Sharing a private version turns it into a fix of whatever it was made from.
    const base = cur.source === 'mine' ? (cur.baseRef ? await loadRaw(cur.baseRef) : cur.gtin ? ((await findShared(cur.gtin, [])) ?? (await loadRaw(`usda:${cur.gtin}`)) ?? (await loadRaw(`off:${cur.gtin}`))) : null) : cur
    const shared = base?.source === 'shared' ? base : await findShared(base?.gtin ?? cur.gtin, base ? [base.ref] : [])
    let out: string
    if (shared) {
      const [row] = await db.select().from(s.products).where(eq(s.products.id, shared.ref.slice(7)))
      out = await editShared(u, row!, b.data, 'edit')
    } else {
      const hidden = await db.select().from(s.products).where(or(base ? eq(s.products.baseRef, base.ref) : undefined, cur.gtin ? eq(s.products.gtin, cur.gtin) : undefined) ?? sql`false`)
      out = hidden[0] ? await editShared(u, hidden[0], b.data, 'edit') : await createShared(u, base?.gtin ?? cur.gtin, base, b.data)
    }
    if (cur.source === 'mine') await db.delete(s.privateFoods).where(and(eq(s.privateFoods.id, ref.slice(5)), eq(s.privateFoods.userId, u.id)))
    return { ref: out }
  })

  /** Removes a private version, so the shared one shows again. */
  app.delete('/api/foods/:ref', async (req) => {
    const u = requireUser(req)
    const { ref } = parse(refParam, req.params)
    if (!ref.startsWith('mine:')) throw forbidden('You can only delete your own version.')
    const cur = await loadRaw(ref, u.id)
    if (!cur) throw notFound('That food')
    await db.delete(s.privateFoods).where(and(eq(s.privateFoods.id, ref.slice(5)), eq(s.privateFoods.userId, u.id)))
    return { ref: cur.baseRef ?? null }
  })

  app.get('/api/foods/:ref/history', async (req) => {
    requireUser(req)
    const { ref } = parse(refParam, req.params)
    if (!ref.startsWith('shared:')) return []
    return productHistory(ref.slice(7))
  })
  app.post('/api/foods/:ref/flag', async (req) => {
    const u = requireUser(req)
    limit(`flag:${u.id}`, 20, 36e5)
    const { ref } = parse(refParam, req.params)
    const b = parse(z.object({ reason: txt(300) }), req.body)
    const cur = await loadRaw(ref)
    if (!cur) throw notFound('That food')
    await db.insert(s.productFlags).values({ ref, name: cur.name, reason: b.reason, userId: u.id })
    return { ok: true }
  })

  async function saveMine(u: AuthUser, gtin: string | null, baseRef: string | null, data: FoodData, zeroDefault = false) {
    limit(`mine:${u.id}`, 60, 36e5)
    const [old] = gtin || baseRef ? await db.select().from(s.privateFoods).where(and(eq(s.privateFoods.userId, u.id), or(gtin ? eq(s.privateFoods.gtin, gtin) : undefined, baseRef ? eq(s.privateFoods.baseRef, baseRef) : undefined))) : []
    if (old) {
      await db.update(s.privateFoods).set({ data, updatedAt: new Date() }).where(eq(s.privateFoods.id, old.id))
      return `mine:${old.id}`
    }
    const [r] = await db.insert(s.privateFoods).values({ userId: u.id, gtin, baseRef, data, zeroDefault }).returning({ id: s.privateFoods.id })
    return `mine:${r!.id}`
  }

  /* ---------- recipes and meals ---------- */
  const itemInput = z.object({ ref: ref.nullable(), name: txt(200), brand: z.string().max(80).nullable(), amount, food: foodData, zero: z.boolean() })
  const recipeInput = z.object({ kind: z.enum(['recipe', 'meal']), name: txt(100), servings: z.number().min(0.25).max(200), items: z.array(itemInput).min(1, 'Add at least one food.').max(60), familyId: uuid.nullable() })
  const checkRecipe = async (u: AuthUser, body: unknown) => {
    const b = parse(recipeInput, body)
    if (b.familyId) await requireFamily(u, b.familyId)
    for (const i of b.items) if (!nutrientsFor(i.food, i.amount)) throw badRequest(`The amount for ${i.name} cannot be used. Pick another unit.`)
    return b.kind === 'meal' ? { ...b, servings: 1 } : b
  }
  app.get('/api/recipes', async (req) => visibleRecipes(requireUser(req)))
  app.get('/api/recipes/:id', async (req) => {
    const [r] = await visibleRecipes(requireUser(req), parse(z.object({ id: uuid }), req.params).id)
    if (!r) throw notFound('That recipe')
    return r
  })
  app.post('/api/recipes', async (req) => {
    const u = requireUser(req)
    limit(`recipe:${u.id}`, 60, 36e5)
    const [r] = await db.insert(s.recipes).values({ ...(await checkRecipe(u, req.body)), userId: u.id }).returning({ id: s.recipes.id })
    return { id: r!.id }
  })
  app.put('/api/recipes/:id', async (req) => {
    const u = requireUser(req)
    const { id } = parse(z.object({ id: uuid }), req.params)
    const b = await checkRecipe(u, req.body)
    const r = await db.update(s.recipes).set({ ...b, updatedAt: new Date() }).where(and(eq(s.recipes.id, id), eq(s.recipes.userId, u.id))).returning({ id: s.recipes.id })
    if (!r.length) throw notFound('That recipe')
    return { id }
  })
  app.delete('/api/recipes/:id', async (req) => {
    const u = requireUser(req)
    const { id } = parse(z.object({ id: uuid }), req.params)
    const r = await db.delete(s.recipes).where(and(eq(s.recipes.id, id), eq(s.recipes.userId, u.id))).returning({ id: s.recipes.id })
    if (!r.length) throw notFound('That recipe')
    return { ok: true }
  })
}

async function createShared(u: AuthUser, gtin: string | null, base: Food | null, data: FoodData) {
  // Only the changed groups are kept for Open Food Facts rows, so their data stays in its own table.
  const stored = base?.source === 'off' ? patchFrom(pickData(base), data) : data
  return db.transaction(async (tx) => {
    const [p] = await tx
      .insert(s.products)
      .values({ gtin, baseRef: base && base.source !== 'shared' ? base.ref : null, data: stored, name: data.name, brand: data.brand, createdBy: u.id })
      .onConflictDoNothing()
      .returning()
    if (!p) throw new HttpError(409, 'exists', 'Someone just changed this product. Please open it again.')
    await tx.insert(s.productVersions).values({ productId: p.id, version: 1, action: 'create', data: stored, userId: u.id })
    return `shared:${p.id}`
  })
}

export async function editShared(u: AuthUser, row: typeof s.products.$inferSelect, data: FoodData | Partial<FoodData>, action: 'edit' | 'undo', isPatch = false) {
  const full = data as FoodData
  const base = row.baseRef?.startsWith('off:') ? await loadRaw(row.baseRef) : null
  const stored = base && !isPatch ? patchFrom(pickData(base), full) : data
  const name = data.name ?? base?.name ?? row.name
  const brand = data.brand !== undefined ? data.brand : (base?.brand ?? null)
  return db.transaction(async (tx) => {
    const [cur] = await tx.select().from(s.products).where(eq(s.products.id, row.id)).for('update')
    if (cur!.locked && !u.isAdmin) throw new HttpError(403, 'locked', 'This product is locked by the admin. You can still change it just for you.')
    const [last] = await tx.select({ v: sql<number>`max(${s.productVersions.version})::int` }).from(s.productVersions).where(eq(s.productVersions.productId, row.id))
    const version = (last?.v ?? 0) + 1
    await tx.update(s.products).set({ data: stored, name, brand, version, hidden: false, updatedAt: new Date() }).where(eq(s.products.id, row.id))
    await tx.insert(s.productVersions).values({ productId: row.id, version, action, data: stored, userId: u.id })
    return `shared:${row.id}`
  })
}

export async function productHistory(productId: string) {
  return db
    .select({ version: s.productVersions.version, action: s.productVersions.action, data: s.productVersions.data, at: s.productVersions.createdAt, by: s.people.name })
    .from(s.productVersions)
    .leftJoin(s.people, eq(s.people.userId, s.productVersions.userId))
    .where(eq(s.productVersions.productId, productId))
    .orderBy(desc(s.productVersions.version))
    .limit(50)
}
