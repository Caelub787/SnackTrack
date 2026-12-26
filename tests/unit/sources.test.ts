import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { jsonRecords } from '../../server/food/json-stream.ts'
import { matchScore } from '../../server/food/match.ts'
import { parseOff, RateQueue } from '../../server/food/off.ts'
import { toUsdaRow, unpackNutrients, usdaToFood } from '../../server/food/usda.ts'
import { type Food, nutrientsFor } from '../../shared/nutrition.ts'

describe('Open Food Facts reader', () => {
  const v = (value: number, extra = {}) => ({ value, unit: 'g', source: 'packaging', ...extra })
  it('reads the new format, where everything is in grams', () => {
    const f = parseOff({
      product_name: 'Cola',
      brands: 'Fizz, Other',
      serving_size: '1 can (355 ml)',
      serving_quantity: '355',
      serving_quantity_unit: 'ml',
      allergens_tags: [],
      nutrition: { aggregated_set: { per: '100ml', preparation: 'as_sold', nutrients: { 'energy-kcal': v(42, { unit: 'kcal' }), sugars: v(10.6), sodium: v(0.0127), 'vitamin-d': v(0.000002), 'added-sugars': v(9, { source: 'estimate', modifier: '~' }) } } },
    })!
    expect(f).toMatchObject({ name: 'Cola', brand: 'Fizz', basis: '100ml', servingSize: 355, servingUnit: 'ml', household: '1 can', allergens: null })
    expect(f.nutrients.sodium).toBeCloseTo(12.7)
    expect(f.nutrients.vitaminD).toBeCloseTo(2)
    expect(f.nutrients.addedSugar).toBeNull()
    expect(f.nutrients.protein).toBeNull()
  })
  it('skips energy that was calculated and uses the kJ from the label', () => {
    const f = parseOff({ product_name: 'X', nutrition: { aggregated_set: { per: '100g', nutrients: { 'energy-kcal': v(140.5, { modifier: '~' }), 'energy-kj': v(400) } } } })!
    expect(f.nutrients.calories).toBeCloseTo(95.6, 1)
  })
  it('reads label sets, where values use the printed unit', () => {
    const f = parseOff({
      product_name: 'Bar',
      nutrition: { input_sets: [{ per: 'serving', per_quantity: 40, per_unit: 'g', source: 'packaging', preparation: 'as_sold', nutrients: { 'energy-kcal': v(190, { unit: 'kcal' }), sodium: v(140, { unit: 'mg' }), iron: v(10, { unit: '% dv' }) } }] },
    })!
    expect(f).toMatchObject({ basis: 'serving', servingSize: 40, servingUnit: 'g' })
    expect(f.nutrients).toMatchObject({ calories: 190, sodium: 140, iron: null })
  })
  it('reads the old format, with kJ and salt', () => {
    const f = parseOff({ product_name: 'Old', serving_size: '30 g', serving_quantity: 30, nutriments: { energy_100g: 2092, salt_100g: 1, 'carbohydrates_100g': 50 } })!
    expect(f.basis).toBe('100g')
    expect(f.nutrients.calories).toBeCloseTo(500)
    expect(f.nutrients.sodium).toBeCloseTo(400)
    expect(f.nutrients.fat).toBeNull()
  })
  it('keeps per serving values per serving when there is no weight', () => {
    const f = parseOff({ product_name: 'Old', nutrition_data_per: 'serving', nutriments: { 'energy-kcal_serving': 100 } })!
    expect(f).toMatchObject({ basis: 'serving', servingSize: null })
    expect(f.nutrients.calories).toBe(100)
  })
  it('reads allergens and traces, and drops tags in text', () => {
    const f = parseOff({ product_name: '<b>Cake</b><script>x', ingredients_text: 'Flour', allergens_tags: ['en:gluten', 'en:milk', 'zz:odd'], traces_tags: ['en:nuts'] })!
    expect(f.name).not.toMatch(/[<>]/)
    expect(f.allergens).toEqual(['gluten', 'milk'])
    expect(f.ingredients).toBe('Flour. May contain tree nuts.')
  })
  it('needs a name', () => expect(parseOff({ nutriments: {} })).toBeNull())
})

describe('request limit', () => {
  it('says no instead of waiting too long, and stops after a block', async () => {
    const q = new RateQueue(2, 50)
    expect([await q.take(), await q.take(), await q.take()]).toEqual([true, true, false])
    const b = new RateQueue(5, 50)
    b.block(1000)
    expect(await b.take()).toBe(false)
  })
})

