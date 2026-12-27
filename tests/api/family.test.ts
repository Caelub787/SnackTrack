import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { db, schema as s } from '../../server/db/index.ts'
import { clearAllLimits } from '../../server/lib/limits.ts'
import { addDays, todayIn } from '../../shared/dates.ts'
import { type App, type Client, entry, food, makeApp, makeFamily, signUp, uid } from '../helpers.ts'

let app: App
beforeAll(async () => void (app = await makeApp()))
afterAll(() => app.close())
beforeEach(() => clearAllLimits())
const DAY = todayIn('America/New_York')

/** Every way to read about a person. Add new ones here when a route is added. */
const reads = (id: string) => [`/api/people/${id}/day/${DAY}`, `/api/people/${id}/goals`, `/api/people/${id}/progress`, `/api/people/${id}/zero`, `/api/foods/list?kind=recent&personId=${id}`, `/api/foods/list?kind=favorites&personId=${id}`]
async function log(c: Client, name = 'Secret soup', personId = c.personId) {
  const e = entry({ date: DAY, name })
  await c.ok(c.post(`/api/people/${personId}/entries`, { entries: [e] }))
  return e.id as string
}

describe('people in family A can never reach family B', () => {
  it('blocks every read, write, and guess', async () => {
    const a = await signUp(app, 'Alice')
    const a2 = await signUp(app, 'Adam')
    const b = await signUp(app, 'Bob')
    const b2 = await signUp(app, 'Beth')
    await makeFamily(a, a2)
    const famB = await makeFamily(b, b2)
    const kid = await b.ok(b.post('/api/people', { name: 'Bkid', timeZone: 'UTC', familyId: famB.id }))
    const eb = await log(b)
    const ek = await log(b, 'Kid soup', kid.id)
    await b.ok(b.patch(`/api/people/${b.personId}`, { familyCanLog: true }))
    const recipe = await b.ok(b.post('/api/recipes', { kind: 'recipe', name: 'B stew', servings: 2, familyId: famB.id, items: [{ ref: null, name: 'x', brand: null, amount: { qty: 1, unit: 'serving' }, food: food(), zero: false }] }))
    const mine = await b.ok(b.post('/api/foods', { scope: 'mine', data: food({ name: 'B only' }) }))

    for (const id of [b.personId, b2.personId, kid.id]) {
      for (const url of reads(id)) {
        const r = await a.get(url)
        expect([url, r.status]).toEqual([url, 404])
        expect(JSON.stringify(r.body)).not.toMatch(/Bob|Beth|Bkid|soup/)
      }
      for (const [m, url, body] of [
        ['POST', `/api/people/${id}/entries`, { entries: [entry()] }],
        ['POST', `/api/people/${id}/water`, { id: uid(), date: DAY, ml: 200 }],
        ['POST', `/api/people/${id}/copy-day`, { from: DAY, to: DAY, meal: 'lunch' }],
        ['PUT', `/api/people/${id}/weight/${DAY}`, { kg: 60 }],
        ['PUT', `/api/people/${id}/note/${DAY}`, { text: 'hi' }],
        ['PUT', `/api/people/${id}/zero`, { ref: 'usda:1', name: 'x', zero: true }],
        ['PATCH', `/api/people/${id}`, { name: 'Hacked' }],
        ['DELETE', `/api/people/${id}`, undefined],
      ] as const)
        expect([url, (await a.raw(m, url, body)).status]).toEqual([url, 404])
    }
    for (const e of [eb, ek]) {
      expect((await a.patch(`/api/entries/${e}`, { meal: 'dinner' })).status).toBe(404)
      expect((await a.del(`/api/entries/${e}`)).status).toBe(404)
      expect((await a.post(`/api/entries/${e}/restore`)).status).toBe(404)
    }
    for (const r of [
      await a.get(`/api/families/${famB.id}`),
      await a.patch(`/api/families/${famB.id}`, { name: 'x' }),
      await a.post(`/api/families/${famB.id}/invites`),
      await a.del(`/api/families/${famB.id}/members/${b2.personId}`),
      await a.post(`/api/families/${famB.id}/transfer`, { personId: a.personId }),
      await a.post(`/api/families/${famB.id}/members`, { personId: a.personId }),
      await a.post('/api/people', { name: 'x', timeZone: 'UTC', familyId: famB.id }),
      await a.get(`/api/recipes/${recipe.id}`),
      await a.get(`/api/foods/recipe:${recipe.id}`),
      await a.get(`/api/foods/${mine.ref}`),
      await a.put(`/api/recipes/${recipe.id}`, { kind: 'meal', name: 'x', servings: 1, familyId: null, items: [{ ref: null, name: 'x', brand: null, amount: { qty: 1, unit: 'serving' }, food: food(), zero: false }] }),
      await a.del(`/api/recipes/${recipe.id}`),
    ])
      expect(r.status).toBe(404)
    expect((await a.ok(a.get('/api/foods/search?q=only'))).foods.map((f: any) => f.name)).not.toContain('B only')
  })
  it('needs a login for everything', async () => {
    const a = await signUp(app)
    const id = a.personId
    a.cookie = ''
    for (const url of [...reads(id), '/api/recipes', '/api/export', '/api/me', '/api/foods/search?q=a', '/api/lookup/042100005264', '/api/admin/overview']) expect([url, (await a.get(url)).status]).toEqual([url, 401])
  })
  it('does not let someone take over an entry by reusing its id', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const id = await log(b)
    expect((await a.post(`/api/people/${a.personId}/entries`, { entries: [entry({ id, name: 'mine now' })] })).status).toBe(409)
    expect((await b.ok(b.get(`/api/people/${b.personId}/day/${DAY}`))).entries[0].name).toBe('Secret soup')
  })
})

