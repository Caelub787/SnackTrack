import { eq } from 'drizzle-orm'
import { Readable } from 'node:stream'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { db, schema as s } from '../../server/db/index.ts'
import { importUsda } from '../../server/food/import.ts'
import { clearAllLimits } from '../../server/lib/limits.ts'
import { type App, entry, fakeServices, food, makeApp, makeFamily, newUpc, signUp } from '../helpers.ts'

let app: App
let fake: Awaited<ReturnType<typeof fakeServices>>
beforeAll(async () => {
  app = await makeApp()
  fake = await fakeServices()
})
afterAll(async () => {
  await app.close()
  fake.close()
})
beforeEach(() => {
  clearAllLimits()
  fake.reset()
})
const v = (value: number, unit = 'g') => ({ value, unit, source: 'packaging' })
const offProduct = (code: string, name = 'Off Cookies') => ({
  code,
  product_name: name,
  serving_size: '30 g',
  serving_quantity: 30,
  serving_quantity_unit: 'g',
  ingredients_text: 'Flour, sugar',
  nutrition: { aggregated_set: { per: '100g', nutrients: { 'energy-kcal': v(500, 'kcal'), fat: v(25), 'saturated-fat': v(10), 'carbohydrates-total': v(62), sugars: v(30), proteins: v(6), sodium: v(0.3) } } },
})
const offFound = (name?: string) => (req: any) => ({ json: { status: 'success', result: { id: 'product_found' }, product: offProduct(req.url.match(/product\/(\d+)/)[1], name) } })
const usdaFood = (upc: string, id: number, name = 'USDA BAR', over = {}) => ({
  fdcId: id, dataType: 'Branded', description: name, gtinUpc: upc, brandOwner: 'Maker', servingSize: 40, servingSizeUnit: 'g', publicationDate: '1/1/2025', ingredients: 'Oats',
  foodNutrients: [{ nutrient: { id: 1008, unitName: 'KCAL' }, amount: 400 }, { nutrient: { id: 1258, unitName: 'G' }, amount: 2 }, { nutrient: { id: 2000, unitName: 'G' }, amount: 20 }, { nutrient: { id: 1003, unitName: 'G' }, amount: 8 }],
  ...over,
})
const file = (...foods: unknown[]) => () => Readable.from([Buffer.from(JSON.stringify({ BrandedFoods: foods }))])
let id = Math.floor(Math.random() * 1e8) + 1e8

