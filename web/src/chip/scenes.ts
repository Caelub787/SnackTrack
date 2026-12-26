import type { Props } from './ChipSvg.tsx'
import { arms, bagMatrix, HIP, mouthAt, type Pose, type Pt } from './rig.ts'
import { during, type Key, lerp, pose, ramp, sequence, wave } from './timeline.ts'

export type { Props }
export interface Scene {
  dur: number
  loop: boolean
  /** The moment that works best as a still picture. */
  still: number
  /** Eyes follow the mouse or the last tap. */
  follow?: boolean
  /** Extra blinking and breathing on top. */
  alive?: boolean
  pose: (t: number) => Pose
  props?: (t: number) => Props
}
type Side = 'L' | 'R'

function make(s: { loop: boolean; still: number; follow?: boolean; alive?: boolean; keys: Key[]; add?: (p: Pose, t: number) => void; props?: (t: number, at: (t: number) => Pose) => Props }): Scene {
  const base = sequence(s.keys, s.loop)
  const at = (t: number) => {
    const p = base(t)
    s.add?.(p, t)
    return p
  }
  const props = s.props
  return { dur: s.keys[s.keys.length - 1]![0], loop: s.loop, still: s.still, follow: s.follow, alive: s.alive, pose: at, props: props && ((t) => props(t, at)) }
}

const RAD = Math.PI / 180
/** Puts a hand on a spot on the ground's space. */
function reach(p: Pose, s: Side, spot: Pt, w = 1) {
  const [x, y] = bagMatrix(p).back(spot)
  p[`h${s}x`] = lerp(p[`h${s}x`], x, w)
  p[`h${s}y`] = lerp(p[`h${s}y`], y, w)
}
/** Turns a hand to point a certain way, in degrees on the ground's space. */
function aim(p: Pose, s: Side, deg: number, w = 1) {
  p[`h${s}r`] = 0
  p[`h${s}r`] = ((((deg - arms(p)[s].angle) % 360) + 540) % 360 - 180) * w
}
/** Where a thing in his hand sits: place and turn. */
function held(p: Pose, s: Side, far = 22) {
  const a = arms(p)[s]
  return { x: a.hand[0] + Math.cos(a.angle * RAD) * far, y: a.hand[1] + Math.sin(a.angle * RAD) * far, r: a.angle }
}
/** Feet stay under him when he moves sideways. */
function feetUnder(p: Pose) {
  p.fLx += p.x
  p.fRx += p.x
}
/** Crumbs that fly out from a point and fall. They shrink away, and the same time always gives the same picture. */
function burst(t: number, start: number, x: number, y: number, n = 7, power = 1) {
  const dt = t - start
  if (dt < 0 || dt > 0.7) return []
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI * (0.08 + 0.84 * ((i * 0.618 + start * 3.1) % 1))
    const v = (70 + ((i * 37) % 60)) * power
    return { x: x + Math.cos(a) * v * dt, y: Math.min(3, y + Math.sin(a) * v * dt + 280 * dt * dt), s: (2.3 + ((i * 13) % 5) * 0.55) * (1 - (dt / 0.7) ** 2) }
  })
}
/** A small sign that pops up, floats, and pops away. */
function pop(t: number, from: number, to: number, text: string, x: number, y: number, size = 1) {
  if (t <= from || t >= to) return []
  const s = Math.min(1, (t - from) / 0.18, (to - t) / 0.14)
  return [{ t: text, x, y: y - (t - from) * 5, s: size * (s * (2 - s)), r: wave(t - from, 0.6, 7) }]
}

/* ---------- the signature move: he picks a chip out of his own top and eats it ---------- */
const lookUp = { lookY: -1, lookX: 0.35, browY: 1.2, mOpen: 0.35, mW: 12, smile: 0.6 }
const dig = { lookY: -0.9, lookX: 0.6, browY: 0.6, browR: 8, mOpen: 0.3, tongue: 1.5, mX: 4, smile: 0.5, rot: -4, sq: 0.05, hRx: 16, hRy: -110 }
const admire = { hRx: 80, hRy: -88, gR: 0.6, rot: 3, lookX: 1, lookY: -0.35, pupil: 1.3, mOpen: 0.55, smile: 1, browY: 1.5, blush: 1 }
const bite = { gR: 0.6, mW: 17, smile: 0.7, lookX: 0.4, lookY: 0.5, browY: 1.5, rot: 2, blush: 1 }
const shut = { ...bite, mOpen: 0.02, low: 1, sq: 0.07, mW: 14, smile: 0.4, browY: 0.3 }
const chewing = { low: 1, mOpen: 0.05, mW: 12, smile: 0.5, puff: 1, blush: 1 }
export const eat = make({
  loop: true,
  still: 2.6,
  keys: [
    [0, pose()],
    [0.35, pose(lookUp, { sq: -0.04, hRx: 78, hRy: -52, gR: 0 })],
    [0.75, pose(lookUp, { lookX: 0.5, rot: -3, hRx: 58, hRy: -140, gR: 0, zR: 'in' })],
    [1.05, pose(dig, { gR: 0.1, zR: 'in' })],
    [1.75, pose(dig, { gR: 0.8, zR: 'in' })],
    [2.05, pose({ hRx: 60, hRy: -140, gR: 0.6, sq: -0.08, y: -3, lookX: 0.7, lookY: -0.9, pupil: 1.25, browY: 2, mOpen: 0.8, mW: 17, smile: 1 })],
    [2.4, pose(admire)],
    [2.82, pose(admire, { rot: 4 })],
    [3.17, pose(bite, { hRx: 47, hRy: -40, mOpen: 1.1 })],
    [3.3, pose(shut, { hRx: 45, hRy: -40 })],
    [3.5, pose(bite, { hRx: 52, hRy: -42, mOpen: 0.5, low: 1 })],
    [3.68, pose(bite, { hRx: 43, hRy: -40, mOpen: 1, low: 0.3 })],
    [3.8, pose(shut, { hRx: 41, hRy: -40 })],
    [4, pose(bite, { hRx: 48, hRy: -42, mOpen: 0.5, low: 1 })],
    [4.18, pose(bite, { hRx: 37, hRy: -39, mOpen: 1, low: 0.3 })],
    [4.3, pose(shut, { hRx: 33, hRy: -39, sq: 0.08 })],
    [4.7, pose(chewing)],
    [5.1, pose(chewing, { rot: -2 })],
    [5.25, pose(chewing, { sq: 0.07, y: 2, mOpen: 0.02 })],
    [5.42, pose({ sq: -0.04, low: 0.4, mOpen: 0.45, smile: 1, blush: 1 })],
    [5.8, pose()],
  ],
  add: (p, t) => {
    const digging = during(t, 1.1, 1.72, 0.1)
    p.hRx += wave(t, 4, 8) * digging
    p.hRy += wave(t, 8, 2.5) * digging
    p.rot += wave(t, 4, 2.5, 0.1) * digging
    const chew = during(t, 4.35, 5.2, 0.1)
    p.mX += wave(t, 3.2, 4) * chew
    p.mOpen += Math.abs(wave(t, 3.2, 0.16)) * chew
    p.sq += wave(t, 6.4, 0.015) * chew
    const m = mouthAt(p)
    const h = arms(p).R.hand
    aim(p, 'R', Math.atan2(m[1] - h[1], m[0] - h[0]) / RAD, during(t, 3.06, 4.5, 0.14))
  },
  props: (t, at) => {
    const mouth = (when: number) => mouthAt(at(when))
    const crumbs = [3.3, 3.8, 4.3].flatMap((c, i) => burst(t, c, mouth(c)[0] + 6, mouth(c)[1], 8, 1 + i * 0.15))
    if (t < 1.75 || t > 4.3) return { crumbs }
    return { crumbs, chips: [{ ...held(at(t), 'R', 26), s: 0.9 * (1 - ramp(t, 4.2, 4.3)), b: t < 3.3 ? 0 : t < 3.8 ? 1 : t < 4.24 ? 2 : 3, z: t < 2.05 ? 'in' : 'under' }] }
  },
})

