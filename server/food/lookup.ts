import { isDeepStrictEqual } from 'node:util'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { matchScore } from './match.ts'
import { type Food, type FoodData, NUTRIENT_KEYS } from '../../shared/nutrition.ts'
import type { LookupResult } from '../../shared/types.ts'
import { db, schema as s } from '../db/index.ts'
import { offLookup, offSearch } from './off.ts'
import { saveOffPhoto } from './photos.ts'
import { hasRoom, SourceDown, usdaIngredients, usdaLive, usdaToFood } from './usda.ts'

type ProductRow = typeof s.products.$inferSelect
type PrivateRow = typeof s.privateFoods.$inferSelect
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Name, brand, numbers and ingredients each move as one group, so numbers from two sources never mix. */
export function patchFrom(base: FoodData, next: FoodData): Partial<FoodData> {
  const out: Partial<FoodData> = {}
  const same = (...keys: (keyof FoodData)[]) => keys.every((k) => isDeepStrictEqual(base[k], next[k]))
  if (!same('name')) out.name = next.name
  if (!same('brand')) out.brand = next.brand
  if (!same('basis', 'servingSize', 'servingUnit', 'household', 'nutrients')) {
    out.basis = next.basis
    out.servingSize = next.servingSize
    out.servingUnit = next.servingUnit
    out.household = next.household
    out.nutrients = next.nutrients
  }
  if (!same('ingredients', 'allergens')) {
    out.ingredients = next.ingredients
    out.allergens = next.allergens
  }
  return out
}

export const offToFood = (r: { gtin: string; data: FoodData; fetchedAt?: Date }): Food => ({
  ...r.data,
  ref: `off:${r.gtin}`,
  source: 'off',
  gtin: r.gtin,
  zeroDefault: false,
  updatedAt: r.fetchedAt?.toISOString() ?? null,
})
const privateToFood = (r: PrivateRow): Food => ({
  ...r.data,
  ref: `mine:${r.id}`,
  source: 'mine',
  gtin: r.gtin,
  zeroDefault: r.zeroDefault,
  baseRef: r.baseRef,
  updatedAt: r.updatedAt.toISOString(),
})
async function sharedToFood(r: ProductRow): Promise<Food | null> {
  const base = r.baseRef ? await loadRaw(r.baseRef) : null
  const data = { ...(base ? pickData(base) : {}), ...r.data } as FoodData
  if (!data.nutrients) return null
  return {
    ...data,
    ref: `shared:${r.id}`,
    source: 'shared',
    gtin: r.gtin,
    zeroDefault: base?.zeroDefault ?? false,
    locked: r.locked,
    baseRef: r.baseRef,
    updatedAt: r.updatedAt.toISOString(),
  }
}
export const pickData = (f: FoodData): FoodData => ({
  name: f.name,
  brand: f.brand,
  basis: f.basis,
  servingSize: f.servingSize,
  servingUnit: f.servingUnit,
  household: f.household,
  nutrients: f.nutrients,
  ingredients: f.ingredients,
  allergens: f.allergens,
})

/** Loads one exact row. Private rows need the owner. */
export async function loadRaw(ref: string, userId?: string): Promise<Food | null> {
  const i = ref.indexOf(':')
  const kind = ref.slice(0, i)
  const key = ref.slice(i + 1)
  if (kind === 'usda' && /^\d{1,14}$/.test(key)) {
    const where = key.length === 14 ? eq(s.usdaFoods.gtin, key) : Number(key) < 2 ** 31 ? eq(s.usdaFoods.fdcId, Number(key)) : sql`false`
    const [r] = await db.select().from(s.usdaFoods).where(where)
    return r ? usdaToFood(r) : null
  }
  if (kind === 'off' && /^\d{14}$/.test(key)) {
    const [r] = await db.select().from(s.offFoods).where(eq(s.offFoods.gtin, key))
    return r ? offToFood(r) : null
  }
  if (kind === 'shared' && UUID.test(key)) {
    const [r] = await db.select().from(s.products).where(and(eq(s.products.id, key), eq(s.products.hidden, false)))
    return r ? sharedToFood(r) : null
  }
  if (kind === 'mine' && UUID.test(key) && userId) {
    const [r] = await db.select().from(s.privateFoods).where(and(eq(s.privateFoods.id, key), eq(s.privateFoods.userId, userId)))
    return r ? privateToFood(r) : null
  }
  return null
}

