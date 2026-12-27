import { motion } from 'motion/react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { barcodeProblem, displayBarcode, normalizeBarcode } from '@shared/barcode.ts'
import { APP_NAME } from '@shared/config.ts'
import type { Food } from '@shared/nutrition.ts'
import type { LookupResult } from '@shared/types.ts'
import { ApiError, get, post } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { PEEK_EDGE } from '../chip/scenes.ts'
import { VIEW } from '../chip/ChipSvg.tsx'
import { findSavedByBarcode, qc, remember, useActive } from '../data.ts'
import { TargetNote } from '../food.tsx'
import { closeCamera, isInstalled, isIos, openCamera } from '../scan/camera.ts'
import { getDetector, readPhoto } from '../scan/reader.ts'
import { buzz, pop } from '../sound.ts'
import { spring } from '../motion.ts'
import { Alert, Button, Card, Empty, ErrorState, Field, H2, IconButton, Input, LinkButton, Loading, Page } from '../ui.tsx'
import { Icon } from '../icons.tsx'

type State =
  | { at: 'camera' }
  | { at: 'looking'; code: string }
  | { at: 'missing'; gtin: string }
  | { at: 'trouble'; code: string; format?: string; error: unknown }

/** Asks our server first. If the server is limited, this browser asks Open Food Facts once. */
async function lookup(code: string, format?: string): Promise<LookupResult> {
  const f = format ? `format=${encodeURIComponent(format)}` : ''
  const r = await get<LookupResult & { fetchUrl?: string }>(`/api/lookup/${code}?${f}`)
  if (r.status !== 'try_browser') return r
  try {
    const res = await fetch(r.fetchUrl!, { signal: AbortSignal.timeout(9000), credentials: 'omit' })
    const j = await res.json().catch(() => null)
    if (res.ok && j?.product) {
      const out = await post<LookupResult>('/api/foods/off-result', { gtin: r.gtin, product: { ...j.product, code: j.product.code ?? j.code } })
      if (out.status === 'found') return out
    }
  } catch {}
  // The server goes on with the last source and gives the final answer.
  return get(`/api/lookup/${code}?${f}&browserTried=1`)
}

export function Scan() {
  const [params, setParams] = useSearchParams()
  const [state, setState] = useState<State>({ at: 'camera' })
  const [typing, setTyping] = useState('')
  const [bad, setBad] = useState('')
  const [reading, setReading] = useState(false)
  const nav = useNavigate()
  const person = useActive()
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const open = useCallback(
    (f: Food) => {
      remember(f)
      void qc.prefetchQuery({ queryKey: ['food', f.ref, person.id], queryFn: () => get(`/api/foods/${f.ref}?personId=${person.id}`) })
      nav(`/food/${f.ref}`)
    },
    [nav, person.id],
  )
  const find = useCallback(
    async (code: string, format?: string) => {
      const n = normalizeBarcode(code, format)
      if (!n.ok) {
        setBad(barcodeProblem(n))
        return
      }
      setBad('')
      setState({ at: 'looking', code })
      try {
        const r = await lookup(n.gtin === code ? code : displayBarcode(n.gtin), undefined)
        if (!alive.current) return
        if (r.status === 'found') open(r.food)
        else if (r.status === 'not_found') setState({ at: 'missing', gtin: r.gtin })
        else setState({ at: 'trouble', code, format, error: new ApiError(503, 'source_down', 'The food databases did not answer, so we do not know yet if this product is listed.') })
      } catch (e) {
        if (!alive.current) return
        const saved = e instanceof ApiError && e.offline && findSavedByBarcode(n.gtin)
        if (saved) open(saved)
        else setState({ at: 'trouble', code, format, error: e })
      }
    },
    [open],
  )
  const asked = params.get('code')
  useEffect(() => {
    if (!asked) return
    setParams({}, { replace: true })
    void find(asked)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked])

  const onPhoto = async (file: File | undefined) => {
    if (!file) return
    setReading(true)
    setBad('')
    try {
      const r = await readPhoto(file)
      if (r) await find(r.code, r.format)
      else setBad('We could not find a barcode in that photo. Try one that is closer, flat, and bright.')
    } catch {
      setBad('That photo could not be opened. Try another one, or type the numbers.')
    }
    setReading(false)
  }
  const again = () => setState({ at: 'camera' })

  return (
    <Page title="Scan" back={() => nav('/')} wide>
      <TargetNote />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          {state.at === 'camera' && <Camera onFound={(c, f) => void find(c, f)} />}
          {state.at === 'looking' && (
            <Card className="grid min-h-80 place-items-center text-center">
              <div className="grid place-items-center gap-1">
                <Chip scene="cheer" size={190} />
                <p className="num text-[21px]">Got it!</p>
                <p className="text-dim font-semibold tabular-nums">{state.code}</p>
              </div>
              <Loading small text="Looking it up..." />
            </Card>
          )}
          {state.at === 'missing' && (
            <Card>
              <Empty scene="shrug" size={200} title="This one is new to us">
                <p className="tabular-nums">{displayBarcode(state.gtin)}</p>
                <p>Add it once, and it works for everyone after that.</p>
                <div className="mt-4 grid gap-2">
                  <LinkButton to={`/add?barcode=${displayBarcode(state.gtin)}`} icon="plus" className="min-h-13 text-[18px]">
                    Add this product
                  </LinkButton>
                  <Button look="soft" icon="scan" onClick={again}>
                    Scan another
                  </Button>
                </div>
              </Empty>
            </Card>
          )}
          {state.at === 'trouble' && (
            <Card>
              <ErrorState error={state.error} retry={() => void find(state.code, state.format)} />
              <div className="grid grid-cols-2 gap-2">
                <LinkButton small look="plain" to="/quick">
                  Quick add
                </LinkButton>
                <LinkButton small look="plain" to={`/add?barcode=${state.code}`}>
                  Add product
                </LinkButton>
                <Button small look="plain" className="col-span-2" onClick={again}>
                  Scan another
                </Button>
              </div>
            </Card>
          )}
        </div>
        <Card className="grid gap-4">
          <H2>Other ways</H2>
          {bad && <Alert>{bad}</Alert>}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (typing.trim()) void find(typing.replace(/\s/g, ''))
            }}
          >
            <Field label="Type the numbers under the barcode">
              <div className="flex gap-2">
                <Input inputMode="numeric" autoComplete="off" value={typing} maxLength={20} onChange={(e) => setTyping(e.target.value.replace(/[^\d ]/g, ''))} className="min-w-0 flex-1 text-[17px] tabular-nums" />
                <Button type="submit" disabled={typing.replace(/\s/g, '').length < 6} small>
                  Find
                </Button>
              </div>
            </Field>
          </form>
          <label className="bg-brand-soft text-brand-text has-focus-visible:outline-brand-text flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl px-5 font-bold has-focus-visible:outline-3">
            <Icon name="photo" />
            {reading ? 'Reading the photo...' : 'Use a photo of the barcode'}
            <input type="file" accept="image/*" className="sr-only" disabled={reading} onChange={(e) => (void onPhoto(e.target.files?.[0]), (e.target.value = ''))} />
          </label>
          {isIos() && <AskingTip />}
        </Card>
      </div>
    </Page>
  )
}

