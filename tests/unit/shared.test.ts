import { eatenAndBurned, extraCalories, type HealthDay, MAX_EXTRA, usual, weekOver } from '../../shared/health.ts'
import { describe, expect, it } from 'vitest'
import { checkFood, NO_INFO_TEXT, NONE_FOUND_TEXT } from '../../shared/allergens.ts'
import { displayBarcode, expandUpcE, normalizeBarcode, normalizeDataBarcode } from '../../shared/barcode.ts'
import { addDays, isDate, todayIn, weekStart } from '../../shared/dates.ts'
import { DIET_GOALS, ageOn, dayGoals, goalStatus, ringColors, isProtected, restingCalories, suggestCalories } from '../../shared/goals.ts'
import * as N from '../../shared/nutrition.ts'
import { calcPoints, suggestPointsBudget } from '../../shared/points.ts'
import { isZeroByDefault } from '../../shared/produce.ts'
import { food } from '../helpers.ts'

const n = (o: Partial<N.Nutrients>) => ({ ...N.emptyNutrients(), ...o })

describe('points', () => {
  it('matches the test case from the plan', () => {
    const r = calcPoints(n({ calories: 250, satFat: 4, sugar: 12, protein: 10 }))
    expect(r.ok && r.raw).toBeCloseTo(9.185, 9)
    expect(r.ok && r.points).toBe(9)
  })
  it('says what is missing and never guesses', () => {
    expect(calcPoints(n({ calories: 250, satFat: 4, protein: 10 }))).toEqual({ ok: false, missing: ['sugar'] })
    expect(calcPoints(N.emptyNutrients())).toEqual({ ok: false, missing: ['calories', 'satFat', 'sugar', 'protein'] })
  })
  it('counts a real 0 as listed', () => expect(calcPoints(n({ calories: 0, satFat: 0, sugar: 0, protein: 0 }))).toEqual({ ok: true, raw: 0, points: 0 }))
  it('never goes below 0', () => {
    const r = calcPoints(n({ calories: 100, satFat: 0, sugar: 0, protein: 40 }))
    expect(r.ok && r.raw).toBeLessThan(0)
    expect(r.ok && r.points).toBe(0)
  })
  it('rounds the total and not each serving', () => {
    const f = food({ basis: 'serving', nutrients: { calories: 45, satFat: 0, sugar: 0, protein: 0 } })
    const at = (qty: number) => {
      const r = calcPoints(N.nutrientsFor(f, { qty, unit: 'serving' })!)
      return r.ok && r.points
    }
    expect(at(1)).toBe(1) // 1.3725
    expect(at(2)).toBe(3) // 2.745, and not 1 + 1
    expect(at(0.25)).toBe(0)
    expect(at(1.5)).toBe(2)
  })
  it('suggests a budget', () => expect(suggestPointsBudget(2000)).toBe(49))
})