describe('USDA reader', () => {
  const nut = (id: number, amount: number, unitName: string) => ({ nutrient: { id, unitName }, amount })
  /**
   * Per 100 values and the numbers printed on the package, worked out by hand:
   * label value = per 100 value x serving size / 100, then rounded like a label.
   */
  it.each([
    // name, per 100: calories, fat, satFat, sodium, carbs, sugar, protein, serving, unit, label numbers
    ['Potato chips, 28 g', [571, 35.71, 5.36, 607, 53.57, 3.57, 7.14], 28, 'g', [160, 10, 1.5, 170, 15, 1, 2]],
    ['Peanut butter, 32 g', [594, 50, 10.94, 438, 25, 9.38, 21.88], 32, 'g', [190, 16, 3.5, 140, 8, 3, 7]],
    ['Cola, 355 ml', [39, 0, 0, 13, 10.99, 10.99, 0], 355, 'ml', [140, 0, 0, 45, 39, 39, 0]],
    ['Greek yogurt, 170 g', [53, 0, 0, 38, 3.53, 2.94, 10], 170, 'g', [90, 0, 0, 65, 6, 5, 17]],
    ['Whole milk, 240 ml', [62, 3.33, 2.08, 44, 5, 5, 3.33], 240, 'ml', [150, 8, 5, 105, 12, 12, 8]],
    ['Sandwich cookies, 34 g', [471, 20.59, 5.88, 397, 73.53, 41.18, 2.94], 34, 'g', [160, 7, 2, 135, 25, 14, 1]],
  ] as const)('gets label numbers for %s', (name, per100, size, unit, label) => {
    const ids = [1008, 1004, 1258, 1093, 1005, 2000, 1003]
    const units = ['KCAL', 'G', 'G', 'MG', 'G', 'G', 'G']
    const row = toUsdaRow({ fdcId: 1, description: name, dataType: 'Branded', gtinUpc: '042100005264', servingSize: size, servingSizeUnit: unit, foodNutrients: per100.map((a, i) => nut(ids[i]!, a, units[i]!)) })!
    const f = usdaToFood(row as any)
    expect(f.basis).toBe(unit === 'ml' ? '100ml' : '100g')
    const n = nutrientsFor(f, { qty: 1, unit: 'serving' })!
    const got = [n.calories, n.fat, n.satFat, n.sodium, n.carbs, n.sugar, n.protein]
    const step = [10, 1, 0.5, 5, 1, 1, 1]
    expect(got.map((x, i) => Math.round(x! / step[i]!) * step[i]!)).toEqual(label.map((x) => x))
  })
  it('reads the live API shape', () => {
    const r = toUsdaRow({ fdcId: 9, description: 'GRANOLA BAR', dataType: 'Branded', gtinUpc: '42100005264', brandOwner: 'ACME', servingSize: 40, servingSizeUnit: 'GRM', householdServingFullText: '1 BAR', foodNutrients: [{ nutrientId: 1008, value: 450, unitName: 'KCAL' }, { nutrientId: 1110, value: 80, unitName: 'IU' }] })!
    expect(r).toMatchObject({ gtin: '00042100005264', name: 'Granola Bar', brand: 'Acme', servingUnit: 'g', household: '1 bar' })
    expect(unpackNutrients(r.nutrients)).toMatchObject({ calories: 450, vitaminD: 2, fat: null })
  })
  it('skips rows it cannot use', () => {
    expect(toUsdaRow({ fdcId: 1, description: 'x', dataType: 'Branded', gtinUpc: '123', foodNutrients: [nut(1008, 1, 'KCAL')] })).toBeNull()
    expect(toUsdaRow({ fdcId: 1, description: 'x', dataType: 'Branded', gtinUpc: '042100005264', foodNutrients: [] })).toBeNull()
  })
})

describe('big file reader', () => {
  it('finds records split at any place, with tricky text inside', async () => {
    const foods = [{ a: 'has } and ] and "quotes" \\' }, { b: [{ c: 'é 🍪' }] }, {}]
    const buf = Buffer.from(JSON.stringify({ BrandedFoods: foods }, null, 1))
    for (const size of [1, 7, 1000]) {
      const parts = Array.from({ length: Math.ceil(buf.length / size) }, (_, i) => buf.subarray(i * size, (i + 1) * size))
      const out = []
      for await (const r of jsonRecords(Readable.from(parts))) out.push(JSON.parse(r))
      expect(out).toEqual(foods)
    }
  })
})

describe('search order', () => {
  const row = (name: string, more: object) => ({ name, gtin: null, source: 'usda', ...more }) as Food
  it('puts plain foods before products with the same name', () => {
    const candy = row('Egg', { gtin: '00012345678905' })
    expect(matchScore(row('Egg, whole, raw, fresh', {}), 'egg')).toBeGreaterThan(matchScore(candy, 'egg'))
    expect(matchScore(row('Bananas, raw', {}), 'banana')).toBeGreaterThan(matchScore(row('Banana', { gtin: '00012345678905' }), 'banana'))
    expect(matchScore(row('Eggplant, raw', {}), 'egg')).toBeLessThan(matchScore(candy, 'egg'))
  })
})
