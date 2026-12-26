import { APP_NAME, APP_VERSION } from '../../shared/config.ts'
import { allergenLabel, allergensFromOffTags } from '../../shared/allergens.ts'
import { displayBarcode, normalizeDataBarcode } from '../../shared/barcode.ts'
import { type Basis, emptyNutrients, type FoodData, kjToKcal, type NutrientKey, type Nutrients, NUTRIENT_KEYS, saltToSodium } from '../../shared/nutrition.ts'
import { env } from '../env.ts'
import { SourceDown } from './usda.ts'

export const OFF_FIELDS =
  'code,product_name,product_name_en,generic_name,brands,nutrition,nutriments,nutrition_data_per,serving_size,serving_quantity,serving_quantity_unit,product_quantity_unit,ingredients_text,ingredients_text_en,allergens_tags,traces_tags,image_front_url'
/** v3.6 is the current version. The parser also reads the older nutrition format. */
export const offPath = (gtin: string) => `/api/v3.6/product/${displayBarcode(gtin)}.json?fields=${OFF_FIELDS}`

/** Keeps us under the Open Food Facts limits for one IP address. */
export class RateQueue {
  private times: number[] = []
  private blockedUntil = 0
  constructor(
    private perMinute: number,
    private maxWaitMs: number,
  ) {}
  async take(): Promise<boolean> {
    const start = Date.now()
    for (;;) {
      const now = Date.now()
      if (now < this.blockedUntil) return false
      this.times = this.times.filter((t) => now - t < 60_000)
      if (this.times.length < this.perMinute) {
        this.times.push(now)
        return true
      }
      const wait = this.times[0]! + 60_000 - now
      if (now + wait - start > this.maxWaitMs) return false
      await new Promise((r) => setTimeout(r, wait + 5))
    }
  }
  block(ms: number) {
    this.blockedUntil = Date.now() + ms
  }
  reset() {
    this.times = []
    this.blockedUntil = 0
  }
}
export const offReads = new RateQueue(14, 3000)
export const offSearches = new RateQueue(9, 5000)

const headers = () => ({ 'User-Agent': `${APP_NAME}/${APP_VERSION} (${env.contactEmail ?? 'no contact set'})`, Accept: 'application/json' })

async function offFetch(path: string, queue: RateQueue): Promise<{ status: number; json: any }> {
  if (!(await queue.take())) throw new SourceDown('limited')
  let res: Response
  try {
    res = await fetch(env.offUrl + path, { headers: headers(), signal: AbortSignal.timeout(8000) })
  } catch {
    throw new SourceDown('off')
  }
  if (res.status === 429 || res.status === 403 || res.status === 503) {
    queue.block(60_000)
    throw new SourceDown('limited')
  }
  if (!res.ok && res.status !== 404) throw new SourceDown('off')
  const json = await res.json().catch(() => {
    throw new SourceDown('off')
  })
  return { status: res.status, json }
}

/** Returns null only when Open Food Facts clearly says it does not have the product. */
export async function offLookup(gtin: string): Promise<{ data: FoodData; photo: string | null } | null> {
  const { status, json } = await offFetch(offPath(gtin), offReads)
  if (json?.result?.id === 'product_not_found') return null
  if (status === 404) throw new SourceDown('off')
  if (!json?.product) throw new SourceDown('off')
  const data = parseOff(json.product)
  return data && { data, photo: offPhotoUrl(json.product) }
}

/** Only links to their own picture server are kept. */
export const offPhotoUrl = (p: any): string | null => {
  const u = p?.image_front_url
  return typeof u === 'string' && u.length < 300 && /^https:\/\/images\.openfoodfacts\.org\/images\/products\/[\w/.-]+\.jpg$/.test(u) && !u.includes('..') ? u : null
}
export const offPhotos = new RateQueue(4, 0)
/**
 * Asks for the front pictures of many barcodes in one request.
 * A barcode that is missing from the answer has no picture there.
 */
export async function offPhotoLookup(gtins: string[]): Promise<Map<string, string | null>> {
  const params = new URLSearchParams({ code: gtins.map(displayBarcode).join(','), fields: 'code,image_front_url', page_size: '50' })
  const { status, json } = await offFetch(`/api/v2/search?${params}`, offPhotos)
  if (status === 404 || !Array.isArray(json?.products)) throw new SourceDown('off')
  const out = new Map<string, string | null>(gtins.map((g) => [g, null]))
  for (const p of json.products) {
    const gtin = normalizeDataBarcode(String(p?.code ?? ''))
    if (gtin && out.has(gtin)) out.set(gtin, offPhotoUrl(p))
  }
  return out
}

/** Full text search. Open Food Facts only has this on the older search page, not in v3. */
export async function offSearch(q: string): Promise<{ gtin: string; data: FoodData; photo: string | null }[]> {
  const params = new URLSearchParams({ search_terms: q, search_simple: '1', action: 'process', json: '1', page_size: '24', fields: OFF_FIELDS })
  const { status, json } = await offFetch(`/cgi/search.pl?${params}`, offSearches)
  if (status === 404 || !Array.isArray(json?.products)) throw new SourceDown('off')
  const out: { gtin: string; data: FoodData; photo: string | null }[] = []
  for (const p of json.products) {
    const gtin = normalizeDataBarcode(String(p?.code ?? ''))
    const data = gtin && parseOff(p)
    if (gtin && data && !out.some((o) => o.gtin === gtin)) out.push({ gtin, data, photo: offPhotoUrl(p) })
  }
  return out
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : null)

