/**
 * Chip's skeleton. `frame` turns a pose (plain numbers) into SVG attributes.
 * Every pose, scene and still picture goes through here, so he always looks the same.
 *
 * Space: the ground is y = 0 and up is negative. Hands use the bag's own space, where
 * (0, 0) is the middle of the bag's bottom edge, so they follow when the bag moves.
 * Feet use the ground's space, so they stay planted.
 */
export type Layer = 'in' | 'front'
export type Pt = [number, number]

export interface Pose {
  x: number
  y: number
  rot: number
  /** 1 is fully squashed, below 0 is stretched. */
  sq: number
  /** Leans the top of the bag sideways, in degrees. */
  skew: number
  puff: number
  lookX: number
  lookY: number
  lidL: number
  lidR: number
  /** Lower lids. High values make happy closed eyes. */
  low: number
  pupil: number
  browY: number
  browL: number
  browR: number
  mOpen: number
  mW: number
  smile: number
  mX: number
  mY: number
  tongue: number
  blush: number
  hLx: number
  hLy: number
  /** Extra turn of the hand, in degrees. */
  hLr: number
  hRx: number
  hRy: number
  hRr: number
  /** How much the arm bows. 1 is natural, 0 is straight, below 0 bows the other way. */
  bL: number
  bR: number
  /** Fingers: 0 is open, 1 is a fist. */
  gL: number
  gR: number
  /** Pointing with the first finger, 0 to 1. Below 0 the middle finger sticks out, which only the confused face uses. */
  pL: number
  pR: number
  /** Thumb, from -1 to 1. The sign picks the side. */
  tL: number
  tR: number
  fLx: number
  fLy: number
  fLr: number
  fRx: number
  fRy: number
  fRr: number
  /** Which way his shoes point. 0 is out to the sides, 1 is both right, -1 is both left. */
  turn: number
  zL: Layer
  zR: Layer
}

export const REST: Pose = {
  x: 0, y: 0, rot: 0, sq: 0, skew: 0, puff: 0,
  lookX: 0, lookY: 0, lidL: 0.06, lidR: 0.06, low: 0, pupil: 1, browY: 0, browL: 0, browR: 0,
  mOpen: 0.25, mW: 16, smile: 0.8, mX: 0, mY: 0, tongue: 0.4, blush: 0.6,
  hLx: -66, hLy: -17, hLr: 0, hRx: 66, hRy: -17, hRr: 0, bL: 1, bR: 1,
  gL: 0.25, gR: 0.25, pL: 0, pR: 0, tL: 0, tR: 0,
  fLx: -21, fLy: 0, fLr: 0, fRx: 21, fRy: 0, fRr: 0, turn: 0,
  zL: 'front', zR: 'front',
}

/** Each color can be changed from outside with a CSS variable of the same name. */
export const COLORS = {
  ink: '#2b1b3d',
  bag: '#1fc4b2',
  bagDark: '#0e9a8f',
  bagLight: '#8af0e2',
  band: '#fff4dc',
  inside: '#0a4a47',
  glove: '#fffaf0',
  shoe: '#fffaf0',
  sole: '#ffc23d',
  chip: '#ffc93f',
  chipDark: '#e9992b',
  blush: '#ff9d8f',
  mouth: '#4a1230',
  tongue: '#ff8195',
}
export type ColorName = keyof typeof COLORS
export const paint = (name: ColorName) => `var(--chip-${name}, ${COLORS[name]})`

/** How high the bag's bottom sits when he stands. */
export const HIP = 38
export const BAG_H = 118
/** Just outside the bag's edge, so an arm looks the same in front of the bag or reaching into it. */
export const SHOULDER: Pt = [56, -64]
const ARM = 55
const LEG = 37
const NEAR = 22
/** Where a held thing sits, along the hand. */
const GRIP = 15
export const MOUTH_Y = -40

const r1 = (n: number) => Math.round(n * 10) / 10
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
const f = (n: Pt) => `${r1(n[0])} ${r1(n[1])}`

