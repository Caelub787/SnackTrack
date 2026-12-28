import { sql } from 'drizzle-orm'
import { boolean, check, customType, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, real, smallint, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core'
import type { Amount, FoodData, Nutrients } from '../../shared/nutrition.ts'
import type { GoalColors, NutrientGoal, StageKey } from '../../shared/goals.ts'
import type { Share } from '../../shared/sharing.ts'
import type { MoveGoals } from '../../shared/health.ts'
import type { PersonSettings, RecipeItem } from '../../shared/types.ts'

const id = () => uuid('id').primaryKey().defaultRandom()
const at = (name: string) => timestamp(name, { withTimezone: true })
const now = (name: string) => at(name).notNull().defaultNow()
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })

/* ---------- accounts ---------- */

export const users = pgTable('users', {
  id: id(),
  /** Always lower case. */
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  emailVerifiedAt: at('email_verified_at'),
  isAdmin: boolean('is_admin').notNull().default(false),
  createdAt: now('created_at'),
})

/** `id` is a SHA 256 of the cookie, so a leaked table cannot be used to sign in. */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: now('created_at'),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [index('sessions_user').on(t.userId)],
)

export const tokens = pgTable(
  'tokens',
  {
    hash: text('hash').primaryKey(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'verify' | 'reset'>().notNull(),
    expiresAt: at('expires_at').notNull(),
    usedAt: at('used_at'),
  },
  (t) => [index('tokens_user').on(t.userId)],
)

/** Everyone who has a diary. A person has a login (userId) or is looked after by a user (managedBy). */
export const people = pgTable(
  'people',
  {
    id: id(),
    userId: uuid('user_id').unique().references(() => users.id, { onDelete: 'cascade' }),
    managedBy: uuid('managed_by').references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: smallint('color').notNull().default(0),
    /** When the profile picture was set. Null means there is none. The picture is in `person_photos`. */
    photoAt: at('photo_at'),
    timeZone: text('time_zone').notNull().default('America/New_York'),
    settings: jsonb('settings').$type<Partial<PersonSettings>>().notNull().default({}),
    /** What family can see. A switch that was never touched is not in here, see `readShare`. */
    share: jsonb('share').$type<Partial<Share>>().notNull().default({}),
    /** The next three are from before `share`, and nothing reads them now. */
    shareWeight: boolean('share_weight').notNull().default(true),
    shareNotes: boolean('share_notes').notNull().default(true),
    shareDiary: boolean('share_diary').notNull().default(true),
    familyCanLog: boolean('family_can_log').notNull().default(false),
    createdAt: now('created_at'),
  },
  (t) => [index('people_managed_by').on(t.managedBy), check('people_one_owner', sql`(${t.userId} is null) <> (${t.managedBy} is null)`)],
)

/** Profile pictures, small square JPEGs. Kept apart so that loading a person never loads the picture. */
export const personPhotos = pgTable('person_photos', {
  personId: uuid('person_id').primaryKey().references(() => people.id, { onDelete: 'cascade' }),
  image: bytea('image').notNull(),
})

/** A Google Health connection. The token is locked, and the health numbers are never saved. */
export const healthLinks = pgTable('health_links', {
  personId: uuid('person_id').primaryKey().references(() => people.id, { onDelete: 'cascade' }),
  refreshToken: text('refresh_token').notNull(),
  scopes: jsonb('scopes').$type<string[]>().notNull(),
  /** Google ended it, so the person has to sign in again. */
  ended: boolean('ended').notNull().default(false),
  connectedAt: timestamp('connected_at', { withTimezone: true }).notNull().defaultNow(),
})

export const goals = pgTable('goals', {
  personId: uuid('person_id').primaryKey().references(() => people.id, { onDelete: 'cascade' }),
  goal: text('goal').$type<'lose' | 'maintain' | 'gain'>().notNull().default('maintain'),
  sex: text('sex').$type<'female' | 'male'>(),
  birthDate: date('birth_date', { mode: 'string' }),
  heightCm: doublePrecision('height_cm'),
  activity: text('activity').notNull().default('light'),
  pregnant: boolean('pregnant').notNull().default(false),
  stage: text('stage').$type<StageKey>(),
  paceLb: doublePrecision('pace_lb').notNull().default(1),
  targetWeightKg: doublePrecision('target_weight_kg'),
  targetDate: date('target_date', { mode: 'string' }),
  dailyCalories: integer('daily_calories'),
  dailyPoints: integer('daily_points'),
  weeklyExtraPoints: integer('weekly_extra_points').notNull().default(0),
  waterMl: integer('water_ml').notNull().default(2000),
  nutrientGoals: jsonb('nutrient_goals').$type<NutrientGoal[]>().notNull().default([]),
  goalColors: jsonb('goal_colors').$type<GoalColors>().notNull().default({}),
  moveGoals: jsonb('move_goals').$type<MoveGoals>().notNull().default({}),
  diet: text('diet').notNull().default('none'),
  allergens: text('allergens').array().notNull().default(sql`'{}'::text[]`),
  customIngredients: text('custom_ingredients').array().notNull().default(sql`'{}'::text[]`),
})

/* ---------- families ---------- */

export const families = pgTable('families', {
  id: id(),
  name: text('name').notNull(),
  ownerId: uuid('owner_id').notNull().references(() => users.id),
  createdAt: now('created_at'),
})

export const familyMembers = pgTable(
  'family_members',
  {
    familyId: uuid('family_id').notNull().references(() => families.id, { onDelete: 'cascade' }),
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    joinedAt: now('joined_at'),
  },
  (t) => [primaryKey({ columns: [t.familyId, t.personId] }), index('family_members_person').on(t.personId)],
)

export const familyInvites = pgTable(
  'family_invites',
  {
    id: id(),
    familyId: uuid('family_id').notNull().references(() => families.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 12 }).notNull().unique(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: now('created_at'),
    expiresAt: at('expires_at').notNull(),
    revokedAt: at('revoked_at'),
  },
  (t) => [index('family_invites_family').on(t.familyId)],
)

/* ---------- food. USDA, Open Food Facts and our own rows stay in separate tables ---------- */

export const usdaFoods = pgTable(
  'usda_foods',
  {
    fdcId: integer('fdc_id').primaryKey(),
    gtin: varchar('gtin', { length: 14 }),
    /** b = branded, f = foundation, s = SR Legacy */
    kind: varchar('kind', { length: 1 }).notNull(),
    name: text('name').notNull(),
    brand: text('brand'),
    /** true when the numbers are per 100 ml, false when per 100 g. */
    perMl: boolean('per_ml').notNull().default(false),
    servingSize: real('serving_size'),
    servingUnit: varchar('serving_unit', { length: 2 }).$type<'g' | 'ml'>(),
    household: text('household'),
    ingredients: text('ingredients'),
    /** Same order as NUTRIENTS in shared/nutrition.ts */
    nutrients: real('nutrients').array().notNull(),
    zeroDefault: boolean('zero_default').notNull().default(false),
    published: date('published', { mode: 'string' }),
  },
  (t) => [
    uniqueIndex('usda_gtin').on(t.gtin),
    index('usda_search').using('gin', sql`to_tsvector('english', ${t.name} || ' ' || coalesce(${t.brand}, ''))`).with({ fastupdate: false }),
    index('usda_basic').on(t.kind).where(sql`kind <> 'b'`),
  ],
)

export const offFoods = pgTable(
  'off_foods',
  {
    gtin: varchar('gtin', { length: 14 }).primaryKey(),
    data: jsonb('data').$type<FoodData>().notNull(),
    /** false when a browser sent the values. The server checks these again when it can. */
    serverChecked: boolean('server_checked').notNull().default(true),
    fetchedAt: now('fetched_at'),
  },
  (t) => [index('off_search').using('gin', sql`to_tsvector('english', (${t.data} ->> 'name') || ' ' || coalesce(${t.data} ->> 'brand', ''))`)],
)

/** Where the front picture of a product is on Open Food Facts. A row with no url means they have none. */
export const offPhotos = pgTable('off_photos', {
  gtin: varchar('gtin', { length: 14 }).primaryKey(),
  url: text('url'),
  checkedAt: now('checked_at'),
})

/** Small pictures that people here took. The key is `gtin:<14 digits>` for a product with a barcode, or else the food ref. */
export const userPhotos = pgTable('user_photos', {
  key: text('key').primaryKey(),
  image: bytea('image').notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: now('created_at'),
})

/** Products and corrections that everyone in the app shares. */
export const products = pgTable(
  'products',
  {
    id: id(),
    gtin: varchar('gtin', { length: 14 }),
    /** Set when this row corrects a USDA or Open Food Facts row. */
    baseRef: text('base_ref'),
    /** Only the changed groups when the base is Open Food Facts, so their data is never copied here. */
    data: jsonb('data').$type<Partial<FoodData>>().notNull(),
    name: text('name').notNull(),
    brand: text('brand'),
    version: integer('version').notNull().default(1),
    locked: boolean('locked').notNull().default(false),
    /** Undoing the first version hides the row instead of losing its history. */
    hidden: boolean('hidden').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: now('updated_at'),
  },
  (t) => [
    uniqueIndex('products_gtin').on(t.gtin),
    uniqueIndex('products_base').on(t.baseRef),
    index('products_search').using('gin', sql`to_tsvector('english', ${t.name} || ' ' || coalesce(${t.brand}, ''))`),
  ],
)

export const productVersions = pgTable(
  'product_versions',
  {
    id: id(),
    productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    action: text('action').$type<'create' | 'edit' | 'undo'>().notNull(),
    data: jsonb('data').$type<Partial<FoodData>>().notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('product_versions_n').on(t.productId, t.version), index('product_versions_user').on(t.userId, t.createdAt)],
)

/** "Only change mine" and foods that one user keeps to themselves. */
export const privateFoods = pgTable(
  'private_foods',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    gtin: varchar('gtin', { length: 14 }),
    baseRef: text('base_ref'),
    data: jsonb('data').$type<FoodData>().notNull(),
    zeroDefault: boolean('zero_default').notNull().default(false),
    updatedAt: now('updated_at'),
  },
  (t) => [uniqueIndex('private_gtin').on(t.userId, t.gtin), uniqueIndex('private_base').on(t.userId, t.baseRef)],
)