describe('inside a family', () => {
  it('shares diaries, but only to look at', async () => {
    const a = await signUp(app, 'Ann')
    const b = await signUp(app, 'Ben')
    const f = await makeFamily(a, b)
    const id = await log(b)
    await b.ok(b.put(`/api/people/${b.personId}/weight/${DAY}`, { kg: 81 }))
    await b.ok(b.put(`/api/people/${b.personId}/note/${DAY}`, { text: 'felt good' }))
    const d = await a.ok(a.get(`/api/people/${b.personId}/day/${DAY}`))
    expect(d).toMatchObject({ note: 'felt good', weightKg: 81, access: { manage: false, log: false } })
    expect(d.entries).toHaveLength(1)
    expect((await a.post(`/api/people/${b.personId}/entries`, { entries: [entry()] })).status).toBe(403)
    expect((await a.del(`/api/entries/${id}`)).status).toBe(403)
    expect((await a.put(`/api/people/${b.personId}/note/${DAY}`, { text: 'x' })).status).toBe(403)
    expect((await a.put(`/api/people/${b.personId}/goals`, {})).status).toBe(403)
    const card = (await a.ok(a.get(`/api/families/${f.id}`))).members.find((m: any) => m.personId === b.personId)
    expect(card).toMatchObject({ name: 'Ben', calories: 160, isOwner: false })

    await b.ok(b.patch(`/api/people/${b.personId}`, { familyCanLog: true }))
    await a.ok(a.post(`/api/people/${b.personId}/entries`, { entries: [entry({ date: DAY, name: 'From Ann' })] }))
    await a.ok(a.del(`/api/entries/${id}`))
    expect((await a.put(`/api/people/${b.personId}/weight/${DAY}`, { kg: 1 })).status).toBe(403)
  })
  it('respects each sharing switch', async () => {
    const a = await signUp(app)
    const b = await signUp(app, 'Ben')
    const f = await makeFamily(a, b)
    await log(b)
    await b.ok(b.put(`/api/people/${b.personId}/weight/${DAY}`, { kg: 81 }))
    await b.ok(b.put(`/api/people/${b.personId}/note/${DAY}`, { text: 'private thought' }))
    const g = (await b.ok(b.get(`/api/people/${b.personId}/goals`))).goals
    await b.ok(b.put(`/api/people/${b.personId}/goals`, { ...g, birthDate: '1990-01-01', heightCm: 180, sex: 'male', targetWeightKg: 75, goal: 'lose', dailyCalories: 2000 }))
    const seen = async () => ({ day: await a.get(`/api/people/${b.personId}/day/${DAY}`), goals: (await a.get(`/api/people/${b.personId}/goals`)).body, progress: await a.get(`/api/people/${b.personId}/progress`) })

    let v = await seen()
    expect(v.goals.goals).toMatchObject({ targetWeightKg: 75, dailyCalories: 2000, birthDate: null, heightCm: null, sex: null })
    await b.ok(b.patch(`/api/people/${b.personId}`, { shareWeight: false }))
    v = await seen()
    expect(v.day.body.weightKg).toBeNull()
    expect(v.goals.goals.targetWeightKg).toBeNull()
    expect(v.goals.latestWeightKg).toBeNull()
    expect(v.progress.body.weights).toBeNull()

    await b.ok(b.patch(`/api/people/${b.personId}`, { shareNotes: false }))
    expect(JSON.stringify((await seen()).day.body)).not.toContain('private thought')

    await b.ok(b.patch(`/api/people/${b.personId}`, { shareDiary: false, familyCanLog: true }))
    v = await seen()
    expect(v.day.status).toBe(403)
    expect(v.progress.status).toBe(403)
    expect((await a.post(`/api/people/${b.personId}/entries`, { entries: [entry()] })).status).toBe(403)
    const card = (await a.ok(a.get(`/api/families/${f.id}`))).members.find((m: any) => m.personId === b.personId)
    expect(card).toMatchObject({ calories: null, points: null, waterMl: null })
  })
  it('ends access right away after leaving or being removed', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const c = await signUp(app)
    const f = await makeFamily(a, b, c)
    const kid = await b.ok(b.post('/api/people', { name: 'Kid', timeZone: 'UTC', familyId: f.id }))
    const recipe = await b.ok(b.post('/api/recipes', { kind: 'meal', name: 'Bs lunch', servings: 1, familyId: f.id, items: [{ ref: null, name: 'x', brand: null, amount: { qty: 1, unit: 'serving' }, food: food(), zero: false }] }))
    expect((await a.get(`/api/people/${kid.id}/day/${DAY}`)).status).toBe(200)
    expect((await a.get(`/api/recipes/${recipe.id}`)).status).toBe(200)
    await b.ok(b.post(`/api/families/${f.id}/leave`))
    for (const [x, id] of [[a, b.personId], [a, kid.id], [b, a.personId], [b, c.personId]] as const) for (const url of reads(id)) expect((await x.get(url)).status).toBe(404)
    expect((await b.get(`/api/families/${f.id}`)).status).toBe(404)
    expect((await a.get(`/api/recipes/${recipe.id}`)).status).toBe(404)
    expect((await b.get(`/api/recipes/${recipe.id}`)).status).toBe(200)

    expect((await c.del(`/api/families/${f.id}/members/${a.personId}`)).status).toBe(403)
    await a.ok(a.del(`/api/families/${f.id}/members/${c.personId}`))
    expect((await c.get(`/api/people/${a.personId}/day/${DAY}`)).status).toBe(404)
    expect((await c.post(`/api/invites/${f.code}/join`)).status).toBe(404)
  })
  it('hands the family over, by choice or when the owner leaves', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const c = await signUp(app)
    const f = await makeFamily(a, b, c)
    expect((await b.post(`/api/families/${f.id}/transfer`, { personId: b.personId })).status).toBe(403)
    await a.ok(a.post(`/api/families/${f.id}/transfer`, { personId: b.personId }))
    expect((await b.ok(b.get(`/api/families/${f.id}`))).isOwner).toBe(true)
    await b.ok(b.post(`/api/families/${f.id}/leave`))
    expect((await a.ok(a.get(`/api/families/${f.id}`))).isOwner).toBe(true)
    await a.ok(a.post(`/api/families/${f.id}/leave`))
    await c.ok(c.post(`/api/families/${f.id}/leave`))
    expect(await db.select().from(s.families).where(eq(s.families.id, f.id))).toHaveLength(0)
  })
  it('stops invites that are off or old', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const f = await makeFamily(a)
    const inv = await a.ok(a.post(`/api/families/${f.id}/invites`))
    expect((await b.ok(b.get(`/api/invites/${inv.code.toLowerCase()}`))).name).toBe('Family')
    await a.ok(a.del(`/api/families/${f.id}/invites/${inv.id}`))
    expect((await b.post(`/api/invites/${inv.code}/join`)).status).toBe(404)
    await db.update(s.familyInvites).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(s.familyInvites.code, f.code))
    expect((await b.post(`/api/invites/${f.code}/join`)).status).toBe(404)
  })
  it('allows more than one family without joining them together', async () => {
    const a = await signUp(app)
    const mid = await signUp(app)
    const b = await signUp(app)
    await makeFamily(a, mid)
    await makeFamily(b, mid)
    expect((await mid.refresh()).families).toHaveLength(2)
    expect((await mid.get(`/api/people/${a.personId}/day/${DAY}`)).status).toBe(200)
    expect((await mid.get(`/api/people/${b.personId}/day/${DAY}`)).status).toBe(200)
    expect((await a.get(`/api/people/${b.personId}/day/${DAY}`)).status).toBe(404)
  })
  it('lets a manager run a profile without a login', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const f = await makeFamily(a, b)
    const kid = await a.ok(a.post('/api/people', { name: 'Kid', timeZone: 'America/New_York', birthDate: addDays(DAY, -3000), familyId: f.id }))
    await log(a, 'Cereal', kid.id)
    expect((await b.ok(b.get(`/api/people/${kid.id}/day/${DAY}`))).entries[0].name).toBe('Cereal')
    expect((await b.patch(`/api/people/${kid.id}`, { name: 'x' })).status).toBe(403)
    expect((await b.post(`/api/people/${kid.id}/entries`, { entries: [entry()] })).status).toBe(403)
  })
})

