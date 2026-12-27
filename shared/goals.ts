import type { MoveKey } from './health.ts'
import type { NutrientKey } from './nutrition.ts'
import { nutrientInfo } from './nutrition.ts'

export interface NutrientGoal {
  key: NutrientKey
  kind: 'min' | 'max' | 'target' | 'range'
  /** The low end of a range. */
  amount: number
  /** The high end of a range. */
  to?: number | null
}
export const GOAL_KINDS = [
  { key: 'target', label: 'Target' },
  { key: 'range', label: 'Range' },
  { key: 'min', label: 'At least' },
  { key: 'max', label: 'At most' },
] as const

/** The daily calories as a goal. A low end next to them, saved as "at least", makes it a range. */
export function caloriesGoal(g: { dailyCalories: number | null; nutrientGoals: NutrientGoal[] }): NutrientGoal | null {
  if (g.dailyCalories === null) return null
  const low = g.nutrientGoals.find((n) => n.key === 'calories' && n.kind === 'min')
  return low ? { key: 'calories', kind: 'range', amount: low.amount, to: g.dailyCalories } : { key: 'calories', kind: 'target', amount: g.dailyCalories }
}
/** One goal for each nutrient. "At least" and "at most" for the same one become a range. */
export function dayGoals(g: { dailyCalories: number | null; nutrientGoals: NutrientGoal[] }): NutrientGoal[] {
  const cal = caloriesGoal(g)
  const out = new Map<NutrientKey, NutrientGoal>(cal ? [['calories', cal]] : [])
  for (const n of g.nutrientGoals) {
    const old = out.get(n.key)
    if (!old) out.set(n.key, n)
    else if (n.key !== 'calories' && ((old.kind === 'min' && n.kind === 'max') || (old.kind === 'max' && n.kind === 'min'))) {
      const [low, high] = old.kind === 'min' ? [old.amount, n.amount] : [n.amount, old.amount]
      if (high > low) out.set(n.key, { key: n.key, kind: 'range', amount: low, to: high })
    }
  }
  return [...out.values()]
}
/** In this order, colors next to each other are easy to tell apart, also for people who are colorblind. */
export const RING_COLORS = ['teal', 'orange', 'blue', 'yellow', 'pink', 'green', 'purple', 'red'] as const
export type RingColor = (typeof RING_COLORS)[number]
export type RingKey = 'points' | 'water' | MoveKey | NutrientKey
export type GoalColors = Partial<Record<RingKey, RingColor>>
const FIRST_COLORS: GoalColors = { points: 'teal', calories: 'orange', water: 'blue', carbs: 'yellow', protein: 'pink', fiber: 'green', fat: 'purple', sugar: 'red', steps: 'green', active: 'red', zoneMinutes: 'pink', sleepMinutes: 'purple' }
/** A color for each goal: the one the person picked, then its usual one, then one that is still free. */
export function ringColors(keys: RingKey[], picked: GoalColors = {}): GoalColors {
  const out: GoalColors = {}
  for (const k of keys) if (picked[k]) out[k] = picked[k]
  const free = (c: RingColor) => !Object.values(out).includes(c)
  for (const k of keys) if (!out[k] && FIRST_COLORS[k] && free(FIRST_COLORS[k])) out[k] = FIRST_COLORS[k]
  keys.forEach((k, i) => (out[k] ??= RING_COLORS.find(free) ?? RING_COLORS[i % RING_COLORS.length]))
  return out
}

/** Where a day stands: how much over it is, how full the bar is, and where the goal sits on it. */
export function goalStatus(g: NutrientGoal, value: number): { over: number; inRange: boolean; fill: number; marks: number[] } {
  const top = g.kind === 'range' ? (g.to ?? g.amount) : g.amount
  const diff = Math.round((value - top) * (g.key === 'calories' ? 1 : 10)) / (g.key === 'calories' ? 1 : 10)
  const over = g.kind === 'min' ? 0 : Math.max(0, diff)
  const full = Math.max(top, over > 0 ? value : 0) || 1
  return {
    over,
    inRange: g.kind === 'range' && over === 0 && value >= g.amount,
    fill: Math.min(1, value / full),
    marks: [...(g.kind === 'range' ? [g.amount / full] : []), ...(over > 0 ? [top / full] : [])],
  }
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

/** True under 18, when weight targets and calorie limits must stay off. */
export function isProtected(p: { birthDate: string | null }, today: string): boolean {
  return p.birthDate !== null && ageOn(p.birthDate, today) < 18
}

/** Extra calories a day on top of the usual need. These are the older US and Canada reference amounts, for one baby. */
export const STAGES = [
  { key: 'tri1', label: 'Pregnant, months 1 to 3', extra: 0 },
  { key: 'tri2', label: 'Pregnant, months 4 to 6', extra: 340 },
  { key: 'tri3', label: 'Pregnant, months 7 to 9', extra: 450 },
  { key: 'nurse1', label: 'Breastfeeding, baby is 0 to 6 months', extra: 330 },
  { key: 'nurse2', label: 'Breastfeeding, baby is 7 months or older', extra: 400 },
] as const
export type StageKey = (typeof STAGES)[number]['key']
/** The app never suggests less than this while pregnant or breastfeeding. People can still type their own number. */
export const STAGE_FLOOR = 1800
export const NURSING_LOSS_LB_WEEK = 1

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
  stage?: StageKey | null
  /** What a watch says this person usually burns in a day. Used in place of the activity guess when it makes sense. */
  burned?: number | null
}
export type TargetResult =
  | { ok: true; /** Includes `extra`. */ maintain: number; /** The watch was used. */ fromWatch: boolean; extra: number; target: number; paceLb: number; floorUsed: boolean }
  | { ok: false; reason: 'protected' }

export function suggestCalories(i: TargetInput): TargetResult {
  if (i.age < 18) return { ok: false, reason: 'protected' }
  const factor = ACTIVITY.find((a) => a.key === i.activity)!.factor
  const extra = STAGES.find((s) => s.key === i.stage)?.extra ?? 0
  const resting = restingCalories(i.weightKg, i.heightCm, i.age, i.sex)
  // A number far from what a body can use means that the watch was off, or the weight here is old.
  const fromWatch = !!i.burned && i.burned >= resting && i.burned <= resting * 2.5
  const maintain = (fromWatch ? i.burned! : resting * factor) + extra
  // While pregnant the extra calories already cover the healthy gain, so nothing is cut or added on top.
  const pregnant = !!i.stage?.startsWith('tri')
  const most = i.stage && i.goal === 'lose' ? NURSING_LOSS_LB_WEEK : MAX_LOSS_LB_WEEK
  const pace = i.goal === 'maintain' || pregnant ? 0 : Math.min(most, Math.max(0, i.paceLb ?? 1))
  const change = ((i.goal === 'lose' ? -1 : 1) * pace * KCAL_PER_LB) / 7
  const wanted = maintain + change
  const floor = Math.max(CALORIE_FLOOR[i.sex], i.stage ? STAGE_FLOOR : 0)
  const target = Math.max(floor, Math.round(wanted / 10) * 10)
  return { ok: true, maintain: Math.round(maintain), fromWatch, extra, target, paceLb: pace, floorUsed: wanted < floor }
}

export function goalText(g: NutrientGoal): string {
  const n = nutrientInfo(g.key)
  return `${n.label} ${GOAL_KINDS.find((k) => k.key === g.kind)!.label.toLowerCase()} ${g.amount}${g.kind === 'range' ? ` to ${g.to}` : ''} ${n.unit}`
}
