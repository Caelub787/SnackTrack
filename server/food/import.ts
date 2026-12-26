import { inArray, sql } from 'drizzle-orm'
import { LIMITS } from '../../shared/config.ts'
import { normalizeDataBarcode } from '../../shared/barcode.ts'
import { db, schema as s } from '../db/index.ts'
import { jsonRecords } from './json-stream.ts'
import { databaseMb, toUsdaRow, usdaDate, type UsdaRow } from './usda.ts'

export type OpenFile = () => AsyncIterable<Uint8Array> | Promise<AsyncIterable<Uint8Array>>
export interface ImportOptions {
  maxMb?: number
  /** Ingredient text is dropped from this size on. */
  dropIngredientsAtMb?: number
  log?: (msg: string) => void
}
export interface ImportResult {
  saved: number
  unchanged: number
  skipped: number
  stoppedForSpace: boolean
  ingredientsDropped: boolean
  mb: number
}
const BATCH = 500
const u = s.usdaFoods

/** Writes rows and leaves the ones that did not change alone, so running it again adds no bloat. */
async function save(rows: UsdaRow[], withIngredients: boolean): Promise<number> {
  if (!rows.length) return 0
  const list = withIngredients ? rows : rows.map((r) => ({ ...r, ingredients: null }))
  const branded = list.filter((r) => r.gtin)
  const basic = list.filter((r) => !r.gtin)
  const set = {
    fdcId: sql`excluded.fdc_id`,
    name: sql`excluded.name`,
    brand: sql`excluded.brand`,
    perMl: sql`excluded.per_ml`,
    servingSize: sql`excluded.serving_size`,
    servingUnit: sql`excluded.serving_unit`,
    household: sql`excluded.household`,
    ingredients: sql`coalesce(excluded.ingredients, case when excluded.fdc_id = ${u.fdcId} then ${u.ingredients} end)`,
    nutrients: sql`excluded.nutrients`,
    zeroDefault: sql`excluded.zero_default`,
    published: sql`excluded.published`,
  }
  let n = 0
  await db.transaction(async (tx) => {
    if (branded.length) {
      // An id can move to another barcode between releases. Clear the old holder first.
      const ids = branded.map((r) => r.fdcId)
      const held = await tx.select({ id: u.fdcId, gtin: u.gtin }).from(u).where(inArray(u.fdcId, ids))
      const want = new Map(branded.map((r) => [r.fdcId, r.gtin]))
      const moved = held.filter((h) => want.get(h.id) !== h.gtin).map((h) => h.id)
      if (moved.length) await tx.delete(u).where(inArray(u.fdcId, moved))
      const r = await tx
        .insert(u)
        .values(branded)
        .onConflictDoUpdate({ target: u.gtin, set, setWhere: sql`excluded.fdc_id <> ${u.fdcId} and coalesce(excluded.published, '1900-01-01') >= coalesce(${u.published}, '1900-01-01')` })
      n += r.rowCount ?? 0
    }
    if (basic.length) {
      const r = await tx
        .insert(u)
        .values(basic)
        .onConflictDoUpdate({ target: u.fdcId, set, setWhere: sql`(excluded.name, excluded.nutrients, excluded.household, excluded.zero_default) is distinct from (${u.name}, ${u.nutrients}, ${u.household}, ${u.zeroDefault})` })
      n += r.rowCount ?? 0
    }
  })
  return n
}

/** Only ever touches usda_foods, so nothing that people added can be changed by it. */
export async function importUsda(open: OpenFile, opts: ImportOptions = {}): Promise<ImportResult> {
  const maxMb = opts.maxMb ?? LIMITS.databaseMaxMb - 40
  const dropAt = opts.dropIngredientsAtMb ?? maxMb * 0.8
  const log = opts.log ?? (() => {})

  // Pass 1: the newest record for each barcode. Holds two small numbers for each product.
  const newest = new Map<string, { id: number; date: string }>()
  let seen = 0
  for await (const text of jsonRecords(await open())) {
    if (++seen % 100_000 === 0) log(`Checked ${seen.toLocaleString('en-US')} foods`)
    const f = JSON.parse(text)
    if (!f.gtinUpc) continue
    const gtin = normalizeDataBarcode(String(f.gtinUpc))
    if (!gtin) continue
    const date = usdaDate(f.publicationDate) ?? ''
    const old = newest.get(gtin)
    if (!old || date > old.date || (date === old.date && f.fdcId > old.id)) newest.set(gtin, { id: Number(f.fdcId), date })
  }
  log(`Found ${seen.toLocaleString('en-US')} foods, ${newest.size.toLocaleString('en-US')} different barcodes`)

  let mb = await databaseMb(true)
  let withIngredients = mb < dropAt
  const out: ImportResult = { saved: 0, unchanged: 0, skipped: 0, stoppedForSpace: false, ingredientsDropped: !withIngredients, mb }
  if (mb >= maxMb) return { ...out, stoppedForSpace: true }

  // Pass 2: write the winners.
  let batch: UsdaRow[] = []
  let batches = 0
  const flush = async () => {
    const n = await save(batch, withIngredients)
    out.saved += n
    out.unchanged += batch.length - n
    batch = []
    if (++batches % 10 !== 0) return
    mb = out.mb = await databaseMb(true)
    if (batches % 40 === 0) log(`${(out.saved + out.unchanged).toLocaleString('en-US')} foods done, database is ${Math.round(mb)} MB`)
    if (withIngredients && mb >= dropAt) {
      withIngredients = false
      out.ingredientsDropped = true
      log('Space is getting tight, so ingredient text is left out from here. The app fetches it when needed.')
    }
    if (mb >= maxMb) out.stoppedForSpace = true
  }
  for await (const text of jsonRecords(await open())) {
    const f = JSON.parse(text)
    const row = toUsdaRow(f)
    if (!row || (row.gtin && newest.get(row.gtin)?.id !== row.fdcId)) {
      out.skipped++
      continue
    }
    batch.push(row)
    if (batch.length >= BATCH) await flush()
    if (out.stoppedForSpace) break
  }
  if (batch.length && !out.stoppedForSpace) await flush()
  out.mb = await databaseMb(true)
  return out
}
