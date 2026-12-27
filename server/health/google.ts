import { createHmac } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { addDays } from '../../shared/dates.ts'
import { HEALTH_DAYS, type HealthDay, type HealthKey, type HealthReport, type Workout } from '../../shared/health.ts'
import { db, schema as s } from '../db/index.ts'
import { env, googleReady } from '../env.ts'
import { safeEqual } from '../lib/crypto.ts'
import { HttpError } from '../lib/errors.ts'
import { lock, unlock } from '../lib/secret.ts'

/**
 * Google Health holds the data of Fitbits, Pixel watches, and phones.
 * Only the key to ask again is kept, locked. The health numbers are never put in the database.
 */
const SCOPE = 'https://www.googleapis.com/auth/googlehealth.'
const SCOPES = { activity: `${SCOPE}activity_and_fitness.readonly`, body: `${SCOPE}health_metrics_and_measurements.readonly`, sleep: `${SCOPE}sleep.readonly` }
type ScopeKey = keyof typeof SCOPES

const redirectUri = () => `${env.appUrl}/api/google/callback`
const busy = () => new HttpError(500, 'google_busy', 'Google Health did not answer. Please try again in a minute.')
export const requireGoogle = () => {
  if (!googleReady()) throw new HttpError(404, 'google_off', 'Google Health is not set up yet.')
}

/* ---------- signing in ---------- */
/** Ties the trip to Google to this login, so nobody can finish a connection that someone else started. */
const sign = (sessionId: string, body: string) => createHmac('sha256', env.sessionSecret).update(`google:${sessionId}:${body}`).digest('base64url')
export function startUrl(sessionId: string, personId: string): string {
  const body = `${personId}.${Date.now() + 15 * 6e4}`
  return `${env.googleAuthUrl}?${new URLSearchParams({
    client_id: env.googleId!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: Object.values(SCOPES).join(' '),
    // Both are needed to get a key that keeps working.
    access_type: 'offline',
    prompt: 'consent',
    state: `${body}.${sign(sessionId, body)}`,
  })}`
}
export function readState(sessionId: string, state: string): string | null {
  const [personId, until, sig] = state.split('.')
  if (!personId || !until || !sig || !safeEqual(sig, sign(sessionId, `${personId}.${until}`)) || Number(until) < Date.now()) return null
  return personId
}

async function tokenCall(fields: Record<string, string>): Promise<{ status: number; body: any }> {
  try {
    const res = await fetch(`${env.googleTokenUrl}/token`, {
      method: 'POST',
      body: new URLSearchParams({ client_id: env.googleId!, client_secret: env.googleSecret!, ...fields }),
      signal: AbortSignal.timeout(10_000),
    })
    return { status: res.status, body: await res.json().catch(() => null) }
  } catch {
    throw busy()
  }
}

/** Finishes a connection. Answers with what went wrong, or null. */
export async function finish(personId: string, code: string): Promise<'busy' | 'setup' | 'denied' | null> {
  const r = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() }).catch(() => null)
  if (!r || r.status >= 500) return 'busy'
  if (r.status !== 200) return ['invalid_client', 'unauthorized_client', 'redirect_uri_mismatch'].includes(r.body?.error) ? 'setup' : 'busy'
  const scopes = String(r.body?.scope ?? '').split(' ').filter((x) => Object.values(SCOPES).includes(x))
  if (!scopes.length) return 'denied'
  if (typeof r.body.refresh_token !== 'string') return 'busy'
  const row = { refreshToken: lock(r.body.refresh_token, personId), scopes, ended: false, connectedAt: new Date() }
  await db.insert(s.healthLinks).values({ personId, ...row }).onConflictDoUpdate({ target: s.healthLinks.personId, set: row })
  forgetHealth(personId)
  return null
}

/** Tells Google to end the connection, then drops it here. Dropping it works even if Google is down. */
export async function disconnect(personIds: string[]) {
  if (!personIds.length) return
  const rows = await db.delete(s.healthLinks).where(inArray(s.healthLinks.personId, personIds)).returning()
  personIds.forEach(forgetHealth)
  await Promise.all(
    rows.map(async (r) => {
      const token = unlock(r.refreshToken, r.personId)
      if (token) await fetch(`${env.googleTokenUrl}/revoke`, { method: 'POST', body: new URLSearchParams({ token }), signal: AbortSignal.timeout(5000) }).catch(() => {})
    }),
  )
}