/* ---------- waiting scenes ---------- */
const RUN = 3
const SPEED = 150
/** The total of a soft ramp from 0 up to time t. */
const rampSum = (t: number, a: number, b: number) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)))
  return (b - a) * (u * u * u - (u * u * u * u) / 2) + Math.max(0, t - b)
}
const CHASE = 5.4
/** How far the ground has slid past. It stops while he holds the chip. */
const slid = (t: number) => SPEED * (t - rampSum(t, 1.5, 1.95) + rampSum(t, 4.2, 4.6))
const running = (t: number) => 1 - ramp(t, 1.5, 1.68) + ramp(t, 4.32, 4.5)
const SPOT: Pt = [80, -14]
const runner = { rot: 11, skew: 5, turn: 1, lookX: 1, lookY: 0.55, browL: 9, browR: 9, mOpen: 0.5, mW: 13, smile: 0.5, tongue: 1.5, hRx: 88, hRy: -62, hLx: -72, hLy: -46, gL: 1, gR: 0 }
const joy = { x: 8, turn: 0.3, hRx: 70, hRy: -116, gR: 0.8, hLx: -74, hLy: -100, gL: 0, lookX: 0.8, lookY: -0.8, low: 0.5, browY: 2, mOpen: 0.95, mW: 18, smile: 1, blush: 1, pupil: 1.2 }
const gasp = { x: 8, turn: 0.6, hRx: 76, hRy: -84, gR: 0, hLx: -76, hLy: -80, gL: 0, lookX: 0.9, pupil: 0.72, browY: 2.4, mOpen: 0.7, mW: 9, smile: -0.3, sq: -0.07, lidL: 0, lidR: 0 }
export const chase = make({
  loop: true,
  still: 0.9,
  keys: [
    [0, pose(runner, { x: -34 })],
    [1.5, pose(runner, { x: -22 })],
    [1.66, pose(runner, { x: -24, y: 9, sq: 0.15, rot: 4, hRx: 60, hRy: -40, hLx: -62, hLy: -40 })],
    [1.84, pose(runner, { x: -6, y: -20, sq: -0.12, rot: 22, hRx: 84, hRy: -70, fLy: -14, fRy: -8, fLx: -30, fRx: 4 })],
    [1.97, pose(runner, { x: 10, y: 14, sq: 0.12, rot: 28, gR: 0.8, lookY: 1, mOpen: 0.2, low: 0.6, fLx: -28, fRx: 24 })],
    [2.15, pose(runner, { x: 10, y: 10, sq: 0.03, rot: 20, gR: 0.8, lookY: 1, mOpen: 0.6, smile: 1, fLx: -24, fRx: 24 })],
    [2.5, pose(joy, { y: -12, sq: -0.08, fLy: -9, fRy: -9 })],
    [2.7, pose(joy, { y: 2, sq: 0.07 })],
    [2.88, pose(joy, { y: -6, sq: -0.03 })],
    [3.05, pose(joy)],
    [3.3, pose(joy, { sq: 0.05, hRy: -110, low: 0.9 })],
    [3.42, pose(gasp, { hRy: -112, lookY: -1 })],
    [3.7, pose(gasp, { lookY: -0.9 })],
    [4, pose(gasp, { lookY: 0.5, sq: 0 })],
    [4.15, pose(gasp, { lookY: 0.6, sq: 0.04, mOpen: 0.3, smile: 0.4, mW: 13, browY: 0.5, browL: 9, browR: 9, turn: 1 })],
    [4.34, pose(runner, { x: -2, rot: -12, skew: -7, y: 4, sq: 0.1, hRx: 74, hRy: -42, hLx: -70, hLy: -50, fRy: -16, fRx: 30 })],
    [4.6, pose(runner, { x: -8, rot: 15, skew: 8 })],
    [CHASE, pose(runner, { x: -34 })],
  ],
  add: (p, t) => {
    feetUnder(p)
    const w = running(t)
    const ph = (t > 3 ? t - CHASE : t) * RUN * Math.PI * 2
    for (const s of ['L', 'R'] as const) {
      const a = ph + (s === 'L' ? Math.PI : 0)
      p[`f${s}x`] = lerp(p[`f${s}x`], p.x + 2 + Math.cos(a) * 19, w)
      p[`f${s}y`] = lerp(p[`f${s}y`], Math.min(0, Math.sin(a) * 15), w)
      p[`f${s}r`] = lerp(p[`f${s}r`], Math.sin(a) * 16 + (Math.sin(a) < 0 ? Math.cos(a) * -22 : 0), w)
    }
    p.y -= Math.abs(Math.sin(ph)) * 5 * w
    p.hRy += Math.sin(ph * 2) * 3 * w
    p.hLx += Math.sin(ph) * 9 * w
    p.hLy += Math.cos(ph) * 5 * w
    // His hand comes down right on the chip.
    reach(p, 'R', [SPOT[0] - 3, SPOT[1] - 21], ramp(t, 1.7, 1.95) * (1 - ramp(t, 2.05, 2.45)))
  },
  props: (t, at) => {
    const s = slid(t)
    const gap = slid(CHASE) / 7
    const ticks = Array.from({ length: 5 }, (_, i) => {
      const x = ((((i * gap - s) % (gap * 5)) + gap * 5) % (gap * 5)) - gap * 2.5
      return { x, s: Math.max(0, Math.min(1, (118 - Math.abs(x)) / 24)) }
    })
    // The chip rolls ahead, gets caught, pops out of his hand, lands, and rolls on.
    const out = held(at(3.4), 'R')
    const fly = (t - 3.4) / 0.6
    const land = (t - 4) / 0.25
    const free: Pt =
      t < 3.4 ? [lerp(72, SPOT[0], ramp(t, 1.5, 1.95)), SPOT[1] - Math.abs(wave(s, 1 / 47, 2.5))]
      : fly < 1 ? [lerp(out.x, 70, fly), lerp(out.y, -14, fly) - 4 * 74 * fly * (1 - fly)]
      : [lerp(70, 72, ramp(t, 4, 4.6)), -14 - (land < 1 ? 4 * 9 * land * (1 - land) : Math.abs(wave(s, 1 / 47, 2.5)))]
    const grab = t < 3.4 ? ramp(t, 1.93, 1.99) : 0
    const hand = held(at(t), 'R', 22)
    const roll = (s * 1440) / slid(CHASE)
    return {
      ticks,
      chips: [{ x: lerp(free[0], hand.x, grab), y: lerp(free[1], hand.y, grab), s: 0.85, r: roll + 360 * ramp(t, 3.4, 4.05) + grab * 18, z: grab > 0.5 ? 'under' : 'over' }],
    }
  },
})