describe('barcodes', () => {
  const ok = (code: string, hint?: string) => {
    const r = normalizeBarcode(code, hint)
    return r.ok ? r.gtin : r.reason
  }
  it('finds the same row from UPC A, UPC E and EAN 13', () => {
    // 0 425261 4 is the well known UPC E for 042100005264.
    expect(expandUpcE('04252614')).toBe('042100005264')
    const want = '00042100005264'
    expect(ok('042100005264')).toBe(want)
    expect(ok('04252614', 'upc_e')).toBe(want)
    expect(ok('04252614')).toBe(want)
    expect(ok('0042100005264')).toBe(want)
    expect(ok('0 42100 00526 4')).toBe(want)
    expect(ok('425261', 'upc_e')).toBe(want)
  })
  it('expands every UPC E ending', () => {
    // Each pair comes from the standard table: the last digit decides where the zeros go.
    for (const [short, long] of [
      ['0123450', '01200000345'],
      ['0123451', '01210000345'],
      ['0123453', '01230000045'],
      ['0123454', '01234000005'],
      ['0123455', '01234500005'],
      ['0123459', '01234500009'],
    ] as const)
      expect(expandUpcE(`${short}0`)?.slice(0, 11)).toBe(long)
  })
  it('handles EAN 13 and EAN 8', () => {
    expect(ok('3017624010701')).toBe('03017624010701')
    expect(ok('96385074', 'ean_8')).toBe('00000096385074')
    expect(ok('96385074')).toBe('00000096385074')
  })
  it('rejects bad check digits, wrong lengths, and letters', () => {
    expect(ok('042100005265')).toBe('check')
    expect(ok('3017624010702')).toBe('check')
    expect(ok('96385075', 'ean_8')).toBe('check')
    expect(ok('04252615', 'upc_e')).toBe('check')
    expect(ok('12345')).toBe('length')
    expect(ok('04210000526X')).toBe('length')
    expect(ok('')).toBe('empty')
    expect(ok('000000000000')).toBe('check')
  })
  it('cleans up barcodes in data files', () => {
    expect(normalizeDataBarcode('42100005264')).toBe('00042100005264')
    expect(normalizeDataBarcode('00042100005264')).toBe('00042100005264')
    expect(normalizeDataBarcode('42100005265')).toBeNull()
    expect(displayBarcode('00042100005264')).toBe('042100005264')
    expect(displayBarcode('03017624010701')).toBe('3017624010701')
    expect(displayBarcode('00000096385074')).toBe('96385074')
  })
})

describe('servings and units', () => {
  const per100 = food({ basis: '100g', servingSize: 28, servingUnit: 'g', household: '15 chips', nutrients: { calories: 571 } })
  const cal = (f: N.FoodData, qty: number, unit: N.AmountUnit) => N.nutrientsFor(f, { qty, unit })?.calories ?? null
  it('scales per 100 g values', () => {
    expect(cal(per100, 1, 'serving')).toBeCloseTo(159.88)
    expect(cal(per100, 1, 'oz')).toBeCloseTo(161.876, 2)
    expect(cal(per100, 30, 'household')).toBeCloseTo(319.76)
    expect(cal(per100, 50, 'g')).toBeCloseTo(285.5)
  })
  it('scales per serving values', () => {
    const f = food({ basis: 'serving', servingSize: 40, servingUnit: 'g', nutrients: { calories: 200 } })
    expect(cal(f, 0.25, 'serving')).toBe(50)
    expect(cal(f, 100, 'g')).toBe(500)
  })
  it('never swaps grams and ml', () => {
    expect(cal(per100, 100, 'ml')).toBeNull()
    expect(cal(per100, 1, 'floz')).toBeNull()
    const drink = food({ basis: '100ml', servingSize: 355, servingUnit: 'ml', household: '1 can', nutrients: { calories: 42 } })
    expect(cal(drink, 1, 'serving')).toBeCloseTo(149.1)
    expect(cal(drink, 12, 'floz')).toBeCloseTo(149.05, 1)
    expect(cal(drink, 100, 'g')).toBeNull()
    const odd = food({ basis: '100g', servingSize: 240, servingUnit: 'ml', nutrients: { calories: 42 } })
    expect(N.availableUnits(odd)).toEqual(['g', 'oz'])
  })
  it('works without a serving size', () => {
    const f = food({ basis: 'serving', servingSize: null, servingUnit: null, household: null })
    expect(N.availableUnits(f)).toEqual(['serving'])
    expect(N.defaultAmount(food({ basis: '100g', servingSize: null, servingUnit: null }))).toEqual({ qty: 100, unit: 'g' })
  })
  it('keeps missing values missing', () => expect(N.nutrientsFor(per100, { qty: 2, unit: 'serving' })!.fiber).toBeNull())
  it('reads household text', () => {
    expect(N.parseHousehold('2 cookies')).toEqual({ count: 2, label: 'cookies' })
    expect(N.parseHousehold('1/2 cup')).toEqual({ count: 0.5, label: 'cup' })
    expect(N.parseHousehold('1 1/2 slices')).toEqual({ count: 1.5, label: 'slices' })
    expect(N.parseHousehold('0.25 cup (30 g)')).toEqual({ count: 0.25, label: 'cup' })
    expect(N.parseHousehold('one bar')).toBeNull()
    expect(N.parseHousehold('0 cups')).toBeNull()
  })
  it('converts energy, salt, and vitamin D', () => {
    expect(N.kjToKcal(418.4)).toBeCloseTo(100)
    expect(N.saltToSodium(2.5)).toBe(1)
    expect(N.vitaminDIuToMcg(400)).toBe(10)
  })
  it('sums a day and counts what is missing', () => {
    const r = N.sumNutrients([n({ calories: 100, sugar: 2 }), n({ calories: 50 })])
    expect(r.total.calories).toBe(150)
    expect(r.total.sugar).toBe(2)
    expect(r.missing.sugar).toBe(1)
    expect(r.total.iron).toBeNull()
  })
  it('does not show a partial recipe sum as the whole thing', () => {
    const r = N.recipePerServing([n({ calories: 100, sugar: 2 }), n({ calories: 60 })], 4)
    expect(r.calories).toBe(40)
    expect(r.sugar).toBeNull()
  })
  it('shows missing values in words', () => {
    expect(N.formatNutrient('sugar', null)).toBe('not listed')
    expect(N.formatNutrient('sugar', 0)).toBe('0 g')
  })
})

