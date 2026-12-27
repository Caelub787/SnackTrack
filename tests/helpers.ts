import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { buildApp } from '../server/app.ts'
import { env } from '../server/env.ts'
import { clearHealthMemory } from '../server/health/google.ts'
import { offPhotos, offReads, offSearches } from '../server/food/off.ts'
import { clearAllLimits } from '../server/lib/limits.ts'
import { checkDigit } from '../shared/barcode.ts'
import { emptyNutrients, type FoodData, type Nutrients } from '../shared/nutrition.ts'

export const uid = () => randomUUID()
export type App = Awaited<ReturnType<typeof buildApp>>
export const makeApp = () => buildApp({ quiet: true, webDir: '/nonexistent' })

export class Client {
  cookie = ''
  csrf = ''
  personId = ''
  userId = ''
  email = ''
  constructor(private app: App) {}
  async raw(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.inject({
      method: method as any,
      url,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(this.csrf ? { 'x-csrf-token': this.csrf } : {}), ...headers },
      ...(body === undefined ? {} : { payload: body as any }),
    })
    const set = res.cookies.find((c) => c.name.endsWith('snacktrack'))
    if (set) this.cookie = set.value ? `${set.name}=${set.value}` : ''
    return { status: res.statusCode, body: res.body.startsWith('{') || res.body.startsWith('[') ? res.json() : res.body, headers: res.headers }
  }
  get = (url: string) => this.raw('GET', url)
  post = (url: string, body: unknown = {}) => this.raw('POST', url, body)
  put = (url: string, body: unknown = {}) => this.raw('PUT', url, body)
  patch = (url: string, body: unknown = {}) => this.raw('PATCH', url, body)
  del = (url: string) => this.raw('DELETE', url)
  async ok(p: Promise<{ status: number; body: any }>) {
    const r = await p
    if (r.status !== 200) throw new Error(`Expected 200 but got ${r.status}: ${JSON.stringify(r.body)}`)
    return r.body
  }
  async refresh() {
    const me = await this.ok(this.get('/api/me'))
    this.csrf = me.csrf
    this.personId = me.person.id
    this.userId = me.user.id
    return me
  }
}

export async function signUp(app: App, name = 'Pat', email = `${uid()}@example.com`) {
  clearAllLimits()
  const c = new Client(app)
  c.email = email
  await c.ok(c.post('/api/auth/signup', { email, password: 'correct horse', name, timeZone: 'America/New_York' }))
  await c.refresh()
  return c
}

/** Puts these people in one new family. */
export async function makeFamily(owner: Client, ...others: Client[]) {
  const { id } = await owner.ok(owner.post('/api/families', { name: 'Family' }))
  const { code } = await owner.ok(owner.post(`/api/families/${id}/invites`))
  for (const o of others) await o.ok(o.post(`/api/invites/${code}/join`))
  return { id: id as string, code: code as string }
}

let next = Math.floor(Math.random() * 9e8) + 1e8
/** A new valid UPC A each time. */
export function newUpc() {
  const body = `0${next++}0`
  return body + checkDigit(body)
}
export const food = (over: Partial<Omit<FoodData, 'nutrients'>> & { nutrients?: Partial<Nutrients> } = {}): FoodData => ({
  name: 'Test Chips',
  brand: 'Tester',
  basis: 'serving',
  servingSize: 28,
  servingUnit: 'g',
  household: '15 chips',
  ingredients: 'Potatoes, vegetable oil, salt',
  allergens: null,
  ...over,
  nutrients: { ...emptyNutrients(), calories: 160, fat: 10, satFat: 1.5, carbs: 15, sugar: 1, protein: 2, sodium: 170, ...over.nutrients },
})
export const entry = (over: Record<string, unknown> = {}) => {
  const { ingredients: _i, allergens: _a, ...f } = food()
  return { id: uid(), date: '2026-12-20', meal: 'lunch', name: f.name, brand: f.brand, ref: null, amount: { qty: 1, unit: 'serving' }, food: f, pointsMode: 'auto', ...over }
}

/** An answer in the shape Cloudflare Workers AI uses. */
export const aiSays = (foods: unknown) => ({ success: true, errors: [], result: { choices: [{ message: { role: 'assistant', content: JSON.stringify({ foods }) } }] } })