const BEAT = 0.34
const DWELL = 0.42
const FLIGHT = BEAT * 3 - DWELL
/** Where a hand is in its little circle: it catches on the outside, scoops under, and throws from the inside. */
function juggleHand(t: number, k: number): { x: number; y: number; hold: number } {
  const cycle = BEAT * 2
  // The right hand throws at 0, the left hand one beat later.
  const ph = ((((t - (k > 0 ? 0 : BEAT)) % cycle) + cycle) % cycle) + 0
  const carry = ph > cycle - DWELL ? (ph - (cycle - DWELL)) / DWELL : -1
  const a = carry >= 0 ? carry * Math.PI : Math.PI + (ph / (cycle - DWELL)) * Math.PI
  return { x: k * (74 + 14 * Math.cos(a)), y: -24 + 10 * Math.sin(a), hold: carry >= 0 ? Math.min(1, carry / 0.12, (1 - carry) / 0.08 + 0.35) : Math.max(0, 0.35 - ph / 0.1) }
}
export const juggle = make({
  loop: true,
  still: 0.5,
  keys: [[0, pose({ lookY: -0.75, browY: 1, browL: 5, browR: 5, mOpen: 0.25, mW: 11, smile: 0.5, tongue: 1.6, mX: 5 })], [BEAT * 6, pose({ lookY: -0.75, browY: 1, browL: 5, browR: 5, mOpen: 0.25, mW: 11, smile: 0.5, tongue: 1.6, mX: 5 })]],
  add: (p, t) => {
    for (const s of ['L', 'R'] as const) {
      const h = juggleHand(t, s === 'L' ? -1 : 1)
      p[`h${s}x`] = h.x
      p[`h${s}y`] = h.y
      p[`g${s}`] = 0.05 + 0.7 * Math.max(0, Math.min(1, h.hold))
    }
    p.y = 5 + wave(t, 1 / BEAT, 1.6)
    p.sq = wave(t, 1 / BEAT, 0.012, 0.25)
    p.rot = wave(t, 0.5 / BEAT, 1.5)
    p.lookX = wave(t, 0.5 / BEAT, 0.7, 0.3)
    aim(p, 'L', -90, 1)
    aim(p, 'R', -90, 1)
  },
  props: (t, at) => ({
    chips: [0, 1, 2].map((j) => {
      const beats = t / BEAT - j
      const n = Math.floor(beats / 3) * 3 + j
      const since = (beats - Math.floor(beats / 3) * 3) * BEAT
      const from: Side = ((n % 2) + 2) % 2 === 0 ? 'R' : 'L'
      const to: Side = from === 'R' ? 'L' : 'R'
      const turn = j * 50 + (n / 3) * 360
      if (since >= FLIGHT) return { ...held(at(t), to, 15), s: 0.72, r: turn + 360, z: 'under' as const }
      const u = since / FLIGHT
      const a = held(at(n * BEAT), from, 15)
      const b = held(at(n * BEAT + FLIGHT), to, 15)
      return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) - 4 * 142 * u * (1 - u), s: 0.72, r: turn + 360 * u, z: 'over' as const }
    }),
  }),
})

const TEMPO = 0.45
const groove = { mOpen: 0.6, mW: 17, smile: 1, low: 0.3, browY: 1, blush: 0.9 }
const discoUp = { ...groove, rot: -7, skew: -4, x: -5, hRx: 88, hRy: -112, pR: 1, gR: 1, hLx: -58, hLy: -28, gL: 1, lookX: 0.6, lookY: -0.5, fRx: 33, fRr: -20 }
const discoDown = { ...groove, rot: 7, skew: 4, x: 5, hRx: 24, hRy: -20, pR: 1, gR: 1, hLx: -58, hLy: -28, gL: 1, lookX: -0.5, lookY: 0.5, fLx: -33, fLr: 20 }
const swayL = { ...groove, rot: -5, skew: -8, x: -8, hLx: -88, hLy: -104, hRx: 62, hRy: -118, gL: 0, gR: 0, lookX: -0.6, lookY: -0.4, low: 0.9, fRx: 31, fRr: -18 }
const swayR = { ...groove, rot: 5, skew: 8, x: 8, hLx: -62, hLy: -118, hRx: 88, hRy: -104, gL: 0, gR: 0, lookX: 0.6, lookY: -0.4, low: 0.9, fLx: -31, fLr: 18 }
/** Each move is held for a moment on the beat, so the dance hits its poses. */
const onBeats = (moves: Partial<Pose>[]): Key[] => [
  [0, pose(moves[0]!)],
  ...moves.flatMap((m, i): Key[] => (i === 0 ? [[0.1, pose(m)]] : [[i * TEMPO - 0.1, pose(m)], [i * TEMPO + 0.1, pose(m)]])),
  [moves.length * TEMPO - 0.1, pose(moves[0]!)],
  [moves.length * TEMPO, pose(moves[0]!)],
]
export const dance = make({
  loop: true,
  still: 0.05,
  keys: onBeats([discoUp, discoDown, discoUp, discoDown, swayL, swayR, swayL, swayR]),
  add: (p, t) => {
    // He dips between beats and pops up on them.
    const dip = (1 - Math.cos((t / TEMPO) * Math.PI * 2)) / 2
    p.y += dip * 5
    p.sq += dip * 0.06
  },
  props: (t) => ({ marks: [...pop(t, 0.15, 1.5, '♪', 100, -150, 1.5), ...pop(t, 1.0, 2.4, '♫', -100, -132, 1.4), ...pop(t, 2.2, 3.5, '♪', 104, -124, 1.4)] }),
})