describe('barcode lookup', () => {
  it('goes through the sources in order', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    const src = async () => (await c.ok(c.get(`/api/lookup/${upc}`))).food?.source
    expect((await c.ok(c.get(`/api/lookup/${upc}`))).status).toBe('not_found')

    fake.state.usda = () => ({ json: { foods: [{ ...usdaFood(upc, ++id), foodNutrients: [{ nutrientId: 1008, value: 400, unitName: 'KCAL' }] }] } })
    expect(await src()).toBe('usda')
    fake.state.usda = () => ({ json: { foods: [] } })
    expect(await src()).toBe('usda') // saved from the live answer
    await db.delete(s.usdaFoods).where(eq(s.usdaFoods.fdcId, id))

    fake.state.off = offFound()
    expect(await src()).toBe('off')
    const calls = fake.state.offCalls.length
    expect(fake.state.offCalls[0]!.headers['user-agent']).toBe('SnackTrack/1.0.0 (contact@example.com)')
    expect(fake.state.offCalls[0]!.url).toContain('/api/v3.6/product/')
    expect(await src()).toBe('off')
    expect(fake.state.offCalls.length).toBe(calls) // saved, so no second request

    await importUsda(file(usdaFood(upc, ++id)))
    expect(await src()).toBe('usda')
    await c.ok(c.put(`/api/foods/usda:${upc.padStart(14, '0')}`, { scope: 'everyone', data: food({ name: 'Fixed' }) }))
    expect(await src()).toBe('shared')
    await c.ok(c.put(`/api/foods/usda:${upc.padStart(14, '0')}`, { scope: 'mine', data: food({ name: 'Just mine' }) }))
    expect(await src()).toBe('mine')
  })
  it('finds one row from every form of the code', async () => {
    const c = await signUp(app)
    const { ref } = await c.ok(c.post('/api/foods', { scope: 'everyone', barcode: '04252614', data: food({ name: 'Soap snack' }) }))
    for (const url of ['04252614?format=upc_e', '042100005264?format=upc_a', '0042100005264?format=ean_13', '042100005264']) expect((await c.ok(c.get(`/api/lookup/${url}`))).food.ref).toBe(ref)
    expect((await c.get('/api/lookup/042100005265')).body.error).toBe('bad_barcode')
  })
  it('keeps going when Open Food Facts is down, and never calls that "not found"', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    const look = () => c.ok(c.get(`/api/lookup/${upc}?browserTried=1`))
    for (const r of [{ status: 500 }, { hang: true }, { status: 404, json: 'odd page' }]) {
      fake.state.off = () => r
      expect((await look()).status).toBe('unavailable')
    }
    fake.state.usda = () => ({ json: { foods: [usdaFood(upc, ++id)] } })
    expect((await look()).food.source).toBe('usda')

    const other = newUpc()
    fake.state.usda = () => ({ status: 500 })
    fake.state.off = () => ({ status: 404, json: { result: { id: 'product_not_found' } } })
    expect((await c.ok(c.get(`/api/lookup/${other}`))).status).toBe('unavailable')
    fake.reset()
    fake.state.off = offFound()
    expect((await c.ok(c.get(`/api/lookup/${other}`))).status).toBe('found')
  })
  it('asks the browser to help when the server is rate limited, then checks what it sends', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    const gtin = upc.padStart(14, '0')
    fake.state.off = () => ({ status: 429 })
    const r = await c.ok(c.get(`/api/lookup/${upc}`))
    expect(r).toMatchObject({ status: 'try_browser', gtin })
    expect(r.fetchUrl).toContain(`/product/${upc}`)
    const calls = fake.state.offCalls.length
    await c.get(`/api/lookup/${upc}`)
    expect(fake.state.offCalls.length).toBe(calls) // it backs off after a 429

    expect((await c.post('/api/foods/off-result', { gtin, product: offProduct(newUpc()) })).status).toBe(400)
    const bad = offProduct(upc)
    ;(bad.nutrition.aggregated_set.nutrients as any).fat = v(500)
    await c.ok(c.post('/api/foods/off-result', { gtin, product: bad }))
    expect(await db.select().from(s.offFoods).where(eq(s.offFoods.gtin, gtin))).toHaveLength(0)
    await c.ok(c.post('/api/foods/off-result', { gtin, product: offProduct(upc, 'From browser') }))
    const [row] = await db.select().from(s.offFoods).where(eq(s.offFoods.gtin, gtin))
    expect(row).toMatchObject({ serverChecked: false, data: { name: 'From browser' } })

    // The server's own copy replaces it, and a browser cannot replace that.
    fake.reset()
    fake.state.off = offFound('From server')
    expect((await c.ok(c.get(`/api/lookup/${upc}`))).food.name).toBe('From server')
    await c.ok(c.post('/api/foods/off-result', { gtin, product: offProduct(upc, 'Changed') }))
    expect((await c.ok(c.get(`/api/lookup/${upc}`))).food.name).toBe('From server')
  })
  it('stays under the Open Food Facts limit', async () => {
    const c = await signUp(app)
    fake.state.off = () => ({ status: 404, json: { result: { id: 'product_not_found' } } })
    const seen = []
    for (let i = 0; i < 16; i++) seen.push((await c.ok(c.get(`/api/lookup/${newUpc()}`))).status)
    expect(fake.state.offCalls.length).toBeLessThanOrEqual(14)
    expect(seen.slice(-2)).toEqual(['try_browser', 'try_browser'])
  })
})

