import { type Amount, amountFactor, availableUnits, describeAmount, type FoodData, formatNumber, GRAMS_PER_OZ, ML_PER_FLOZ } from './nutrition.ts'
import type { GroceryLine, PlanItem, Recipe } from './types.ts'

type Planned = Pick<PlanItem, 'id' | 'ref' | 'name' | 'brand' | 'amount' | 'food'>
type Part = { food: Pick<FoodData, 'basis' | 'servingSize' | 'servingUnit' | 'household'>; amount: Amount }

/** Grams or ml for an amount, or null when the label does not say what one serving weighs. */
function sizeOf({ food, amount }: Part): { qty: number; unit: 'g' | 'ml' } | null {
  if (amount.unit === 'g' || amount.unit === 'oz') return { qty: amount.unit === 'g' ? amount.qty : amount.qty * GRAMS_PER_OZ, unit: 'g' }
  if (amount.unit === 'ml' || amount.unit === 'floz') return { qty: amount.unit === 'ml' ? amount.qty : amount.qty * ML_PER_FLOZ, unit: 'ml' }
  if (!food.servingSize || !food.servingUnit || !availableUnits(food).includes(amount.unit)) return null
  const servings = amountFactor({ ...food, basis: 'serving' }, amount)
  return servings === null ? null : { qty: servings * food.servingSize, unit: food.servingUnit }
}

/**
 * What to buy for a list of planned foods. The same food is added up into one line, and recipes
 * become their ingredients. With `whole`, a recipe that makes 4 is bought for 4, and four planned
 * servings of it still count as cooking it once.
 */
export function groceryLines(plans: Planned[], recipes: Map<string, Pick<Recipe, 'name' | 'servings' | 'items'>>, whole: boolean): GroceryLine[] {
  const lines = new Map<string, GroceryLine & { parts: Part[] }>()
  const add = (ref: string | null, name: string, brand: string | null, part: Part, planIds: string[], recipe?: string) => {
    const key = ref ?? `name:${name.trim().toLowerCase()}`
    let l = lines.get(key)
    if (!l) lines.set(key, (l = { key, name, brand, amounts: [], household: part.food.household, size: null, recipes: [], planIds: [], got: false, byHand: false, parts: [] }))
    l.parts.push(part)
    for (const id of planIds) if (!l.planIds.includes(id)) l.planIds.push(id)
    if (recipe && !l.recipes.includes(recipe)) l.recipes.push(recipe)
  }
  const cook = new Map<string, Planned[]>()
  for (const p of plans) {
    if (p.ref && recipes.has(p.ref)) cook.set(p.ref, [...(cook.get(p.ref) ?? []), p])
    else add(p.ref, p.name, p.brand, p, [p.id])
  }
  for (const [ref, list] of cook) {
    const r = recipes.get(ref)!
    const times = list.reduce((t, p) => t + p.amount.qty, 0) / r.servings
    const batches = whole ? Math.ceil(times - 1e-9) : times
    for (const i of r.items) add(i.ref, i.name, i.brand, { food: i.food, amount: { ...i.amount, qty: i.amount.qty * batches } }, list.map((p) => p.id), r.name)
  }
  return [...lines.values()]
    .map(({ parts, ...l }) => {
      const units = new Map<Amount['unit'], number>()
      for (const p of parts) units.set(p.amount.unit, (units.get(p.amount.unit) ?? 0) + p.amount.qty)
      const sizes = parts.map(sizeOf)
      const unit = sizes[0]?.unit
      const known = sizes.every((x) => x && x.unit === unit)
      return { ...l, amounts: [...units].map(([u, qty]) => ({ unit: u, qty })), size: known ? { qty: sizes.reduce((t, x) => t + x!.qty, 0), unit: unit! } : null }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

const sizeText = ({ qty, unit }: { qty: number; unit: 'g' | 'ml' }, us: boolean) => {
  if (unit === 'g') {
    if (!us) return qty >= 1000 ? `${formatNumber(qty / 1000, 2)} kg` : `${formatNumber(qty, 0)} g`
    const oz = qty / GRAMS_PER_OZ
    return oz >= 16 ? `${formatNumber(oz / 16, 1)} lb` : `${formatNumber(oz, 1)} oz`
  }
  return us ? `${formatNumber(qty / ML_PER_FLOZ, 1)} fl oz` : qty >= 1000 ? `${formatNumber(qty / 1000, 2)} L` : `${formatNumber(qty, 0)} ml`
}
/** Such as "4 servings (4 oz)". */
export function groceryText(l: Pick<GroceryLine, 'amounts' | 'household' | 'size'>, us: boolean): string {
  if (!l.amounts.length) return ''
  const size = l.size && sizeText(l.size, us)
  if (size && l.amounts.length > 1) return `${size} in all`
  const text = l.amounts.map((a) => describeAmount(a, { household: l.household, servingSize: null, servingUnit: null })).join(' and ')
  return size && size !== text ? `${text} (${size})` : text
}