/** Only on iPhones, which forget the answer. */
function AskingTip() {
  return (
    <details className="text-[15px]">
      <summary className="text-brand-text flex min-h-11 cursor-pointer items-center font-bold">Does it keep asking for the camera?</summary>
      {isInstalled() ? (
        <div className="text-dim grid gap-2 font-semibold">
          <p>An iPhone asks once each time you open an app from the home screen. After you tap Allow, it should not ask again until you close the app.</p>
          <p>To stop it, open the Settings app, then Apps, Safari, Camera, and pick Allow. This lets every website use the camera without asking, so only do it if you are fine with that.</p>
        </div>
      ) : (
        <ol className="text-dim list-decimal pl-5 font-semibold">
          <li>Tap the button next to the web address.</li>
          <li>Tap Website Settings. It can be under the three dots.</li>
          <li>Set Camera to Allow.</li>
        </ol>
      )}
    </details>
  )
}

const PEEK = 128
function Camera({ onFound }: { onFound: (code: string, format: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const track = useRef<MediaStreamTrack | null>(null)
  const [problem, setProblem] = useState<'denied' | 'none' | 'busy' | 'insecure' | 'reader' | null>(null)
  const [ready, setReady] = useState(false)
  const [torch, setTorch] = useState<boolean | null>(null)
  const [round, setRound] = useState(0)
  const found = useRef(onFound)
  found.current = onFound

  useEffect(() => {
    let stream: MediaStream | null = null
    let over = false
    let timer: ReturnType<typeof setTimeout>
    const stop = () => {
      if (stream) closeCamera(stream)
      stream = null
      track.current = null
      if (video.current) video.current.srcObject = null
    }
    const run = async () => {
      setProblem(null)
      setReady(false)
      setTorch(null)
      if (!navigator.mediaDevices?.getUserMedia) return setProblem(window.isSecureContext ? 'none' : 'insecure')
      const reader = getDetector()
      reader.catch(() => {})
      try {
        stream = await openCamera()
      } catch (e: any) {
        if (!over) setProblem(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : e?.name === 'NotReadableError' ? 'busy' : 'none')
        return
      }
      // The screen may be gone by the time the person taps Allow.
      if (over) return stop()
      const el = video.current!
      el.srcObject = stream
      await el.play().catch(() => {})
      const t = (track.current = stream.getVideoTracks()[0]!)
      const can: any = t.getCapabilities?.() ?? {}
      if (can.torch) setTorch(false)
      if (Array.isArray(can.focusMode) && can.focusMode.includes('continuous')) void t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] }).catch(() => {})
      let d: Awaited<ReturnType<typeof getDetector>>
      try {
        d = await reader
      } catch {
        if (!over) setProblem('reader')
        return stop()
      }
      if (over) return
      setReady(true)
      let last = ''
      let fails = 0
      const look = async () => {
        if (over) return
        if (!document.hidden && el.readyState >= 2) {
          try {
            const r = (await d.detect(el)).find((x) => normalizeBarcode(x.rawValue, x.format).ok)
            fails = 0
            if (over) return
            // The same code has to show up twice in a row, so a blurry frame cannot fool it.
            if (r && r.rawValue === last) {
              over = true
              buzz(60)
              pop()
              stop()
              found.current(r.rawValue, r.format)
              return
            }
            last = r?.rawValue ?? last
          } catch {
            // Some phones have a built in reader that never works. Ours takes over then.
            if (++fails === 5) d = await getDetector(true).catch(() => d)
          }
        }
        timer = setTimeout(look, 110)
      }
      void look()
    }
    void run()
    // The camera also turns off when the phone is locked or the app is in the background.
    const hide = () => {
      if (document.hidden) {
        over = true
        clearTimeout(timer)
        stop()
      } else setRound((r) => r + 1)
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      over = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', hide)
      stop()
    }
  }, [round])

  if (problem) return <CameraHelp problem={problem} retry={() => setRound((r) => r + 1)} />
  const h = (PEEK / VIEW.w) * VIEW.h
  const edge = ((PEEK_EDGE + 14 - VIEW.y) / VIEW.h) * h
  return (
    <div data-camera={ready ? 'ready' : 'starting'}>
      {/* Chip looks over the top of the frame. */}
      <div className="relative z-10 mx-auto overflow-hidden" style={{ width: PEEK + 40, height: edge, marginBottom: -((14 / VIEW.h) * h) - 3 }}>
        <Chip scene="peek" size={PEEK} className="mx-auto" />
      </div>
      <motion.div initial={{ scale: 0.96 }} animate={{ scale: 1 }} transition={spring.soft} className="relative aspect-[4/5] max-h-[56dvh] w-full overflow-hidden rounded-[20px] border-[3px] border-brand bg-[#1a0f28] sm:aspect-video">
        <video ref={video} muted playsInline aria-label="Camera view" className="size-full object-cover" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="h-[36%] w-[80%] rounded-3xl border-4 border-white/90 shadow-[0_0_0_999px_rgb(26_15_40/0.42)]" />
        </div>
        <p role="status" className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-[#1a0f28]/80 px-4 py-2 text-center font-bold text-white">
          {ready ? 'Hold the barcode inside the frame' : 'Starting the camera...'}
        </p>
        {torch !== null && (
          <IconButton
            icon="torch"
            label={torch ? 'Turn the light off' : 'Turn the light on'}
            aria-pressed={torch}
            className={`absolute top-3 right-3 ${torch ? 'bg-chip text-[#2b1b3d]' : 'bg-white/90 text-[#2b1b3d]'}`}
            onClick={() => {
              const on = !torch
              track.current?.applyConstraints({ advanced: [{ torch: on } as any] }).then(
                () => setTorch(on),
                () => setTorch(null),
              )
            }}
          />
        )}
      </motion.div>
    </div>
  )
}

