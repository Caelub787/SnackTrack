import { z } from 'zod'
import { ALLERGENS } from '../../shared/allergens.ts'
import { MEALS } from '../../shared/config.ts'
import { isDate, isTimeZone } from '../../shared/dates.ts'
import { ACTIVITY, DIETS, type StageKey, STAGES } from '../../shared/goals.ts'
import { NUTRIENT_KEYS, type NutrientKey } from '../../shared/nutrition.ts'
import { badRequest } from './errors.ts'

/** Checks a request part and gives a friendly message when it is wrong. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {})
  if (r.success) return r.data
  const issue = r.error.issues[0]
  const where = issue?.path.filter((p) => typeof p === 'string').join(' ')
  throw badRequest(issue?.code === 'custom' || !where ? (issue?.message ?? 'Please check what you typed.') : `Please check: ${where}. ${issue?.message ?? ''}`.trim())
}

/** Takes out tags and control characters. React also escapes everything when it shows it. */
export const cleanText = (t: string) =>
  t
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/<\/?[a-z!][^>]*>/gi, '')
    .trim()

export const txt = (max: number, min = 1) => z.string().transform(cleanText).pipe(z.string().min(min, 'This cannot be empty.').max(max))
export const optTxt = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? cleanText(v) : '') || null)
    .pipe(z.string().max(max).nullable())
export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).transform((v) => v.toLowerCase())
export const day = z.string().refine(isDate, 'That date is not right.')
export const zone = z.string().max(64).refine(isTimeZone, 'That time zone is not right.')
export const ref = z.string().regex(/^(usda|off|shared|mine|recipe):[0-9a-f-]{1,36}$/)
export const email = z.string().trim().toLowerCase().pipe(z.email('That email does not look right.').max(254))
export const password = z.string().min(8, 'Use at least 8 characters.').max(200)

const MAX: Partial<Record<NutrientKey, number>> = { calories: 20000, sodium: 200000, potassium: 200000, calcium: 100000, cholesterol: 50000 }
export const nutrients = z.object(
  Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, z.number().min(0, 'Numbers cannot be below 0.').max(MAX[k] ?? 10000).nullable().default(null)])) as Record<
    NutrientKey,
    z.ZodDefault<z.ZodNullable<z.ZodNumber>>
  >,
)
export const amount = z.object({ qty: z.number().positive('The amount must be more than 0.').max(100000), unit: z.enum(['serving', 'household', 'g', 'oz', 'ml', 'floz']) })
export const foodCore = z.object({
  name: txt(200),
  brand: optTxt(80),
  basis: z.enum(['serving', '100g', '100ml']),
  servingSize: z.number().positive().max(100000).nullable(),
  servingUnit: z.enum(['g', 'ml']).nullable(),
  household: optTxt(80),
  nutrients,
})
const allergenKey = z.enum(ALLERGENS.map((a) => a.key) as [string, ...string[]])
export const foodData = foodCore
  .extend({ ingredients: optTxt(4000), allergens: z.array(allergenKey).max(20).nullable() })
  .transform((f) => (f.servingSize && f.servingUnit ? f : { ...f, servingSize: null, servingUnit: null }))
export const meal = z.enum(MEALS)

export const goalsInput = z.object({
  goal: z.enum(['lose', 'maintain', 'gain']),
  sex: z.enum(['female', 'male']).nullable(),
  birthDate: day.nullable(),
  heightCm: z.number().min(40).max(260).nullable(),
  activity: z.enum(ACTIVITY.map((a) => a.key) as [string, ...string[]]),
  pregnant: z.boolean(),
  // Not sent by older copies of the app, and then it stays as it was.
  stage: z.enum(STAGES.map((x) => x.key) as [StageKey, ...StageKey[]]).nullable().optional(),
  paceLb: z.number().min(0).max(2, 'Up to 2 pounds a week is the most we suggest.'),
  targetWeightKg: z.number().min(20).max(400).nullable(),
  targetDate: day.nullable(),
  dailyCalories: z.number().int().min(500).max(10000).nullable(),
  dailyPoints: z.number().int().min(0).max(500).nullable(),
  weeklyExtraPoints: z.number().int().min(0).max(500),
  waterMl: z.number().int().min(0).max(10000),
  nutrientGoals: z.array(z.object({ key: z.enum(NUTRIENT_KEYS as [NutrientKey, ...NutrientKey[]]), kind: z.enum(['min', 'max', 'target', 'range']), amount: z.number().min(0).max(100000), to: z.number().min(0).max(100000).nullish() }).refine((n) => n.kind !== 'range' || (n.to ?? 0) > n.amount, 'The second number in a range needs to be bigger than the first.')).max(30),
  // Not sent by older copies of the app, and then it stays as it was.
  moveGoals: z
    .object({
      steps: z.number().int().min(100, 'A step goal needs to be 100 or more.').max(100000).nullish(),
      active: z.number().int().min(10, 'An active calories goal needs to be 10 or more.').max(5000).nullish(),
      zoneMinutes: z.number().int().min(1).max(1440).nullish(),
      sleepMinutes: z.number().int().min(60, 'A sleep goal needs to be between 1 and 16 hours.').max(960, 'A sleep goal needs to be between 1 and 16 hours.').nullish(),
      extra: z.enum(['off', 'half', 'all']).optional(),
    })
    .optional(),
  diet: z.enum(DIETS.map((d) => d.key) as [string, ...string[]]),
  allergens: z.array(allergenKey).max(20),
  customIngredients: z.array(txt(60)).max(30),
})
export const settingsInput = z
  .object({
    units: z.enum(['us', 'metric']),
    theme: z.enum(['system', 'light', 'dark']),
    fun: z.enum(['full', 'calm', 'off']),
    show: z.enum(['both', 'points', 'calories']),
    sound: z.boolean(),
    hideChip: z.boolean(),
  })
  .partial()
