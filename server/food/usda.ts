import { eq, sql } from 'drizzle-orm'
import { normalizeDataBarcode } from '../../shared/barcode.ts'
import { LIMITS } from '../../shared/config.ts'
import { type Food, kjToKcal, NUTRIENT_KEYS, type NutrientKey, type Nutrients, emptyNutrients, vitaminDIuToMcg } from '../../shared/nutrition.ts'
import { isZeroByDefault } from '../../shared/produce.ts'
import { db, schema as s } from '../db/index.ts'
import { env } from '../env.ts'

export type UsdaRow = typeof s.usdaFoods.$inferInsert

/** Turns USDA nutrient rows into our units. USDA values are per 100 g or 100 ml. */
export function mapUsdaNutrients(list: { id: number; amount: number | null | undefined; unit?: string }[]): Nutrients {
  const n = emptyNutrients()
  const by = new Map<number, { amount: number; unit: string }>()
  for (const x of list) if (typeof x.amount === 'number' && Number.isFinite(x.amount) && x.amount >= 0) by.set(x.id, { amount: x.amount, unit: (x.unit ?? '').toUpperCase() })
  const first = (...ids: number[]) => ids.map((i) => by.get(i)).find(Boolean)
  const grams = (key: NutrientKey, ...ids: number[]) => {
    const v = first(...ids)
    if (v) n[key] = v.unit === 'MG' ? v.amount / 1000 : v.amount
  }
  const mg = (key: NutrientKey, ...ids: number[]) => {
    const v = first(...ids)
    if (v) n[key] = v.unit === 'G' ? v.amount * 1000 : v.unit === 'UG' ? v.amount / 1000 : v.amount
  }
  const kcal = first(1008, 2048, 2047)
  if (kcal) n.calories = kcal.unit === 'KJ' ? kjToKcal(kcal.amount) : kcal.amount
  else if (by.has(1062)) n.calories = kjToKcal(by.get(1062)!.amount)
  grams('fat', 1004, 1085)
  grams('satFat', 1258)
  grams('transFat', 1257)
  mg('cholesterol', 1253)
  mg('sodium', 1093)
  grams('carbs', 1005, 1050)
  grams('fiber', 1079, 2033)
  grams('sugar', 2000, 1063)
  grams('addedSugar', 1235)
  grams('protein', 1003)
  mg('calcium', 1087)
  mg('iron', 1089)
  mg('potassium', 1092)
  const d = by.get(1114)
  if (d) n.vitaminD = d.unit === 'MG' ? d.amount * 1000 : d.amount
  else if (by.has(1110)) n.vitaminD = vitaminDIuToMcg(by.get(1110)!.amount)
  return n
}

export const packNutrients = (n: Nutrients) => NUTRIENT_KEYS.map((k) => n[k]) as number[]
export const unpackNutrients = (a: (number | null)[]) => {
  const n = emptyNutrients()
  NUTRIENT_KEYS.forEach((k, i) => (n[k] = a[i] ?? null))
  return n
}

export function usdaUnit(u: string | null | undefined): 'g' | 'ml' | null {
  const x = (u ?? '').trim().toLowerCase()
  if (x === 'g' || x === 'grm' || x === 'gram' || x === 'grams') return 'g'
  if (x === 'ml' || x === 'mlt' || x === 'milliliter') return 'ml'
  return null
}

const SMALL = new Set(['and', 'or', 'with', 'in', 'of', 'the', 'a'])
/** USDA names are often ALL CAPS. */
export function tidyName(t: string): string {
  const x = t.replace(/\s+/g, ' ').trim()
  if (x !== x.toUpperCase()) return x
  return x
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/^[^a-z]*[a-z]/, (c) => c.toUpperCase())))
    .join(' ')
}
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null)