const sit = { y: 33, rot: 5, lidL: 1, lidR: 1, browY: -0.4, mOpen: 0.1, mW: 8, smile: 0.2, hLx: -30, hLy: -20, hRx: 30, hRy: -22, gL: 0.4, gR: 0.4, fLx: -47, fRx: 47, fLr: 34, fRr: -34, blush: 0.8 }
const breatheIn = { ...sit, puff: 2.2, sq: -0.035, rot: 3, mOpen: 0.06 }
const breatheOut = { ...sit, puff: 0, sq: 0.02, rot: 7, mOpen: 0.4, mW: 7 }
export const nap = make({
  loop: true,
  still: 2.6,
  keys: [[0, pose(breatheOut, { mOpen: 0.1 })], [1.4, pose(breatheIn)], [1.7, pose(breatheIn)], [2.9, pose(breatheOut)], [3.2, pose(breatheOut, { mOpen: 0.1 })], [4.5, pose(breatheIn)], [4.8, pose(breatheIn)], [6, pose(breatheOut)], [6.4, pose(breatheOut, { mOpen: 0.1 })]],
  props: (t) => ({ marks: [...zzz(t, 1.9), ...zzz(t, 5)] }),
})
/** Three letters that drift up from his head while he breathes out. */
function zzz(t: number, start: number) {
  return [0, 1, 2].flatMap((i) => {
    const from = start + i * 0.32
    const to = from + 1.05
    if (t <= from || t >= to) return []
    const u = (t - from) / (to - from)
    const s = Math.min(1, (t - from) / 0.2, (to - t) / 0.16)
    return [{ t: 'z', x: 48 + u * 22 + i * 10 + wave(u, 1.3, 4), y: -122 - u * 30 - i * 16, s: (1 + i * 0.35) * s * (2 - s), r: -8 + u * 14 }]
  })
}

/* ---------- standing around ---------- */
const lean = { rot: -2, skew: -2.5, x: -2 }
export const idle = make({ loop: true, still: 0, follow: true, alive: true, keys: [[0, pose()], [2.6, pose()], [3.1, pose(lean)], [5.4, pose(lean)], [5.9, pose()], [8, pose()]] })

const hi = { hRx: 92, hRy: -92, gR: 0, rot: -4, mOpen: 0.6, smile: 1, browY: 1, mW: 17 }
export const wave_ = make({
  loop: true,
  still: 0.9,
  follow: true,
  alive: true,
  keys: [[0, pose()], [0.14, pose({ sq: 0.05, hRx: 74, hRy: -30 })], [0.4, pose(hi, { y: -4, sq: -0.04 })], [0.58, pose(hi)], [1.75, pose(hi)], [2.15, pose()], [3.6, pose()]],
  add: (p, t) => {
    const w = during(t, 0.3, 1.9, 0.25)
    p.hRx += wave(t, 2.6, 6) * w
    aim(p, 'R', -82 + wave(t, 2.6, 26), w)
  },
})

/** He looks over the top edge of the scan frame. The edge sits at this height. */
export const PEEK_EDGE = -48
const below = { y: 104, mOpen: 0.1, lookY: -0.6, gL: 0.55, gR: 0.55 }
const above = { y: 19, mOpen: 0.45, browY: 1.4, gL: 0.55, gR: 0.55 }
export const peek = make({
  loop: true,
  still: 1.6,
  keys: [[0, pose(below)], [0.5, pose(below)], [0.92, pose(above, { y: 13, sq: -0.05 })], [1.1, pose(above)], [1.4, pose(above, { lookX: -1 })], [2, pose(above, { lookX: -1 })], [2.3, pose(above, { lookX: 1 })], [2.9, pose(above, { lookX: 1 })], [3.2, pose(above)], [3.6, pose(above, { sq: 0.03 })], [4.05, pose(below)], [5.6, pose(below)]],
  add: (p) => {
    for (const s of ['L', 'R'] as const) {
      reach(p, s, [s === 'L' ? -60 : 60, PEEK_EDGE - 5])
      aim(p, s, 90)
      p[`f${s}y`] = p.y
    }
  },
})

const crouch = { y: 8, sq: 0.17, hLx: -64, hLy: -10, hRx: 64, hRy: -10, gL: 1, gR: 1, mOpen: 0.1, browY: -0.2, lookY: 0.3 }
const yay = { hLx: -80, hLy: -112, hRx: 80, hRy: -112, gL: 0, gR: 0, mOpen: 1, mW: 19, smile: 1, browY: 2, blush: 1 }
export const cheer = make({
  loop: false,
  still: 0.5,
  keys: [
    [0, pose()],
    [0.2, pose(crouch)],
    [0.4, pose(yay, { y: -44, sq: -0.15, fLy: -26, fRy: -26, fLr: 22, fRr: -22, low: 0.2 })],
    [0.58, pose(yay, { y: -58, sq: -0.03, hLx: -86, hRx: 86, hLy: -104, hRy: -104, fLy: -48, fRy: -48, fLx: -27, fRx: 27, low: 0.9 })],
    [0.78, pose(yay, { y: -32, sq: -0.1, fLy: -18, fRy: -18, low: 0.9 })],
    [0.92, pose(yay, { y: 8, sq: 0.16, hLy: -64, hRy: -64, mOpen: 0.5, low: 1 })],
    [1.1, pose(yay, { y: -9, sq: -0.05, hLy: -104, hRy: -104, fLy: -5, fRy: -5, low: 1, mOpen: 0.8 })],
    [1.28, pose({ y: 3, sq: 0.05, hLx: -74, hLy: -52, hRx: 74, hRy: -52, low: 0.6, mOpen: 0.6, smile: 1 })],
    [1.6, pose()],
  ],
  props: (t) => ({ crumbs: [...burst(t, 0.36, -30, -196, 5, 1.3), ...burst(t, 0.36, 30, -196, 5, 1.5)] }),
})

const dunno = { hLx: -90, hLy: -64, hRx: 90, hRy: -64, gL: 0, gR: 0, sq: -0.05, rot: 5, browY: 1.6, browL: -8, browR: 6, mOpen: 0.04, mW: 11, smile: 0.1, mX: 4, lookX: 0.5, lookY: -0.3 }
export const shrug = make({
  loop: true,
  still: 1.6,
  keys: [[0, pose({ lookY: 0.4, lookX: -0.3 })], [0.5, pose({ lookY: 0.4, lookX: -0.3 })], [0.72, pose({ sq: 0.05, hLx: -64, hLy: -24, hRx: 64, hRy: -24, gL: 0 })], [0.98, pose(dunno, { sq: -0.09 })], [1.2, pose(dunno)], [2.5, pose(dunno, { rot: 6 })], [2.95, pose()], [4.4, pose({ lookY: 0.4, lookX: -0.3 })]],
  add: (p, t) => {
    const w = during(t, 0.72, 2.9, 0.22)
    aim(p, 'R', -25, w)
    aim(p, 'L', -155, w)
  },
  props: (t) => ({ marks: pop(t, 1.05, 2.6, '?', 60, -176, 1.4) }),
})