describe('label checks', () => {
  it('accepts normal labels', () => {
    expect(N.sanityWarnings(food())).toEqual([])
    expect(N.sanityWarnings(food({ basis: '100g', nutrients: { calories: 884, fat: 100, satFat: 14, carbs: 0, sugar: 0, protein: 0 } }))).toEqual([])
  })
  it('does not complain about fiber or sugar alcohol', () =>
    expect(N.sanityWarnings(food({ servingSize: 60, nutrients: { calories: 200, fat: 8, satFat: 2, carbs: 25, fiber: 14, sugar: 1, protein: 20 } }))).toEqual([]))
  it('flags values that cannot be right', () => {
    expect(N.sanityWarnings(food({ nutrients: { calories: 1600 } })).length).toBeGreaterThan(0)
    expect(N.sanityWarnings(food({ servingSize: 10 })).join()).toContain('weigh more')
    expect(N.sanityWarnings(food({ nutrients: { satFat: 20 } })).join()).toContain('Saturated fat')
    // A real Open Food Facts entry for a cola has its sodium 1000 times too high.
    expect(N.sanityWarnings(food({ basis: '100ml', nutrients: { calories: 39, fat: 0, satFat: 0, carbs: 11, fiber: null, sugar: 11, addedSugar: null, protein: 0, sodium: 12676 } })).join()).toContain('sodium')
  })
})

