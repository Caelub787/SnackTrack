import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { LIMITS } from '../../shared/config.ts'
import type { Food, FoodPhoto } from '../../shared/nutrition.ts'
import { db, schema as s } from '../db/index.ts'
import { offPhotoLookup } from './off.ts'
import { hasRoom, SourceDown } from './usda.ts'

/** One picture per barcode, so every version of a product shows the same one. Foods with no barcode use their own ref. */
export const photoKey = (f: Pick<Food, 'ref' | 'gtin' | 'source'>): string | null => (f.source === 'recipe' ? null : f.gtin ? `gtin:${f.gtin}` : f.ref)
export const PHOTO_KEY = /^(gtin:\d{14}|usda:\d{1,10}|(shared|mine):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
const userUrl = (key: string, at: Date) => `/api/photos/${key}?v=${at.getTime().toString(36)}`

/** Adds the picture to each food. A picture from a person here comes before one from Open Food Facts. */
export async function withPhotos<T extends Food>(foods: T[]): Promise<T[]> {
  const keys = [...new Set(foods.map(photoKey).filter((k): k is string => !!k))]
  const gtins = [...new Set(foods.map((f) => f.gtin).filter((g): g is string => !!g))]
  if (!keys.length) return foods
  const [mine, off] = await Promise.all([
    db.select({ key: s.userPhotos.key, at: s.userPhotos.createdAt }).from(s.userPhotos).where(inArray(s.userPhotos.key, keys)),
    gtins.length ? db.select({ gtin: s.offPhotos.gtin, url: s.offPhotos.url }).from(s.offPhotos).where(and(inArray(s.offPhotos.gtin, gtins), isNotNull(s.offPhotos.url))) : [],
  ])
  const byKey = new Map(mine.map((m) => [m.key, m.at]))
  const byGtin = new Map(off.map((o) => [o.gtin, o.url!]))
  return foods.map((f) => {
    const key = photoKey(f)
    const at = key && byKey.get(key)
    const url = f.gtin && byGtin.get(f.gtin)
    const photo: FoodPhoto | null = at ? { url: userUrl(key, at), from: 'user' } : url ? { url, from: 'off' } : null
    return { ...f, photo }
  })
}
export const withPhoto = async <T extends Food>(f: T): Promise<T> => (await withPhotos([f]))[0]!

export async function saveOffPhoto(gtin: string, url: string | null) {
  await db.insert(s.offPhotos).values({ gtin, url }).onConflictDoUpdate({ target: s.offPhotos.gtin, set: { url, checkedAt: new Date() } })
}

const RECHECK_MS = 30 * 864e5
/**
 * Asks Open Food Facts for pictures we have not asked about yet, in one request.
 * When they cannot be reached nothing is saved, so we ask again another time.
 */
export async function findOffPhotos(gtins: string[]): Promise<void> {
  if (!gtins.length || !(await hasRoom())) return
  const known = await db.select({ gtin: s.offPhotos.gtin, url: s.offPhotos.url, at: s.offPhotos.checkedAt }).from(s.offPhotos).where(inArray(s.offPhotos.gtin, gtins))
  const fresh = new Set(known.filter((k) => k.url || Date.now() - k.at.getTime() < RECHECK_MS).map((k) => k.gtin))
  const ask = gtins.filter((g) => !fresh.has(g))
  if (!ask.length) return
  let found: Map<string, string | null>
  try {
    found = await offPhotoLookup(ask)
  } catch (e) {
    if (e instanceof SourceDown) return
    throw e
  }
  for (const [gtin, url] of found) await saveOffPhoto(gtin, url)
}

/** A JPEG starts with these three bytes. Nothing else is taken. */
export const isJpeg = (b: Buffer) => b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff

export async function photoRoom(): Promise<boolean> {
  if (!(await hasRoom())) return false
  const [[a], [b]] = await Promise.all([
    db.select({ n: sql<string>`coalesce(sum(octet_length(${s.userPhotos.image})), 0)` }).from(s.userPhotos),
    db.select({ n: sql<string>`coalesce(sum(octet_length(${s.personPhotos.image})), 0)` }).from(s.personPhotos),
  ])
  return (Number(a!.n) + Number(b!.n)) / 1048576 < LIMITS.photosMaxMb
}
export async function saveUserPhoto(key: string, image: Buffer, userId: string): Promise<FoodPhoto> {
  const at = new Date()
  await db.insert(s.userPhotos).values({ key, image, userId, createdAt: at }).onConflictDoUpdate({ target: s.userPhotos.key, set: { image, userId, createdAt: at } })
  return { url: userUrl(key, at), from: 'user' }
}
export const deleteUserPhoto = (key: string) => db.delete(s.userPhotos).where(eq(s.userPhotos.key, key))

/** Pictures for diary entries, which only keep the food's ref. Someone else's private food never gets one. */
export async function photosForRefs(refs: (string | null)[], userId: string): Promise<Map<string, FoodPhoto>> {
  const list = [...new Set(refs.filter((r): r is string => !!r && !r.startsWith('recipe:')))]
  if (!list.length) return new Map()
  const ids = (kind: string) => list.filter((r) => r.startsWith(kind)).map((r) => r.slice(kind.length))
  const [shared, mine] = await Promise.all([
    ids('shared:').length ? db.select({ id: s.products.id, gtin: s.products.gtin }).from(s.products).where(inArray(s.products.id, ids('shared:'))) : [],
    ids('mine:').length ? db.select({ id: s.privateFoods.id, gtin: s.privateFoods.gtin }).from(s.privateFoods).where(and(inArray(s.privateFoods.id, ids('mine:')), eq(s.privateFoods.userId, userId))) : [],
  ])
  const gtins = new Map<string, string | null>([...shared.map((r) => [`shared:${r.id}`, r.gtin] as const), ...mine.map((r) => [`mine:${r.id}`, r.gtin] as const)])
  const foods = list.flatMap((ref): Pick<Food, 'ref' | 'source' | 'gtin'>[] => {
    const [kind, key] = ref.split(':') as [Food['source'], string]
    if (kind === 'usda' || kind === 'off') return [{ ref, source: kind, gtin: key.length === 14 ? key : null }]
    return gtins.has(ref) ? [{ ref, source: kind, gtin: gtins.get(ref)! }] : []
  })
  const done = await withPhotos(foods as Food[])
  return new Map(done.filter((f) => f.photo).map((f) => [f.ref, f.photo!]))
}
