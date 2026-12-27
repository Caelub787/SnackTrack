/** Numbers read from Google Health. A value Google does not have is null and shows "not listed". */
export const HEALTH_KEYS = ['steps', 'burned', 'active', 'zoneMinutes', 'km', 'restingHeart', 'sleepMinutes', 'weightKg'] as const
export type HealthKey = (typeof HEALTH_KEYS)[number]
export type HealthDay = { date: string } & Record<HealthKey, number | null>
export const HEALTH_DAYS = 14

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
}