export const productFlags = pgTable(
  'product_flags',
  {
    id: id(),
    ref: text('ref').notNull(),
    name: text('name').notNull(),
    reason: text('reason').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: now('created_at'),
    resolvedAt: at('resolved_at'),
  },
  (t) => [index('product_flags_open').on(t.createdAt).where(sql`resolved_at is null`)],
)

export const favorites = pgTable(
  'favorites',
  {
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    ref: text('ref').notNull(),
    createdAt: now('created_at'),
  },
  (t) => [primaryKey({ columns: [t.personId, t.ref] })],
)

/** Each person's own changes to the zero point list. */
export const zeroFoods = pgTable(
  'zero_foods',
  {
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    ref: text('ref').notNull(),
    name: text('name').notNull(),
    zero: boolean('zero').notNull(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.ref] })],
)

export const recipes = pgTable(
  'recipes',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').references(() => families.id, { onDelete: 'set null' }),
    /** A recipe has servings. A meal is a list that is logged in one tap. */
    kind: text('kind').$type<'recipe' | 'meal'>().notNull(),
    name: text('name').notNull(),
    servings: doublePrecision('servings').notNull().default(1),
    items: jsonb('items').$type<RecipeItem[]>().notNull(),
    updatedAt: now('updated_at'),
  },
  (t) => [index('recipes_user').on(t.userId), index('recipes_family').on(t.familyId)],
)