describe('shared products', () => {
  it('lets user 2 in another family find what user 1 added', async () => {
    const one = await signUp(app, 'One')
    const two = await signUp(app, 'Two')
    await makeFamily(one)
    await makeFamily(two)
    const upc = newUpc()
    expect((await two.ok(two.get(`/api/lookup/${upc}`))).status).toBe('not_found')
    await one.ok(one.post('/api/foods', { scope: 'everyone', barcode: upc, data: food({ name: 'Aunt May pretzels' }) }))
    const r = await two.ok(two.get(`/api/lookup/${upc}`))
    expect(r).toMatchObject({ status: 'found', food: { name: 'Aunt May pretzels', source: 'shared' } })
    expect((await two.post('/api/foods', { scope: 'everyone', barcode: upc, data: food() })).body.error).toBe('exists')
  })
  it('keeps "only change mine" away from everyone else', async () => {
    const one = await signUp(app)
    const two = await signUp(app)
    const upc = newUpc()
    const { ref } = await one.ok(one.post('/api/foods', { scope: 'everyone', barcode: upc, data: food({ name: 'Shared' }) }))
    const mine = await two.ok(two.put(`/api/foods/${ref}`, { scope: 'mine', data: food({ name: 'Private', nutrients: { calories: 999 } }) }))
    expect((await two.ok(two.get(`/api/lookup/${upc}`))).food.name).toBe('Private')
    expect((await two.ok(two.get(`/api/foods/${ref}`)))).toMatchObject({ hasShared: true, food: { name: 'Private' } })
    expect((await one.ok(one.get(`/api/lookup/${upc}`))).food).toMatchObject({ name: 'Shared', nutrients: { calories: 160 } })
    const [row] = await db.select().from(s.products).where(eq(s.products.id, ref.slice(7)))
    expect(row).toMatchObject({ name: 'Shared', version: 1 })
    expect(await one.ok(one.get(`/api/foods/${ref}/history`))).toHaveLength(1)
    await two.ok(two.del(`/api/foods/${mine.ref}`))
    expect((await two.ok(two.get(`/api/lookup/${upc}`))).food.name).toBe('Shared')
  })
  it('keeps every version, and lets the admin undo and lock', async () => {
    const one = await signUp(app, 'Una')
    const two = await signUp(app, 'Tom')
    const admin = await signUp(app)
    await db.update(s.users).set({ isAdmin: true }).where(eq(s.users.id, admin.userId))
    const upc = newUpc()
    const { ref } = await one.ok(one.post('/api/foods', { scope: 'everyone', barcode: upc, data: food({ name: 'V1' }) }))
    await two.ok(two.put(`/api/foods/${ref}`, { scope: 'everyone', data: food({ name: 'V2' }) }))
    const h = await one.ok(one.get(`/api/foods/${ref}/history`))
    expect(h.map((x: any) => [x.version, x.by, x.data.name])).toEqual([[2, 'Tom', 'V2'], [1, 'Una', 'V1']])
    const pid = ref.slice(7)
    expect((await one.post(`/api/admin/products/${pid}/undo`)).status).toBe(403)
    await admin.ok(admin.post(`/api/admin/products/${pid}/undo`))
    expect((await one.ok(one.get(`/api/lookup/${upc}`))).food.name).toBe('V1')
    await admin.ok(admin.post(`/api/admin/products/${pid}/lock`, { locked: true }))
    expect((await two.put(`/api/foods/${ref}`, { scope: 'everyone', data: food({ name: 'V3' }) })).body.error).toBe('locked')
    await two.ok(two.put(`/api/foods/${ref}`, { scope: 'mine', data: food({ name: 'My V3' }) }))
    await admin.ok(admin.post(`/api/admin/products/${pid}/undo`, { version: 0 }))
    expect((await one.ok(one.get(`/api/lookup/${upc}`))).status).toBe('not_found')
  })
  it('stores only the changed part of an Open Food Facts product', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    fake.state.off = offFound('Biscuits')
    const { food: f } = await c.ok(c.get(`/api/lookup/${upc}`))
    const { ref } = await c.ok(c.put(`/api/foods/${f.ref}`, { scope: 'everyone', data: { name: 'Better name', brand: f.brand, basis: f.basis, servingSize: f.servingSize, servingUnit: f.servingUnit, household: f.household, nutrients: f.nutrients, ingredients: f.ingredients, allergens: f.allergens } }))
    const [row] = await db.select().from(s.products).where(eq(s.products.id, ref.slice(7)))
    expect(row!.data).toEqual({ name: 'Better name' })
    expect((await c.ok(c.get(`/api/lookup/${upc}`))).food).toMatchObject({ name: 'Better name', baseRef: f.ref, nutrients: { calories: 500 } })
    const [off] = await db.select().from(s.offFoods).where(eq(s.offFoods.gtin, upc.padStart(14, '0')))
    expect(off!.data.name).toBe('Biscuits')
  })
  it('limits how many products one person can add', async () => {
    const c = await signUp(app)
    const codes = []
    for (let i = 0; i < 31; i++) codes.push((await c.post('/api/foods', { scope: 'everyone', data: food({ name: `Spam ${i}` }) })).status)
    expect(codes.slice(0, 30).every((x) => x === 200)).toBe(true)
    expect(codes[30]).toBe(429)
  })
  it('cleans text and refuses bad numbers', async () => {
    const c = await signUp(app)
    const { ref } = await c.ok(c.post('/api/foods', { scope: 'mine', data: food({ name: 'Bar <img src=x onerror=alert(1)> \u202Eevil' }) }))
    expect((await c.ok(c.get(`/api/foods/${ref}`))).food.name).toBe('Bar  evil')
    expect((await c.post('/api/foods', { scope: 'mine', data: food({ nutrients: { fat: -1 } }) })).status).toBe(400)
    expect((await c.post('/api/foods', { scope: 'mine', data: food({ name: '   ' }) })).status).toBe(400)
  })
})

