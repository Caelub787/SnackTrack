import { REST, type Pose } from './rig.ts'

/** io = ease in and out, o = out, i = in, b = overshoot, e = wobble, l = straight, s = jump */
export type Ease = 'io' | 'o' | 'i' | 'b' | 'e' | 'l' | 's'
export type Key = [time: number, value: number, ease?: Ease]
export type Tracks = { [K in keyof Pose]?: Pose[K] extends number ? Key[] | number : [number, Pose[K]][] | Pose[K] }

const EASE: Record<Ease, (t: number) => number> = {
  l: (t) => t,
  s: (t) => (t >= 1 ? 1 : 0),
  io: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  o: (t) => 1 - (1 - t) ** 3,
  i: (t) => t * t * t,
  b: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  e: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-9 * t) * Math.sin((t * 9 - 0.75) * 2.0944) + 1),
}

export function at(keys: Key[], t: number): number {
  const first = keys[0]!
  if (t <= first[0]) return first[1]
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i]!
    if (t < b[0]) {
      const a = keys[i - 1]!
      return a[1] + (b[1] - a[1]) * EASE[b[2] ?? 'io']((t - a[0]) / (b[0] - a[0]))
    }
  }
  return keys[keys.length - 1]![1]
}
export function poseAt(tracks: Tracks, t: number, base: Pose = REST): Pose {
  const p: any = { ...base }
  for (const k in tracks) {
    const v = (tracks as any)[k]
    if (!Array.isArray(v)) p[k] = v
    else if (typeof v[0][1] === 'number') p[k] = at(v as Key[], t)
    else {
      let cur = v[0][1]
      for (const [time, val] of v) if (t >= time) cur = val
      p[k] = cur
    }
  }
  return p
}
/** A wave that repeats, for wiggles on top of a track. */
export const wave = (t: number, perSecond: number, size: number, shift = 0) => Math.sin((t * perSecond + shift) * Math.PI * 2) * size
export function mix(a: Pose, b: Pose, t: number): Pose {
  if (t >= 1) return b
  const p: any = { ...b }
  for (const k in a) {
    const x = (a as any)[k]
    if (typeof x === 'number') p[k] = x + ((b as any)[k] - x) * t
  }
  return p
}