/* ---------- reading ---------- */
/** Short memory only, so opening the app a few times asks Google once. */
const tokens = new Map<string, { token: string; until: number }>()
const reports = new Map<string, { report: HealthReport; today: string; until: number }>()
function forgetHealth(personId: string) {
  tokens.delete(personId)
  reports.delete(personId)
}
export const clearHealthMemory = () => (tokens.clear(), reports.clear())
function tidy() {
  for (const m of [tokens, reports]) if (m.size > 300) for (const [k, v] of m) if (v.until < Date.now()) m.delete(k)
}

class Refused extends Error {}
/** Null when Google says that the connection is over. */
async function accessToken(row: typeof s.healthLinks.$inferSelect): Promise<string | null> {
  const have = tokens.get(row.personId)
  if (have && have.until > Date.now()) return have.token
  const refresh = unlock(row.refreshToken, row.personId)
  if (!refresh) return null
  const r = await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh })
  if (r.body?.error === 'invalid_grant') return null
  if (r.body?.error === 'invalid_client') throw new HttpError(500, 'google_setup', 'Google did not accept our key. Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.')
  if (r.status !== 200 || typeof r.body?.access_token !== 'string') throw busy()
  tidy()
  tokens.set(row.personId, { token: r.body.access_token, until: Date.now() + (Number(r.body.expires_in) || 3600) * 1000 - 12e4 })
  return r.body.access_token
}

async function call(token: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${env.googleHealthUrl}/v4/users/me/dataTypes/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(12_000),
  })
  const out = (await res.json().catch(() => null)) as any
  if (res.ok && out) return out
  if (JSON.stringify(out?.error?.details ?? '').includes('SERVICE_DISABLED')) throw new HttpError(500, 'google_setup', 'The Google Health API is not turned on yet in Google Cloud.')
  throw new Refused(String(res.status))
}

/** Whole numbers arrive as text. */
const num = (v: unknown): number | null => {
  if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}