async function findMine(userId: string, gtin: string | null, refs: string[]): Promise<Food | null> {
  const tests = [...(gtin ? [eq(s.privateFoods.gtin, gtin)] : []), ...(refs.length ? [inArray(s.privateFoods.baseRef, refs)] : [])]
  if (!tests.length) return null
  const [r] = await db.select().from(s.privateFoods).where(and(eq(s.privateFoods.userId, userId), or(...tests))).limit(1)
  return r ? privateToFood(r) : null
}
export async function findShared(gtin: string | null, refs: string[]): Promise<Food | null> {
  const tests = [...(gtin ? [eq(s.products.gtin, gtin)] : []), ...(refs.length ? [inArray(s.products.baseRef, refs)] : [])]
  if (!tests.length) return null
  const [r] = await db.select().from(s.products).where(and(eq(s.products.hidden, false), or(...tests))).limit(1)
  return r ? sharedToFood(r) : null
}

/** The version this user should see: their own, then the shared one, then the original. */
export async function resolveFood(ref: string, userId: string): Promise<{ food: Food; hasShared: boolean } | null> {
  let raw = await loadRaw(ref, userId)
  if (!raw && ref.startsWith('usda:') && ref.length === 19) raw = await usdaLive(ref.slice(5)).catch(() => null)
  if (!raw) return null
  if (raw.source === 'mine') {
    const hasShared = !!raw.baseRef || !!(raw.gtin && (await findShared(raw.gtin, [])))
    return { food: raw, hasShared }
  }
  const refs = [ref, ...(raw.baseRef ? [raw.baseRef] : [])]
  const shared = raw.source === 'shared' ? raw : await findShared(raw.gtin, refs)
  const mine = await findMine(userId, raw.gtin, shared ? [...refs, shared.ref] : refs)
  let food = mine ?? shared ?? raw
  if (food.source === 'usda' && food.gtin && !food.ingredients) {
    const [r] = await db.select({ id: s.usdaFoods.fdcId }).from(s.usdaFoods).where(eq(s.usdaFoods.gtin, food.gtin))
    if (r) food = { ...food, ingredients: await usdaIngredients(r.id) }
  }
  return { food, hasShared: !!mine }
}

const usable = (f: FoodData) => f.nutrients.calories !== null || NUTRIENT_KEYS.filter((k) => f.nutrients[k] !== null).length >= 3

/** `photo` is left out when a browser sent the values, because only the server's own answer is kept for pictures. */
export async function saveOff(gtin: string, data: FoodData, serverChecked: boolean, photo?: string | null) {
  if (!(await hasRoom())) return
  if (photo !== undefined) await saveOffPhoto(gtin, photo)
  await db
    .insert(s.offFoods)
    .values({ gtin, data, serverChecked })
    .onConflictDoUpdate({
      target: s.offFoods.gtin,
      set: { data, serverChecked, fetchedAt: new Date() },
      // Values from a browser never replace values that the server read itself.
      setWhere: serverChecked ? undefined : eq(s.offFoods.serverChecked, false),
    })
}

