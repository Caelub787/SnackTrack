/** Nutrients in the order of a US label. Values in the app are always in these units. */
export const NUTRIENTS = [
  { key: 'calories', label: 'Calories', unit: 'kcal', digits: 0, indent: 0, dv: null },
  { key: 'fat', label: 'Total Fat', unit: 'g', digits: 1, indent: 0, dv: 78 },
  { key: 'satFat', label: 'Saturated Fat', unit: 'g', digits: 1, indent: 1, dv: 20 },
  { key: 'transFat', label: 'Trans Fat', unit: 'g', digits: 1, indent: 1, dv: null },
  { key: 'cholesterol', label: 'Cholesterol', unit: 'mg', digits: 0, indent: 0, dv: 300 },
  { key: 'sodium', label: 'Sodium', unit: 'mg', digits: 0, indent: 0, dv: 2300 },
  { key: 'carbs', label: 'Total Carbohydrate', unit: 'g', digits: 1, indent: 0, dv: 275 },
  { key: 'fiber', label: 'Dietary Fiber', unit: 'g', digits: 1, indent: 1, dv: 28 },
  { key: 'sugar', label: 'Total Sugars', unit: 'g', digits: 1, indent: 1, dv: null },
  { key: 'addedSugar', label: 'Added Sugars', unit: 'g', digits: 1, indent: 2, dv: 50 },
  { key: 'protein', label: 'Protein', unit: 'g', digits: 1, indent: 0, dv: 50 },
  { key: 'vitaminD', label: 'Vitamin D', unit: 'mcg', digits: 1, indent: 0, dv: 20 },
  { key: 'calcium', label: 'Calcium', unit: 'mg', digits: 0, indent: 0, dv: 1300 },
  { key: 'iron', label: 'Iron', unit: 'mg', digits: 1, indent: 0, dv: 18 },
  { key: 'potassium', label: 'Potassium', unit: 'mg', digits: 0, indent: 0, dv: 4700 },
] as const

export type NutrientKey = (typeof NUTRIENTS)[number]['key']
/** null means "not listed". It never means zero. */
export type Nutrients = Record<NutrientKey, number | null>

export const NUTRIENT_KEYS = NUTRIENTS.map((n) => n.key) as NutrientKey[]
export const nutrientInfo = (key: NutrientKey) => NUTRIENTS.find((n) => n.key === key)!

export function emptyNutrients(): Nutrients {
  return Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as Nutrients
}

/** What the stored numbers are for: 1 serving, 100 g or 100 ml. */
export type Basis = 'serving' | '100g' | '100ml'
export type SizeUnit = 'g' | 'ml'
export type AmountUnit = 'serving' | 'household' | 'g' | 'oz' | 'ml' | 'floz'
export interface Amount {
  qty: number
  unit: AmountUnit
}

export type FoodSource = 'mine' | 'shared' | 'usda' | 'off' | 'recipe'

export interface FoodData {
  name: string
  brand: string | null
  basis: Basis
  /** The size of one serving, when the label gives it. */
  servingSize: number | null
  servingUnit: SizeUnit | null
  /** Text such as "2 cookies" that describes one serving. */
  household: string | null
  nutrients: Nutrients
  ingredients: string | null
  /** Allergen keys that the source lists. null means the source has no allergen data. */
  allergens: string[] | null
}

export interface Food extends FoodData {
  ref: string
  source: FoodSource
  gtin: string | null
  /** Plain fruit or non starchy vegetable. Counts as 0 points by default. */
  zeroDefault: boolean
  locked?: boolean
  /** The row this version was made from, if any. */
  baseRef?: string | null
  updatedAt?: string | null
  photo?: FoodPhoto | null
}
/** `off` pictures load from Open Food Facts. `user` pictures were added by someone here. */
export interface FoodPhoto {
  url: string
  from: 'off' | 'user'
}

export const GRAMS_PER_OZ = 28.349523125
export const ML_PER_FLOZ = 29.5735295625
export const KJ_PER_KCAL = 4.184

