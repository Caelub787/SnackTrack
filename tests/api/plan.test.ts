import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { clearAllLimits } from '../../server/lib/limits.ts'
import { addDays, todayIn } from '../../shared/dates.ts'
import { groceryLines, groceryText } from '../../shared/groceries.ts'
import { type App, entry, food, makeApp, signUp } from '../helpers.ts'

let app: App
beforeAll(async () => {
  app = await makeApp()
})
afterAll(() => app.close())
beforeEach(() => clearAllLimits())
type Client = Awaited<ReturnType<typeof signUp>>
const today = todayIn('America/Chicago')
const item = (over: Record<string, unknown> = {}) => ({ name: 'Test Chips', brand: null, ref: null, amount: { qty: 2, unit: 'serving' }, food: food(), ...over })
const plan = async (c: Client, over: Record<string, unknown> = {}) => (await c.ok(c.post(`/api/people/${c.personId}/plan`, { items: [item()], dates: [today], meal: 'dinner', ...over }))).items
const day = (c: Client, date = today) => c.ok(c.get(`/api/people/${c.personId}/day/${date}`))
const list = async (c: Client, q = '') => (await c.ok(c.get(`/api/people/${c.personId}/groceries?days=7${q}`))).lines
const part = (name: string, qty: number) => ({ ref: null, name, brand: null, amount: { qty, unit: 'serving' }, food: food({ name }), zero: false })

describe('meal plan', () => {
  it('plans food for many days without counting it', async () => {
    const c = await signUp(app)
    const made = await plan(c, { dates: [today, addDays(today, 1), addDays(today, 2)] })
    expect(made).toHaveLength(3)
    const w = await c.ok(c.get(`/api/people/${c.personId}/plan?from=${today}&days=7`))
    expect(w.items.map((i: any) => [i.date, i.done])).toEqual([[today, false], [addDays(today, 1), false], [addDays(today, 2), false]])
    expect(w.items[0].nutrients.calories).toBe(food().nutrients.calories! * 2)
    const d = await day(c)
    expect(d.entries).toHaveLength(0)
    expect(d.plan).toHaveLength(1)
  })

  it('is done once it is in the diary, and planned again when that is removed', async () => {
    const c = await signUp(app)
    const [p] = await plan(c)
    const e = entry({ date: today, planId: p.id })
    await c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [e] }))
    const seen = async () => (await c.ok(c.get(`/api/people/${c.personId}/plan?from=${today}`))).items[0].done
    expect(await seen()).toBe(true)
    expect(await list(c)).toHaveLength(0)
    expect((await day(c)).entries[0].planId).toBe(p.id)
    await c.ok(c.del(`/api/entries/${e.id}`))
    expect(await seen()).toBe(false)
    expect(await list(c)).toHaveLength(1)
  })

  it('leaves a planned food out of the day when it was logged on another day', async () => {
    const c = await signUp(app)
    const [p] = await plan(c)
    await c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [entry({ date: addDays(today, -1), planId: p.id })] }))
    expect((await day(c)).plan).toHaveLength(0)
  })

  it('can be changed, moved, and taken off', async () => {
    const c = await signUp(app)
    const [p] = await plan(c)
    const to = addDays(today, 3)
    const r = await c.ok(c.patch(`/api/plan/${p.id}`, { amount: { qty: 1, unit: 'serving' }, meal: 'lunch', date: to }))
    expect([r.amount.qty, r.meal, r.date]).toEqual([1, 'lunch', to])
    expect((await c.patch(`/api/plan/${p.id}`, { amount: { qty: 1, unit: 'floz' } })).status).toBe(400)
    await c.ok(c.del(`/api/plan/${p.id}`))
    expect((await day(c, to)).plan).toHaveLength(0)
  })

  it('stays closed to strangers, and their plan ids are not taken', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const [p] = await plan(a)
    expect((await b.get(`/api/people/${a.personId}/plan?from=${today}`)).status).toBe(404)
    expect((await b.post(`/api/people/${a.personId}/plan`, { items: [item()], dates: [today], meal: 'dinner' })).status).toBe(404)
    expect((await b.patch(`/api/plan/${p.id}`, { meal: 'lunch' })).status).toBe(404)
    expect((await b.del(`/api/plan/${p.id}`)).status).toBe(404)
    expect((await b.get(`/api/people/${a.personId}/groceries`)).status).toBe(404)
    expect((await b.put(`/api/people/${a.personId}/groceries/tick`, { key: 'x', got: true })).status).toBe(404)
    await b.ok(b.post(`/api/people/${b.personId}/entries`, { entries: [entry({ date: today, planId: p.id })] }))
    expect((await day(b)).entries[0].planId).toBeNull()
    expect((await day(a)).plan).toHaveLength(1)
  })
})