const gulp = { lookY: -1, mOpen: 1.1, mW: 19, smile: 0.8, hLx: -84, hLy: -76, hRx: 84, hRy: -76, gL: 0, gR: 0, browY: 2 }
const yum = { low: 1, mOpen: 0.05, mW: 12, smile: 0.5, puff: 1, blush: 1, hLx: -82, hLy: -44, hRx: 82, hRy: -44 }
export const catch_ = make({
  loop: false,
  still: 0.36,
  keys: [
    [0, pose()],
    [0.2, pose(gulp, { sq: -0.1, y: -5, fLy: -2, fRy: -2 })],
    [0.44, pose(gulp, { sq: -0.13, y: -9, fLy: -5, fRy: -5 })],
    [0.52, pose(yum, { mOpen: 0, sq: 0.15, y: 6 })],
    [0.7, pose(yum, { sq: -0.03 })],
    [1.02, pose(yum)],
    [1.12, pose(yum, { sq: 0.07, y: 2 })],
    [1.28, pose({ hRx: 84, hRy: -72, gR: 1, tR: 1, lidL: 1, browL: 8, smile: 1, mOpen: 0.5, rot: -4, mX: -3, blush: 1 })],
    [1.5, pose({ hRx: 84, hRy: -72, gR: 1, tR: 1, lidL: 1, browL: 8, smile: 1, mOpen: 0.5, rot: -4, mX: -3, blush: 1 })],
    [1.7, pose()],
  ],
  add: (p, t) => {
    const chew = during(t, 0.56, 1.1, 0.08)
    p.mX += wave(t, 3.6, 4) * chew
    p.mOpen += Math.abs(wave(t, 3.6, 0.16)) * chew
    aim(p, 'R', 0, during(t, 1.15, 1.62, 0.1))
  },
  props: (t, at) => ({ crumbs: burst(t, 0.52, mouthAt(at(0.52))[0], mouthAt(at(0.52))[1], 9, 1.2) }),
})

/* ---------- empty screens ---------- */
const search = { lookY: -0.9, lookX: 0.5, browY: 0.6, browR: 8, mOpen: 0.3, tongue: 1.5, mX: 4, smile: 0.5, rot: -4, sq: 0.05, hRx: 16, hRy: -108 }
const nothing = { hRx: 84, hRy: -82, gR: 0, lookX: 1, lookY: -0.25, browY: 1.2, browL: -6, browR: 8, mOpen: 0.06, mW: 10, smile: 0.1, rot: 3 }
export const rummage = make({
  loop: true,
  still: 1.7,
  keys: [
    [0, pose()],
    [0.4, pose(lookUp, { sq: -0.04, hRx: 80, hRy: -54, gR: 0 })],
    [0.8, pose(lookUp, { lookX: 0.5, rot: -3, hRx: 58, hRy: -140, gR: 0, zR: 'in' })],
    [1.1, pose(search, { gR: 0.2, zR: 'in' })],
    [2.6, pose(search, { gR: 0.2, rot: -6, zR: 'in' })],
    [3, pose({ hRx: 60, hRy: -140, gR: 0, lookX: 0.8, lookY: -0.8, browY: 1.5, mOpen: 0.3, mW: 11, smile: 0.3 })],
    [3.4, pose(nothing)],
    [3.95, pose(nothing, { rot: 4 })],
    [4.3, pose({ hRx: 88, hRy: -58, hLx: -88, hLy: -58, gL: 0, gR: 0, sq: -0.05, browY: 1.5, mOpen: 0.2, smile: 0.5, mW: 13 })],
    [4.55, pose({ hRx: 88, hRy: -58, hLx: -88, hLy: -58, gL: 0, gR: 0, sq: -0.05, browY: 1.5, mOpen: 0.2, smile: 0.5, mW: 13 })],
    [5, pose()],
  ],
  add: (p, t) => {
    const digging = during(t, 1.15, 2.55, 0.12)
    p.hRx += wave(t, 3.4, 11) * digging
    p.hRy += wave(t, 6.8, 4) * digging
    p.rot += wave(t, 3.4, 3.5, 0.1) * digging
    p.x += wave(t, 3.4, 2, 0.2) * digging
    p.lookX += wave(t, 0.9, 0.5) * digging
    const blink = Math.max(during(t, 3.5, 3.62, 0.05), during(t, 3.72, 3.84, 0.05))
    p.lidL = Math.max(p.lidL, blink)
    p.lidR = Math.max(p.lidR, blink)
    const w = during(t, 4.1, 4.8, 0.2)
    aim(p, 'L', -155, w)
    if (w > 0) aim(p, 'R', -25, w)
  },
  props: (t) => ({ crumbs: [...burst(t, 1.5, 12, -HIP - 130, 4, 0.8), ...burst(t, 2.1, 0, -HIP - 132, 4, 0.9)] }),
})

const holding = { hLx: -66, hLy: -11, hRx: 66, hRy: -11, gL: 0.75, gR: 0.75, smile: 1, mOpen: 0.4 }
export const sign = make({
  loop: true,
  still: 0,
  follow: true,
  alive: true,
  keys: [[0, pose(holding)], [1.6, pose(holding)], [1.8, pose(holding, { sq: 0.06, y: 3 })], [2, pose(holding, { y: -9, sq: -0.05, fLy: -6, fRy: -6, hLy: -15, hRy: -15, mOpen: 0.7 })], [2.2, pose(holding, { sq: 0.06, y: 3 })], [2.45, pose(holding)], [4, pose(holding)]],
  add: (p, t) => {
    p.rot += wave(t, 0.25, 2.2)
    p.x += wave(t, 0.25, 1.5, 0.1)
    aim(p, 'R', 180)
    aim(p, 'L', 0)
  },
  props: (t, at) => {
    const p = at(t)
    const m = bagMatrix(p).at([0, (p.hLy + p.hRy) / 2 - 1])
    return { sign: { x: m[0], y: m[1], r: p.rot, s: 1 } }
  },
})

