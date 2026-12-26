import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { clearAllLimits } from '../../server/lib/limits.ts'
import { normalizeBarcode } from '../../shared/barcode.ts'
import { type App, entry, fakeServices, food, makeApp, newUpc, signUp } from '../helpers.ts'

let app: App
let fake: Awaited<ReturnType<typeof fakeServices>>
beforeAll(async () => {
  app = await makeApp()
  fake = await fakeServices()
})
afterAll(async () => {
  await app.close()
  fake.close()
})
beforeEach(() => {
  clearAllLimits()
  fake.reset()
})
const gtinOf = (upc: string) => (normalizeBarcode(upc) as { gtin: string }).gtin
const jpeg = (size = 400) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 7)]).toString('base64')
const pic = (code: string) => `https://images.openfoodfacts.org/images/products/${code}/front_en.3.400.jpg`
const product = (code: string, more = {}) => ({ code, product_name: 'Photo Cookies', nutriments: { 'energy-kcal_100g': 500, fat_100g: 20, 'saturated-fat_100g': 5, carbohydrates_100g: 60, sugars_100g: 30, proteins_100g: 6, salt_100g: 1 }, ...more })

describe('photos from Open Food Facts', () => {
  it('keeps the picture link that comes with a product', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    fake.state.off = () => ({ json: { status: 'success', product: product(upc, { image_front_url: pic(upc) }) } })
    const r = await c.ok(c.get(`/api/lookup/${upc}`))
    expect(r.food.photo).toEqual({ url: pic(upc), from: 'off' })
    const again = await c.ok(c.get(`/api/foods/${r.food.ref}`))
    expect(again.food.photo.from).toBe('off')
  })

  it('never keeps a link to another site', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    fake.state.off = () => ({ json: { status: 'success', product: product(upc, { image_front_url: 'https://evil.example/x.jpg' }) } })
    const r = await c.ok(c.get(`/api/lookup/${upc}`))
    expect(r.food.photo).toBeNull()
  })

  it('finds pictures for many barcodes with one request and remembers the answer', async () => {
    const c = await signUp(app)
    const a = newUpc()
    const b = newUpc()
    fake.state.off = () => ({ json: { products: [{ code: a, image_front_url: pic(a) }] } })
    const r = await c.ok(c.post('/api/photos/find', { gtins: [gtinOf(a), gtinOf(b)] }))
    expect(r.photos).toEqual({ [gtinOf(a)]: { url: pic(a), from: 'off' } })
    expect(fake.state.offCalls.length).toBe(1)
    expect(fake.state.offCalls[0]!.url).toContain('/api/v2/search')
    await c.ok(c.post('/api/photos/find', { gtins: [gtinOf(a), gtinOf(b)] }))
    expect(fake.state.offCalls.length).toBe(1)
  })

  it('asks again later when Open Food Facts could not be reached', async () => {
    const c = await signUp(app)
    const a = newUpc()
    fake.state.off = () => ({ status: 500 })
    expect((await c.ok(c.post('/api/photos/find', { gtins: [gtinOf(a)] }))).photos).toEqual({})
    fake.state.off = () => ({ json: { products: [{ code: a, image_front_url: pic(a) }] } })
    expect((await c.ok(c.post('/api/photos/find', { gtins: [gtinOf(a)] }))).photos[gtinOf(a)].from).toBe('off')
  })
})