/** The full lookup order from the plan. A source that is down is skipped and is never treated as "not found". */
export async function lookupBarcode(gtin: string, userId: string, opts: { browserTried?: boolean } = {}): Promise<LookupResult> {
  const local = (await findMine(userId, gtin, [])) ?? (await findShared(gtin, []))
  if (local) return { status: 'found', food: local }
  const usda = await loadRaw(`usda:${gtin}`)
  if (usda) return { status: 'found', food: (await resolveFood(usda.ref, userId))!.food }

  const [saved] = await db.select().from(s.offFoods).where(eq(s.offFoods.gtin, gtin))
  if (saved?.serverChecked && usable(saved.data)) return { status: 'found', food: offToFood(saved) }

  let down = false
  let offDown = false
  let partial: Food | null = saved ? offToFood(saved) : null
  try {
    const found = await offLookup(gtin)
    const data = found?.data
    if (data) {
      await saveOff(gtin, data, true, found.photo)
      const food = offToFood({ gtin, data, fetchedAt: new Date() })
      if (usable(data)) return { status: 'found', food }
      partial = food
    } else if (saved && !saved.serverChecked) partial = null
  } catch (e) {
    if (!(e instanceof SourceDown)) throw e
    down = offDown = true
    if (partial && usable(partial)) return { status: 'found', food: partial }
  }
  try {
    const live = await usdaLive(gtin)
    if (live) return { status: 'found', food: live }
  } catch (e) {
    if (!(e instanceof SourceDown)) throw e
    down = true
  }
  if (offDown && !opts.browserTried) return { status: 'try_browser', gtin }
  // A product with a name but no numbers still helps. Missing values show as "not listed".
  if (partial) return { status: 'found', food: partial }
  return { status: down ? 'unavailable' : 'not_found', gtin }
}

/* ---------- search ---------- */

export function toTsQuery(q: string): string | null {
  const words = q.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean).slice(0, 6)
  return words.length ? words.map((w) => `${w}:*`).join(' & ') : null
}

/** Searches our own database only. */
export async function searchFoods(q: string, userId: string, limit = 40): Promise<Food[]> {
  const ts = toTsQuery(q)
  if (!ts) return []
  const query = sql`to_tsquery('english', ${ts})`
  const vec = (n: any, b: any) => sql`to_tsvector('english', ${n} || ' ' || coalesce(${b}, ''))`
  const u = s.usdaFoods
  const p = s.products
  const m = s.privateFoods
  // Common words match many thousands of rows, so only a slice of them is ranked.
  const branded = db
    .select({ id: u.fdcId, len: sql<number>`length(${u.name})`.as('len') })
    .from(u)
    .where(and(eq(u.kind, 'b'), sql`${vec(u.name, u.brand)} @@ ${query}`))
    .limit(2500)
    .as('hit')
  const [mine, shared, basic, brandedRows, off] = await Promise.all([
    db.select().from(m).where(and(eq(m.userId, userId), sql`${vec(sql`${m.data} ->> 'name'`, sql`${m.data} ->> 'brand'`)} @@ ${query}`)).limit(limit),
    db.select().from(p).where(and(eq(p.hidden, false), sql`${vec(p.name, p.brand)} @@ ${query}`)).limit(limit),
    db.select().from(u).where(and(sql`${u.kind} <> 'b'`, sql`${vec(u.name, u.brand)} @@ ${query}`)).orderBy(sql`length(${u.name})`).limit(400),
    db.select({ food: u }).from(branded).innerJoin(u, eq(u.fdcId, branded.id)).orderBy(branded.len).limit(limit),
    db.select().from(s.offFoods).where(sql`to_tsvector('english', (${s.offFoods.data} ->> 'name') || ' ' || coalesce(${s.offFoods.data} ->> 'brand', '')) @@ ${query}`).limit(limit),
  ])
  const sharedFoods = (await Promise.all(shared.map(sharedToFood))).filter((f): f is Food => !!f)
  const all = [...mine.map(privateToFood), ...sharedFoods, ...basic.map(usdaToFood), ...brandedRows.map((r) => usdaToFood(r.food)), ...off.map(offToFood)]
  const seen = new Set<string>()
  const list: Food[] = []
  for (const f of all) {
    const keys = [f.ref, f.gtin, f.baseRef].filter((k): k is string => !!k)
    if (keys.some((k) => seen.has(k))) continue
    keys.forEach((k) => seen.add(k))
    list.push(f)
  }
  return list
    .map((f, i) => ({ f, i, score: matchScore(f, q) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => ({ ...x.f, ingredients: null }))
}

export async function searchOff(q: string): Promise<Food[]> {
  const found = await offSearch(q)
  for (const f of found) await saveOff(f.gtin, f.data, true, f.photo)
  return found.map(offToFood)
}