describe('allergy and diet warnings', () => {
  const r = (allergens: string[], customIngredients: string[] = [], diet = 'none') => ({ allergens, customIngredients, diet })
  const check = (ingredients: string | null, x: ReturnType<typeof r>, name = 'Snack', listed: string[] | null = null) => checkFood({ name, ingredients, allergens: listed }, x)
  const texts = (w: ReturnType<typeof check>) => w.warnings.map((y) => y.text)
  it('finds allergens in the ingredients and in the listed allergens', () => {
    expect(texts(check('Sugar, WHEY POWDER, salt', r(['milk'])))).toEqual(['Contains milk'])
    expect(texts(check(null, r(['milk']), 'Bar', ['milk']))).toEqual(['Contains milk'])
    expect(texts(check('enriched wheat flour', r(['wheat', 'gluten'])))).toEqual(['Contains wheat', 'Contains gluten'])
  })
  it('keeps "may contain" apart', () => expect(texts(check('Oats, sugar. May contain peanuts and tree nuts.', r(['peanuts'])))).toEqual(['May contain peanuts']))
  it('does not mix up look alikes', () => {
    expect(texts(check('Cocoa butter, coconut milk, cream of tartar', r(['milk'])))).toEqual([])
    expect(texts(check('Buckwheat flour, maltodextrin', r(['wheat', 'gluten'])))).toEqual([])
    expect(texts(check('Eggplant, water chestnuts', r(['eggs', 'tree_nuts'])))).toEqual([])
    expect(texts(check('Peanut butter, sugar', r(['milk', 'peanuts'])))).toEqual(['Contains peanuts'])
  })
  it('says there is no info and never says safe', () => {
    expect(check(null, r(['milk']))).toMatchObject({ status: 'no_info', message: NO_INFO_TEXT })
    expect(check('Rice, salt', r(['milk']))).toMatchObject({ status: 'none_found', message: NONE_FOUND_TEXT })
    expect(`${NO_INFO_TEXT}${NONE_FOUND_TEXT}`).not.toMatch(/safe/i)
  })
  it('still warns from the name when there is no ingredient list', () => {
    const w = check(null, r(['peanuts']), 'Peanut Butter Cups')
    expect(texts(w)).toEqual(['Contains peanuts'])
    expect(w.message).toBe(NO_INFO_TEXT)
  })
  it('finds custom ingredients', () => expect(texts(check('Water, red 40, sugar', r([], ['Red 40'])))).toEqual(['Contains Red 40']))
  it('checks diets', () => {
    expect(texts(check('Beef broth, salt', r([], [], 'vegetarian')))).toEqual(['May not be vegetarian'])
    expect(texts(check('Tuna, water', r([], [], 'pescatarian')))).toEqual([])
    expect(texts(check('Sugar, milk', r([], [], 'vegan')))).toEqual(['May not be vegan'])
    expect(texts(check('Pork, salt', r([], [], 'halal')))).toEqual(['May not be halal'])
    expect(texts(check('Beans, corn', r([], [], 'vegan')))).toEqual([])
  })
  it('points out a lot of added sugar for the diabetic friendly diet only', () => {
    const f = (addedSugar: number | null) => ({ name: 'Soda', ingredients: 'Water, sugar', allergens: null, addedSugar })
    expect(texts(checkFood(f(10), r([], [], 'diabetic')))).toEqual(['High in added sugar'])
    expect(texts(checkFood(f(9), r([], [], 'diabetic')))).toEqual([])
    expect(checkFood(f(null), r([], [], 'diabetic'))).toMatchObject({ warnings: [], message: 'No match found, always check the label' })
    expect(texts(checkFood(f(40), r([])))).toEqual([])
    // A carb limit is for the person and their doctor to pick.
    expect(DIET_GOALS.diabetic.some((g) => g.key === 'carbs')).toBe(false)
  })
})

