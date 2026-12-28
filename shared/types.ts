import type { MoveGoals } from './health.ts'
import type { Share } from './sharing.ts'
import type { Amount, Food, FoodData, FoodPhoto, NutrientKey, Nutrients } from './nutrition.ts'
import type { ActivityKey, GoalColors, GoalType, NutrientGoal, Sex, StageKey } from './goals.ts'
import type { Meal } from './config.ts'
import type { WarningResult } from './allergens.ts'

export interface PersonSettings {
  units: 'us' | 'metric'
  theme: 'system' | 'light' | 'dark'
  fun: 'full' | 'calm' | 'off'
  show: 'both' | 'points' | 'calories'
  sound: boolean
  hideChip: boolean
}
export const DEFAULT_SETTINGS: PersonSettings = {
  units: 'us',
  theme: 'system',
  fun: 'full',
  show: 'both',
  sound: false,
  hideChip: false,
}

export interface RecipeItem {
  ref: string | null
  name: string
  brand: string | null
  amount: Amount
  /** A copy of the food, so the recipe keeps working if the product changes. */
  food: FoodData
  zero: boolean
}

export interface Person {
  id: string
  name: string
  color: number
  /** The link to the profile picture. */
  photo: string | null
  timeZone: string
  settings: PersonSettings
  /** What family can see. */
  share: Share
  familyCanLog: boolean
  /** true for profiles without a login */
  managed: boolean
  mine: boolean
}

export interface Goals {
  goal: GoalType
  sex: Sex | null
  birthDate: string | null
  heightCm: number | null
  activity: ActivityKey
  pregnant: boolean
  /** Which part of pregnancy or breastfeeding, for the extra calories. */
  stage: StageKey | null
  paceLb: number
  targetWeightKg: number | null
  targetDate: string | null
  dailyCalories: number | null
  dailyPoints: number | null
  weeklyExtraPoints: number
  waterMl: number
  nutrientGoals: NutrientGoal[]
  goalColors: GoalColors
  /** Goals for moving and sleep. They only show while Google Health is connected. */
  moveGoals: MoveGoals
  diet: string
  allergens: string[]
  customIngredients: string[]
}

export interface Me {
  user: { id: string; email: string; verified: boolean; isAdmin: boolean }
  csrf: string
  person: Person
  managed: Person[]
  families: { id: string; name: string; isOwner: boolean }[]
  emailReady: boolean
  /** Reading photos of meals is set up. */
  aiReady: boolean
  /** Connecting Google Health is set up. */
  googleReady: boolean
}

/** One food the AI saw in a photo. The numbers come from `foods`, never from the AI. */
export interface PlateFood {
  name: string
  /** A guess at the weight, or milliliters for a drink. */
  grams: number | null
  /** USDA foods that fit, best first. Empty when nothing fits. */
  foods: Food[]
}

export interface Entry {
  id: string
  date: string
  meal: Meal
  name: string
  brand: string | null
  ref: string | null
  amount: Amount | null
  food: Omit<FoodData, 'ingredients' | 'allergens'> | null
  nutrients: Nutrients
  points: number | null
  pointsMode: 'auto' | 'manual' | 'zero'
  createdAt: string
  photo?: FoodPhoto | null
  /** The planned food this came from. */
  planId?: string | null
  /** Set on the phone while the entry waits to be sent. */
  pending?: boolean
}

/** Food planned for a day. It does not count until it is added to the diary. */
export interface PlanItem {
  id: string
  date: string
  meal: Meal
  name: string
  brand: string | null
  ref: string | null
  amount: Amount
  food: Omit<FoodData, 'ingredients' | 'allergens'>
  zero: boolean
  nutrients: Nutrients
  points: number | null
  photo?: FoodPhoto | null
  /** It is in the diary already. */
  done: boolean
}
export interface Plan {
  today: string
  dailyPoints: number | null
  dailyCalories: number | null
  items: PlanItem[]
}
export interface GroceryLine {
  key: string
  name: string
  brand: string | null
  /** One for each unit. Empty for things typed by hand. */
  amounts: Amount[]
  household: string | null
  /** The whole weight or volume, when every part of it is known. */
  size: { qty: number; unit: 'g' | 'ml' } | null
  /** The recipes it is for. */
  recipes: string[]
  planIds: string[]
  got: boolean
  byHand: boolean
}

export interface DayTotals {
  foods: number
  points: number
  /** Foods without points. */
  unknown: number
  total: Nutrients
  /** How many foods do not list each nutrient. */
  missing: Record<NutrientKey, number>
}
export interface Day {
  person: { id: string; name: string; color: number }
  date: string
  today: string
  access: Access
  entries: Entry[]
  /** Planned for this day. The ones in `entries` have the same `planId`. */
  plan?: PlanItem[]
  /** Only sent when the foods are hidden but some numbers are not. */
  totals?: DayTotals
  waterMl: number
  note: string | null
  weightKg: number | null
  goals: Goals
  /** Points used over the daily budget so far this week. */
  weekExtraUsed: number
  /** Points for each day of this week that has food. */
  weekPoints?: { date: string; points: number }[]
  protected: boolean
  /** Set on the phone when this day could not be loaded, so older entries may be missing. */
  unloaded?: boolean
}

/** What the person looking can see and do. For the person themself, everything is true. */
export interface Access extends Share {
  /** Can change settings and goals. */
  manage: boolean
  /** Can add and change diary entries. */
  log: boolean
}

export type LookupResult =
  | { status: 'found'; food: Food }
  | { status: 'not_found'; gtin: string }
  /** The server could not ask Open Food Facts, so the browser should try. */
  | { status: 'try_browser'; gtin: string }
  | { status: 'unavailable'; gtin: string }

export interface FoodView {
  food: Food
  favorite: boolean
  /** null means the person has not changed the default. */
  zero: boolean | null
  warnings: WarningResult
  family: { personId: string; name: string; color: number; photo: string | null; warnings: WarningResult }[]
  /** A shared version exists under the private one. */
  hasShared: boolean
}

export interface Recipe {
  id: string
  kind: 'recipe' | 'meal'
  name: string
  servings: number
  items: RecipeItem[]
  familyId: string | null
  mine: boolean
  ownerName: string
  perServing: Nutrients
}

export interface FamilyMemberCard {
  personId: string
  name: string
  color: number
  photo: string | null
  managed: boolean
  isOwner: boolean
  isMe: boolean
  mine: boolean
  today: string
  /** For the numbers and goals below, null means there is none or it is not shared. */
  calories: number | null
  points: number | null
  dailyCalories: number | null
  dailyPoints: number | null
  waterMl: number | null
  waterGoalMl: number | null
  protected: boolean
  diet: string
  allergens: string[]
  customIngredients: string[]
}

export interface FamilyDetail {
  id: string
  name: string
  isOwner: boolean
  members: FamilyMemberCard[]
  invites: { id: string; code: string; expiresAt: string }[]
}

export interface Progress {
  person: { id: string; name: string }
  days: { date: string; calories: number | null; points: number | null; entries: number }[]
  weeks: { start: string; calories: number | null; points: number | null; daysLogged: number }[]
  weights: { date: string; kg: number }[] | null
  goals: Goals
  protected: boolean
  access: Access
}
