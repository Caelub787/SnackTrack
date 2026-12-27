/** Sounds are made in code. They are off unless the person turns them on. */
let on = false
let ctx: AudioContext | null = null
export const setSound = (v: boolean) => (on = v)

export function crunch() {
  if (!on || typeof AudioContext === 'undefined') return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const len = 0.16
    const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    let grain = 0
    for (let i = 0; i < data.length; i++) {
      if (i % 190 === 0) grain = Math.random() ** 2
      data[i] = (Math.random() * 2 - 1) * grain * (1 - i / data.length) ** 1.5
    }
    const src = ctx.createBufferSource()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    src.buffer = buf
    filter.type = 'bandpass'
    filter.frequency.value = 2400
    gain.gain.value = 0.35
    src.connect(filter).connect(gain).connect(ctx.destination)
    src.start()
  } catch {}
}
export function pop() {
  if (!on || typeof AudioContext === 'undefined') return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    const t = ctx.currentTime
    o.frequency.setValueAtTime(320, t)
    o.frequency.exponentialRampToValueAtTime(880, t + 0.09)
    g.gain.setValueAtTime(0.16, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12)
    o.connect(g).connect(ctx.destination)
    o.start(t)
    o.stop(t + 0.13)
  } catch {}
}
export function buzz(ms: number | number[] = 12) {
  try {
    // Browsers refuse this until the page has been touched.
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms)
  } catch {}
}
