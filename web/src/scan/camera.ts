export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
/** Added to the home screen, so there is no address bar and no website settings. */
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true

const KEEP_MS = 5 * 60_000
let kept: MediaStream | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const stop = (s: MediaStream) => s.getTracks().forEach((t) => t.stop())

/** iPhones can leave a paused camera asleep. Waits a moment for it to send pictures again. */
const awake = (t: MediaStreamTrack) =>
  !t.muted
    ? Promise.resolve(true)
    : new Promise<boolean>((ok) => {
        const give = setTimeout(() => ok(false), 1500)
        t.addEventListener('unmute', () => (clearTimeout(give), ok(true)), { once: true })
      })

export async function openCamera(): Promise<MediaStream> {
  clearTimeout(timer)
  const old = kept
  kept = null
  if (old) {
    const t = old.getVideoTracks()[0]
    if (t?.readyState === 'live') {
      t.enabled = true
      if (await awake(t)) return old
    }
    stop(old)
  }
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
}

/**
 * An iPhone asks for permission each time a camera is opened, so there it is only paused between
 * scans, for a few minutes. Every other phone remembers the answer, so the camera is turned off.
 */
export function closeCamera(s: MediaStream) {
  const t = s.getVideoTracks()[0]
  if (!isIos() || t?.readyState !== 'live') return stop(s)
  if ((t.getSettings?.() as any)?.torch) void t.applyConstraints({ advanced: [{ torch: false } as any] }).catch(() => {})
  t.enabled = false
  if (kept && kept !== s) stop(kept)
  kept = s
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (kept) stop(kept)
    kept = null
  }, KEEP_MS)
}
