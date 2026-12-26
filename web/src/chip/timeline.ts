import { REST, SHOULDER, type Pose } from './rig.ts'

/**
 * Pose to pose animation. A scene is a list of whole poses with times. Between them every
 * number follows one smooth curve, so he flows through the poses instead of stopping at each.
 * A number that holds still across two poses stays perfectly still, with no overshoot.
 *
 * Hands are the exception. They swing around the shoulder like a real arm, by angle and reach,
 * instead of sliding in a straight line. That keeps a hand from ever cutting through the shoulder.
 */
export type Key = [time: number, pose: Pose]
type NumKey = keyof { [K in keyof Pose as Pose[K] extends number ? K : never]: 1 }
const FIELDS = (Object.keys(REST) as (keyof Pose)[]).filter((k) => typeof REST[k] === 'number') as NumKey[]

/** A pose made from the resting pose plus changes. */
export const pose = (...changes: Partial<Pose>[]): Pose => Object.assign({}, REST, ...changes)

/** A hand as an angle around its shoulder and a reach. 0 points out to the side, 90 points down. */
function polar(p: Pose, s: 'L' | 'R'): [number, number] {
  const k = s === 'L' ? -1 : 1
  const x = (p[`h${s}x`] - k * SHOULDER[0]) * k
  const y = p[`h${s}y`] - SHOULDER[1]
  let a = (Math.atan2(y, x) * 180) / Math.PI
  // The cut sits up and in, where a hand almost never goes.
  if (a <= -150) a += 360
  return [a, Math.hypot(x, y)]
}
type Swing = Pose & { aL: number; rL: number; aR: number; rR: number }
const SWING = ['aL', 'rL', 'aR', 'rR'] as const

export function sequence(poses: Key[], loop: boolean): (t: number) => Pose {
  const keys = poses.map(([t, p]): [number, Swing] => {
    const [aL, rL] = polar(p, 'L')
    const [aR, rR] = polar(p, 'R')
    return [t, { ...p, aL, rL, aR, rR }]
  })
  const NUMS = [...FIELDS.filter((f) => !/^h[LR][xy]$/.test(f)), ...SWING]
  const n = keys.length
  const times = keys.map((k) => k[0])
  const dur = times[n - 1]!
  // Slopes at each pose. Zero where the value turns around or rests, so nothing overshoots.
  const slopes: Record<string, number[]> = {}
  for (const f of NUMS) {
    const v = keys.map((k) => k[1][f])
    const m = new Array<number>(n).fill(0)
    for (let i = 0; i < n; i++) {
      let a = i - 1
      let b = i + 1
      let ta = times[a]
      let tb = times[b]
      if (loop && i === 0) { a = n - 2; ta = times[a]! - dur }
      if (loop && i === n - 1) { b = 1; tb = times[b]! + dur }
      if (a < 0 || b >= n || ta === undefined || tb === undefined) continue
      const d0 = (v[i]! - v[a]!) / (times[i]! - ta)
      const d1 = (v[b]! - v[i]!) / (tb - times[i]!)
      if (d0 * d1 <= 0) continue
      // Harmonic mean keeps the curve from swinging past either neighbor.
      m[i] = (2 * d0 * d1) / (d0 + d1)
    }
    slopes[f] = m
  }
  return (t) => {
    let i = 1
    while (i < n - 1 && t >= times[i]!) i++
    const a = keys[i - 1]!
    const b = keys[i]!
    const h = b[0] - a[0]
    const u = Math.max(0, Math.min(1, (t - a[0]) / h))
    const u2 = u * u
    const u3 = u2 * u
    const p: any = { ...(u < 1 ? a[1] : b[1]) }
    for (const f of NUMS) {
      const m = slopes[f]!
      p[f] = (2 * u3 - 3 * u2 + 1) * a[1][f] + (u3 - 2 * u2 + u) * h * m[i - 1]! + (-2 * u3 + 3 * u2) * b[1][f] + (u3 - u2) * h * m[i]!
    }
    for (const s of ['L', 'R'] as const) {
      const k = s === 'L' ? -1 : 1
      const a = (p[`a${s}`] * Math.PI) / 180
      p[`h${s}x`] = k * (SHOULDER[0] + Math.cos(a) * p[`r${s}`])
      p[`h${s}y`] = SHOULDER[1] + Math.sin(a) * p[`r${s}`]
    }
    return p
  }
}

/** A wave that repeats, for wiggles on top of the poses. */
export const wave = (t: number, perSecond: number, size: number, shift = 0) => Math.sin((t * perSecond + shift) * Math.PI * 2) * size
/** 0 before `a`, 1 after `b`, and a soft ramp between. */
export const ramp = (t: number, a: number, b: number) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)))
  return u * u * (3 - 2 * u)
}
/** 1 between `a` and `b`, with soft edges of `soft` seconds. */
export const during = (t: number, a: number, b: number, soft = 0.12) => ramp(t, a, a + soft) * (1 - ramp(t, b - soft, b))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export function mix(a: Pose, b: Pose, t: number): Pose {
  if (t >= 1) return b
  const p: any = { ...b }
  for (const k of FIELDS) p[k] = a[k] + (b[k] - a[k]) * t
  return p
}
