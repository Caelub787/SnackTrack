import type { NutrientKey } from './nutrition.ts'
import { nutrientInfo } from './nutrition.ts'

export interface NutrientGoal {
  key: NutrientKey
  kind: 'min' | 'max'
  amount: number
}

export const DIETS = [
  { key: 'none', label: 'None' },
  { key: 'vegetarian', label: 'Vegetarian' },
  { key: 'vegan', label: 'Vegan' },
  { key: 'pescatarian', label: 'Pescatarian' },
  { key: 'keto', label: 'Keto' },
  { key: 'low_carb', label: 'Low carb' },
  { key: 'diabetic', label: 'Diabetic friendly' },
  { key: 'low_sodium', label: 'Low sodium' },
  { key: 'high_protein', label: 'High protein' },
  { key: 'mediterranean', label: 'Mediterranean' },
  { key: 'gluten_free', label: 'Gluten free' },
  { key: 'dairy_free', label: 'Dairy free' },
  { key: 'halal', label: 'Halal' },
  { key: 'kosher', label: 'Kosher' },
  { key: 'custom', label: 'Custom' },
] as const
export type DietKey = (typeof DIETS)[number]['key']

/** Starting limits. The person can change every one of them. */
export const DIET_GOALS: Record<DietKey, NutrientGoal[]> = {
  none: [],
  vegetarian: [{ key: 'protein', kind: 'min', amount: 50 }],
  vegan: [
    { key: 'protein', kind: 'min', amount: 50 },
    { key: 'iron', kind: 'min', amount: 18 },
  ],
  pescatarian: [{ key: 'protein', kind: 'min', amount: 50 }],
  keto: [
    { key: 'carbs', kind: 'max', amount: 50 },
    { key: 'protein', kind: 'min', amount: 70 },
  ],
  low_carb: [
    { key: 'carbs', kind: 'max', amount: 130 },
    { key: 'fiber', kind: 'min', amount: 25 },
  ],
  // The daily values from the US label. No carb limit, because the right amount is different for each person.
  diabetic: [
    { key: 'fiber', kind: 'min', amount: 28 },
    { key: 'addedSugar', kind: 'max', amount: 50 },
    { key: 'satFat', kind: 'max', amount: 20 },
    { key: 'sodium', kind: 'max', amount: 2300 },
  ],
  low_sodium: [{ key: 'sodium', kind: 'max', amount: 1500 }],
  high_protein: [{ key: 'protein', kind: 'min', amount: 100 }],
  mediterranean: [
    { key: 'fiber', kind: 'min', amount: 28 },
    { key: 'satFat', kind: 'max', amount: 20 },
    { key: 'sodium', kind: 'max', amount: 2300 },
  ],
  gluten_free: [{ key: 'fiber', kind: 'min', amount: 28 }],
  dairy_free: [{ key: 'calcium', kind: 'min', amount: 1000 }],
  halal: [],
  kosher: [],
  custom: [],
}

export type Sex = 'female' | 'male'
export const ACTIVITY = [
  { key: 'sedentary', label: 'Mostly sitting', factor: 1.2 },
  { key: 'light', label: 'Light, 1 to 3 days a week', factor: 1.375 },
  { key: 'moderate', label: 'Moderate, 3 to 5 days a week', factor: 1.55 },
  { key: 'active', label: 'Active, 6 to 7 days a week', factor: 1.725 },
  { key: 'very_active', label: 'Very active or physical job', factor: 1.9 },
] as const
export type ActivityKey = (typeof ACTIVITY)[number]['key']
export type GoalType = 'lose' | 'maintain' | 'gain'

export const KG_PER_LB = 0.45359237
export const lbToKg = (lb: number) => lb * KG_PER_LB
export const kgToLb = (kg: number) => kg / KG_PER_LB
const KCAL_PER_LB = 3500
export const MAX_LOSS_LB_WEEK = 2
export const CALORIE_FLOOR: Record<Sex, number> = { female: 1200, male: 1500 }

export function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number]
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number]
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0)
}

export const DOCTOR_TEXT = 'We show nutrition only here. Please talk to your doctor about weight and calories.'
export const DIABETIC_TEXT = 'Carb needs are different for everyone, so this does not set a carb limit. Ask your doctor or dietitian for yours, then add it below. Do not use this app to work out insulin.'
export const MEDICAL_TEXT = 'This app gives estimates and is not medical advice.'

/** True when weight targets and calorie cuts must stay off. */
export function isProtected(p: { birthDate: string | null; pregnant: boolean }, today: string): boolean {
  return p.pregnant || (p.birthDate !== null && ageOn(p.birthDate, today) < 18)
}

/** The lowest daily calorie goal while pregnant or breastfeeding, so it can never be a cut. */
export const PREGNANT_FLOOR = 1800
export const PREGNANT_TEXT = `Weight goals are off here. You can still set daily calories, ${PREGNANT_FLOOR} or more. Ask your doctor what is right for you.`

/** The lowest daily calories this person may set, or null when they may not set any (under 18). */
export function calorieFloor(p: { birthDate: string | null; pregnant: boolean }, today: string): number | null {
  if (p.birthDate !== null && ageOn(p.birthDate, today) < 18) return null
  return p.pregnant ? PREGNANT_FLOOR : 500
}

/** Mifflin St Jeor resting calories. */
export function restingCalories(weightKg: number, heightCm: number, age: number, sex: Sex): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161)
}

export interface TargetInput {
  weightKg: number
  heightCm: number
  age: number
  sex: Sex
  activity: ActivityKey
  goal: GoalType
  /** Pounds a week, always positive. */
  paceLb?: number
  pregnant?: boolean
}
export type TargetResult =
  | { ok: true; maintain: number; target: number; paceLb: number; floorUsed: boolean }
  | { ok: false; reason: 'protected' }

export function suggestCalories(i: TargetInput): TargetResult {
  if (i.age < 18 || i.pregnant) return { ok: false, reason: 'protected' }
  const factor = ACTIVITY.find((a) => a.key === i.activity)!.factor
  const maintain = restingCalories(i.weightKg, i.heightCm, i.age, i.sex) * factor
  const pace = i.goal === 'maintain' ? 0 : Math.min(MAX_LOSS_LB_WEEK, Math.max(0, i.paceLb ?? 1))
  const change = ((i.goal === 'lose' ? -1 : 1) * pace * KCAL_PER_LB) / 7
  const wanted = maintain + change
  const floor = CALORIE_FLOOR[i.sex]
  const target = Math.max(floor, Math.round(wanted / 10) * 10)
  return { ok: true, maintain: Math.round(maintain), target, paceLb: pace, floorUsed: wanted < floor }
}

export function goalText(g: NutrientGoal): string {
  const n = nutrientInfo(g.key)
  return `${n.label} ${g.kind === 'min' ? 'at least' : 'at most'} ${g.amount} ${n.unit}`
}
