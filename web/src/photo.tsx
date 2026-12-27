import { type ChangeEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Food, FoodPhoto } from '@shared/nutrition.ts'
import { del, errorText, post, put } from './api.ts'
import { qc } from './data.ts'
import { Icon } from './icons.tsx'
import { Button, cx, Sheet, toast } from './ui.tsx'

/* Pictures that were found or changed after a list was loaded. They win over what the list said. */
const later = new Map<string, FoodPhoto | null>()
const asked = new Set<string>()
const watchers = new Set<() => void>()
let version = 0
const idOf = (f: Pick<Food, 'gtin' | 'ref'>) => f.gtin ?? f.ref
function setLater(id: string, p: FoodPhoto | null) {
  later.set(id, p)
  version++
  watchers.forEach((w) => w())
}
const watch = (w: () => void) => (watchers.add(w), () => void watchers.delete(w))
/** What each food showed last, so a diary entry made a moment ago has its picture right away. */
const byRef = new Map<string, FoodPhoto | null>()
export function usePhoto(food: Food): FoodPhoto | null {
  useSyncExternalStore(watch, () => version)
  const id = idOf(food)
  const photo = later.has(id) ? later.get(id)! : (food.photo ?? null)
  byRef.set(food.ref, photo)
  return photo
}

/** Asks Open Food Facts once for the pictures of the products on screen that have none yet. */
export function useFindPhotos(foods: Food[] | undefined) {
  const need = (foods ?? []).filter((f) => f.gtin && !f.photo && f.source !== 'recipe' && !asked.has(f.gtin)).map((f) => f.gtin!)
  const key = need.join()
  useEffect(() => {
    if (!key) return
    const gtins = key.split(',').slice(0, 40)
    gtins.forEach((g) => asked.add(g))
    post<{ photos: Record<string, FoodPhoto> }>('/api/photos/find', { gtins })
      .then((r) => Object.entries(r.photos).forEach(([g, p]) => !later.has(g) && setLater(g, p)))
      .catch(() => gtins.forEach((g) => asked.delete(g)))
  }, [key])
}

/** Open Food Facts keeps a small copy next to each picture. */
const small = (p: FoodPhoto) => (p.from === 'off' ? p.url.replace(/\.400\.jpg$/, '.200.jpg') : p.url)

export const Thumb = ({ food, size }: { food: Food; size?: number }) => <PhotoTile photo={usePhoto(food)} size={size} />
/** The picture next to a diary entry. */
export function EntryThumb({ photo, foodRef, size }: { photo?: FoodPhoto | null; foodRef: string | null; size?: number }) {
  useSyncExternalStore(watch, () => version)
  return <PhotoTile photo={photo ?? (foodRef ? byRef.get(foodRef) : null) ?? null} size={size} />
}
function PhotoTile({ photo, size = 46 }: { photo: FoodPhoto | null; size?: number }) {
  const [bad, setBad] = useState('')
  const show = photo && bad !== photo.url
  return (
    <span aria-hidden="true" className="bg-soft text-dim grid shrink-0 place-items-center overflow-hidden rounded-xl" style={{ width: size, height: size }}>
      {show ? <img src={size > 100 ? photo.url : small(photo)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setBad(photo.url)} /> : <Icon name="food" size={size * 0.5} />}
    </span>
  )
}

const MAX_BYTES = 60_000
export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
/** Makes a picture small enough to keep, as a JPEG. This also drops where and when it was taken. */
export async function shrinkPhoto(file: Blob, sizes: readonly (readonly [number, number])[] = [[480, 0.78], [480, 0.6], [400, 0.5], [320, 0.45], [240, 0.4]], max = MAX_BYTES): Promise<string> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  for (const [side, quality] of sizes) {
    const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bitmap.width * k))
    c.height = Math.max(1, Math.round(bitmap.height * k))
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(bitmap, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', quality))
    if (blob && blob.size <= max) {
      return toBase64(blob)
    }
  }
  throw new Error('too big')
}

/**
 * Take a new photo, or pick one. Android only shows saved photos unless the camera is asked for by
 * itself, so phones get a button for each. A computer has one button.
 */