export const kjToKcal = (kj: number) => kj / KJ_PER_KCAL
/** Salt and sodium in the same unit. */
export const saltToSodium = (salt: number) => salt / 2.5
export const gToMg = (g: number) => g * 1000
export const vitaminDIuToMcg = (iu: number) => iu / 40

/** Reads "2 cookies", "1/2 cup" or "1 1/2 slices". */
export function parseHousehold(text: string | null | undefined): { count: number; label: string } | null {
  if (!text) return null
  const m = text.trim().match(/^(?:(\d+)\s+(\d+)\s*\/\s*(\d+)|(\d+)\s*\/\s*(\d+)|(\d*\.?\d+))\s*(.+)$/)
  if (!m) return null
  let count: number
  if (m[1]) count = Number(m[1]) + Number(m[2]) / Number(m[3])
  else if (m[4]) count = Number(m[4]) / Number(m[5])
  else count = Number(m[6])
  const label = m[7]!.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase()
  if (!Number.isFinite(count) || count <= 0 || !/[a-z]/i.test(label)) return null
  return { count, label }
}

/** Which amount units make sense for this food. Grams and ml are never swapped. */
export function availableUnits(food: Pick<FoodData, 'basis' | 'servingSize' | 'servingUnit' | 'household'>): AmountUnit[] {
  const units: AmountUnit[] = []
  const hasSize = !!food.servingSize && food.servingSize > 0
  const sizeMatches =
    hasSize &&
    (food.basis === 'serving' ||
      (food.basis === '100g' && food.servingUnit === 'g') ||
      (food.basis === '100ml' && food.servingUnit === 'ml'))
  if (food.basis === 'serving' || sizeMatches) {
    units.push('serving')
    if (parseHousehold(food.household)) units.push('household')
  }
  const byWeight = food.basis === '100g' || (food.basis === 'serving' && hasSize && food.servingUnit === 'g')
  const byVolume = food.basis === '100ml' || (food.basis === 'serving' && hasSize && food.servingUnit === 'ml')
  if (byWeight) units.push('g', 'oz')
  if (byVolume) units.push('ml', 'floz')
  return units
}

/** The multiplier from the stored numbers to the amount eaten, or null if it cannot be worked out. */
export function amountFactor(
  food: Pick<FoodData, 'basis' | 'servingSize' | 'servingUnit' | 'household'>,
  amount: Amount,
): number | null {
  if (!Number.isFinite(amount.qty) || amount.qty < 0) return null
  if (!availableUnits(food).includes(amount.unit)) return null
  const size = food.servingSize
  switch (amount.unit) {
    case 'serving':
    case 'household': {
      const servings = amount.unit === 'serving' ? amount.qty : amount.qty / parseHousehold(food.household)!.count
      return food.basis === 'serving' ? servings : (servings * size!) / 100
    }
    default: {
      const base =
        amount.unit === 'oz' ? amount.qty * GRAMS_PER_OZ : amount.unit === 'floz' ? amount.qty * ML_PER_FLOZ : amount.qty
      return food.basis === 'serving' ? base / size! : base / 100
    }
  }
}

/** Full precision. Round only when showing. */
export function scaleNutrients(n: Nutrients, factor: number): Nutrients {
  const out = emptyNutrients()
  for (const k of NUTRIENT_KEYS) {
    const v = n[k]
    out[k] = v === null || v === undefined ? null : v * factor
  }
  return out
}

export function nutrientsFor(food: FoodData, amount: Amount): Nutrients | null {
  const f = amountFactor(food, amount)
  return f === null ? null : scaleNutrients(food.nutrients, f)
}

/** Adds up a day. `missing` counts the foods that did not list each value. */
export function sumNutrients(list: Nutrients[]): { total: Nutrients; missing: Record<NutrientKey, number> } {
  const total = emptyNutrients()
  const missing = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 0])) as Record<NutrientKey, number>
  for (const n of list) {
    for (const k of NUTRIENT_KEYS) {
      const v = n[k]
      if (v === null || v === undefined) missing[k]++
      else total[k] = (total[k] ?? 0) + v
    }
  }
  return { total, missing }
}