describe('search', () => {
  it('finds foods by part of a name or brand, and shows one row for a fixed product', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    const word = `zorb${id}`
    await importUsda(file(usdaFood(upc, ++id, `${word} crackers`), usdaFood(newUpc(), ++id, `cheesy ${word}`)))
    const names = async (q: string) => (await c.ok(c.get(`/api/foods/search?q=${encodeURIComponent(q)}`))).foods.map((f: any) => f.name)
    expect(await names(word.slice(0, -1))).toHaveLength(2)
    expect(await names(`${word} maker`)).toHaveLength(2)
    await c.ok(c.put(`/api/foods/usda:${upc.padStart(14, '0')}`, { scope: 'everyone', data: food({ name: `${word} crackers fixed` }) }))
    const after = await names(word)
    expect(after).toHaveLength(2)
    expect(after).toContain(`${word} crackers fixed`)
    for (const odd of ["'; drop table users; --", '& | !', '%', '']) expect(Array.isArray(await names(odd))).toBe(true)
    expect(fake.state.offCalls).toHaveLength(0) // typing never reaches Open Food Facts
  })
  it('searches Open Food Facts only when asked', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    fake.state.off = () => ({ json: { products: [offProduct(upc, 'Found far away'), { code: 'bad' }] } })
    const r = await c.ok(c.post('/api/foods/search-more', { q: 'far away' }))
    expect(r.foods).toMatchObject([{ name: 'Found far away', source: 'off' }])
    fake.state.off = () => ({ status: 503 })
    expect((await c.post('/api/foods/search-more', { q: 'far away' })).status).toBe(503)
  })
})

