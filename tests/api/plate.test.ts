import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { db, schema as s } from '../../server/db/index.ts'
import { cleanKey, env } from '../../server/env.ts'
import { plateScore, readAnswer, setupProblem } from '../../server/food/plate.ts'
import { packNutrients } from '../../server/food/usda.ts'
import { clearAllLimits } from '../../server/lib/limits.ts'
import { LIMITS } from '../../shared/config.ts'
import { emptyNutrients } from '../../shared/nutrition.ts'
import { aiSays, type App, fakeServices, makeApp, signUp } from '../helpers.ts'

let app: App
let fake: Awaited<ReturnType<typeof fakeServices>>
beforeAll(async () => {
  app = await makeApp()
  fake = await fakeServices()
  const row = (fdcId: number, name: string, calories: number | null) => ({ fdcId, kind: 's', name, nutrients: packNutrients({ ...emptyNutrients(), calories }) })
  await db
    .insert(s.usdaFoods)
    .values([row(990001, 'Rice, zebra, white, cooked', 130), row(990002, 'Rice, zebra, white, raw', 365), row(990003, 'Zebrafruit, raw', null)] as any)
    .onConflictDoNothing()
})
afterAll(async () => {
  env.aiAccount = env.aiToken = null
  await app.close()
  fake.close()
})
beforeEach(() => {
  clearAllLimits()
  fake.reset()
  env.aiAccount = 'acct'
  env.aiToken = 'secret-token'
})
const jpeg = (size = 400) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 7)]).toString('base64')
const rice = { name: 'White rice', search: 'zebra rice white cooked', simple: 'zebra rice', cooked: true, grams: 158.4 }