export function bagMatrix(p: Pose) {
  const sy = 1 - p.sq
  const sx = 1 + p.sq * 0.7
  const a = (p.rot * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  const k = Math.tan((p.skew * Math.PI) / 180)
  const ox = p.x
  const oy = p.y - HIP
  // Scale, then lean, then turn, then move.
  const m = (x: number, y: number): Pt => {
    const X = x * sx - k * y * sy
    const Y = y * sy
    return [ox + c * X - s * Y, oy + s * X + c * Y]
  }
  return {
    at: ([x, y]: Pt): Pt => m(x, y),
    /** From the ground's space back into the bag's space. */
    back: ([wx, wy]: Pt): Pt => {
      const dx = wx - ox
      const dy = wy - oy
      const X = c * dx + s * dy
      const Y = -s * dx + c * dy
      const y = Y / sy
      return [(X + k * y * sy) / sx, y]
    },
    css: `translate(${r1(ox)} ${r1(oy)}) rotate(${r1(p.rot)}) skewX(${r1(-p.skew)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`,
  }
}

function bag(p: Pose) {
  const b = p.puff * 2.4
  const top = -BAG_H
  // The torn rim: a row of small teeth that dips in the middle at the front and rises at the back.
  const teeth = (dip: number, up: number) => {
    const n = 9
    let d = ''
    for (let i = 1; i <= n * 2; i++) {
      const x = -43 + (86 * i) / (n * 2)
      const y = top + dip * (1 - (x / 43) ** 2) - (i % 2 ? up : 0)
      d += `L${r1(x)} ${r1(y)}`
    }
    return d
  }
  const left = `C${-53 - b} -28 ${-55 - b} -82 -43 ${top}`
  const right = `C${55 + b} -82 ${53 + b} -28 42 -9`
  const body = `M-40 0L-42 -9${left}${teeth(7, 3.2)}${right}L40 0Q0 3 -40 0Z`
  const inside = `M-43 ${top}${teeth(-15, 3.2)}Q0 ${top + 20} -43 ${top}Z`
  // The lighter strip under the rim, and the pressed strip along the bottom.
  const band = `M-60 ${top - 8}H60V${top + 8}Q0 ${top + 22} -60 ${top + 8}Z`
  return { body, inside, band }
}

/** Length of a curve, measured in a few straight steps. */
function curveLength(a: Pt, b: Pt, c: Pt, d: Pt) {
  let len = 0
  let px = a[0]
  let py = a[1]
  for (let i = 1; i <= 8; i++) {
    const t = i / 8
    const u = 1 - t
    const x = u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0]
    const y = u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]
    len += Math.hypot(x - px, y - py)
    px = x
    py = y
  }
  return len
}

/**
 * A soft limb with a fixed length. It bows toward `out`, which points away from the body,
 * so elbows and knees never fold in toward him. When pulled past its length it thins a little.
 */
function limb(a: Pt, d: Pt, len: number, out: Pt, amount: number) {
  const dx = d[0] - a[0]
  const dy = d[1] - a[1]
  const dist = Math.hypot(dx, dy) || 0.001
  const nx = -dy / dist
  const ny = dx / dist
  const side = Math.sin(clamp((nx * out[0] + ny * out[1]) * 1.6, -1, 1) * (Math.PI / 2)) * amount
  const ctrl = (c: number): [Pt, Pt] => [
    [a[0] + dx * 0.3 + nx * c, a[1] + dy * 0.3 + ny * c],
    [a[0] + dx * 0.74 + nx * c, a[1] + dy * 0.74 + ny * c],
  ]
  let c = 0
  if (dist < len) {
    let lo = 0
    let hi = len
    for (let i = 0; i < 11; i++) {
      c = (lo + hi) / 2
      const [b1, c1] = ctrl(c)
      if (curveLength(a, b1, c1, d) < len) lo = c
      else hi = c
    }
  }
  const [b, cc] = ctrl(c * side)
  const thin = clamp(Math.sqrt(len / Math.max(dist, len)), 0.72, 1)
  return { a, b, c: cc, d, thin }
}
type Curve = ReturnType<typeof limb>
const curvePath = (l: Curve) => `M${f(l.a)}C${f(l.b)} ${f(l.c)} ${f(l.d)}`
/** The hand mostly points away from the shoulder, and turns a little with the end of the curve. */
function curveAngle(l: Curve) {
  const straight = Math.atan2(l.d[1] - l.a[1], l.d[0] - l.a[0])
  const end = Math.atan2(l.d[1] - l.c[1], l.d[0] - l.c[0])
  const diff = Math.atan2(Math.sin(end - straight), Math.cos(end - straight))
  return ((straight + diff * 0.35) * 180) / Math.PI
}

