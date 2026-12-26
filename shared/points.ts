import { POINTS_FORMULA } from './config.ts'
import type { NutrientKey, Nutrients } from './nutrition.ts'

export const POINTS_NEED: { key: NutrientKey; label: string }[] = [
  { key: 'calories', label: 'calories' },
  { key: 'satFat', label: 'saturated fat' },
  { key: 'sugar', label: 'sugar' },
  { key: 'protein', label: 'protein' },
]

export type PointsResult = { ok: true; raw: number; points: number } | { ok: false; missing: NutrientKey[] }

/** Works out estimated points for the full amount eaten. Never guesses a missing value. */
export function calcPoints(n: Pick<Nutrients, 'calories' | 'satFat' | 'sugar' | 'protein'>): PointsResult {
  const missing = POINTS_NEED.filter(({ key }) => {
    const v = n[key as 'calories']
    return v === null || v === undefined || !Number.isFinite(v)
  }).map((p) => p.key)
  if (missing.length) return { ok: false, missing }
  const raw =
    n.calories! * POINTS_FORMULA.perCalorie +
    n.satFat! * POINTS_FORMULA.perSaturatedFatGram +
    n.sugar! * POINTS_FORMULA.perSugarGram +
    n.protein! * POINTS_FORMULA.perProteinGram
  // Take out floating point dust before rounding so that 0.5 rounds up every time.
  const clean = Math.round(raw * 1e9) / 1e9
  return { ok: true, raw, points: Math.max(0, Math.round(clean)) }
}

export function suggestPointsBudget(dailyCalories: number): number {
  return Math.round(dailyCalories * POINTS_FORMULA.budgetShare * POINTS_FORMULA.perCalorie)
}