/** Every value from Open Food Facts is in grams, apart from energy. */
function mapOff(get: (k: string) => number | null): Nutrients {
  const n = emptyNutrients()
  const kj = get('energy-kj') ?? get('energy')
  n.calories = get('energy-kcal') ?? (kj === null ? null : kjToKcal(kj))
  const g: [NutrientKey, string][] = [
    ['fat', 'fat'],
    ['satFat', 'saturated-fat'],
    ['transFat', 'trans-fat'],
    ['fiber', 'fiber'],
    ['sugar', 'sugars'],
    ['addedSugar', 'added-sugars'],
    ['protein', 'proteins'],
  ]
  for (const [k, o] of g) n[k] = get(o)
  n.carbs = get('carbohydrates-total') ?? get('carbohydrates')
  const salt = get('salt')
  const sodium = get('sodium') ?? (salt === null ? null : saltToSodium(salt))
  n.sodium = sodium === null ? null : sodium * 1000
  const mg: [NutrientKey, string][] = [
    ['cholesterol', 'cholesterol'],
    ['calcium', 'calcium'],
    ['iron', 'iron'],
    ['potassium', 'potassium'],
  ]
  for (const [k, o] of mg) {
    const v = get(o)
    n[k] = v === null ? null : v * 1000
  }
  const d = get('vitamin-d')
  n.vitaminD = d === null ? null : d * 1e6
  return n
}
const hasAny = (n: Nutrients) => NUTRIENT_KEYS.some((k) => n[k] !== null)

/** Serving set values can be in the unit printed on the label, so they are turned into grams first. */
const UNIT_TO_G: Record<string, number> = { g: 1, mg: 1e-3, µg: 1e-6, μg: 1e-6, mcg: 1e-6, ug: 1e-6, kg: 1000 }

export function parseOff(p: any): FoodData | null {
  let name = str(p?.product_name_en, 200) ?? str(p?.product_name, 200) ?? str(p?.generic_name, 200)
  if (!name) return null

  // "Quantity" from Open Food Facts is a number when they could read the serving text.
  let servingSize = num(p.serving_quantity)
  const servingText = str(p.serving_size, 80)
  let servingUnit: 'g' | 'ml' | null =
    p.serving_quantity_unit === 'ml' ? 'ml' : p.serving_quantity_unit === 'g' ? 'g' : servingText && /\d\s*(?:ml|cl|l)\b/i.test(servingText) && !/\d\s*g\b/i.test(servingText) ? 'ml' : servingText && /\d\s*g\b/i.test(servingText) ? 'g' : null
  if (!servingSize || !servingUnit) {
    servingSize = null
    servingUnit = null
  }

  let basis: Basis = '100g'
  let nutrients = emptyNutrients()
  const agg = p.nutrition?.aggregated_set
  if (agg?.nutrients) {
    // Estimates are left out. We only show numbers that came from a label or a lab.
    nutrients = mapOff((k) => {
      const v = agg.nutrients[k]
      // "~" on energy means their system worked it out from the other nutrients.
      if (!v || v.source === 'estimate' || v.modifier === '-' || (k.startsWith('energy') && v.modifier === '~')) return null
      return num(v.value)
    })
    basis = agg.per === '100ml' ? '100ml' : '100g'
    if (agg.preparation === 'prepared' && hasAny(nutrients)) name = `${name} (prepared)`
  }
  if (!hasAny(nutrients) && Array.isArray(p.nutrition?.input_sets)) {
    const sets = p.nutrition.input_sets.filter((x: any) => x?.nutrients && x.source !== 'estimate')
    const set = sets.find((x: any) => x.preparation !== 'prepared') ?? sets[0]
    if (set) {
      nutrients = mapOff((k) => {
        const v = set.nutrients[k]
        if (!v || v.modifier === '-') return null
        const x = num(v.value)
        if (x === null || k.startsWith('energy')) return x
        const f = UNIT_TO_G[String(v.unit ?? 'g')]
        return f === undefined ? null : x * f
      })
      basis = set.per === '100ml' ? '100ml' : set.per === '100g' ? '100g' : 'serving'
      if (basis === 'serving' && num(set.per_quantity) && (set.per_unit === 'g' || set.per_unit === 'ml')) {
        servingSize = num(set.per_quantity)
        servingUnit = set.per_unit
      }
    }
  }
  if (!hasAny(nutrients) && p.nutriments) {
    const o = p.nutriments
    nutrients = mapOff((k) => num(o[`${k}_100g`]))
    const drink = servingUnit === 'ml' || p.product_quantity_unit === 'ml'
    basis = drink ? '100ml' : '100g'
    if (!hasAny(nutrients)) {
      nutrients = mapOff((k) => num(o[`${k}_serving`]))
      basis = 'serving'
    }
  }

  const allergens = allergensFromOffTags(p.allergens_tags)
  const traces = allergensFromOffTags(p.traces_tags).filter((a) => !allergens.includes(a))
  let ingredients = str(p.ingredients_text_en, 4000) ?? str(p.ingredients_text, 4000)
  if (traces.length) ingredients = `${ingredients ? `${ingredients.replace(/\.?$/, '.')} ` : ''}May contain ${traces.map((t) => allergenLabel(t).toLowerCase()).join(', ')}.`
  const household = servingText?.replace(/\(?\s*\d+(?:[.,]\d+)?\s*(?:g|ml|gr|grams?|cl)\s*\)?/gi, ' ').replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim()
  return {
    name,
    brand: str(Array.isArray(p.brands) ? p.brands[0] : typeof p.brands === 'string' ? p.brands.split(',')[0] : null, 80),
    basis,
    servingSize,
    servingUnit,
    household: household && /^[\d/.\s]+[a-z]/i.test(household) ? household.toLowerCase() : null,
    nutrients,
    ingredients,
    allergens: allergens.length ? allergens : null,
  }
}