/** The glove points right, with the wrist at (0, 0). Fingers curl in smoothly, so a hand never snaps shut. */
export const PALM = 'M-2 0C-2 -7 3 -10.500 9 -10.500C15 -10.500 19.500 -6 19.500 0C19.500 6 15 10.500 9 10.500C3 10.500 -2 7 -2 0Z'
function fingers(curl: number, point: number, thumb: number, side: number) {
  const first = clamp(point)
  const middle = clamp(-point)
  const shut = Math.max(first, middle)
  let d = ''
  for (const n of [-1, 0, 1]) {
    const a = (n * 36 * Math.PI) / 180
    // The first finger is the one nearest his thumb. It swings round to point straight ahead.
    const out = n === side ? first : n === 0 ? middle : 0
    const c = out ? lerp(curl, 0, out) : Math.max(curl, shut)
    const aim = n === side ? a * (1 - first) : a
    const from: Pt = [9 + Math.cos(a) * 8, Math.sin(a) * 8 + (n === side ? side * first * 2 : 0)]
    const len = lerp(8.5, 2, c) + out * 10
    d += `M${r1(from[0])} ${r1(from[1])}L${r1(from[0] + Math.cos(aim) * len)} ${r1(from[1] + Math.sin(aim) * len)}`
  }
  // A pointing hand shows its thumb beside the first finger, so it can only read as pointing.
  const t = Math.abs(thumb) > first * 0.5 ? thumb : -side * first * 0.5
  if (Math.abs(t) > 0.04) {
    const s = Math.sign(t)
    d += `M7 ${r1(-s * 6)}L${r1(5)} ${r1(-s * (6 + Math.abs(t) * 15))}`
  }
  return d
}

/** A ruffled chip. Each bite is a round piece taken out of the right side. */
function ruffled(bites: { x: number; y: number; r: number }[]) {
  const pts: Pt[] = []
  for (let i = 0; i < 88; i++) {
    const a = (i / 88) * Math.PI * 2
    const r = 1 + 0.045 * Math.sin(a * 11)
    let x = Math.cos(a) * 18.5 * r + Math.sin(a * 2) * 1.4
    let y = Math.sin(a) * 14 * r + Math.cos(a * 2) * 1.6
    for (const b of bites) {
      const d = Math.hypot(x - b.x, y - b.y)
      if (d < b.r) {
        const t = Math.atan2(y - b.y, x - b.x)
        x = b.x - Math.abs(Math.cos(t)) * b.r
        y = b.y + Math.sin(t) * b.r
      }
    }
    pts.push([x, y])
  }
  return `M${pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')}Z`
}
export const CHIP_SHAPES = [
  ruffled([]),
  ruffled([{ x: 20, y: -6, r: 9 }, { x: 20, y: 7, r: 9 }]),
  ruffled([{ x: 14, y: -8, r: 11 }, { x: 13, y: 7, r: 11 }, { x: 22, y: 0, r: 12 }]),
  ruffled([{ x: 6, y: -9, r: 12 }, { x: 5, y: 8, r: 12 }, { x: 14, y: 0, r: 13 }]),
]
export const CHIP_RIDGES = ['M-12 -7L-8 9M-5 -11L-1 12M3 -11L6 10', 'M-12 -7L-8 9M-5 -11L-1 12', 'M-12 -7L-8 9M-5 -11L-2 11', 'M-12 -7L-8 9']

export const EYES = { x: 15.5, y: -71, rx: 13.5, ry: 17 }
function eyelid(x: number, lid: number, low: number) {
  const { y, rx, ry } = EYES
  const w = rx + 3
  const top = y - ry - 3
  const happy = clamp((low - 0.55) / 0.4)
  const cut = lerp(lerp(top, y + ry * 0.42, Math.min(1, lid)), y + ry * 0.35, happy)
  const sag = lerp(2, 5, lid)
  const bot = y + ry + 3
  const rise = lerp(bot, y - ry * 0.05, Math.min(1, low))
  // Fully closed: the lower lid comes up to meet the upper one, with the line between them.
  const shut = clamp((lid - 0.82) / 0.18) * (1 - happy)
  const under = shut > 0 ? `M${x - w} ${bot + 4}H${x + w}V${r1(lerp(bot, cut + 1.4, shut))}Q${x} ${r1(lerp(bot, cut + sag + 1.4, shut))} ${x - w} ${r1(lerp(bot, cut + 1.4, shut))}Z` : null
  return {
    upper: `M${x - w} ${top - 4}H${x + w}V${r1(cut)}Q${x} ${r1(cut + sag)} ${x - w} ${r1(cut)}Z`,
    upperEdge: `M${x - w} ${r1(cut)}Q${x} ${r1(cut + sag)} ${x + w} ${r1(cut)}`,
    lower: under ?? `M${x - w} ${bot + 4}H${x + w}V${r1(rise + low * 4)}Q${x} ${r1(rise - low * 9)} ${x - w} ${r1(rise + low * 4)}Z`,
    lowerEdge: `M${x - w} ${r1(rise + low * 4)}Q${x} ${r1(rise - low * 9)} ${x + w} ${r1(rise + low * 4)}`,
  }
}