describe('goals', () => {
  it('uses Mifflin St Jeor', () => {
    expect(restingCalories(80, 180, 30, 'male')).toBe(1780)
    expect(restingCalories(60, 165, 40, 'female')).toBe(1270.25)
  })
  const base = { weightKg: 80, heightCm: 180, age: 30, sex: 'male', activity: 'light', goal: 'lose' } as const
  it('caps loss at 2 pounds a week', () => {
    const a = suggestCalories({ ...base, weightKg: 150, activity: 'very_active', paceLb: 9 })
    expect(a.ok && a.paceLb).toBe(2)
    expect(a.ok && a.maintain - a.target).toBeLessThanOrEqual(1005)
  })
  it('never goes under the floor', () => {
    const w = suggestCalories({ ...base, sex: 'female', weightKg: 48, heightCm: 150, age: 60, activity: 'sedentary', paceLb: 2 })
    expect(w).toMatchObject({ ok: true, target: 1200, floorUsed: true })
    const m = suggestCalories({ ...base, weightKg: 55, age: 70, activity: 'sedentary', paceLb: 2 })
    expect(m).toMatchObject({ ok: true, target: 1500 })
  })
  it('gives nothing under 18', () => {
    expect(suggestCalories({ ...base, age: 17 }).ok).toBe(false)
  })
  it('adds what pregnancy and breastfeeding need', () => {
    const her = { ...base, sex: 'female', goal: 'maintain' } as const
    const plain = suggestCalories(her) as any
    for (const [stage, extra] of [['tri1', 0], ['tri2', 340], ['tri3', 450], ['nurse1', 330], ['nurse2', 400]] as const) {
      const r = suggestCalories({ ...her, stage }) as any
      expect([r.extra, r.maintain - plain.maintain]).toEqual([extra, extra])
    }
    // Never a cut while pregnant, and a gentle one at most while breastfeeding.
    const tri = suggestCalories({ ...her, stage: 'tri2', goal: 'lose', paceLb: 2 }) as any
    expect(Math.abs(tri.target - tri.maintain)).toBeLessThanOrEqual(5)
    expect(suggestCalories({ ...her, stage: 'nurse1', goal: 'lose', paceLb: 2 })).toMatchObject({ paceLb: 1 })
    expect(suggestCalories({ ...her, weightKg: 45, heightCm: 150, activity: 'sedentary', stage: 'tri1' })).toMatchObject({ target: 1800, floorUsed: true })
  })
  it('gives each goal its own color', () => {
    const keys = ['points', 'calories', 'water', 'carbs', 'sodium', 'iron'] as const
    expect(new Set(Object.values(ringColors([...keys]))).size).toBe(6)
    expect(ringColors(['points', 'calories'], { calories: 'teal' })).toMatchObject({ calories: 'teal' })
    expect(ringColors(['points', 'calories'], { calories: 'teal' }).points).not.toBe('teal')
  })
  it('says how far over a goal a day is', () => {
    const at = (kind: any, value: number, to?: number) => goalStatus({ key: 'carbs', kind, amount: 100, to }, value)
    expect(at('max', 150)).toMatchObject({ over: 50, fill: 1, marks: [100 / 150] })
    expect(at('target', 80)).toMatchObject({ over: 0, fill: 0.8, marks: [] })
    expect(at('min', 150)).toMatchObject({ over: 0, fill: 1, marks: [] })
    expect(at('range', 110, 130)).toMatchObject({ over: 0, inRange: true })
    expect(at('range', 90, 130)).toMatchObject({ over: 0, inRange: false })
    expect(at('range', 140, 130)).toMatchObject({ over: 10, inRange: false })
    // Old "at least" and "at most" goals for one nutrient show as a range.
    expect(dayGoals({ dailyCalories: null, nutrientGoals: [{ key: 'carbs', kind: 'max', amount: 130 }, { key: 'carbs', kind: 'min', amount: 100 }] })).toEqual([{ key: 'carbs', kind: 'range', amount: 100, to: 130 }])
  })
  it('counts birthdays right', () => {
    expect(ageOn('2008-12-27', '2026-12-26')).toBe(17)
    expect(ageOn('2008-12-26', '2026-12-26')).toBe(18)
    expect(isProtected({ birthDate: null }, '2026-12-26')).toBe(false)
  })
})

describe('dates', () => {
  it('works out today from the time zone', () => {
    const t = new Date('2026-12-26T03:00:00Z')
    expect(todayIn('America/Los_Angeles', t)).toBe('2026-12-25')
    expect(todayIn('Asia/Tokyo', t)).toBe('2026-12-26')
  })
  it('adds days over month ends and clock changes', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09')
    expect(weekStart('2026-12-27')).toBe('2026-12-21')
  })
  it('knows a real date', () => {
    expect(isDate('2026-02-30')).toBe(false)
    expect(isDate('2026-02-28')).toBe(true)
  })
})

