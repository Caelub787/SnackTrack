/** The one place that holds the app name. */
export const APP_NAME = 'SnackTrack'
export const APP_VERSION = '1.0.0'

/** The estimated points formula. Change the numbers here and nothing else. */
export const POINTS_FORMULA = {
  perCalorie: 0.0305,
  perSaturatedFatGram: 0.275,
  perSugarGram: 0.12,
  perProteinGram: -0.098,
  /** Suggested daily budget = daily calories x budgetShare x perCalorie */
  budgetShare: 0.8,
} as const

export const LIMITS = {
  /** The importer stops before the whole database reaches this size. */
  databaseMaxMb: 700,
  /** Neon free plan storage. */
  databasePlanMb: 1024,
  productEditsPerHour: 30,
  inviteDays: 7,
  sessionDays: 60,
  resetMinutes: 60,
  verifyHours: 48,
  maxFamilies: 10,
  maxManagedProfiles: 12,
  /** One picture after the phone has made it small. */
  photoMaxBytes: 64_000,
  /** All pictures from people together. New ones stop at this size. */
  photosMaxMb: 80,
  photosPerHour: 20,
  /** Meal photos that one login can have read in a day, so nobody uses up the free amount for everyone. */
  platesPerDay: 30,
  /** A meal photo is a little bigger, so small foods can be seen. It is never saved. */
  plateMaxBytes: 300_000,
  /** Planned foods kept for one person. Old ones are cleared after `planKeepDays`. */
  plansPerPerson: 1000,
  planKeepDays: 60,
  groceriesByHand: 200,
} as const

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'] as const
export type Meal = (typeof MEALS)[number]
