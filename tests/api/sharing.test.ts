import { readFileSync } from 'node:fs'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { db, schema as s } from '../../server/db/index.ts'
import { env } from '../../server/env.ts'
import { clearAllLimits } from '../../server/lib/limits.ts'
import { addDays, todayIn } from '../../shared/dates.ts'
import { readShare, SHARE_ALL, SHARE_KEYS, SHARE_NONE, type Share, type ShareKey } from '../../shared/sharing.ts'
import { type App, type Client, entry, fakeServices, food, makeApp, makeFamily, signUp, uid } from '../helpers.ts'

let app: App
let fake: Awaited<ReturnType<typeof fakeServices>>
beforeAll(async () => {
  app = await makeApp()
  fake = await fakeServices()
})
afterAll(async () => {
  env.googleId = env.googleSecret = null
  await app.close()
  fake.close()
})
beforeEach(() => {
  clearAllLimits()
  fake.reset()
  env.googleId = 'client'
  env.googleSecret = 'client-secret'
})
const DAY = todayIn('America/New_York')
const BEFORE = addDays(DAY, -1)
const picture = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=='

/** Ben has some of everything. Each value is easy to find in an answer. */
async function setUp() {
  const [a, b] = [await signUp(app, 'Ann'), await signUp(app, 'Ben')]
  const f = await makeFamily(a, b)
  const at = `/api/people/${b.personId}`
  const soup = (date: string, name: string) => entry({ date, name, food: food({ name, nutrients: { calories: 431, protein: 17.25, satFat: 1, sugar: 2 } }) })
  const eaten = soup(DAY, 'Secret soup')
  await b.ok(b.post(`${at}/entries`, { entries: [eaten, soup(BEFORE, 'Old soup')] }))
  await b.ok(b.post(`${at}/plan`, { items: [{ name: 'Planned pie', ref: null, amount: { qty: 1, unit: 'serving' }, food: food({ name: 'Planned pie' }) }], dates: [DAY], meal: 'dinner' }))
  await b.ok(b.post(`${at}/water`, { id: uid(), date: DAY, ml: 777 }))
  await b.ok(b.put(`${at}/weight/${DAY}`, { kg: 81.5 }))
  await b.ok(b.put(`${at}/note/${DAY}`, { text: 'private thought' }))
  const g = (await b.ok(b.get(`${at}/goals`))).goals
  await b.ok(
    b.put(`${at}/goals`, { ...g, birthDate: '1990-01-01', targetWeightKg: 75, goal: 'lose', dailyCalories: 2111, dailyPoints: 33, weeklyExtraPoints: 21, waterMl: 2222, nutrientGoals: [{ key: 'protein', kind: 'min', amount: 99 }], moveGoals: { steps: 8123, sleepMinutes: 480, extra: 'all', active: 300 }, diet: 'vegan', allergens: ['milk'], customIngredients: ['cilantro'] }),
  )
  await db.insert(s.personPhotos).values({ personId: b.personId, image: Buffer.from(picture) }).onConflictDoNothing()
  await db.update(s.people).set({ photoAt: new Date() }).where(eq(s.people.id, b.personId))
  const state = new URL((await b.ok(b.post(`${at}/health/connect`))).url).searchParams.get('state')
  await b.get(`/api/google/callback?state=${state}&code=good`)
  const share = (x: Partial<Share>) => b.ok(b.patch(at, { share: x }))
  /** Everything family can ask for. */
  const seen = async (c: Client = a) => {
    const [day, before, goals, plan, progress, health, photo, fam] = await Promise.all(
      [`${at}/day/${DAY}`, `${at}/day/${BEFORE}`, `${at}/goals`, `${at}/plan?from=${BEFORE}&days=7`, `${at}/progress`, `${at}/health`, `${at}/photo`, `/api/families/${f.id}`].map((u) => c.get(u)),
    )
    const card = fam!.body.members.find((m: any) => m.personId === b.personId)
    return { day: day!, before: before!, goals: goals!, plan: plan!, progress: progress!, health: health!, photo: photo!, card, all: JSON.stringify([day, before, goals, plan, progress, health].map((r) => r!.body)) + JSON.stringify(card) }
  }
  return { a, b, f, at, eaten, share, seen }
}

