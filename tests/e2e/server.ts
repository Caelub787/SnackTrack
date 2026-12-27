/** Starts the real app on a throwaway database, with stand ins for the outside services. */
import pg from 'pg'

const port = Number(process.env.E2E_PORT ?? 4173)
const url = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5544/snacktrack_e2e'
if (!/e2e/.test(new URL(url).pathname)) throw new Error('E2E_DATABASE_URL must have "e2e" in the database name, because it gets wiped.')
Object.assign(process.env, { DATABASE_URL: url, SESSION_SECRET: 'e2e-secret-e2e-secret', APP_URL: `http://localhost:${port}`, ADMIN_EMAIL: 'admin@example.com', USDA_API_KEY: 'test', BREVO_API_KEY: '', GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret', EMAIL_FROM: '', CLOUDFLARE_ACCOUNT_ID: 'test', CLOUDFLARE_API_TOKEN: 'test' })

const c = new pg.Client(url)
await c.connect()
await c.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public')
await c.end()
const { runMigrations } = await import('../../server/db/migrate.ts')
await runMigrations(url)

const { aiSays, fakeServices, googleSays } = await import('../helpers.ts')
const { db, schema: s } = await import('../../server/db/index.ts')
const { packNutrients } = await import('../../server/food/usda.ts')
const { emptyNutrients } = await import('../../shared/nutrition.ts')
const { clearAllLimits } = await import('../../server/lib/limits.ts')
const { buildApp } = await import('../../server/app.ts')

const fake = await fakeServices()
const row = (fdcId: number, name: string, n: object, more: object = {}) => ({ fdcId, kind: 'b', name, nutrients: packNutrients({ ...emptyNutrients(), ...n }), ...more })
await db.insert(s.usdaFoods).values([
  row(1, 'Test Cheese Crackers', { calories: 500, fat: 25, satFat: 7.1, carbs: 57, sugar: 3.6, addedSugar: 3.6, fiber: 3.6, protein: 10.7, sodium: 893, cholesterol: 0, transFat: 0, iron: 3.6 }, { gtin: '00012345678905', brand: 'Snack Lab', servingSize: 28, servingUnit: 'g', household: '20 crackers', ingredients: 'Enriched wheat flour, cheese (milk, salt), vegetable oil' }),
  row(2, 'Test Oat Bar', { calories: 400, fat: 12.5, satFat: 2.5, carbs: 65, fiber: 7.5, protein: 10, sodium: 300 }, { gtin: '00036000291452', brand: 'Snack Lab', servingSize: 40, servingUnit: 'g', household: '1 bar', ingredients: 'Oats, honey, peanuts' }),
  row(3, 'Apples, raw, with skin', { calories: 52, fat: 0.17, satFat: 0.03, carbs: 13.8, sugar: 10.4, fiber: 2.4, protein: 0.26, sodium: 1 }, { kind: 's', zeroDefault: true, servingSize: 182, servingUnit: 'g', household: '1 medium' }),
  row(4, 'Test Lemonade', { calories: 42, fat: 0, satFat: 0, carbs: 11, sugar: 10.5, addedSugar: 10, protein: 0, sodium: 4 }, { gtin: '00049000006346', brand: 'Sunny Side', perMl: true, servingSize: 240, servingUnit: 'ml', household: '1 cup', ingredients: 'Water, sugar, lemon juice' }),
] as any)

fake.state.off = (req) => {
  if (req.url!.includes('4006381333931'))
    return { json: { status: 'success', product: { code: '4006381333931', product_name: 'Test Cocoa Spread', brands: 'Hazel', serving_size: '15 g', serving_quantity: 15, serving_quantity_unit: 'g', ingredients_text: 'Sugar, hazelnuts, cocoa, milk powder', allergens_tags: ['en:milk', 'en:nuts'], nutriments: { 'energy-kcal_100g': 540, fat_100g: 31, 'saturated-fat_100g': 10.6, carbohydrates_100g: 57, sugars_100g: 56, proteins_100g: 6.3, salt_100g: 0.11 }, nutrition_data_per: '100g' } } }
  return { status: 404, json: { status: 'failure', result: { id: 'product_not_found' } } }
}
fake.state.ai = () => ({
  json: aiSays([
    { name: 'Apple slices', search: 'apples raw', simple: 'apple', cooked: false, grams: 170 },
    { name: 'Mystery stew', search: 'mystery stew', simple: 'stew', cooked: true, grams: 200 },
  ]),
})
// A weight from two days ago, on top of the usual health numbers.
fake.state.google = (c) => {
  if (!c.url.includes('/weight/')) return googleSays(c)
  const e = JSON.parse(c.body).range.end.date
  const d = new Date(Date.UTC(e.year, e.month - 1, e.day - 3))
  return { json: { rollupDataPoints: [{ civilStartTime: { date: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() } }, weight: { weightGramsAvg: 70000 } }] } }
}
const app = await buildApp({ quiet: true })
// Tests sign up a lot of people from one address.
setInterval(clearAllLimits, 200).unref()
await app.listen({ port, host: '127.0.0.1' })
console.log(`e2e on ${port}`)