describe('meal photos', () => {
  it('names the food and takes the numbers from the USDA', async () => {
    const c = await signUp(app)
    expect((await c.ok(c.get('/api/me'))).aiReady).toBe(true)
    // A number from the AI must never get through.
    fake.state.ai = () => ({ json: aiSays([{ ...rice, calories: 9999 }, { name: 'Zebrafruit', search: 'zebrafruit raw', simple: 'zebrafruit', cooked: false, grams: 50 }]) })
    const { foods } = await c.ok(c.post('/api/plate', { image: jpeg() }))
    expect(foods[0]).toMatchObject({ name: 'White rice', grams: 158 })
    expect(foods[0].foods[0]).toMatchObject({ name: 'Rice, zebra, white, cooked', source: 'usda' })
    expect(foods[0].foods[0].nutrients.calories).toBe(130)
    expect(JSON.stringify(foods)).not.toContain('9999')
    // A food with no calories listed is not offered.
    expect(foods[1]).toEqual({ name: 'Zebrafruit', grams: 50, foods: [] })
    const call = fake.state.aiCalls[0]
    expect(call.key).toBe('Bearer secret-token')
    expect(JSON.stringify(call.body)).not.toContain(c.email)
  })
  it('explains when the free amount is used up, is busy, or the key is wrong', async () => {
    const c = await signUp(app)
    const ask = async () => (await c.post('/api/plate', { image: jpeg() })).body.error
    fake.state.ai = () => ({ status: 429, json: { errors: [{ code: 4006, message: 'you have used up your daily free allocation of 10,000 neurons' }] } })
    expect(await ask()).toBe('ai_used_up')
    fake.state.ai = () => ({ status: 429, json: { errors: [{ code: 3040, message: 'Out of capacity' }] } })
    expect(await ask()).toBe('ai_busy')
    fake.state.ai = () => ({ status: 401, json: { errors: [{ code: 10000, message: 'Authentication error' }] } })
    expect(await ask()).toBe('ai_setup')
    fake.state.ai = () => ({ hang: true })
    expect(await ask()).toBe('ai_busy')
  })
  it('says which setting is wrong without showing the key', () => {
    expect(setupProblem(401, [10000])).toContain('CLOUDFLARE_API_TOKEN')
    expect(setupProblem(400, [7003])).toContain('CLOUDFLARE_ACCOUNT_ID')
    expect(setupProblem(403, [5035])).toContain('paid plan')
    expect(setupProblem(403, [])).toContain('error 403')
    expect(setupProblem(500, [])).toBeNull()
    env.aiToken = 'a'.repeat(32)
    env.aiAccount = 'secret-token'
    expect(setupProblem(401, [10000])).toContain('swapped')
    for (const [status, code] of [[401, 10000], [403, 9109], [404, 7003]] as const) expect(setupProblem(status, [code])).not.toMatch(/secret-token|aaaa/)
    expect(cleanKey('Bearer "abc_1" ')).toBe('abc_1')
  })
  it('asks once more in a simpler way when the strict form is turned down', async () => {
    const c = await signUp(app)
    fake.state.ai = (call) => (call.body.response_format ? { status: 400, json: { errors: [{ code: 5006, message: 'bad' }] } } : { json: aiSays([rice]) })
    expect((await c.ok(c.post('/api/plate', { image: jpeg() }))).foods.length).toBe(1)
    expect(fake.state.aiCalls.length).toBe(2)
  })
  it('needs a login, a real photo, a key, and has a daily limit', async () => {
    const c = await signUp(app)
    expect((await c.post('/api/plate', { image: Buffer.alloc(500, 1).toString('base64') })).status).toBe(400)
    expect((await c.post('/api/plate', { image: jpeg(LIMITS.plateMaxBytes) })).status).toBe(400)
    for (let i = 0; i < LIMITS.platesPerDay; i++) await c.ok(c.post('/api/plate', { image: jpeg() }))
    expect((await c.post('/api/plate', { image: jpeg() })).status).toBe(429)
    clearAllLimits()
    env.aiToken = null
    expect((await c.post('/api/plate', { image: jpeg() })).status).toBe(404)
    env.aiToken = 'x'
    c.cookie = ''
    expect((await c.post('/api/plate', { image: jpeg() })).status).toBeGreaterThanOrEqual(400)
  })
  it('reads messy answers', () => {
    expect(readAnswer('```json\n{"foods":[{"name":"Egg","search":"egg fried","simple":"egg","cooked":true,"grams":"50"},{"nope":1}]}\n```')).toEqual([{ name: 'Egg', search: 'egg fried', simple: 'egg', cooked: true, grams: 50 }])
    expect(readAnswer('I see a plate')).toBeNull()
    expect(readAnswer({ foods: [] })).toEqual([])
  })
  it('ranks the plain kind over look alikes', () => {
    const first = (g: any, ...names: string[]) => names.sort((a, b) => plateScore(b, g) - plateScore(a, g))[0]
    expect(first({ name: 'Bacon', search: 'bacon cooked', simple: 'bacon', cooked: true }, 'Bacon, turkey, microwaved', 'Pork, cured, bacon, cooked, baked')).toMatch(/^Pork/)
    expect(first({ name: 'Oatmeal', search: 'oats cooked', simple: 'oats', cooked: true }, 'Oats', 'Cereals, oats, regular and quick, cooked with water')).toMatch(/^Cereals/)
    expect(first({ name: 'Meat sauce', search: 'pasta sauce meat', simple: 'sauce', cooked: true }, 'Pasta with tomato sauce, no meat, canned', 'Sauce, pasta, spaghetti, with meat')).toMatch(/^Sauce/)
  })
})

describe('calories as a daily nutrient goal', () => {
  it('is the same number as the daily calories', async () => {
    const c = await signUp(app)
    const url = `/api/people/${c.personId}/goals`
    const save = async (x: object) => {
      const { goals } = await c.ok(c.get(url))
      return c.put(url, { ...goals, ...x })
    }
    const most = (amount: number) => ({ nutrientGoals: [{ key: 'calories', kind: 'max', amount }] })
    const r = await c.ok(save(most(1800)))
    expect([r.goals.dailyCalories, r.goals.nutrientGoals]).toEqual([1800, []])
    expect((await save({ dailyCalories: null, ...most(100) })).status).toBe(400)
    // The age rule cannot be passed this way.
    expect((await save({ dailyCalories: null, birthDate: '2015-01-01', ...most(1200) })).status).toBe(400)
  })
})