/* ---------- diary ---------- */

export const entries = pgTable(
  'entries',
  {
    /** Made by the phone, so sending the same entry twice cannot add it twice. */
    id: uuid('id').primaryKey(),
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    meal: text('meal').notNull(),
    name: text('name').notNull(),
    brand: text('brand'),
    ref: text('ref'),
    amount: jsonb('amount').$type<Amount>(),
    /** A copy of the product at that moment. Later edits to the product do not reach it. */
    food: jsonb('food').$type<Omit<FoodData, 'ingredients' | 'allergens'>>(),
    nutrients: jsonb('nutrients').$type<Nutrients>().notNull(),
    points: integer('points'),
    pointsMode: text('points_mode').$type<'auto' | 'manual' | 'zero'>().notNull().default('auto'),
    loggedBy: uuid('logged_by').references(() => users.id, { onDelete: 'set null' }),
    /** The planned food this came from. While it is here, that food no longer shows as planned. */
    planId: uuid('plan_id'),
    createdAt: now('created_at'),
    deletedAt: at('deleted_at'),
  },
  (t) => [index('entries_day').on(t.personId, t.date), index('entries_plan').on(t.planId).where(sql`plan_id is not null`)],
)

/* ---------- meal plan ---------- */
/** Food planned for a day. It never counts until it is added to the diary. */
export const plans = pgTable(
  'plans',
  {
    id: id(),
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    meal: text('meal').notNull(),
    name: text('name').notNull(),
    brand: text('brand'),
    ref: text('ref'),
    amount: jsonb('amount').$type<Amount>().notNull(),
    food: jsonb('food').$type<Omit<FoodData, 'ingredients' | 'allergens'>>().notNull(),
    zero: boolean('zero').notNull().default(false),
    createdAt: now('created_at'),
  },
  (t) => [index('plans_day').on(t.personId, t.date)],
)

/**
 * The grocery list is worked out from the plan. This only holds what cannot be worked out:
 * things typed by hand (`name` is set), and which planned foods a line was ticked off for.
 */
export const groceries = pgTable(
  'groceries',
  {
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name'),
    got: boolean('got').notNull().default(false),
    planIds: jsonb('plan_ids').$type<string[]>().notNull().default([]),
    createdAt: now('created_at'),
  },
  (t) => [primaryKey({ columns: [t.personId, t.key] })],
)

export const waterLogs = pgTable(
  'water_logs',
  {
    id: uuid('id').primaryKey(),
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    ml: integer('ml').notNull(),
  },
  (t) => [index('water_day').on(t.personId, t.date)],
)

export const dayNotes = pgTable(
  'day_notes',
  {
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.date] })],
)

export const weights = pgTable(
  'weights',
  {
    personId: uuid('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    kg: doublePrecision('kg').notNull(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.date] })],
)

/** Holds the route and the error type only. Never request bodies. */
export const errorLog = pgTable(
  'error_log',
  { id: id(), at: now('at'), route: text('route').notNull(), message: text('message').notNull() },
  (t) => [index('error_log_at').on(t.at)],
)