function mouth(p: Pose) {
  const w = p.mW
  const x = p.mX
  const y = MOUTH_Y + p.mY
  const cy = y - p.smile * 4
  const o = Math.max(0, p.mOpen)
  // The upper lip bows down with a smile and up with a frown or an "oh".
  const top = y + p.smile * 6.5 - o * (p.smile > 0 ? 1 : 8)
  const low = y + p.smile * 6.5 + o * 29
  const round = lerp(0.62, 0.95, Math.min(1, o))
  const d = `M${r1(x - w)} ${r1(cy)}Q${r1(x)} ${r1(top + (top - cy) * 0.6)} ${r1(x + w)} ${r1(cy)}C${r1(x + w * round)} ${r1(low)} ${r1(x - w * round)} ${r1(low)} ${r1(x - w)} ${r1(cy)}Z`
  const depth = Math.max(0, (low - top) * 0.72)
  const teeth = clamp((o - 0.22) / 0.2) * clamp((p.smile - 0.1) / 0.3)
  return {
    d,
    tongue: `translate(${r1(x)} ${r1(top + depth + 5 - p.tongue * 5)}) scale(${(w / 18).toFixed(2)} ${clamp(o, 0.2, 1.2).toFixed(2)})`,
    // Teeth slide down from behind the lip, so they never pop in.
    teeth: `M${r1(x - w)} ${r1(cy - 8)}H${r1(x + w)}V${r1(top - 3 + teeth * (4 + o * 2))}Q${r1(x)} ${r1(top - 2 + teeth * (7 + o * 3))} ${r1(x - w)} ${r1(top - 3 + teeth * (4 + o * 2))}Z`,
  }
}

export interface Arm {
  /** Where the wrist is, on the ground's space. */
  hand: Pt
  /** Where a held thing sits. */
  grip: Pt
  /** Which way the hand points, in degrees. */
  angle: number
  d: string
  thin: number
}
/** Works out both arms. Scenes use this to put things exactly in his hands. */
export function arms(p: Pose): { L: Arm; R: Arm } {
  const m = bagMatrix(p)
  const one = (s: 'L' | 'R'): Arm => {
    const k = s === 'L' ? -1 : 1
    const shoulder = m.at([k * SHOULDER[0], SHOULDER[1]])
    // A hand never sits right on the shoulder. Close in, it is nudged out, so it swings around instead of folding up.
    const far = Math.hypot(p[`h${s}x`] - k * SHOULDER[0], p[`h${s}y`] - SHOULDER[1]) || 0.001
    const push = (far ** 6 + NEAR ** 6) ** (1 / 6) / far
    const hand = m.at([k * SHOULDER[0] + (p[`h${s}x`] - k * SHOULDER[0]) * push, SHOULDER[1] + (p[`h${s}y`] - SHOULDER[1]) * push])
    // Out to the side and a little down, turned with the body.
    const a = (p.rot * Math.PI) / 180
    const ox = k * 0.91
    const oy = 0.41
    const out: Pt = [ox * Math.cos(a) - oy * Math.sin(a), ox * Math.sin(a) + oy * Math.cos(a)]
    const l = limb(shoulder, hand, ARM, out, p[`b${s}`])
    // Reaching into his own top: the arm goes up the outside, over the rim, and down inside.
    const deep = p[`z${s}`] === 'in' ? clamp((p[`h${s}y`] + 140) / 32) : 0
    if (deep > 0) {
      const b = m.at([k * 80, -112])
      const c = m.at([k * 30, -168])
      l.b = [lerp(l.b[0], b[0], deep), lerp(l.b[1], b[1], deep)]
      l.c = [lerp(l.c[0], c[0], deep), lerp(l.c[1], c[1], deep)]
      l.thin = lerp(l.thin, 0.8, deep)
    }
    const angle = curveAngle(l) + p[`h${s}r`]
    const t = (angle * Math.PI) / 180
    return { hand, grip: [hand[0] + Math.cos(t) * GRIP, hand[1] + Math.sin(t) * GRIP], angle, d: curvePath(l), thin: l.thin }
  }
  return { L: one('L'), R: one('R') }
}
/** The middle of his mouth, on the ground's space. */
export const mouthAt = (p: Pose): Pt => bagMatrix(p).at([p.mX, MOUTH_Y + p.mY + 6 + Math.max(0, p.mOpen) * 10])