describe('USDA import', () => {
  it('runs twice without copies, keeps the newest, and leaves user data alone', async () => {
    const c = await signUp(app)
    const [a, b] = [newUpc(), newUpc()]
    const old = usdaFood(a, ++id, 'OLD BAR', { publicationDate: '1/1/2020' })
    const fresh = usdaFood(a, ++id, 'NEW BAR', { publicationDate: '6/1/2025' })
    const open = file(old, fresh, usdaFood(b, ++id, 'OTHER BAR'), usdaFood('123', ++id, 'BAD CODE'))
    const first = await importUsda(open)
    expect(first).toMatchObject({ saved: 2, skipped: 2 })
    const get = async (upc: string) => (await db.select().from(s.usdaFoods).where(eq(s.usdaFoods.gtin, upc.padStart(14, '0'))))
    expect((await get(a)).map((r) => r.name)).toEqual(['New Bar'])
    const { ref } = await c.ok(c.put(`/api/foods/usda:${a.padStart(14, '0')}`, { scope: 'everyone', data: food({ name: 'User fixed' }) }))
    await c.ok(c.put(`/api/foods/usda:${b.padStart(14, '0')}`, { scope: 'mine', data: food({ name: 'User private' }) }))

    const second = await importUsda(open)
    expect(second).toMatchObject({ saved: 0, unchanged: 2 })
    expect(await get(a)).toHaveLength(1)
    // A later release with a new id replaces the row in place.
    await importUsda(file(usdaFood(a, ++id, 'NEWER BAR', { publicationDate: '1/1/2026' })))
    expect((await get(a)).map((r) => r.name)).toEqual(['Newer Bar'])
    // An older file never goes backward.
    await importUsda(file(old))
    expect((await get(a)).map((r) => r.name)).toEqual(['Newer Bar'])

    expect((await c.ok(c.get(`/api/lookup/${a}`))).food).toMatchObject({ ref, name: 'User fixed' })
    expect((await c.ok(c.get(`/api/lookup/${b}`))).food.name).toBe('User private')
  })
  it('stops before the size limit and drops ingredients first', async () => {
    expect(await importUsda(file(usdaFood(newUpc(), ++id)), { maxMb: 1 })).toMatchObject({ saved: 0, stoppedForSpace: true })
    const upc = newUpc()
    expect(await importUsda(file(usdaFood(upc, ++id)), { dropIngredientsAtMb: 1 })).toMatchObject({ saved: 1, ingredientsDropped: true })
    const [r] = await db.select().from(s.usdaFoods).where(eq(s.usdaFoods.gtin, upc.padStart(14, '0')))
    expect(r!.ingredients).toBeNull()
  })
})