/** RACC and NLEA serving are label law words for a normal serving. */
function portionText(p: any): string {
  const unit = p.measureUnit?.name && p.measureUnit.name !== 'undetermined' ? p.measureUnit.name : ''
  return [p.amount ?? p.value ?? 1, unit, p.modifier ?? '']
    .join(' ')
    .replace(/\bNLEA serving\b|\bRACC\b/g, 'serving')
    .replace(/\s*\(1 serving\)/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}
/** Handles both the download files and the live API, which use slightly different shapes. */
export function toUsdaRow(f: any): UsdaRow | null {
  const name = text(f?.description, 200)
  const fdcId = Number(f?.fdcId)
  if (!name || !Number.isInteger(fdcId)) return null
  const type = String(f.dataType ?? '').toLowerCase()
  const kind = type.startsWith('branded') ? 'b' : type.startsWith('foundation') ? 'f' : type.startsWith('sr') ? 's' : null
  if (!kind) return null
  const gtin = kind === 'b' ? normalizeDataBarcode(String(f.gtinUpc ?? '')) : null
  if (kind === 'b' && !gtin) return null
  const nutrients = mapUsdaNutrients(
    (f.foodNutrients ?? []).map((x: any) => ({
      id: Number(x.nutrient?.id ?? x.nutrientId),
      amount: x.amount ?? x.value,
      unit: x.nutrient?.unitName ?? x.unitName,
    })),
  )
  if (NUTRIENT_KEYS.every((k) => nutrients[k] === null)) return null

  let servingSize: number | null = null
  let servingUnit: 'g' | 'ml' | null = null
  let household: string | null = null
  if (kind === 'b') {
    servingUnit = usdaUnit(f.servingSizeUnit)
    servingSize = servingUnit && Number(f.servingSize) > 0 ? Number(f.servingSize) : null
    if (!servingSize) servingUnit = null
    household = text(f.householdServingFullText, 80)?.toLowerCase() ?? null
  } else {
    // The way people count it comes first, like 1 medium banana or 1 large egg.
    const all = (f.foodPortions ?? []).filter((x: any) => Number(x.gramWeight) > 0).map((x: any) => ({ g: Number(x.gramWeight), text: portionText(x) }))
    const likes = [/^egg/i.test(name) ? /^1 large\b/ : /^(oil|honey|butter|sugar|syrup|salad dressing|mayonnaise|jam)/i.test(name) ? /^1 (tbsp|tablespoon)\b/ : /^1 medium\b/, /^1 large\b/, /^1 (breast|fillet|slice|fruit)\b/, /^1 cup,? (chopped|sliced|cubes|slices)\b/]
    const odd = /^1 (bunch|head|pint|quart|lb|package|container)\b|jumbo|extra large|pureed|yield from|tsp|tbsp|fl oz|leaf|sprig/
    const p = likes.map((re) => all.find((x: any) => re.test(x.text))).find(Boolean) ?? all.find((x: any) => !odd.test(x.text)) ?? all[0]
    if (p) {
      servingSize = p.g
      servingUnit = 'g'
      household = p.text
    }
  }
  const category = typeof f.foodCategory === 'object' ? f.foodCategory?.description : f.foodCategory
  return {
    fdcId,
    gtin,
    kind,
    name: tidyName(name.replace(/ \(Includes foods for USDA's Food Distribution Program\)/i, '')),
    brand: kind === 'b' ? (tidyName(text(f.brandName, 80) ?? text(f.brandOwner, 80) ?? '') || null) : null,
    perMl: servingUnit === 'ml',
    servingSize,
    servingUnit,
    household,
    ingredients: kind === 'b' ? text(f.ingredients, 4000) : null,
    nutrients: packNutrients(nutrients),
    zeroDefault: kind !== 'b' && isZeroByDefault(category, name),
    published: usdaDate(f.publicationDate ?? f.publishedDate),
  }
}
export function usdaDate(d: unknown): string | null {
  if (typeof d !== 'string') return null
  const us = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (us) return `${us[3]}-${us[1]!.padStart(2, '0')}-${us[2]!.padStart(2, '0')}`
  return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null
}

/** Branded rows use the barcode as their name, because USDA gives them a new id with each update. */
export const usdaRef = (r: { gtin?: string | null; fdcId: number }) => `usda:${r.gtin ?? r.fdcId}`

export function usdaToFood(r: typeof s.usdaFoods.$inferSelect): Food {
  return {
    ref: usdaRef(r),
    source: 'usda',
    gtin: r.gtin,
    name: r.name,
    brand: r.brand,
    basis: r.perMl ? '100ml' : '100g',
    servingSize: r.servingSize,
    servingUnit: r.servingUnit,
    household: r.household,
    nutrients: unpackNutrients(r.nutrients),
    ingredients: r.ingredients,
    allergens: null,
    zeroDefault: r.zeroDefault,
    updatedAt: r.published,
  }
}

export class SourceDown extends Error {}

/** Live USDA lookup. Returns null only when USDA answered and does not have it. */
export async function usdaLive(gtin: string): Promise<Food | null> {
  if (!env.usdaKey) return null
  const short = gtin.replace(/^0+/, '')
  const tries = [...new Set([short.padStart(12, '0'), short.padStart(14, '0')])]
  for (const q of tries) {
    let res: Response
    try {
      res = await fetch(`${env.usdaUrl}/foods/search?query=${q}&dataType=Branded&pageSize=10`, {
        headers: { 'X-Api-Key': env.usdaKey },
        signal: AbortSignal.timeout(8000),
      })
    } catch {
      throw new SourceDown('usda')
    }
    if (!res.ok) throw new SourceDown('usda')
    const json: any = await res.json().catch(() => {
      throw new SourceDown('usda')
    })
    const rows = (json.foods ?? [])
      .map(toUsdaRow)
      .filter((r: UsdaRow | null): r is UsdaRow => r?.gtin === gtin)
      .sort((a: UsdaRow, b: UsdaRow) => (b.published ?? '').localeCompare(a.published ?? ''))
    if (rows[0]) {
      const row = rows[0] as UsdaRow
      if (await hasRoom()) await db.insert(s.usdaFoods).values(row).onConflictDoNothing()
      return usdaToFood({ ...row } as typeof s.usdaFoods.$inferSelect)
    }
  }
  return null
}

/** Gets the ingredients for a row whose text was left out to save space. */
export async function usdaIngredients(fdcId: number): Promise<string | null> {
  if (!env.usdaKey) return null
  try {
    const res = await fetch(`${env.usdaUrl}/food/${fdcId}`, { headers: { 'X-Api-Key': env.usdaKey }, signal: AbortSignal.timeout(5000) })
    if (!res.ok) return null
    const json: any = await res.json()
    const t = text(json.ingredients, 4000)
    if (t && (await hasRoom())) await db.update(s.usdaFoods).set({ ingredients: t }).where(eq(s.usdaFoods.fdcId, fdcId))
    return t
  } catch {
    return null
  }
}

let size = { mb: 0, at: 0 }
export async function databaseMb(fresh = false): Promise<number> {
  if (fresh || Date.now() - size.at > 10 * 6e4) {
    const r = await db.execute<{ b: string }>(sql`select pg_database_size(current_database()) as b`)
    size = { mb: Number(r.rows[0]!.b) / 1048576, at: Date.now() }
  }
  return size.mb
}
/** Saved copies of outside data stop when the database is nearly full. Diaries always have room left. */
export const hasRoom = async () => (await databaseMb()) < LIMITS.databaseMaxMb