describe('groceries', () => {
  it('buys a recipe once for all its servings, or only what is planned', async () => {
    const c = await signUp(app)
    const r = await c.ok(c.post('/api/recipes', { kind: 'recipe', name: 'Chili', servings: 4, familyId: null, items: [part('Beans', 6), part('Beef', 4)] }))
    const chili = item({ name: 'Chili', ref: `recipe:${r.id}`, amount: { qty: 1, unit: 'serving' }, food: food({ servingSize: null, servingUnit: null, household: null }) })
    await plan(c, { items: [chili], dates: [today, addDays(today, 1)] })
    const whole = await list(c)
    expect(whole.map((l: any) => [l.name, l.amounts[0].qty, l.recipes])).toEqual([['Beans', 6, ['Chili']], ['Beef', 4, ['Chili']]])
    expect((await list(c, '&whole=0')).map((l: any) => l.amounts[0].qty)).toEqual([3, 2])
    // A change to the recipe reaches the list and the plan.
    await c.ok(c.put(`/api/recipes/${r.id}`, { kind: 'recipe', name: 'Bean chili', servings: 4, familyId: null, items: [part('Beans', 8)] }))
    expect((await list(c)).map((l: any) => [l.name, l.amounts[0].qty])).toEqual([['Beans', 8]])
    expect((await day(c)).plan[0].name).toBe('Bean chili')
  })

  it('keeps ticks until more of that food is planned', async () => {
    const c = await signUp(app)
    await plan(c)
    const [l] = await list(c)
    await c.ok(c.put(`/api/people/${c.personId}/groceries/tick`, { key: l.key, got: true, planIds: l.planIds }))
    expect((await list(c))[0].got).toBe(true)
    await plan(c, { dates: [addDays(today, 2)] })
    const [more] = await list(c)
    expect([more.got, more.amounts[0].qty]).toEqual([false, 4])
  })

  it('takes things typed by hand and clears the ticked ones', async () => {
    const c = await signUp(app)
    for (const name of ['Paper towels', 'Soap']) await c.ok(c.post(`/api/people/${c.personId}/groceries`, { name }))
    const [towels] = await list(c)
    await c.ok(c.put(`/api/people/${c.personId}/groceries/tick`, { key: towels.key, got: true }))
    await c.ok(c.post(`/api/people/${c.personId}/groceries/clear`, {}))
    expect((await list(c)).map((l: any) => l.name)).toEqual(['Soap'])
  })

  it('adds the same food in different units by weight', () => {
    const p = (id: string, qty: number, unit: 'g' | 'serving') => ({ id, ref: 'usda:1', name: 'Rice', brand: null, amount: { qty, unit }, food: food({ servingSize: 50 }) })
    const [l] = groceryLines([p('a', 2, 'serving'), p('b', 100, 'g')], new Map(), true)
    expect(l!.size).toEqual({ qty: 200, unit: 'g' })
    expect(groceryText(l!, false)).toBe('200 g in all')
    // With no weight on the label, nothing is made up.
    const [x] = groceryLines([{ ...p('a', 2, 'serving'), food: food({ servingSize: null, servingUnit: null }) }], new Map(), true)
    expect(groceryText(x!, true)).toBe('2 servings')
  })
})