export type Attrs = Record<string, string | number>
export type Frame = Record<string, Attrs>

/**
 * `past` is the pose a moment ago. The chips sticking out of his top lag behind it a little,
 * which makes them bounce when he moves.
 */
export function frame(p: Pose, past: Pose = p): Frame {
  const m = bagMatrix(p)
  const b = bag(p)
  const out: Frame = {}
  const height = Math.max(0, -p.y)
  out.shadow = { transform: `translate(${r1(p.x)} 5) scale(${(1 - Math.min(0.5, height / 170)).toFixed(2)} 1)` }
  out.bagBack = { transform: m.css }
  out.bagFront = { transform: m.css }
  out.inside = { d: b.inside }
  out.body = { d: b.body }
  out.bodyClip = { d: b.body }
  out.band = { d: b.band }
  const lagX = clamp((past.x - p.x) * 0.9 + (past.rot - p.rot) * 1.3 + (past.skew - p.skew) * 1.2, -9, 9)
  const lagY = clamp((past.y - p.y) * 0.8 - (past.sq - p.sq) * 60, -8, 8)
  out.tuft = { transform: `${m.css} translate(${r1(lagX * 0.5)} ${r1(lagY)}) rotate(${r1(lagX * 1.5)} 0 ${-BAG_H})` }

  const arm = arms(p)
  for (const s of ['L', 'R'] as const) {
    const k = s === 'L' ? -1 : 1
    const a = arm[s]
    out[`arm${s}`] = { d: a.d, strokeWidth: r1(9 * a.thin) }
    out[`armO${s}`] = { d: a.d, strokeWidth: r1(9 * a.thin + 6) }
    out[`hand${s}`] = { transform: `translate(${f(a.hand)}) rotate(${r1(a.angle)})` }
    const fd = fingers(clamp(p[`g${s}`]), p[`p${s}`], p[`t${s}`], -k)
    out[`fingers${s}`] = { d: fd }
    out[`fingersO${s}`] = { d: fd }

    const hip = m.at([k * 19, -3])
    const foot: Pt = [p[`f${s}x`], p[`f${s}y`] - 9]
    const l = limb(hip, foot, LEG, [k, -0.15], 1)
    out[`leg${s}`] = { d: curvePath(l), strokeWidth: r1(10 * l.thin) }
    out[`legO${s}`] = { d: curvePath(l), strokeWidth: r1(10 * l.thin + 6) }
    out[`shoe${s}`] = { transform: `translate(${f(foot)}) rotate(${r1(p[`f${s}r`])}) scale(${(k * (1 - Math.abs(p.turn)) + p.turn).toFixed(2)} 1)` }

    const e = eyelid(k * EYES.x, p[`lid${s}`], p.low)
    out[`lidU${s}`] = { d: e.upper }
    out[`lidUe${s}`] = { d: e.upperEdge }
    out[`lidD${s}`] = { d: e.lower }
    out[`lidDe${s}`] = { d: e.lowerEdge }
    out[`pupil${s}`] = { transform: `translate(${r1(k * EYES.x - k * 1.5 + p.lookX * 5.2)} ${r1(EYES.y + 1 + p.lookY * 6.5)}) scale(${p.pupil.toFixed(2)})` }
    out[`brow${s}`] = { transform: `translate(${k * EYES.x} ${r1(EYES.y - 23 - p.browY * 5)}) rotate(${r1(k * p[`brow${s}`])})` }
  }
  const mo = mouth(p)
  out.mouth = { d: mo.d }
  out.mouthClip = { d: mo.d }
  out.tongue = { transform: mo.tongue }
  out.teeth = { d: mo.teeth }
  const cheek = (0.55 + p.blush * 0.5).toFixed(2)
  out.blushL = { transform: `translate(-35 -49) scale(${cheek})` }
  out.blushR = { transform: `translate(35 -49) scale(${cheek})` }
  return out
}
