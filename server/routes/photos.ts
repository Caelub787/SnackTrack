import { and, eq } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { LIMITS } from '../../shared/config.ts'
import type { FoodPhoto } from '../../shared/nutrition.ts'
import { aiReady } from '../env.ts'
import { readPlate } from '../food/plate.ts'
import type { PlateFood } from '../../shared/types.ts'
import { db, schema as s } from '../db/index.ts'
import { loadRaw } from '../food/lookup.ts'
import { deleteUserPhoto, findOffPhotos, isJpeg, PHOTO_KEY, photoKey, photoRoom, saveUserPhoto, withPhotos } from '../food/photos.ts'
import { getAccess, personPhotoUrl, requireManage } from '../lib/access.ts'
import { type AuthUser, requireUser } from '../lib/auth.ts'
import { badRequest, HttpError, notFound } from '../lib/errors.ts'
import { limit } from '../lib/limits.ts'
import { parse, ref, uuid } from '../lib/validate.ts'

const refParam = z.object({ ref })

/** A private food's picture is only for its owner. Every other picture is for anyone who is signed in. */
async function keyFor(u: AuthUser, foodRef: string) {
  const food = await loadRaw(foodRef, u.id)
  const key = food && photoKey(food)
  if (!food || !key) throw notFound('That food')
  return { food, key }
}

function readImage(body: unknown, max: number = LIMITS.photoMaxBytes): Buffer {
  const b = parse(z.object({ image: z.string().max(max * 1.4, 'That photo is too big.').regex(/^[A-Za-z0-9+/]+=*$/, 'That photo could not be read.') }), body)
  const image = Buffer.from(b.image, 'base64')
  if (image.length > max) throw badRequest('That photo is too big.')
  if (!isJpeg(image)) throw badRequest('That photo could not be read.')
  return image
}
// The link changes when the photo changes, so the phone can keep this copy.
const sendImage = (reply: FastifyReply, image: Buffer) => reply.header('cache-control', 'private, max-age=31536000, immutable').header('x-content-type-options', 'nosniff').type('image/jpeg').send(image)
const idParam = z.object({ id: uuid })

export async function photoRoutes(app: FastifyInstance) {
  /* ---------- profile pictures ---------- */
  app.put('/api/people/:id/photo', async (req): Promise<{ photo: string | null }> => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    const image = readImage(req.body)
    if (!u.isAdmin) limit(`photo:${u.id}`, LIMITS.photosPerHour, 36e5)
    if (!(await photoRoom())) throw new HttpError(507, 'full', 'There is no room for more photos right now.')
    const photoAt = new Date()
    await db.transaction(async (tx) => {
      await tx.insert(s.personPhotos).values({ personId: person.id, image }).onConflictDoUpdate({ target: s.personPhotos.personId, set: { image } })
      await tx.update(s.people).set({ photoAt }).where(eq(s.people.id, person.id))
    })
    return { photo: personPhotoUrl({ id: person.id, photoAt }) }
  })
  app.delete('/api/people/:id/photo', async (req): Promise<{ photo: null }> => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    await db.transaction(async (tx) => {
      await tx.delete(s.personPhotos).where(eq(s.personPhotos.personId, person.id))
      await tx.update(s.people).set({ photoAt: null }).where(eq(s.people.id, person.id))
    })
    return { photo: null }
  })
  /** Only for the person and their family. */
  app.get('/api/people/:id/photo', async (req, reply) => {
    const u = requireUser(req)
    const { person, access } = await getAccess(u, parse(idParam, req.params).id)
    if (!access.photo) throw notFound('That photo')
    const [row] = await db.select({ image: s.personPhotos.image }).from(s.personPhotos).where(eq(s.personPhotos.personId, person.id))
    if (!row) throw notFound('That photo')
    return sendImage(reply, row.image)
  })

  /* ---------- a photo of a meal ---------- */
  /** The photo goes to the AI once and is never saved or logged. */
  app.post('/api/plate', async (req): Promise<{ foods: PlateFood[] }> => {
    const u = requireUser(req)
    const image = readImage(req.body, LIMITS.plateMaxBytes)
    if (!aiReady()) throw notFound('The meal photo reader')
    limit(`plate:${u.id}`, LIMITS.platesPerDay, 864e5, `You can have ${LIMITS.platesPerDay} meal photos read in a day. You can still search or scan.`)
    return { foods: await readPlate(image.toString('base64'), u.id) }
  })

  /* ---------- food pictures ---------- */
  /** Looks for pictures on Open Food Facts for foods that were just shown. Answers with the ones we know now. */
  app.post('/api/photos/find', async (req): Promise<{ photos: Record<string, FoodPhoto> }> => {
    const u = requireUser(req)
    limit(`photofind:${u.id}`, 40, 6e5)
    const { gtins } = parse(z.object({ gtins: z.array(z.string().regex(/^\d{14}$/)).min(1).max(40) }), req.body)
    const list = [...new Set(gtins)]
    await findOffPhotos(list)
    const foods = await withPhotos(list.map((gtin) => ({ ref: `off:${gtin}`, gtin, source: 'off' }) as any))
    return { photos: Object.fromEntries(foods.filter((f) => f.photo).map((f) => [f.gtin, f.photo])) }
  })

  app.put('/api/foods/:ref/photo', async (req): Promise<{ photo: FoodPhoto }> => {
    const u = requireUser(req)
    const { ref } = parse(refParam, req.params)
    const image = readImage(req.body)
    const { key } = await keyFor(u, ref)
    if (!u.isAdmin) limit(`photo:${u.id}`, LIMITS.photosPerHour, 36e5)
    if (!(await photoRoom())) throw new HttpError(507, 'full', 'There is no room for more photos right now.')
    return { photo: await saveUserPhoto(key, image, u.id) }
  })

  /** Like fixing a shared product, anyone can take a wrong photo away. */
  app.delete('/api/foods/:ref/photo', async (req) => {
    const u = requireUser(req)
    const { ref } = parse(refParam, req.params)
    if (!u.isAdmin) limit(`photo:${u.id}`, LIMITS.photosPerHour, 36e5)
    const { food, key } = await keyFor(u, ref)
    await deleteUserPhoto(key)
    return { photo: (await withPhotos([food]))[0]!.photo ?? null }
  })

  app.get('/api/photos/:key', async (req, reply) => {
    const u = requireUser(req)
    const { key } = parse(z.object({ key: z.string().regex(PHOTO_KEY) }), req.params)
    if (key.startsWith('mine:')) {
      const [own] = await db.select({ id: s.privateFoods.id }).from(s.privateFoods).where(and(eq(s.privateFoods.id, key.slice(5)), eq(s.privateFoods.userId, u.id)))
      if (!own) throw notFound('That photo')
    }
    const [row] = await db.select({ image: s.userPhotos.image }).from(s.userPhotos).where(eq(s.userPhotos.key, key))
    if (!row) throw notFound('That photo')
    return sendImage(reply, row.image)
  })
}