/** What must be gone from every answer when only this one thing is hidden. */
const GONE: Record<ShareKey, RegExp> = {
  foods: /soup|"satFat":\{|"amount":\{"qty"[^}]*\},"food":\{"name":"Secret/,
  points: /"points":[1-9]|"dailyPoints":33|"weeklyExtraPoints":21/,
  calories: /431|862|2111/,
  nutrients: /17\.25|34\.5|"amount":99/,
  water: /777|2222/,
  plan: /Planned pie/,
  notes: /private thought/,
  past: /Old soup/,
  weight: /81\.5|"targetWeightKg":75|"goal":"lose"/,
  goals: /2111|"dailyPoints":33|2222|"amount":99|"targetWeightKg":75|8123/,
  diet: /vegan|"milk"|cilantro/,
  photo: /\/photo\?v=/,
  move: /6001|1850\.4|"Walk"|8123/,
  sleep: /"sleepMinutes":(420|480)/,
  heart: /"restingHeart":61/,
}

describe('what family can see', () => {
  it('sends everything when all of it is on, and leaves out only what is turned off', async () => {
    const { share, seen } = await setUp()
    await share(SHARE_ALL)
    const open = (await seen()).all
    for (const k of SHARE_KEYS) expect([k, GONE[k].test(open)]).toEqual([k, true])
    for (const k of SHARE_KEYS) {
      await share({ ...SHARE_ALL, [k]: false })
      const now = (await seen()).all
      expect([k, now.match(GONE[k])?.[0] ?? null]).toEqual([k, null])
      // The other things are still there. A goal needs its own number, and past days hold nothing that today does not.
      for (const other of SHARE_KEYS) if (other !== k) expect([k, other, GONE[other].test(now)]).toEqual([k, other, !(k === 'foods' && other === 'past')])
    }
  })
  it('sends only the name when nothing is shared', async () => {
    const { a, b, at, share, seen, eaten } = await setUp()
    await share(SHARE_NONE)
    const v = await seen()
    for (const r of [v.day, v.before, v.plan, v.progress, v.health]) expect(r.status).toBe(403)
    expect(v.photo.status).toBe(404)
    for (const k of SHARE_KEYS) expect([k, v.all.match(GONE[k])?.[0] ?? null]).toEqual([k, null])
    expect(v.card).toMatchObject({ name: 'Ben', photo: null, calories: null, points: null, dailyCalories: null, dailyPoints: null, waterMl: null, waterGoalMl: null, diet: 'none', allergens: [] })
    // Logging needs the foods to be shared, even when the logging switch is on.
    await b.ok(b.patch(at, { familyCanLog: true }))
    expect((await a.post(`${at}/entries`, { entries: [entry()] })).status).toBe(403)
    expect((await a.post(`${at}/water`, { id: uid(), date: DAY, ml: 100 })).status).toBe(403)
    expect((await a.del(`/api/entries/${eaten.id}`)).status).toBe(404)
    // The person still sees all of it.
    const own = await seen(b)
    expect(own.day.body).toMatchObject({ waterMl: 777, note: 'private thought', access: { manage: true, foods: true } })
    expect(own.day.body.entries[0].nutrients.calories).toBe(431)
    expect(own.photo.status).toBe(200)
  })
  it('starts with health hidden, and adds up a day when only the numbers are shared', async () => {
    const { share, seen } = await setUp()
    expect((await seen()).health.status).toBe(403)
    await share({ ...SHARE_NONE, calories: true })
    const { day, card } = await seen()
    expect(day.body.entries).toEqual([])
    expect(day.body.totals).toMatchObject({ foods: 1, points: 0, unknown: 0, total: { calories: 431, protein: null } })
    expect(card).toMatchObject({ calories: 431, points: null, dailyCalories: null })
    await share({ sleep: true })
    const { health } = await seen()
    expect(health.body.days).toHaveLength(1)
    expect(health.body.days[0]).toMatchObject({ sleepMinutes: 420, steps: null, restingHeart: null, weightKg: null })
    expect(health.body.workouts).toEqual([])
  })
  it('never wipes a hidden number when family changes a food', async () => {
    const { a, b, at, share, eaten } = await setUp()
    await b.ok(b.patch(at, { familyCanLog: true }))
    await share({ calories: false, past: false })
    const [seenFood] = (await a.ok(a.get(`${at}/day/${DAY}`))).entries
    expect([seenFood.nutrients.calories, seenFood.food.nutrients.calories]).toEqual([null, null])
    const r = await a.ok(a.patch(`/api/entries/${eaten.id}`, { meal: 'dinner', amount: { qty: 2, unit: 'serving' }, food: seenFood.food, pointsMode: 'manual', points: 0 }))
    expect(r.nutrients.calories).toBeNull()
    const own = (await b.ok(b.get(`${at}/day/${DAY}`))).entries[0]
    expect(own).toMatchObject({ meal: 'dinner', pointsMode: 'auto', nutrients: { calories: 862, protein: 34.5 } })
    // Sending the same id again must not read it back in full.
    expect((await a.ok(a.post(`${at}/entries`, { entries: [eaten] }))).entries[0].nutrients.calories).toBeNull()
    expect((await a.post(`${at}/copy-day`, { from: BEFORE, to: DAY, meal: 'lunch' })).status).toBe(403)
  })
  it('keeps an allergy out of the warnings for family when it is hidden', async () => {
    const { a, share } = await setUp()
    const { ref } = await a.ok(a.post('/api/foods', { scope: 'mine', data: food({ name: 'Cheese', ingredients: 'milk', allergens: ['milk'] }) }))
    const who = async () => (await a.ok(a.get(`/api/foods/${ref}`))).family.map((x: any) => x.name)
    expect(await who()).toEqual(['Ben'])
    await share({ diet: false })
    expect(await who()).toEqual([])
  })
  it('shows a person their own page the way family gets it', async () => {
    const { a, b, at, share } = await setUp()
    await share({ foods: false, notes: false })
    const as = await b.ok(b.get(`${at}/day/${DAY}?as=family`))
    expect(as).toEqual(await a.ok(a.get(`${at}/day/${DAY}`)))
    expect((await b.get(`${at}/health?as=family`)).status).toBe(403)
    // Asking for it never opens a door for someone else.
    const stranger = await signUp(app)
    expect((await stranger.get(`${at}/day/${DAY}?as=family`)).status).toBe(404)
  })
  it('only lets the person, or whoever looks after them, change the switches', async () => {
    const { a, b, at } = await setUp()
    expect((await a.patch(at, { share: { notes: true } })).status).toBe(403)
    const kid = await b.ok(b.post('/api/people', { name: 'Kit', timeZone: 'America/New_York' }))
    expect((await b.ok(b.patch(`/api/people/${kid.id}`, { share: { photo: false } }))).share).toEqual({ ...readShare({}), photo: false })
    // Two taps at the same time both count.
    await Promise.all((['foods', 'water', 'plan', 'diet'] as const).map((k) => b.ok(b.patch(at, { share: { [k]: false } }))))
    const [row] = await db.select({ share: s.people.share }).from(s.people).where(eq(s.people.id, b.personId))
    expect(row!.share).toEqual({ foods: false, water: false, plan: false, diet: false })
  })
  it('keeps what people chose before there were this many switches', async () => {
    const { b, share } = await setUp()
    const update = readFileSync('drizzle/0008_medical_thunderbolts.sql', 'utf8').split('--> statement-breakpoint')[1]!
    const moved = async (old: { shareDiary?: boolean; shareWeight?: boolean; shareNotes?: boolean }) => {
      await db.update(s.people).set({ shareDiary: true, shareWeight: true, shareNotes: true, ...old }).where(eq(s.people.id, b.personId))
      await db.execute(sql.raw(`${update.replace(/;\s*$/, '')} WHERE id = '${b.personId}'`))
      return readShare((await db.select({ share: s.people.share }).from(s.people).where(eq(s.people.id, b.personId)))[0]!.share)
    }
    expect(await moved({})).toEqual(readShare({}))
    expect(await moved({ shareWeight: false })).toEqual({ ...readShare({}), weight: false })
    expect(await moved({ shareDiary: false })).toMatchObject({ foods: false, points: false, calories: false, notes: false, plan: false, water: false, weight: true, diet: true })
    await share(SHARE_ALL)
  })
})
