/**
 * Adds a small set of basic foods, so search works before the full import.
 * The numbers are copied from USDA SR Legacy. The full import replaces these rows with the same ids.
 */
import { readFileSync } from 'node:fs'
import type { UsdaRow } from '../server/food/usda.ts'

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.')
  process.exit(1)
}
const { db, pool, schema: s } = await import('../server/db/index.ts')
const rows = JSON.parse(readFileSync(new URL('./seed-foods.json', import.meta.url), 'utf8')) as UsdaRow[]
const r = await db.insert(s.usdaFoods).values(rows).onConflictDoNothing()
console.log(`Added ${r.rowCount} basic foods. ${rows.length - (r.rowCount ?? 0)} were already there.`)
await pool.end()