const civil = (date: string) => {
  const [year, month, day] = date.split('-').map(Number)
  return { date: { year, month, day } }
}
const dateOf = (d: any): string => (d?.year ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}` : '')
const scale = (v: unknown, by: number) => (num(v) === null ? null : num(v)! / by)
const sum = (...v: unknown[]) => {
  const have = v.map(num).filter((x) => x !== null)
  return have.length ? have.reduce((a, b) => a + b, 0) : null
}

type Values = Map<string, number>
/** Google adds up a whole day at a time, across every device, without counting anything twice. */
const daily = (type: string, read: (point: any) => number | null) => async (token: string, from: string, end: string) => {
  const out: Values = new Map()
  const r = await call(token, `${type}/dataPoints:dailyRollUp`, { range: { start: civil(from), end: civil(end) }, windowSizeDays: 1 })
  for (const p of r.rollupDataPoints ?? []) {
    const v = read(p)
    if (v !== null) out.set(dateOf(p.civilStartTime?.date), v)
  }
  return out
}
async function pages(token: string, type: string, filter: string): Promise<any[]> {
  const out: any[] = []
  let page = ''
  for (let i = 0; i < 4; i++) {
    const r = await call(token, `${type}/dataPoints:reconcile?${new URLSearchParams({ filter, ...(page ? { pageToken: page } : {}) })}`)
    out.push(...(r.dataPoints ?? []))
    page = r.nextPageToken ?? ''
    if (!page) return out
  }
  return out
}
const SOURCES: Record<HealthKey, { scope: ScopeKey; read: (token: string, from: string, end: string) => Promise<Values> }> = {
  steps: { scope: 'activity', read: daily('steps', (p) => num(p.steps?.countSum)) },
  burned: { scope: 'activity', read: daily('total-calories', (p) => num(p.totalCalories?.kcalSum)) },
  active: { scope: 'activity', read: daily('active-energy-burned', (p) => num(p.activeEnergyBurned?.kcalSum)) },
  zoneMinutes: { scope: 'activity', read: daily('active-zone-minutes', ({ activeZoneMinutes: z }) => sum(z?.sumInFatBurnHeartZone, z?.sumInCardioHeartZone, z?.sumInPeakHeartZone)) },
  km: { scope: 'activity', read: daily('distance', (p) => scale(p.distance?.millimetersSum, 1e6)) },
  weightKg: { scope: 'body', read: daily('weight', (p) => scale(p.weight?.weightGramsAvg, 1000)) },
  restingHeart: {
    scope: 'body',
    read: async (token, from, end) => {
      const out: Values = new Map()
      for (const { dailyRestingHeartRate: h } of await pages(token, 'daily-resting-heart-rate', `daily_resting_heart_rate.date >= "${from}" AND daily_resting_heart_rate.date < "${end}"`)) {
        const v = num(h?.beatsPerMinute)
        if (v) out.set(dateOf(h.date), v)
      }
      return out
    },
  },
  sleepMinutes: {
    scope: 'sleep',
    // A night counts for the day it ends on. Naps are added.
    read: async (token, from, end) => {
      const out: Values = new Map()
      for (const { sleep } of await pages(token, 'sleep', `sleep.interval.civil_end_time >= "${from}" AND sleep.interval.civil_end_time < "${end}"`)) {
        const v = num(sleep?.summary?.minutesAsleep)
        const date = dateOf(sleep?.interval?.civilEndTime?.date)
        if (v !== null && date) out.set(date, (out.get(date) ?? 0) + v)
      }
      return out
    },
  },
}

/** Google sends lengths like "1830s". */
const seconds = (v: unknown) => num(typeof v === 'string' ? v.replace(/s$/, '') : null)
async function readWorkouts(token: string, from: string, end: string): Promise<Workout[]> {
  const list = await pages(token, 'exercise', `exercise.interval.civil_start_time >= "${from}" AND exercise.interval.civil_start_time < "${end}"`)
  return list
    .flatMap(({ exercise: x }) => {
      const date = dateOf(x?.interval?.civilStartTime?.date)
      if (!date) return []
      const secs = seconds(x.activeDuration) ?? num((Date.parse(x.interval.endTime) - Date.parse(x.interval.startTime)) / 1000)
      return [{ at: String(x.interval.startTime ?? date), date, name: String(x.displayName || 'Workout').slice(0, 60), minutes: secs === null ? null : Math.round(secs / 60), calories: num(x.metricsSummary?.caloriesKcal) }]
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ at: _, ...w }) => w)
}

export async function readHealth(personId: string, today: string, hideWeight: boolean, fresh: boolean): Promise<HealthReport> {
  const none = (state: HealthReport['state']): HealthReport => ({ state, days: [], failed: [], notShared: [], hideWeight, workouts: [] })
  const [row] = await db.select().from(s.healthLinks).where(eq(s.healthLinks.personId, personId))
  if (!row) return none('off')
  if (row.ended) return none('again')
  const have = reports.get(personId)
  if (!fresh && have && have.today === today && have.report.hideWeight === hideWeight && have.until > Date.now()) return have.report
  const token = await accessToken(row)
  if (!token) {
    forgetHealth(personId)
    await db.update(s.healthLinks).set({ ended: true }).where(eq(s.healthLinks.personId, personId))
    return none('again')
  }
  const from = addDays(today, 1 - HEALTH_DAYS)
  const days = Array.from({ length: HEALTH_DAYS }, (_, i) => ({ date: addDays(from, i), steps: null, burned: null, active: null, zoneMinutes: null, km: null, restingHeart: null, sleepMinutes: null, weightKg: null }) as HealthDay)
  const report: HealthReport = { state: 'on', days, failed: [], notShared: [], hideWeight, workouts: [] }
  const keys = (Object.keys(SOURCES) as HealthKey[]).filter((k) => {
    if (k === 'weightKg' && hideWeight) return false
    if (row.scopes.includes(SCOPES[SOURCES[k].scope])) return true
    report.notShared.push(k)
    return false
  })
  const end = addDays(today, 1)
  const workouts = row.scopes.includes(SCOPES.activity)
    ? readWorkouts(token, from, end).catch((e) => {
        if (e instanceof HttpError) throw e
        return null
      })
    : []
  const [list] = await Promise.all([
    workouts,
    ...keys.map(async (k) => {
      try {
        const got = await SOURCES[k].read(token, from, end)
        for (const d of days) d[k] = got.get(d.date) ?? null
      } catch (e) {
        if (e instanceof HttpError) throw e
        if (e instanceof Refused && e.message === '401') tokens.delete(personId)
        report.failed.push(k)
      }
    }),
  ])
  report.workouts = list
  if (keys.length && report.failed.length === keys.length) throw busy()
  tidy()
  // Something that failed is asked for again sooner.
  reports.set(personId, { report, today, until: Date.now() + (report.failed.length || !list ? 3e4 : 5 * 6e4) })
  return report
}