/* ---------- trouble ---------- */
const stuck = { hLx: -50, hLy: -20, hRx: 50, hRy: -20, gL: 0.7, gR: 0.7, browL: -12, browR: -12, browY: 1, mOpen: 0.2, mW: 14, smile: 0.25, blush: 1 }
export const tangled = make({
  loop: true,
  still: 2.6,
  alive: true,
  keys: [[0, pose(stuck, { lookY: 0.8 })], [0.5, pose(stuck, { lookY: 0.8 })], [0.7, pose(stuck, { lookY: 0.6, sq: 0.06, mOpen: 0.05, mW: 11, smile: 0, low: 0.6 })], [1.7, pose(stuck, { lookY: 0.6, sq: -0.04, mOpen: 0.05, mW: 11, smile: 0, low: 0.6 })], [2.1, pose(stuck, { sq: 0.03, mOpen: 0.4, smile: 0.7, browY: 1.6 })], [3.6, pose(stuck, { mOpen: 0.4, smile: 0.7, browY: 1.6 })], [4.2, pose(stuck, { lookY: 0.8 })]],
  add: (p, t) => {
    const pull = during(t, 0.75, 1.75, 0.15)
    p.rot += wave(t, 3, 5) * pull
    p.x += wave(t, 3, 2.5, 0.2) * pull
    p.hLx -= Math.max(0, wave(t, 3, 5)) * pull
    p.hRx += Math.max(0, wave(t, 3, -5)) * pull
    aim(p, 'L', 70)
    aim(p, 'R', 110)
  },
  props: (t, at) => {
    const p = at(t)
    const m = bagMatrix(p)
    const q = (x: number, y: number) => m.at([x, y]).map((n) => n.toFixed(1)).join(' ')
    const end = m.at([58, -14])
    return {
      cord: {
        over: `M${q(-66, -12)}C${q(-24, 2)} ${q(22, -34)} ${q(66, -26)}M${q(-66, -30)}C${q(-22, -36)} ${q(24, -4)} ${q(62, -12)}`,
        d: `M${end[0].toFixed(1)} ${end[1].toFixed(1)}C${(end[0] + 26).toFixed(1)} 8 80 6 100 4`,
        x: 112,
        y: 4,
        r: 90,
      },
    }
  },
})

const unplugged = { hRx: 84, hRy: -80, gR: 0.8, lookX: 0.9, lookY: -0.3, browL: -6, browR: 10, browY: 0.6, mOpen: 0.05, mW: 10, smile: 0.1, rot: 4 }
const sorry = { hRx: 84, hRy: -80, gR: 0.8, hLx: -88, hLy: -58, gL: 0, browY: 1.5, browL: -8, browR: -8, mOpen: 0.25, mW: 13, smile: 0.4, rot: -2, sq: -0.04 }
export const cord = make({
  loop: true,
  still: 1,
  alive: true,
  keys: [[0, pose(unplugged)], [1.5, pose(unplugged, { rot: 5 })], [1.85, pose(sorry)], [3.3, pose(sorry)], [3.8, pose(unplugged)], [4.6, pose(unplugged)]],
  add: (p, t) => {
    aim(p, 'R', -84 + wave(t, 0.5, 5))
    aim(p, 'L', -155, during(t, 1.6, 3.6, 0.25))
  },
  props: (t, at) => {
    const p = at(t)
    const plug = held(p, 'R', 27)
    const from = held(p, 'R', 6)
    return { cord: { d: `M${from.x.toFixed(1)} ${from.y.toFixed(1)}C${(from.x + 6).toFixed(1)} ${(from.y + 50).toFixed(1)} ${(from.x + 14).toFixed(1)} 6 128 3`, x: plug.x, y: plug.y, r: plug.r + 90 } }
  },
})

const lookLeft = { skew: -6, x: -3, lookX: -1, lookY: -0.1, browY: 0.6, browL: 8, browR: -4, mOpen: 0.1, mW: 10, smile: 0.2, hRx: 38, hRy: -107, gR: 0, hLx: -62, hLy: -26, gL: 1 }
const lookRight = { ...lookLeft, skew: 6, x: 3, lookX: 1, browL: -4, browR: 8, hRx: 44 }
const where = { hLx: -86, hLy: -52, hRx: 86, hRy: -52, gL: 0, gR: 0, lookY: -0.5, browY: 1.6, mOpen: 0.3, mW: 9, smile: -0.1, sq: -0.04 }
export const lost = make({
  loop: true,
  still: 0.8,
  alive: true,
  keys: [[0, pose(lookLeft)], [1.5, pose(lookLeft)], [1.9, pose(lookRight)], [3, pose(lookRight)], [3.4, pose(where)], [4.5, pose(where)], [5, pose(lookLeft)]],
  add: (p, t) => {
    const visor = 1 - during(t, 3.1, 4.9, 0.3)
    aim(p, 'R', lerp(-25, 180, visor))
    aim(p, 'L', -155, 1 - visor)
  },
  props: (t) => ({ marks: pop(t, 3.4, 4.6, '?', 56, -178, 1.4) }),
})

const offer = { hRx: 88, hRy: -82, gR: 0.8, hLx: -84, hLy: -76, gL: 0, mOpen: 0.6, mW: 17, smile: 1, browY: 1, blush: 1 }
export const invite = make({
  loop: true,
  still: 0.8,
  follow: true,
  alive: true,
  keys: [[0, pose(offer)], [1.5, pose(offer)], [1.7, pose(offer, { sq: 0.05, y: 3 })], [1.95, pose(offer, { sq: -0.05, y: -8, hRy: -92, fLy: -5, fRy: -5 })], [2.2, pose(offer, { sq: 0.04, y: 2 })], [2.45, pose(offer)], [3.6, pose(offer)]],
  add: (p, t) => {
    aim(p, 'R', -80 + wave(t, 0.55, 5))
    aim(p, 'L', -100 + wave(t, 2.2, 20) * during(t, 0.2, 1.4, 0.3))
  },
  props: (t, at) => {
    const h = held(at(t), 'R', 22)
    return { letter: { x: h.x, y: h.y, r: h.r + 78, s: 1 + 0.1 * during(t, 1.8, 2.3, 0.2) } }
  },
})