/** Per serving values for a recipe. One missing value makes the whole sum unknown. */
export function recipePerServing(items: Nutrients[], servings: number): Nutrients {
  const { total, missing } = sumNutrients(items)
  const out = emptyNutrients()
  for (const k of NUTRIENT_KEYS) out[k] = missing[k] > 0 || total[k] === null ? null : total[k]! / servings
  return out
}

export function defaultAmount(food: FoodData): Amount {
  const units = availableUnits(food)
  if (units.includes('serving')) return { qty: 1, unit: 'serving' }
  return { qty: 100, unit: food.basis === '100ml' ? 'ml' : 'g' }
}

export function formatNutrient(key: NutrientKey, v: number | null | undefined): string {
  if (v === null || v === undefined) return 'not listed'
  const info = nutrientInfo(key)
  return `${formatNumber(v, info.digits)}${info.unit === 'kcal' ? '' : ` ${info.unit}`}`
}

export function formatNumber(v: number, digits = 1): string {
  const p = 10 ** digits
  return String(Math.round((v + Number.EPSILON) * p) / p)
}

export function describeAmount(amount: Amount, food: Pick<FoodData, 'household' | 'servingSize' | 'servingUnit'>): string {
  const q = formatNumber(amount.qty, 2)
  if (amount.unit === 'household') {
    const h = parseHousehold(food.household)
    return `${q} ${h?.label ?? 'pieces'}`
  }
  if (amount.unit === 'serving') return `${q} ${amount.qty === 1 ? 'serving' : 'servings'}`
  return `${q} ${amount.unit === 'floz' ? 'fl oz' : amount.unit}`
}

/** Checks for values that look wrong. These warn and never block. */
export function sanityWarnings(food: FoodData): string[] {
  const n = food.nutrients
  const out: string[] = []
  const weight = food.basis === '100g' ? 100 : food.basis === 'serving' && food.servingUnit === 'g' ? food.servingSize : null

  if (n.calories !== null && n.fat !== null && n.carbs !== null && n.protein !== null) {
    const high = n.fat * 9 + n.carbs * 4 + n.protein * 4
    // Fiber and sugar alcohols can count for much less than 4 calories a gram.
    const low = n.fat * 9 + Math.max(0, n.carbs - (n.fiber ?? 0)) * 4 * 0.55 + n.protein * 4
    const slack = Math.max(20, high * 0.2)
    if (n.calories > high + slack || n.calories < low - slack)
      out.push('The calories do not line up with the fat, carbs, and protein.')
  }
  if (weight !== null && weight > 0) {
    const grams = (n.fat ?? 0) + (n.carbs ?? 0) + (n.protein ?? 0)
    if (grams > weight * 1.05 + 1) out.push('The nutrients weigh more than the food does.')
    if (n.calories !== null && n.calories > weight * 9.2 + 5) out.push('The calories are higher than pure fat would have.')
  }
  const over = (a: NutrientKey, b: NutrientKey) => n[a] !== null && n[b] !== null && n[a]! > n[b]! * 1.05 + 0.5
  if (over('satFat', 'fat')) out.push('Saturated fat is higher than total fat.')
  if (over('sugar', 'carbs')) out.push('Total sugar is higher than total carbs.')
  if (over('addedSugar', 'sugar')) out.push('Added sugar is higher than total sugar.')
  if (over('fiber', 'carbs')) out.push('Fiber is higher than total carbs.')
  if (n.sodium !== null && weight !== null && n.sodium > weight * 400) out.push('The sodium looks too high. Check g and mg.')
  // Fish sauce, about the saltiest liquid food, has around 80 mg in each ml.
  const ml = food.basis === '100ml' ? 100 : food.basis === 'serving' && food.servingUnit === 'ml' ? food.servingSize : null
  if (n.sodium !== null && ml !== null && ml > 0 && n.sodium > ml * 100) out.push('The sodium looks too high. Check g and mg.')
  return out
}