function CameraHelp({ problem, retry }: { problem: string; retry: () => void }) {
  const ios = isIos()
  const android = /android/i.test(navigator.userAgent)
  const text: Record<string, [string, ReactNode]> = {
    denied: [
      'The camera is turned off for this app',
      ios ? (
        <ol className="list-decimal pl-5 text-left">
          <li>Open the Settings app on your phone.</li>
          <li>If you added {APP_NAME} to your home screen, look for it in the list of apps. If not, open Apps, then Safari, then Camera.</li>
          <li>Set the camera to Allow or Ask, then come back and tap Try again.</li>
        </ol>
      ) : android ? (
        <ol className="list-decimal pl-5 text-left">
          <li>Tap the icon to the left of the web address, or hold the app icon and tap App info.</li>
          <li>Tap Permissions, then Camera, then Allow.</li>
          <li>Come back and tap Try again.</li>
        </ol>
      ) : (
        <p>Click the icon to the left of the web address, set Camera to Allow, then try again.</p>
      ),
    ],
    none: ['We could not find a camera', <p key="n">You can type the numbers or use a photo instead.</p>],
    busy: ['Another app is using the camera', <p key="b">Close it and try again. You can also type the numbers or use a photo.</p>],
    insecure: ['The camera needs a secure address', <p key="i">Open the app with an address that starts with https.</p>],
    reader: ['The barcode reader did not load', <p key="r">Check your connection and try again. You can also type the numbers.</p>],
  }
  const [title, body] = text[problem]!
  return (
    <Card data-camera="off">
      <Empty scene={problem === 'denied' ? 'thinking' : 'lost'} size={150} title={title}>
        {body}
        <Button look="soft" icon="refresh" className="mt-4" onClick={retry}>
          Try again
        </Button>
      </Empty>
    </Card>
  )
}
