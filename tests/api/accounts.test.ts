import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { db, schema as s } from '../../server/db/index.ts'
import { env } from '../../server/env.ts'
import { clearAllLimits } from '../../server/lib/limits.ts'
import { type App, Client, entry, fakeServices, food, makeApp, newUpc, signUp, uid } from '../helpers.ts'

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
  fake.state.mail = []
})
const tokenIn = (mail: any) => decodeURIComponent(mail.htmlContent.match(/#([\w-]{40,})/)[1])

describe('accounts', () => {
  it('signs up, out, and in', async () => {
    const c = await signUp(app, 'Ana')
    expect((await c.get('/api/me')).body.person.name).toBe('Ana')
    await c.ok(c.post('/api/auth/logout'))
    expect((await c.get('/api/me')).status).toBe(401)
    const d = new Client(app)
    expect((await d.post('/api/auth/login', { email: c.email, password: 'wrong password' })).status).toBe(401)
    await d.ok(d.post('/api/auth/login', { email: c.email.toUpperCase(), password: 'correct horse' }))
    expect((await d.get('/api/me')).status).toBe(200)
  })
  it('stores the password with Argon2id and the session as a hash', async () => {
    const c = await signUp(app)
    const [u] = await db.select().from(s.users).where(eq(s.users.id, c.userId))
    expect(u!.passwordHash).toMatch(/^\$argon2id\$/)
    const rows = await db.select().from(s.sessions).where(eq(s.sessions.userId, c.userId))
    expect(c.cookie).not.toContain(rows[0]!.id)
  })
  it('sets a safe cookie', async () => {
    const r = await new Client(app).post('/api/auth/signup', { email: `${uid()}@example.com`, password: 'correct horse', name: 'A', timeZone: 'UTC' })
    expect(String(r.headers['set-cookie'])).toMatch(/HttpOnly.*SameSite=Lax/i)
  })
  it('gives the same answer for a wrong password and an unknown email', async () => {
    const c = await signUp(app)
    const a = await new Client(app).post('/api/auth/login', { email: c.email, password: 'nope nope' })
    const b = await new Client(app).post('/api/auth/login', { email: `${uid()}@example.com`, password: 'nope nope' })
    expect(a).toMatchObject({ status: 401, body: b.body })
  })
  it('needs the CSRF token and refuses other sites', async () => {
    const c = await signUp(app)
    const url = '/api/families'
    expect((await c.raw('POST', url, { name: 'x' }, { 'x-csrf-token': 'bad' })).status).toBe(403)
    expect((await c.raw('POST', url, { name: 'x' }, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await new Client(app).raw('POST', '/api/auth/login', { email: c.email, password: 'correct horse' }, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await c.raw('POST', url, { name: 'x' }, { origin: 'http://localhost:3000' })).status).toBe(200)
  })
  it('limits login tries', async () => {
    const c = await signUp(app)
    const codes = []
    for (let i = 0; i < 12; i++) codes.push((await new Client(app).post('/api/auth/login', { email: c.email, password: 'bad bad bad' })).status)
    expect(codes.at(-1)).toBe(429)
  })
  it('verifies an email once', async () => {
    const c = await signUp(app)
    expect(fake.state.mail[0].to[0].email).toBe(c.email)
    const token = tokenIn(fake.state.mail[0])
    await c.ok(c.post('/api/auth/verify', { token }))
    expect((await c.get('/api/me')).body.user).toMatchObject({ verified: true, isAdmin: false })
    expect((await c.post('/api/auth/verify', { token })).status).toBe(400)
  })
  it('resets a password once, within an hour, and signs out other devices', async () => {
    const c = await signUp(app)
    fake.state.mail = []
    const d = new Client(app)
    await d.ok(d.post('/api/auth/forgot', { email: c.email }))
    await expect.poll(() => fake.state.mail.length).toBe(1)
    const token = tokenIn(fake.state.mail[0])
    await d.ok(d.post('/api/auth/reset', { token, password: 'brand new pass' }))
    expect((await c.get('/api/me')).status).toBe(401)
    expect((await d.post('/api/auth/reset', { token, password: 'again again' })).status).toBe(400)
    await d.ok(new Client(app).post('/api/auth/login', { email: c.email, password: 'brand new pass' }))

    await d.ok(d.post('/api/auth/forgot', { email: c.email }))
    await expect.poll(() => fake.state.mail.length).toBe(2)
    await db.update(s.tokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.tokens.userId, c.userId))
    expect((await d.post('/api/auth/reset', { token: tokenIn(fake.state.mail[1]), password: 'too late now' })).status).toBe(400)
  })
  it('makes the admin only after ADMIN_EMAIL is verified, and works without Brevo', async () => {
    const key = env.brevoKey
    const c = await signUp(app, 'Boss', 'admin@example.com')
    expect((await c.get('/api/admin/overview')).status).toBe(403)
    await c.ok(c.post('/api/auth/verify', { token: tokenIn(fake.state.mail[0]) }))
    const o = await c.ok(c.get('/api/admin/overview'))
    expect(o.databaseMb).toBeGreaterThan(0)

    env.brevoKey = null
    const d = await signUp(app)
    expect((await d.get('/api/me')).body.emailReady).toBe(false)
    expect((await d.post('/api/admin/reset-link', { email: d.email })).status).toBe(403)
    const { url } = await c.ok(c.post('/api/admin/reset-link', { email: d.email }))
    expect(url).toMatch(/^http:\/\/localhost:3000\/reset#/)
    await d.ok(new Client(app).post('/api/auth/reset', { token: url.split('#')[1], password: 'from the admin' }))
    env.brevoKey = key
  })
  it('exports all data and deletes the account, keeping shared products without a name', async () => {
    const c = await signUp(app, 'Leaver')
    const today = '2026-12-20'
    await c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [entry({ date: today, name: 'Exported lunch' })] }))
    await c.ok(c.put(`/api/people/${c.personId}/weight/${today}`, { kg: 70 }))
    const kid = await c.ok(c.post('/api/people', { name: 'Kid', timeZone: 'UTC' }))
    const upc = newUpc()
    const { ref } = await c.ok(c.post('/api/foods', { scope: 'everyone', barcode: upc, data: food({ name: 'Kept' }) }))
    const data = await c.ok(c.get('/api/export'))
    expect(JSON.stringify(data)).toContain('Exported lunch')
    expect(JSON.stringify(data)).not.toMatch(/argon2|passwordHash/)
    expect(data.people).toHaveLength(2)

    expect((await c.post('/api/account/delete', { password: 'wrong' })).status).toBe(400)
    await c.ok(c.post('/api/account/delete', { password: 'correct horse' }))
    expect(await db.select().from(s.people).where(eq(s.people.id, c.personId))).toHaveLength(0)
    expect(await db.select().from(s.people).where(eq(s.people.id, kid.id))).toHaveLength(0)
    expect(await db.select().from(s.entries).where(eq(s.entries.personId, c.personId))).toHaveLength(0)
    const other = await signUp(app)
    expect((await other.ok(other.get(`/api/lookup/${upc}`))).food.name).toBe('Kept')
    const h = await other.ok(other.get(`/api/foods/${ref}/history`))
    expect(h[0].by).toBeNull()
  })
  it('sends security headers that allow the camera and wasm', async () => {
    const r = await new Client(app).get('/api/health')
    expect(r.headers['content-security-policy']).toContain("'wasm-unsafe-eval'")
    expect(r.headers['content-security-policy']).toContain("object-src 'none'")
    expect(r.headers['permissions-policy']).toContain('camera=(self)')
    expect(r.headers['x-content-type-options']).toBe('nosniff')
  })
})