describe('zero point foods', () => {
  const F = 'Fruits and Fruit Juices'
  const V = 'Vegetables and Vegetable Products'
  it.each([
    [F, 'Apples, raw, with skin', true],
    [F, 'Bananas, raw', true],
    [F, 'Apple juice, canned or bottled, unsweetened', false],
    [F, 'Raisins, dried', false],
    [V, 'Broccoli, raw', true],
    [V, 'Broccoli, cooked, boiled, drained, without salt', true],
    [V, 'Potatoes, baked, flesh and skin, without salt', false],
    [V, 'Corn, sweet, yellow, raw', false],
    [V, 'Peas, edible-podded, raw', true],
    [V, 'Peas, green, raw', false],
    [V, 'Peppers, sweet, red, raw', true],
    ['Poultry Products', 'Chicken, breast, raw', false],
    [null, 'Apples, raw', false],
  ])('%s: %s is %s', (c, name, want) => expect(isZeroByDefault(c, name)).toBe(want))
})

describe('moving goals', () => {
  const day = (date: string, x: Partial<HealthDay> = {}): HealthDay => ({ date, steps: null, burned: null, active: null, zoneMinutes: null, km: null, restingHeart: null, sleepMinutes: null, weightKg: null, ...x })
  it('adds only what is burned past the goal', () => {
    expect(extraCalories({ active: 300, extra: 'all' }, 450)).toBe(150)
    expect(extraCalories({ active: 300, extra: 'half' }, 451)).toBe(76)
    expect(extraCalories({ active: 300, extra: 'all' }, 300)).toBe(0)
    expect(extraCalories({ active: 300, extra: 'all' }, 120)).toBe(0)
    expect(extraCalories({ active: 300, extra: 'all' }, null)).toBe(0)
    expect(extraCalories({ active: 300, extra: 'off' }, 900)).toBe(0)
    expect(extraCalories({ active: 300 }, 900)).toBe(0)
    expect(extraCalories({ extra: 'all' }, 900)).toBe(0)
    expect(extraCalories({ active: 300, extra: 'all' }, 9000)).toBe(MAX_EXTRA)
  })
  it('counts earned points before using the weekly extra', () => {
    const days = [{ date: 'a', points: 35 }, { date: 'b', points: 30 }, { date: 'c', points: 10 }]
    expect(weekOver(days, 25, () => 0)).toBe(15)
    expect(weekOver(days, 25, (d) => (d === 'a' ? 4 : 0))).toBe(11)
  })
  it('leaves today and empty days out of what is usual', () => {
    const days = [day('1', { burned: 2000 }), day('2'), day('3', { burned: 2200 }), day('4', { burned: 90 })]
    expect(usual(days, 'burned')).toBe(2100)
    expect(usual(days, 'burned', 3)).toBeNull()
    expect(usual(days, 'steps')).toBeNull()
  })
  it('compares only full days that have both numbers', () => {
    const days = [day('1', { burned: 2000 }), day('2', { burned: 2400 }), day('3'), day('4', { burned: 500 })]
    const food = [{ date: '1', calories: 1800, entries: 3 }, { date: '2', calories: null, entries: 0 }, { date: '3', calories: 1500, entries: 1 }, { date: '4', calories: 900, entries: 2 }]
    expect(eatenAndBurned(food, days)).toEqual({ list: [{ date: '1', eaten: 1800, burned: 2000 }], eaten: 1800, burned: 2000 })
    expect(eatenAndBurned([], days).eaten).toBeNull()
  })
  it('uses the watch for the suggestion only when it makes sense', () => {
    const me = { weightKg: 70, heightCm: 165, age: 30, sex: 'female' as const, activity: 'light' as const, goal: 'maintain' as const }
    expect(suggestCalories({ ...me, burned: 2300 })).toMatchObject({ fromWatch: true, maintain: 2300, target: 2300 })
    expect(suggestCalories({ ...me, burned: 2300, stage: 'tri2' })).toMatchObject({ maintain: 2640 })
    // Never under the lowest amount, whatever the watch says.
    expect(suggestCalories({ ...me, burned: 1500, goal: 'lose', paceLb: 2 })).toMatchObject({ target: 1200, floorUsed: true })
    for (const burned of [400, 9000, null]) expect(suggestCalories({ ...me, burned })).toEqual(suggestCalories(me))
  })
})
