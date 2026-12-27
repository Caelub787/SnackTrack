import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { db, schema as s } from '../../server/db/index.ts'
import { env } from '../../server/env.ts'
import { clearHealthMemory } from '../../server/health/google.ts'
import { clearAllLimits } from '../../server/lib/limits.ts'
import { lock, unlock } from '../../server/lib/secret.ts'
import { type App, type Client, fakeServices, googleSays, makeApp, makeFamily, signUp } from '../helpers.ts'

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
const begin = async (c: Client, id = c.personId) => new URL((await c.ok(c.post(`/api/people/${id}/health/connect`))).url).searchParams
const back = async (c: Client, state: string, more = '&code=good') => (await c.get(`/api/google/callback?state=${state}${more}`)).headers.location
const connect = async (c: Client, id = c.personId) => expect(await back(c, (await begin(c, id)).get('state')!)).toBe('/health?connected=1')
const row = async (id: string) => (await db.select().from(s.healthLinks).where(eq(s.healthLinks.personId, id)))[0]

describe('Google Health', () => {
  it('connects, reads the numbers, and keeps the key locked', async () => {
    const c = await signUp(app)
    const url = `/api/people/${c.personId}/health`
    expect(await c.ok(c.get(url))).toMatchObject({ state: 'off', days: [] })
    const q = await begin(c)
    expect(q.get('access_type')).toBe('offline')
    expect(q.get('redirect_uri')).toBe(`${env.appUrl}/api/google/callback`)
    expect(q.get('scope')).not.toContain('writeonly')
    await connect(c)
    const r = await c.ok(c.get(url))
    expect(r).toMatchObject({ state: 'on', failed: [], notShared: [] })
    expect(r.days).toHaveLength(14)
    // Weight has no data, so it stays empty and never turns into 0.
    expect(r.days.at(-1)).toMatchObject({ steps: 6001, burned: 1850.4, active: 420, zoneMinutes: 32, restingHeart: 61, sleepMinutes: 420, weightKg: null })
    expect(r.days.at(-1).km).toBeCloseTo(4.828, 3)
    expect(r.days.at(-2)).toMatchObject({ steps: 6002, sleepMinutes: null })
    expect(r.days[0]).toMatchObject({ steps: null, burned: null })
    expect(JSON.stringify(r)).not.toMatch(/secret|access-1/)
    const saved = (await row(c.personId))!
    expect(JSON.stringify(saved)).not.toContain('refresh-secret')
    expect(unlock(saved.refreshToken, c.personId)).toBe('refresh-secret')
    // Opening the app again soon does not ask Google again.
    const n = fake.state.googleCalls.length
    await c.ok(c.get(url))
    expect(fake.state.googleCalls).toHaveLength(n)
    expect(JSON.stringify(await c.ok(c.get('/api/export')))).not.toContain(saved.refreshToken)
  })
  it('reads workouts, and says when they could not be read', async () => {
    const c = await signUp(app)
    const url = `/api/people/${c.personId}/health`
    await connect(c)
    const r = await c.ok(c.get(url))
    expect(r.workouts).toEqual([{ date: r.days.at(-1).date, name: 'Walk', minutes: 31, calories: 140.2 }])
    fake.state.google = (x) => (x.url.includes('/exercise/') ? { status: 500 } : googleSays(x))
    expect(await c.ok(c.get(`${url}?fresh=1`))).toMatchObject({ workouts: null, failed: [] })
  })
  it('saves goals for moving, hides them from family, and keeps burning goals away from kids', async () => {
    const [a, b] = [await signUp(app), await signUp(app)]
    await makeFamily(a, b)
    const moveGoals = { steps: 8000, active: 300, sleepMinutes: 480, extra: 'all' }
    const at = (id: string) => `/api/people/${id}/goals`
    const save = async (id: string, x: object) => a.put(at(id), { ...(await a.ok(a.get(at(id)))).goals, ...x })
    expect((await save(a.personId, { moveGoals })).body.goals.moveGoals).toEqual(moveGoals)
    expect((await a.put(`/api/people/${a.personId}/goal-colors`, { key: 'steps', color: 'red' })).status).toBe(200)
    // An older copy of the app does not send them, and must not wipe them.
    expect((await save(a.personId, { moveGoals: undefined })).body.goals.moveGoals).toEqual(moveGoals)
    expect((await save(a.personId, { moveGoals: { sleepMinutes: 5000 } })).status).toBe(400)
    expect((await b.ok(b.get(at(a.personId)))).goals.moveGoals).toEqual({})
    const today = (await a.ok(a.get(`/api/people/${a.personId}/day/2026-01-05`))).today
    expect((await b.ok(b.get(`/api/people/${a.personId}/day/${today}`))).goals.moveGoals).toEqual({})
    const kid = await a.ok(a.post('/api/people', { name: 'Kit', birthDate: `${new Date().getFullYear() - 10}-01-01`, timeZone: 'America/New_York' }))
    expect((await save(kid.id, { moveGoals })).body.goals.moveGoals).toEqual({ steps: 8000, active: null, sleepMinutes: 480, extra: 'off' })
  })
  it('is private, even from family who can see everything else', async () => {
    const [a, b, stranger] = [await signUp(app), await signUp(app), await signUp(app)]
    await makeFamily(a, b)
    await a.ok(a.patch(`/api/people/${a.personId}`, { shareDiary: true, shareWeight: true, familyCanLog: true }))
    await connect(a)
    for (const [x, status] of [[b, 403], [stranger, 404]] as const) {
      expect((await x.get(`/api/people/${a.personId}/health`)).status).toBe(status)
      expect((await x.post(`/api/people/${a.personId}/health/connect`)).status).toBe(status)
      expect((await x.del(`/api/people/${a.personId}/health`)).status).toBe(status)
    }
    expect(await row(a.personId)).toBeTruthy()
  })
  it('only finishes for the login that started, and in time', async () => {
    const [a, b] = [await signUp(app), await signUp(app)]
    const state = (await begin(a)).get('state')!
    expect(await back(b, state)).toBe('/health?problem=expired')
    const [id, until, sig] = state.split('.')
    expect(await back(a, `${b.personId}.${until}.${sig}`)).toBe('/health?problem=expired')
    expect(await back(a, `${id}.${Date.now() - 1}.${sig}`)).toBe('/health?problem=expired')
    expect(await back(a, state, '&error=access_denied')).toBe('/health?problem=denied')
    expect((await app.inject({ url: `/api/google/callback?state=${state}&code=x` })).headers.location).toBe('/health?problem=signed_out')
    expect(await row(a.personId)).toBeUndefined()
    expect(await row(b.personId)).toBeUndefined()
  })
  it('tells apart failed, not shared, and not listed', async () => {
    const c = await signUp(app)
    fake.state.google = (r) => (r.url === '/token' ? { json: { ...(googleSays(r).json as object), scope: 'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly' } } : r.url.includes('/steps/') ? { status: 500 } : googleSays(r))
    await connect(c)
    const r = await c.ok(c.get(`/api/people/${c.personId}/health`))
    expect(r.failed).toEqual(['steps'])
    expect(r.notShared.sort()).toEqual(['restingHeart', 'sleepMinutes', 'weightKg'])
    expect(fake.state.googleCalls.some((x) => x.url.includes('/sleep/'))).toBe(false)
    fake.state.google = (x) => (x.url === '/token' ? googleSays(x) : { status: 500 })
    expect((await c.get(`/api/people/${c.personId}/health?fresh=1`)).body.error).toBe('google_busy')
    clearHealthMemory()
    fake.state.google = (x) => (x.url === '/token' ? googleSays(x) : { status: 403, json: { error: { details: [{ reason: 'SERVICE_DISABLED' }] } } })
    expect((await c.get(`/api/people/${c.personId}/health`)).body.error).toBe('google_setup')
  })
  it('asks to connect again when Google ends it, and never says that for a short outage', async () => {
    const c = await signUp(app)
    const url = `/api/people/${c.personId}/health`
    await connect(c)
    fake.state.google = () => ({ hang: true })
    expect((await c.get(url)).body.error).toBe('google_busy')
    expect((await row(c.personId))!.ended).toBe(false)
    fake.state.google = () => ({ status: 400, json: { error: 'invalid_grant' } })
    expect((await c.ok(c.get(url))).state).toBe('again')
    fake.state.google = googleSays
    await connect(c)
    expect((await c.ok(c.get(url))).state).toBe('on')
  })
  it('hides weight for people under 18', async () => {
    const c = await signUp(app)
    const kid = await c.ok(c.post('/api/people', { name: 'Kit', birthDate: `${new Date().getFullYear() - 10}-01-01`, timeZone: 'America/New_York' }))
    await connect(c, kid.id)
    expect((await c.ok(c.get(`/api/people/${kid.id}/health`))).hideWeight).toBe(true)
    expect(fake.state.googleCalls.some((x) => x.url.includes('/weight/'))).toBe(false)
  })
  it('ends the connection at Google when disconnecting or deleting the account', async () => {
    const c = await signUp(app)
    await connect(c)
    await c.ok(c.del(`/api/people/${c.personId}/health`))
    expect(await row(c.personId)).toBeUndefined()
    const ended = () => fake.state.googleCalls.filter((x) => x.url === '/revoke' && x.body === 'token=refresh-secret').length
    expect(ended()).toBe(1)
    await connect(c)
    // Works even when Google is down.
    fake.state.google = () => ({ hang: true })
    await c.ok(c.post('/api/account/delete', { password: 'correct horse' }))
    expect(ended()).toBe(2)
    expect(await row(c.personId)).toBeUndefined()
  })
  it('stays off until the keys are set', async () => {
    env.googleSecret = null
    const c = await signUp(app)
    expect((await c.ok(c.get('/api/me'))).googleReady).toBe(false)
    expect((await c.get(`/api/people/${c.personId}/health`)).body.error).toBe('google_off')
    expect((await c.post(`/api/people/${c.personId}/health/connect`)).status).toBe(404)
  })
  it('locks each key to one person', () => {
    const x = lock('hello', 'a')
    expect(unlock(x, 'a')).toBe('hello')
    expect(unlock(x, 'b')).toBeNull()
    expect(unlock(`${x.slice(0, -3)}AAA`, 'a')).toBeNull()
    expect(unlock('junk', 'a')).toBeNull()
  })
})