describe('photos from people', () => {
  const make = async (c: Awaited<ReturnType<typeof signUp>>, scope: 'everyone' | 'mine', barcode: string | null) => (await c.ok(c.post('/api/foods', { scope, barcode, data: food() }))).ref as string

  it('saves a photo that everyone can see, change and remove', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const upc = newUpc()
    const ref = await make(a, 'everyone', upc)
    const { photo } = await a.ok(a.put(`/api/foods/${ref}/photo`, { image: jpeg() }))
    expect(photo.from).toBe('user')
    expect(photo.url).toContain(`/api/photos/gtin:${gtinOf(upc)}`)
    const seen = await b.raw('GET', photo.url)
    expect(seen.status).toBe(200)
    expect(seen.headers['content-type']).toBe('image/jpeg')
    expect(seen.headers['cache-control']).toContain('immutable')
    expect((await b.ok(b.get(`/api/foods/search?q=test chips`))).foods.find((f: any) => f.ref === ref).photo.url).toBe(photo.url)
    expect((await b.ok(b.del(`/api/foods/${ref}/photo`))).photo).toBeNull()
    expect((await a.raw('GET', photo.url)).status).toBe(404)
  })

  it('needs a login to see a photo', async () => {
    const a = await signUp(app)
    const ref = await make(a, 'everyone', newUpc())
    const { photo } = await a.ok(a.put(`/api/foods/${ref}/photo`, { image: jpeg() }))
    expect((await app.inject({ method: 'GET', url: photo.url })).statusCode).toBe(401)
  })

  it('keeps the photo of a private food to its owner', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const ref = await make(a, 'mine', null)
    const { photo } = await a.ok(a.put(`/api/foods/${ref}/photo`, { image: jpeg() }))
    expect(photo.url).toContain(`/api/photos/${ref}`)
    expect((await a.raw('GET', photo.url)).status).toBe(200)
    expect((await b.raw('GET', photo.url)).status).toBe(404)
    expect((await b.put(`/api/foods/${ref}/photo`, { image: jpeg() })).status).toBe(404)
    expect((await b.del(`/api/foods/${ref}/photo`)).status).toBe(404)
  })

  it('turns away files that are too big or are not a JPEG', async () => {
    const a = await signUp(app)
    const ref = await make(a, 'everyone', newUpc())
    expect((await a.put(`/api/foods/${ref}/photo`, { image: jpeg(70_000) })).status).toBe(400)
    expect((await a.put(`/api/foods/${ref}/photo`, { image: Buffer.from('<svg onload="x"></svg>'.repeat(20)).toString('base64') })).status).toBe(400)
    expect((await a.put(`/api/foods/${ref}/photo`, { image: 'not base64!' })).status).toBe(400)
  })

  it('shows a photo from a person before the one from Open Food Facts', async () => {
    const a = await signUp(app)
    const upc = newUpc()
    fake.state.off = () => ({ json: { status: 'success', product: product(upc, { image_front_url: pic(upc) }) } })
    const r = await a.ok(a.get(`/api/lookup/${upc}`))
    await a.ok(a.put(`/api/foods/${r.food.ref}/photo`, { image: jpeg() }))
    expect((await a.ok(a.get(`/api/foods/${r.food.ref}`))).food.photo.from).toBe('user')
    expect((await a.ok(a.del(`/api/foods/${r.food.ref}/photo`))).photo.from).toBe('off')
  })

  it('shows the picture next to diary entries', async () => {
    const c = await signUp(app)
    const upc = newUpc()
    fake.state.off = () => ({ json: { status: 'success', product: product(upc, { image_front_url: pic(upc) }) } })
    const { food: f } = await c.ok(c.get(`/api/lookup/${upc}`))
    const mine = await make(c, 'mine', null)
    await c.ok(c.put(`/api/foods/${mine}/photo`, { image: jpeg() }))
    const other = await signUp(app)
    const date = '2026-12-21'
    await c.ok(c.post(`/api/people/${c.personId}/entries`, { entries: [entry({ date, ref: f.ref }), entry({ date, ref: mine }), entry({ date })] }))
    const day = await c.ok(c.get(`/api/people/${c.personId}/day/${date}`))
    expect(day.entries.map((e: any) => e.photo?.from ?? null)).toEqual(['off', 'user', null])
    // Someone else who logged the same private ref never gets its picture.
    await other.ok(other.post(`/api/people/${other.personId}/entries`, { entries: [entry({ date, ref: mine })] }))
    const theirs = await other.ok(other.get(`/api/people/${other.personId}/day/${date}`))
    expect(theirs.entries[0].photo).toBeNull()
  })

  it('stops after too many photos in an hour', async () => {
    const a = await signUp(app)
    const ref = await make(a, 'everyone', newUpc())
    for (let i = 0; i < 20; i++) await a.ok(a.put(`/api/foods/${ref}/photo`, { image: jpeg() }))
    expect((await a.put(`/api/foods/${ref}/photo`, { image: jpeg() })).status).toBe(429)
  })
})

describe('profile pictures', () => {
  it('can be set, changed, and removed, and only family sees it', async () => {
    const a = await signUp(app)
    const b = await signUp(app)
    const url = `/api/people/${a.personId}/photo`
    const mine = async () => (await a.ok(a.get('/api/me'))).person.photo
    expect(await mine()).toBeNull()
    const { photo } = await a.ok(a.put(url, { image: jpeg() }))
    expect(await mine()).toBe(photo)
    const seen = await a.raw('GET', photo)
    expect([seen.status, seen.headers['content-type']]).toEqual([200, 'image/jpeg'])
    // Strangers cannot see it, change it, or take it away.
    expect((await b.raw('GET', photo)).status).toBe(404)
    expect((await b.put(url, { image: jpeg() })).status).toBe(404)
    expect((await b.del(url)).status).toBe(404)
    // Family can see it, but not change it.
    const f = await a.ok(a.post('/api/families', { name: 'Home' }))
    const { code } = await a.ok(a.post(`/api/families/${f.id}/invites`, {}))
    await b.ok(b.post(`/api/invites/${code}/join`, {}))
    expect((await b.raw('GET', photo)).status).toBe(200)
    expect((await b.put(url, { image: jpeg() })).status).toBe(403)
    expect((await b.ok(b.get(`/api/families/${f.id}`))).members.find((m: any) => m.personId === a.personId).photo).toBe(photo)
    await a.ok(a.del(url))
    expect(await mine()).toBeNull()
    expect((await a.raw('GET', photo)).status).toBe(404)
  })
  it('turns away files that are not a JPEG', async () => {
    const c = await signUp(app)
    expect((await c.put(`/api/people/${c.personId}/photo`, { image: Buffer.alloc(500, 1).toString('base64') })).status).toBe(400)
  })
})