describe('goals keep people safe', () => {
  const goals = async (c: Client, over: object) => c.put(`/api/people/${c.personId}/goals`, { ...(await c.ok(c.get(`/api/people/${c.personId}/goals`))).goals, ...over })
  it('refuses weight goals and calorie limits for kids', async () => {
    const c = await signUp(app)
    const kid = { birthDate: addDays(DAY, -365 * 15) }
    for (const over of [{ ...kid, goal: 'lose' }, { ...kid, targetWeightKg: 50 }, { ...kid, dailyCalories: 1500 }])
      expect((await goals(c, over)).body.error).toBe('protected')
    expect((await goals(c, { goal: 'lose' })).body.error).toBe('need_age')
    expect((await goals(c, { birthDate: '1990-01-01', goal: 'lose', paceLb: 3 })).status).toBe(400)
    expect((await goals(c, { birthDate: '1990-01-01', goal: 'lose', dailyCalories: 1800, dailyPoints: 44 })).status).toBe(200)
  })
  it('lets a pregnant or breastfeeding adult set any goal, and hides it from family', async () => {
    const c = await signUp(app)
    const d = await signUp(app)
    await makeFamily(c, d)
    const adult = { pregnant: true, stage: 'nurse1', birthDate: '1990-01-01' }
    expect((await goals(c, { ...adult, goal: 'lose', targetWeightKg: 60, dailyCalories: 2200, dailyPoints: 40 })).body).toMatchObject({ protected: false, goals: { stage: 'nurse1', goal: 'lose', dailyCalories: 2200, dailyPoints: 40 } })
    expect((await d.ok(d.get(`/api/people/${c.personId}/day/${DAY}`))).goals).toMatchObject({ pregnant: false, stage: null, dailyCalories: 2200 })
    // An older copy of the app does not know the stage, so it stays.
    expect((await goals(c, { stage: undefined })).body.goals.stage).toBe('nurse1')
    expect((await goals(c, { pregnant: false })).body.goals.stage).toBeNull()
    expect((await goals(c, { ...adult, birthDate: addDays(DAY, -365 * 16), dailyCalories: 2200 })).body.error).toBe('protected')
  })
  it('saves ring colors by themselves, and only for people who manage the profile', async () => {
    const c = await signUp(app)
    const d = await signUp(app)
    await makeFamily(c, d)
    const url = `/api/people/${c.personId}/goal-colors`
    await c.ok(c.put(url, { key: 'calories', color: 'purple' }))
    await c.ok(c.put(url, { key: 'water', color: 'red' }))
    expect((await goals(c, { dailyCalories: 2000 })).body.goals.goalColors).toEqual({ calories: 'purple', water: 'red' })
    expect((await d.put(url, { key: 'calories', color: 'red' })).status).toBe(403)
    expect((await c.put(url, { key: 'calories', color: 'url(x)' })).status).toBe(400)
    expect((await c.put(url, { key: '__proto__', color: 'red' })).status).toBe(400)
  })
  it('saves targets and ranges, and calories stay one number', async () => {
    const c = await signUp(app)
    const r = await goals(c, { nutrientGoals: [{ key: 'calories', kind: 'range', amount: 1800, to: 2200 }, { key: 'carbs', kind: 'range', amount: 100, to: 130 }, { key: 'fiber', kind: 'target', amount: 28 }] })
    expect(r.body.goals.dailyCalories).toBe(2200)
    expect(r.body.goals.nutrientGoals).toMatchObject([{ key: 'calories', kind: 'min', amount: 1800 }, { key: 'carbs', kind: 'range', amount: 100, to: 130 }, { key: 'fiber', kind: 'target' }])
    // A low end that is no longer below the daily calories goes away.
    expect((await goals(c, { dailyCalories: 1700 })).body.goals.nutrientGoals.map((n: any) => n.key)).toEqual(['carbs', 'fiber'])
    expect((await goals(c, { nutrientGoals: [{ key: 'carbs', kind: 'range', amount: 130, to: 100 }] })).status).toBe(400)
    const kid = { birthDate: addDays(DAY, -365 * 15), dailyCalories: null }
    for (const kind of ['target', 'range']) expect((await goals(c, { ...kid, nutrientGoals: [{ key: 'calories', kind, amount: 1200, to: 1400 }] })).body.error).toBe('protected')
  })
  it('counts "calories at least" as the daily calories, also when it was saved before', async () => {
    const c = await signUp(app)
    const list = { nutrientGoals: [{ key: 'calories', kind: 'min', amount: 2100 }, { key: 'fiber', kind: 'min', amount: 28 }] }
    expect((await goals(c, list)).body.goals).toMatchObject({ dailyCalories: 2100, nutrientGoals: [{ key: 'fiber' }] })
    await db.update(s.goals).set({ dailyCalories: null, ...(list as any) }).where(eq(s.goals.personId, c.personId))
    expect((await c.ok(c.get(`/api/people/${c.personId}/day/${DAY}`))).goals).toMatchObject({ dailyCalories: 2100, nutrientGoals: [{ key: 'fiber' }] })
  })
})
