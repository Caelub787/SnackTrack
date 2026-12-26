import { type PointerEvent, useEffect, useRef, useState } from 'react'
import type { Person } from '@shared/types.ts'
import { del, errorText, put } from './api.ts'
import { useRefresh } from './data.ts'
import { Icon } from './icons.tsx'
import { toBase64 } from './photo.tsx'
import { Alert, Avatar, Button, Sheet } from './ui.tsx'

/** Saved pictures are this many pixels on each side. */
const SIDE = 320
const MAX_BYTES = 60_000

/** The picture in Settings. Tap it to add, change, or remove it. */
export function ProfilePhoto({ p, name }: { p: Person; name: string }) {
  const refresh = useRefresh()
  const input = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const finger = useRef<{ id: number; x: number; y: number } | null>(null)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<ImageBitmap | null>(null)
  const [zoom, setZoom] = useState(1)
  // Where the middle of the square sits on the picture, from 0 to 1.
  const [at, setAt] = useState({ x: 0.5, y: 0.5 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // The part of the picture that is inside the square, never past its edges.
  const view = (b: ImageBitmap, z: number, pos: { x: number; y: number }) => {
    const side = Math.min(b.width, b.height) / z
    const fit = (v: number, full: number) => Math.min(1 - side / 2 / full, Math.max(side / 2 / full, v))
    return { side, x: fit(pos.x, b.width), y: fit(pos.y, b.height) }
  }
  useEffect(() => {
    const g = canvas.current?.getContext('2d')
    if (!g || !picked) return
    const v = view(picked, zoom, at)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, SIDE, SIDE)
    g.imageSmoothingQuality = 'high'
    g.drawImage(picked, v.x * picked.width - v.side / 2, v.y * picked.height - v.side / 2, v.side, v.side, 0, 0, SIDE, SIDE)
  }, [picked, zoom, at])

  const close = () => {
    setOpen(false)
    setPicked(null)
    setError('')
  }
  const pick = async (file?: File) => {
    if (!file) return
    setError('')
    try {
      setPicked(await createImageBitmap(file, { imageOrientation: 'from-image' }))
      setZoom(1)
      setAt({ x: 0.5, y: 0.5 })
    } catch {
      setError('That photo could not be used. Please try another one.')
    }
  }
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const was = finger.current
    if (!picked || !was || was.id !== e.pointerId) return
    const v = view(picked, zoom, at)
    const k = v.side / e.currentTarget.clientWidth
    const next = view(picked, zoom, { x: v.x - ((e.clientX - was.x) * k) / picked.width, y: v.y - ((e.clientY - was.y) * k) / picked.height })
    setAt({ x: next.x, y: next.y })
    finger.current = { id: was.id, x: e.clientX, y: e.clientY }
  }
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await job()
      await refresh('me', 'family', 'food')
      close()
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  const save = () =>
    run(async () => {
      for (const quality of [0.85, 0.7, 0.5, 0.3]) {
        const blob = await new Promise<Blob | null>((ok) => canvas.current!.toBlob(ok, 'image/jpeg', quality))
        if (blob && blob.size <= MAX_BYTES) return put(`/api/people/${p.id}/photo`, { image: await toBase64(blob) })
      }
      throw new Error('too big')
    })
  return (
    <>
      <button type="button" aria-label={p.photo ? 'Change the profile picture' : 'Add a profile picture'} onClick={() => setOpen(true)} className="relative shrink-0 rounded-[36%]">
        <Avatar name={name || '?'} color={p.color} photo={p.photo} size={64} />
        <span className="border-line absolute -right-1.5 -bottom-1.5 grid size-7 place-items-center rounded-full border bg-card text-brand-text">
          <Icon name="photo" size={16} />
        </span>
      </button>
      <input ref={input} type="file" accept="image/*" hidden data-profile-input onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
      <Sheet open={open} onClose={close} title={picked ? 'Move it into place' : 'Profile picture'}>
        <div className="grid justify-items-center gap-4">
          {picked ? (
            <>
              <canvas
                ref={canvas}
                width={SIDE}
                height={SIDE}
                role="img"
                aria-label="How the picture will look"
                className="aspect-square w-full max-w-[280px] cursor-grab touch-none rounded-[36%] active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  finger.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
                }}
                onPointerUp={() => (finger.current = null)}
                onPointerCancel={() => (finger.current = null)}
                onPointerMove={move}
              />
              <label className="block w-full max-w-[280px] font-bold">
                Zoom
                <input type="range" min={1} max={4} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="mt-1 block h-11 w-full accent-[var(--brand)]" />
              </label>
              <p className="text-dim text-center font-semibold">Drag the picture to move it.</p>
            </>
          ) : (
            <>
              <Avatar name={name || '?'} color={p.color} photo={p.photo} size={160} />
              <p className="text-dim text-center font-semibold">Only you and {p.managed ? 'their' : 'your'} family can see this.</p>
            </>
          )}
          {error && <Alert>{error}</Alert>}
          <div className="grid w-full gap-3">
            {picked && (
              <Button wide busy={busy} onClick={() => void save()}>
                Save picture
              </Button>
            )}
            <Button wide look={picked ? 'plain' : 'main'} icon="photo" disabled={busy} onClick={() => input.current?.click()}>
              {picked ? 'Pick another one' : 'Take or pick a photo'}
            </Button>
            {!picked && p.photo && (
              <Button wide look="danger" icon="trash" busy={busy} onClick={() => void run(() => del(`/api/people/${p.id}/photo`))}>
                Remove the picture
              </Button>
            )}
          </div>
        </div>
      </Sheet>
    </>
  )
}