/* ---------- taps ---------- */
const teehee = { hLx: -18, hLy: -36, hRx: 18, hRy: -36, gL: 0.3, gR: 0.3, low: 1, mOpen: 0.7, smile: 1, blush: 1, mW: 17, browY: 1 }
export const giggle = make({
  loop: false,
  still: 0.5,
  keys: [[0, pose()], [0.2, pose(teehee)], [1.1, pose(teehee)], [1.4, pose()]],
  add: (p, t) => {
    const w = during(t, 0.15, 1.2, 0.12)
    p.y -= Math.abs(wave(t, 3.4, 5)) * w
    p.sq += wave(t, 6.8, 0.04) * w
    p.rot += wave(t, 3.4, 3.5) * w
    aim(p, 'R', -150, w)
    aim(p, 'L', -30, w)
  },
})
export const jump = cheer
const nice = { lidR: 1, browR: 8, browY: 1, rot: 6, mX: 3, mOpen: 0.5, smile: 1, hRx: 84, hRy: -72, gR: 1, tR: 1 }
export const wink = make({
  loop: false,
  still: 0.6,
  keys: [[0, pose()], [0.14, pose({ sq: 0.04, hRx: 74, hRy: -36, gR: 1 })], [0.34, pose(nice, { sq: -0.04 })], [0.5, pose(nice)], [1.05, pose(nice)], [1.5, pose()]],
  add: (p, t) => aim(p, 'R', 0, during(t, 0.15, 1.35, 0.15)),
})
/** A flip. He turns around his middle, and his feet go with him. */
const tuck = { hLx: -62, hLy: -40, hRx: 62, hRy: -40, gL: 1, gR: 1, mOpen: 0.9, mW: 17, smile: 1, browY: 1.6 }
export const spin = make({
  loop: false,
  still: 0.5,
  keys: [
    [0, pose()],
    [0.18, pose(crouch)],
    [0.38, pose(tuck, { y: -40, sq: -0.1, rot: 40 })],
    [0.6, pose(tuck, { y: -58, rot: 185 })],
    [0.82, pose(tuck, { y: -38, rot: 325 })],
    [0.97, pose({ y: 8, sq: 0.17, rot: 360, hLx: -80, hLy: -60, hRx: 80, hRy: -60, gL: 0, gR: 0, mOpen: 0.6, smile: 1, low: 0.8 })],
    [1.18, pose({ y: -5, sq: -0.05, rot: 360, hLx: -84, hLy: -96, hRx: 84, hRy: -96, gL: 0, gR: 0, mOpen: 0.8, smile: 1, low: 0.8 })],
    [1.5, pose({ rot: 360 })],
  ],
  add: (p) => {
    const a = p.rot * RAD
    p.x -= 60 * Math.sin(a)
    p.y += 60 * Math.cos(a) - 60
    const m = bagMatrix({ ...p, sq: 0 })
    for (const s of ['L', 'R'] as const) {
      const foot = m.at([s === 'L' ? -21 : 21, HIP])
      p[`f${s}x`] = foot[0]
      p[`f${s}y`] = Math.min(0, foot[1]) + 9 * (1 - Math.cos(a)) * 0.5
      p[`f${s}r`] = ((p.rot + 180) % 360) - 180
    }
  },
})
const strong = { hLx: -80, hLy: -100, hRx: 80, hRy: -100, gL: 1, gR: 1, browL: 9, browR: 9, smile: 0.9, mOpen: 0.45, mW: 18, puff: 2.3, lidL: 0.2, lidR: 0.2 }
export const flex = make({
  loop: false,
  still: 0.7,
  keys: [[0, pose()], [0.15, pose({ sq: 0.05, hLx: -72, hLy: -36, hRx: 72, hRy: -36, gL: 1, gR: 1 })], [0.4, pose(strong, { sq: -0.05 })], [0.55, pose(strong)], [1.5, pose(strong)], [1.9, pose()]],
  add: (p, t) => {
    const w = during(t, 0.3, 1.6, 0.15)
    const pump = Math.max(0, wave(t, 2.5, 1)) * w
    p.hLy += pump * 8
    p.hRy += pump * 8
    p.hLx += pump * 6
    p.hRx -= pump * 6
    aim(p, 'R', -125, w)
    aim(p, 'L', -55, w)
  },
})
/** Rare. He sneezes three chips out of his top, and catches them again. */
const ah = { hLx: -74, hLy: -52, hRx: 74, hRy: -52, gL: 0, gR: 0, mW: 10, smile: -0.2, browY: 1.6 }
const CHOO = 1.16
const HANG = [0.86, 1.0, 0.93]
export const sneeze = make({
  loop: false,
  still: 1.4,
  keys: [
    [0, pose()],
    [0.45, pose(ah, { rot: -6, sq: -0.06, lidL: 0.5, lidR: 0.5, mOpen: 0.5 })],
    [0.72, pose(ah, { rot: -3, sq: -0.01, lidL: 0.4, lidR: 0.4, mOpen: 0.3 })],
    [1.06, pose(ah, { rot: -11, sq: -0.12, lidL: 0.85, lidR: 0.85, mOpen: 0.9, browY: 2 })],
    [CHOO, pose({ rot: 12, sq: 0.2, y: 6, lidL: 1, lidR: 1, mOpen: 0.25, mW: 16, smile: 0.2, hLx: -78, hLy: -30, hRx: 78, hRy: -30, gL: 0, gR: 0 })],
    [1.45, pose({ rot: 2, sq: -0.04, lookY: -1, browY: 2, mOpen: 0.45, mW: 9, smile: -0.2, pupil: 0.8, hLx: -80, hLy: -60, hRx: 80, hRy: -60, gL: 0, gR: 0 })],
    [2.05, pose({ lookY: -0.9, browY: 1.6, mOpen: 0.3, mW: 11, smile: 0.4, hLx: -80, hLy: -56, hRx: 80, hRy: -56, gL: 0, gR: 0 })],
    [2.3, pose({ mOpen: 0.5, smile: 1, low: 0.6, blush: 1 })],
    [2.6, pose()],
  ],
  add: (p, t) => {
    // A small bump each time a chip lands back inside.
    for (const h of HANG) p.sq += 0.06 * during(t, CHOO + h - 0.02, CHOO + h + 0.16, 0.06)
  },
  props: (t, at) => {
    if (t < CHOO - 0.03) return {}
    const top = (when: number, x: number) => bagMatrix(at(when)).at([x, -112])
    return {
      crumbs: burst(t, CHOO, top(CHOO, 0)[0], top(CHOO, 0)[1] - 24, 8, 1.3),
      chips: HANG.flatMap((h, i) => {
        const u = (t - CHOO + 0.03) / h
        const a = top(CHOO, (i - 1) * 12)
        const b = top(CHOO + h, (i - 1) * 14)
        if (u >= 1) return [{ x: b[0], y: b[1], s: 0, r: 0, z: 'in' as const }]
        return [{ x: lerp(a[0], b[0], u) + (i - 1) * 46 * Math.sin(u * Math.PI), y: lerp(a[1], b[1], u) - 4 * (72 + i * 10) * u * (1 - u), s: 0.8 * (1 - ramp(u, 0.86, 1)), r: u * (300 + i * 90) * (i === 1 ? -1 : 1), z: 'in' as const }]
      }),
    }
  },
})
/** Rare. Peekaboo. */
const hide = { hLx: -16, hLy: -62, hRx: 16, hRy: -62, gL: 0, gR: 0, mOpen: 0.3, smile: 1, mW: 14 }
const boo = { hLx: -90, hLy: -92, hRx: 90, hRy: -92, gL: 0, gR: 0, mOpen: 1, mW: 19, smile: 1, browY: 2, blush: 1 }
export const peekaboo = make({
  loop: false,
  still: 1.85,
  keys: [
    [0, pose()],
    [0.32, pose(hide)],
    [0.8, pose(hide)],
    [1, pose(hide, { hRx: 34, lookX: 0.8 })],
    [1.25, pose(hide, { hRx: 34, lookX: 0.8 })],
    [1.4, pose(hide, { sq: 0.08, y: 3 })],
    [1.62, pose(boo, { y: -16, sq: -0.1, fLy: -9, fRy: -9 })],
    [1.84, pose(boo, { y: 4, sq: 0.08, hLy: -82, hRy: -82 })],
    [2.1, pose(boo, { hLy: -86, hRy: -86, mOpen: 0.8 })],
    [2.5, pose(boo, { hLy: -86, hRy: -86, mOpen: 0.7 })],
    [3, pose()],
  ],
  add: (p, t) => {
    const w = during(t, 0.1, 1.8, 0.14)
    aim(p, 'R', -90, w)
    aim(p, 'L', -90, w)
  },
})
/** Rare. Moonwalk, there and back. */
const smooth = { lidL: 0.35, lidR: 0.35, smile: 1, mOpen: 0.25, browY: 0.5 }
const glideL = { ...smooth, turn: 1, skew: 6, lookX: 0.8, hRx: 40, hRy: -112, gR: 0.5, hLx: -80, hLy: -44, gL: 0 }
const glideR = { ...smooth, turn: -1, skew: -6, lookX: -0.8, hLx: -40, hLy: -112, gL: 0.5, hRx: 80, hRy: -44, gR: 0 }
export const moonwalk = make({
  loop: false,
  still: 1,
  keys: [[0, pose()], [0.28, pose(glideL)], [1.5, pose(glideL, { x: -44 })], [1.6, pose(glideL, { x: -46, y: 3, sq: 0.06 })], [1.78, pose(smooth, { x: -46, y: -10, sq: -0.05, hLx: -84, hLy: -80, hRx: 84, hRy: -80, fLy: -8, fRy: -8 })], [1.96, pose(glideR, { x: -46, y: 3, sq: 0.06 })], [2.06, pose(glideR, { x: -44 })], [3.2, pose(glideR, { x: 0 })], [3.5, pose()]],
  add: (p, t) => {
    feetUnder(p)
    const w = during(t, 0.3, 1.5, 0.1) + during(t, 2.06, 3.2, 0.1)
    const dir = t < 1.8 ? 1 : -1
    for (const s of ['L', 'R'] as const) {
      const u = (((t / 0.62 + (s === 'L' ? 0.5 : 0)) % 1) + 1) % 1
      // Half the time a foot stays put on its toe while he slides away from it. Then it glides back flat.
      const toe = u < 0.5
      const rel = toe ? -1 + u * 4 : 3 - u * 4
      p[`f${s}x`] += rel * 7 * dir * w - (s === 'L' ? -9 : 9) * w
      p[`f${s}r`] += (toe ? Math.sin(u * 2 * Math.PI) * 26 * dir : 0) * w
    }
  },
})