export function PhotoButtons({ onPick, name, facing = 'environment', busy, quiet }: { onPick: (f?: File) => void; name: string; facing?: 'environment' | 'user'; busy?: boolean; /** Another button is the main one. */ quiet?: boolean }) {
  const camera = useRef<HTMLInputElement>(null)
  const saved = useRef<HTMLInputElement>(null)
  const phone = matchMedia('(pointer: coarse)').matches
  const field = { type: 'file', accept: 'image/*', hidden: true, onChange: (e: ChangeEvent<HTMLInputElement>) => (onPick(e.target.files?.[0]), void (e.target.value = '')) }
  return (
    <div className={cx('grid w-full gap-2', phone && 'grid-cols-2')}>
      {phone && (
        <>
          <input ref={camera} {...field} capture={facing} data-camera-input={name} />
          <Button look={quiet ? 'soft' : 'main'} icon="photo" busy={busy} className="px-2" onClick={() => camera.current?.click()}>
            Take a photo
          </Button>
        </>
      )}
      <input ref={saved} {...field} data-pick-input={name} />
      <Button look={quiet ? 'plain' : phone ? 'soft' : 'main'} icon={phone ? undefined : 'photo'} busy={!phone && busy} disabled={busy} className="px-2" onClick={() => saved.current?.click()}>
        Pick a photo
      </Button>
    </div>
  )
}

/** The picture on a food's page. Tap it to see it big, or to add one when there is none. */
export function PhotoBox({ food }: { food: Food }) {
  const photo = usePhoto(food)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  useFindPhotos([food])
  if (food.source === 'recipe') return null
  const onlyMe = food.source === 'mine' && !food.gtin
  const done = (p: FoodPhoto | null, text: string) => {
    setLater(idOf(food), p)
    for (const k of ['search', 'foods', 'food']) void qc.invalidateQueries({ queryKey: [k] })
    toast(text)
    setOpen(false)
  }
  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const image = await shrinkPhoto(file).catch(() => {
        throw new Error('That photo could not be used. Please try another one.')
      })
      const r = await put<{ photo: FoodPhoto }>(`/api/foods/${food.ref}/photo`, { image })
      done(r.photo, 'Photo added')
    } catch (e) {
      toast(e instanceof Error && !('status' in e) ? e.message : errorText(e))
    }
    setBusy(false)
  }
  const remove = async () => {
    setBusy(true)
    try {
      const r = await del<{ photo: FoodPhoto | null }>(`/api/foods/${food.ref}/photo`)
      done(r.photo, 'Photo removed')
    } catch (e) {
      toast(errorText(e))
    }
    setBusy(false)
  }
  return (
    <>
      <button type="button" data-photo={photo?.from ?? 'none'} aria-label={photo ? 'See the photo' : 'Add a photo'} onClick={() => setOpen(true)} className={cx('grid size-[72px] shrink-0 place-items-center overflow-hidden rounded-2xl', photo ? 'bg-soft' : 'text-dim border-line border-2 border-dashed')}>
        {photo ? <img src={photo.url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : <Icon name="photo" size={26} />}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={photo ? 'Photo' : 'Add a photo'}>
        {photo && <img src={photo.url} alt={food.name} referrerPolicy="no-referrer" className="bg-soft mx-auto max-h-[46dvh] w-full rounded-2xl object-contain" />}
        <p className="text-dim mt-3 font-semibold">
          {photo?.from === 'off'
            ? 'This photo is from Open Food Facts. People there share it under a Creative Commons license.'
            : photo
              ? onlyMe
                ? 'Only you see this photo.'
                : 'Someone here added this photo.'
              : onlyMe
                ? 'Take a picture of the food. Only you will see it.'
                : 'Take a picture of the front of the package. Everyone who uses this app will see it, so keep people out of the picture.'}
        </p>
        {photo?.from !== 'off' && (
          <div className="mt-4 grid gap-2">
            <PhotoButtons name="food" busy={busy} onPick={(f) => void pick(f)} />
            {photo && (
              <Button wide look="danger" icon="trash" disabled={busy} onClick={() => void remove()}>
                Remove the photo
              </Button>
            )}
          </div>
        )}
      </Sheet>
    </>
  )
}