type Reply = { status?: number; json?: unknown; hang?: boolean }
/** A small stand in for Open Food Facts, USDA and Brevo. */
export interface GoogleCall {
  url: string
  auth?: string
  body: string
}
const SCOPE = 'https://www.googleapis.com/auth/googlehealth.'
export const googleScopes = ['activity_and_fitness', 'health_metrics_and_measurements', 'sleep'].map((x) => `${SCOPE}${x}.readonly`).join(' ')
/** Answers in the shape that Google's own description of the API gives. Values are for the last day asked for, and the day before. */
export function googleSays(c: GoogleCall): Reply {
  if (c.url === '/token') return { json: { access_token: 'access-1', expires_in: 3599, scope: googleScopes, token_type: 'Bearer', ...(c.body.includes('authorization_code') ? { refresh_token: 'refresh-secret' } : {}) } }
  if (c.url === '/revoke') return { json: {} }
  const type = c.url.match(/dataTypes\/([a-z-]+)/)![1]!
  const day = (iso: string) => ({ date: { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) } })
  if (c.url.includes(':dailyRollUp')) {
    const e = JSON.parse(c.body).range.end.date
    const end = new Date(Date.UTC(e.year, e.month - 1, e.day))
    const ago = (n: number) => day(new Date(end.getTime() - n * 864e5).toISOString())
    const value = (n: number): object | undefined =>
      ({
        steps: { steps: { countSum: String(6000 + n) } },
        'total-calories': { totalCalories: { kcalSum: 1850.4 } },
        'active-energy-burned': { activeEnergyBurned: { kcalSum: 420 } },
        'active-zone-minutes': { activeZoneMinutes: { sumInFatBurnHeartZone: '20', sumInCardioHeartZone: '12' } },
        distance: { distance: { millimetersSum: '4828032' } },
      })[type]
    return { json: { rollupDataPoints: [2, 1].flatMap((n) => (value(n) ? { civilStartTime: ago(n), civilEndTime: ago(n - 1), ...value(n) } : [])) } }
  }
  const end = c.url.match(/< "([\d-]+)"/)![1]!
  const today = new Date(Date.parse(end) - 864e5).toISOString()
  if (type === 'exercise') return { json: { dataPoints: [{ exercise: { displayName: 'Walk', interval: { startTime: today, civilStartTime: day(today) }, activeDuration: '1830s', metricsSummary: { caloriesKcal: 140.2 } } }] } }
  if (type === 'sleep') return { json: { dataPoints: ['400', '20'].map((minutesAsleep) => ({ sleep: { interval: { civilEndTime: day(today) }, summary: { minutesAsleep } } })) } }
  return { json: { dataPoints: [{ dailyRestingHeartRate: { date: day(today).date, beatsPerMinute: '61' } }] } }
}

export async function fakeServices() {
  const state = {
    off: (_: IncomingMessage): Reply => ({ status: 404, json: { status: 'failure', result: { id: 'product_not_found' } } }),
    usda: (_: IncomingMessage): Reply => ({ json: { foods: [] } }),
    mail: [] as any[],
    ai: (_: any): Reply => ({ json: aiSays([]) }),
    aiCalls: [] as any[],
    offCalls: [] as IncomingMessage[],
    usdaCalls: 0,
    google: googleSays as (r: GoogleCall) => Reply,
    googleCalls: [] as GoogleCall[],
  }
  const server = createServer(async (req, res) => {
    let r: Reply
    if (req.url!.startsWith('/usda')) {
      state.usdaCalls++
      r = state.usda(req)
    } else if (req.url!.startsWith('/ai')) {
      let body = ''
      for await (const c of req) body += c
      const call = { url: req.url, key: req.headers.authorization, body: JSON.parse(body) }
      state.aiCalls.push(call)
      r = state.ai(call)
    } else if (req.url!.startsWith('/google/auth')) {
      // The page where a person says yes.
      const q = new URL(req.url!, 'http://x').searchParams
      return void res.writeHead(302, { location: `${q.get('redirect_uri')}?${new URLSearchParams({ state: q.get('state')!, code: 'good-code' })}` }).end()
    } else if (req.url!.startsWith('/google')) {
      let body = ''
      for await (const c of req) body += c
      const call = { url: decodeURIComponent(req.url!.slice(7).replaceAll('+', ' ')), auth: req.headers.authorization, body }
      state.googleCalls.push(call)
      r = state.google(call)
    } else if (req.url!.startsWith('/brevo')) {
      let body = ''
      for await (const c of req) body += c
      state.mail.push(JSON.parse(body))
      r = { status: 201, json: { messageId: 'x' } }
    } else {
      state.offCalls.push(req)
      r = state.off(req)
    }
    if (r.hang) return void req.socket.destroy()
    res.writeHead(r.status ?? 200, { 'content-type': 'application/json' }).end(JSON.stringify(r.json ?? {}))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${(server.address() as any).port}`
  env.offUrl = base
  env.usdaUrl = `${base}/usda`
  env.brevoUrl = `${base}/brevo`
  env.aiUrl = `${base}/ai`
  env.googleAuthUrl = `${base}/google/auth`
  env.googleTokenUrl = env.googleHealthUrl = `${base}/google`
  return {
    state,
    reset() {
      offReads.reset()
      offSearches.reset()
      offPhotos.reset()
      state.offCalls = []
      state.usdaCalls = 0
      clearHealthMemory()
      state.google = googleSays
      state.googleCalls = []
      state.aiCalls = []
      state.ai = () => ({ json: aiSays([]) })
      state.off = () => ({ status: 404, json: { status: 'failure', result: { id: 'product_not_found' } } })
      state.usda = () => ({ json: { foods: [] } })
    },
    close: () => server.close(),
  }
}