/** Still faces with a matching stance. Also used as short poses in the app. */
const face = (still: Partial<Pose>): Scene => make({ loop: true, still: 0, follow: !('lookX' in still), alive: true, keys: [[0, pose(still)], [4, pose(still)]] })
export const faces = {
  happy: face({}),
  excited: face({ mOpen: 0.85, mW: 19, smile: 1, browY: 1.7, pupil: 1.15, hLx: -78, hLy: -112, hRx: 78, hRy: -112, gL: 0, gR: 0, y: -2, blush: 0.9 }),
  hungry: face({ mOpen: 0.4, smile: 0.9, tongue: 1.6, pupil: 1.3, lookX: 0.3, lookY: -0.9, browY: 1, hLx: -22, hLy: -18, hRx: 22, hRy: -18, gL: 0.1, gR: 0.1, blush: 0.9 }),
  chewing: face({ low: 1, mOpen: 0.08, mW: 12, smile: 0.4, mX: 3, puff: 0.8, blush: 1, hRx: 30, hRy: -22, hLx: -30, hLy: -22 }),
  thinking: face({ lookX: 0.6, lookY: -0.9, browL: -4, browR: 14, browY: 0.7, mOpen: 0.04, mW: 10, smile: 0.25, mX: 4, hRx: 68, hRy: -90, gR: 1, pR: 1, hRr: -38, rot: 4 }),
  surprised: face({ mOpen: 0.8, mW: 9, smile: -0.4, browY: 2.4, pupil: 0.68, lidL: 0, lidR: 0, hLx: -84, hLy: -84, hRx: 84, hRy: -84, gL: 0, gR: 0, y: -5, sq: -0.06 }),
  confused: face({ browL: -14, browR: 10, browY: 1, lidL: 0, lidR: 0.4, mOpen: 0.05, mW: 12, smile: -0.25, mX: -3, rot: -7, hRx: 34, hRy: -104, gR: 1, pR: -1, hRr: 30, lookX: -0.3, lookY: -0.4 }),
  sleepy: face({ lidL: 0.72, lidR: 0.8, browY: -0.3, mOpen: 0.45, mW: 9, smile: 0, sq: 0.06, rot: 5, hLy: -6, hRy: -6, lookX: 0, lookY: 0.4 }),
  proud: face({ low: 0.35, lidL: 0.3, lidR: 0.3, browY: 0.7, smile: 1, mOpen: 0.15, mW: 18, puff: 2, hLx: -56, hLy: -24, hRx: 56, hRy: -24, gL: 1, gR: 1, sq: -0.04 }),
  oops: face({ browL: -16, browR: -16, browY: 1.2, mOpen: 0.28, mW: 14, smile: 0.12, lookX: 0.7, lookY: 0.2, hRx: 34, hRy: -108, hRr: 20, rot: -3, blush: 1 }),
}

export const SCENES = {
  idle, eat, chase, juggle, dance, nap, wave: wave_, peek, cheer, shrug, catch: catch_, rummage, sign, tangled, cord, lost, invite,
  giggle, wink, spin, flex, sneeze, peekaboo, moonwalk, ...faces,
}
export type SceneName = keyof typeof SCENES
export const LOADING_SCENES: SceneName[] = ['eat', 'chase', 'juggle', 'dance', 'nap']
export const TAP_SCENES: SceneName[] = ['giggle', 'cheer', 'wink', 'spin', 'flex', 'wave']
export const RARE_SCENES: SceneName[] = ['sneeze', 'peekaboo', 'moonwalk']