describe('diary', () => {
  const day = '2026-12-20'
  it('does not change old entries when a product is edited', async () => {
    const c = await signUp(app)
    const { ref } = await c.ok(c.post('/api/foods', { scope: 'everyone', barcode: newUpc(), data: food() }))
    const e = entry({ ref })
    await c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [e] }))
    await c.ok(c.put(`/api/foods/${ref}`, { scope: 'everyone', data: food({ name: 'Changed', nutrients: { calories: 900 } }) }))
    const get = async () => (await c.ok(c.get(`/api/people/${c.personId}/day/${day}`))).entries[0]
    expect(await get()).toMatchObject({ name: 'Test Chips', points: 5, nutrients: { calories: 160 } })
    // Changing the amount later still uses the numbers from that day.
    await c.ok(c.patch(`/api/entries/${e.id}`, { amount: { qty: 2, unit: 'serving' } }))
    expect(await get()).toMatchObject({ points: 10, nutrients: { calories: 320 } })
  })
  it('does not add an entry twice when it is sent twice', async () => {
    const c = await signUp(app)
    const e = entry()
    const w = { id: crypto.randomUUID(), date: day, ml: 250 }
    for (let i = 0; i < 3; i++) {
      await c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [e] }))
      await c.ok(c.post(`/api/people/${c.personId}/water`, w))
    }
    const d = await c.ok(c.get(`/api/people/${c.personId}/day/${day}`))
    expect(d.entries).toHaveLength(1)
    expect(d.waterMl).toBe(250)
  })
  it('works out points itself and leaves them empty when a value is missing', async () => {
    const c = await signUp(app)
    const post = async (over: Record<string, unknown>) => (await c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [entry(over)] }))).entries[0]
    expect((await post({ points: 1 })).points).toBe(5) // auto mode ignores a sent number
    expect((await post({ points: 1, pointsMode: 'manual' })).points).toBe(1)
    const zero = await post({ pointsMode: 'zero' })
    expect(zero).toMatchObject({ points: 0, nutrients: { calories: 160 } })
    const { ingredients: _i, allergens: _a, ...f } = food({ nutrients: { sugar: null } })
    expect((await post({ food: f })).points).toBeNull()
    const quick = await post({ food: null, amount: null, nutrients: { calories: 300 }, points: 7, pointsMode: 'manual' })
    expect(quick).toMatchObject({ points: 7, nutrients: { calories: 300, sugar: null } })
  })
  it('deletes and brings back an entry', async () => {
    const c = await signUp(app)
    const e = entry()
    await c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [e] }))
    await c.ok(c.del(`/api/entries/${e.id}`))
    const count = async () => (await c.ok(c.get(`/api/people/${c.personId}/day/${day}`))).entries.length
    expect(await count()).toBe(0)
    await c.ok(c.post(`/api/entries/${e.id}/restore`))
    expect(await count()).toBe(1)
  })
  it('counts weekly extra points', async () => {
    const c = await signUp(app)
    const g = (await c.ok(c.get(`/api/people/${c.personId}/goals`))).goals
    await c.ok(c.put(`/api/people/${c.personId}/goals`, { ...g, dailyPoints: 10, weeklyExtraPoints: 20 }))
    const add = (date: string, points: number) => c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [entry({ date, points, pointsMode: 'manual' })] }))
    await add('2026-12-14', 13)
    await add('2026-12-15', 4)
    await add('2026-12-20', 12)
    await add('2026-12-21', 50)
    expect((await c.ok(c.get(`/api/people/${c.personId}/day/2026-12-16`))).weekExtraUsed).toBe(5)
  })
  it('makes a recipe that can be logged', async () => {
    const c = await signUp(app)
    const item = (over = {}) => ({ ref: null, name: 'Chips', brand: null, amount: { qty: 2, unit: 'serving' }, food: food(over), zero: false })
    const { id } = await c.ok(c.post('/api/recipes', { kind: 'recipe', name: 'Nachos', servings: 4, familyId: null, items: [item(), item({ nutrients: { sugar: null } })] }))
    const v = await c.ok(c.get(`/api/foods/recipe:${id}`))
    expect(v.food).toMatchObject({ source: 'recipe', basis: 'serving', nutrients: { calories: 160, sugar: null } })
    expect((await c.post('/api/recipes', { kind: 'recipe', name: 'Bad', servings: 1, familyId: null, items: [{ ...item(), amount: { qty: 1, unit: 'ml' } }] })).status).toBe(400)
  })
  it('shows warnings for me and my family on a product', async () => {
    const a = await signUp(app, 'Ann')
    const b = await signUp(app, 'Ben')
    await makeFamily(a, b)
    const g = (await b.ok(b.get(`/api/people/${b.personId}/goals`))).goals
    await b.ok(b.put(`/api/people/${b.personId}/goals`, { ...g, allergens: ['milk'] }))
    const { ref } = await a.ok(a.post('/api/foods', { scope: 'mine', data: food({ ingredients: 'Corn, cheese' }) }))
    const v = await a.ok(a.get(`/api/foods/${ref}`))
    expect(v.warnings.warnings).toEqual([])
    expect(v.family).toMatchObject([{ name: 'Ben', warnings: { warnings: [{ text: 'Contains milk' }] } }])
  })
})
