/** Numbers read from Google Health. A value Google does not have is null and shows "not listed". */
export const HEALTH_KEYS = ['steps', 'burned', 'active', 'zoneMinutes', 'km', 'restingHeart', 'sleepMinutes', 'weightKg'] as const
export type HealthKey = (typeof HEALTH_KEYS)[number]
export type HealthDay = { date: string } & Record<HealthKey, number | null>
export const HEALTH_DAYS = 14

export interface Workout {
  date: string
  name: string
  minutes: number | null
  calories: number | null
}

export interface HealthReport {
  /** "again" means that Google ended the connection and the person has to sign in again. */
  state: 'off' | 'on' | 'again'
  /** Oldest first. The last one is today. */
  days: HealthDay[]
  /** Could not be read this time. Not the same as "not listed". */
  failed: HealthKey[]
  /** The person did not tick these on the Google page. */
  notShared: HealthKey[]
  /** Weight stays out for people under 18, like everywhere else in the app. */
  hideWeight: boolean
  /** Newest first. Null when they could not be read this time. */
  workouts: Workout[] | null
}

/* ---------- goals for moving and sleep ---------- */
export const MOVE_KEYS = ['steps', 'active', 'zoneMinutes', 'sleepMinutes'] as const
export type MoveKey = (typeof MOVE_KEYS)[number]
export interface MoveGoals {
  steps?: number | null
  /** Calories burned by exercise and moving around, without what the body uses at rest. */
  active?: number | null
  zoneMinutes?: number | null
  sleepMinutes?: number | null
  /** How much of what is burned past the `active` goal is added to that day's food. */
  extra?: 'off' | 'half' | 'all'
}
/** Keeps one wrong number from a watch from adding a huge amount. */
export const MAX_EXTRA = 1000
export function extraCalories(g: MoveGoals, active: number | null): number {
  if (!g.active || active === null || !g.extra || g.extra === 'off') return 0
  return Math.min(MAX_EXTRA, Math.round(Math.max(0, active - g.active) * (g.extra === 'half' ? 0.5 : 1)))
}

/** Points used past the daily budget this week, with the extra points each day earned by moving. */
export function weekOver(days: { date: string; points: number }[], budget: number, extraFor: (date: string) => number): number {
  return days.reduce((t, d) => t + Math.max(0, d.points - budget - extraFor(d.date)), 0)
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
/** What a person usually burns or does in a day. Today is left out because it is not over. Null with fewer than `least` days. */
export function usual(days: HealthDay[], key: HealthKey, least = 1): number | null {
  const v = days.slice(0, -1).flatMap((d) => d[key] ?? [])
  return v.length >= least ? mean(v) : null
}
/** Days that are over and have both food and a burned number, so the two can be compared fairly. */
export function eatenAndBurned(food: { date: string; calories: number | null; entries: number }[], days: HealthDay[]) {
  const eaten = new Map(food.filter((f) => f.entries > 0 && f.calories !== null).map((f) => [f.date, f.calories!]))
  const list = days.slice(0, -1).flatMap((d) => (d.burned && eaten.has(d.date) ? [{ date: d.date, eaten: eaten.get(d.date)!, burned: d.burned }] : []))
  return { list, eaten: list.length ? mean(list.map((x) => x.eaten)) : null, burned: list.length ? mean(list.map((x) => x.burned)) : null }
}
