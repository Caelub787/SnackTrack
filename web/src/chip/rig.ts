/**
 * Chip's skeleton. `frame` turns a pose (plain numbers) into SVG attributes.
 * Every pose, scene and still picture goes through here, so he always looks the same.
 *
 * Space: the ground is y = 0 and up is negative. Hands use the bag's own space, where
 * (0, 0) is the middle of the bag's bottom edge, so they follow when the bag moves.
 */
export type HandShape = 'open' | 'fist' | 'grip' | 'point' | 'thumb'
export type Layer = 'back' | 'in' | 'front'

export interface Pose {
  x: number
  y: number
  rot: number
  /** 1 is fully squashed, below 0 is stretched. */
  sq: number
  open: number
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
  hLr: number
  hLb: number
  hRx: number
  hRy: number
  hRr: number
  hRb: number
  fLx: number
  fLy: number
  fLr: number
  fRx: number
  fRy: number
  fRr: number
  kL: number
  kR: number
  /** Chip held in a hand: size, and bites taken from 0 to 3. */
  cL: number
  cR: number
  bite: number
  handL: HandShape
  handR: HandShape
  zL: Layer
  zR: Layer
}

export const REST: Pose = {
  x: 0, y: 0, rot: 0, sq: 0, open: 0, puff: 0,
  lookX: 0, lookY: 0, lidL: 0.06, lidR: 0.06, low: 0, pupil: 1, browY: 0, browL: 0, browR: 0,
  mOpen: 0.25, mW: 17, smile: 0.8, mX: 0, mY: 0, tongue: 0.4, blush: 0.6,
  hLx: -72, hLy: -14, hLr: 0, hLb: 0.75, hRx: 72, hRy: -14, hRr: 0, hRb: 0.75,
  fLx: -25, fLy: 0, fLr: 0, fRx: 25, fRy: 0, fRr: 0, kL: 0.6, kR: 0.6,
  cL: 0, cR: 0, bite: 0, handL: 'open', handR: 'open', zL: 'front', zR: 'front',
}

export const COLORS = {
  ink: '#2b1b3d',
  bag: '#19c5ae',
  bagDark: '#0f9f91',
  lid: '#16b09c',
  bagLight: '#7ff0dc',
  inside: '#3a1f63',
  limb: '#6a35d9',
  glove: '#fff6e3',
  shoe: '#ff5d73',
  sole: '#fff6e3',
  chip: '#ffc23d',
  chipDark: '#e8932a',
  blush: '#ff8fa3',
  mouth: '#5a1638',
  tongue: '#ff7a8a',
}

/** How high the bag's bottom sits when he stands. */
export const HIP = 46
export const BAG_H = 128
const ARM = 104
const LEG = 50

const r1 = (n: number) => Math.round(n * 10) / 10
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
type Pt = [number, number]

export function bagMatrix(p: Pose) {
  const sy = 1 - p.sq
  const sx = 1 + p.sq * 0.75
  const a = (p.rot * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  const ox = p.x
  const oy = p.y - HIP
  return {
    at: ([x, y]: Pt): Pt => [ox + c * x * sx - s * y * sy, oy + s * x * sx + c * y * sy],
    css: `translate(${r1(ox)} ${r1(oy)}) rotate(${r1(p.rot)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`,
  }
}

/** The zigzag edge along the top of the bag. */
function zig(w: number, y: (x: number) => number, up: number): Pt[] {
  const n = 11
  const out: Pt[] = []
  for (let i = 0; i <= n * 2; i++) {
    const x = -w + (2 * w * i) / (n * 2)
    out.push([x, y(x) - (i % 2 ? up : 0)])
  }
  return out
}
const line = (pts: Pt[]) => pts.map(([x, y]) => `L${r1(x)} ${r1(y)}`).join('')

function bag(p: Pose) {
  const o = p.open
  const w = 43 + o * 8
  const b = p.puff * 3
  const curve = (x: number) => 1 - (x / w) ** 2
  const front = zig(w, (x) => -BAG_H + 6 + o * 20 * curve(x), 4.5)
  const back = zig(w, (x) => -BAG_H + 6 - o * 13 * curve(x), 4.5)
  const neckY = -106
  const side = (s: number) => `C${s * (62 + b)} -26 ${s * (66 + b)} -64 ${s * (56 + b)} -88C${s * 53} -97 ${s * (45 + o * 3)} -101 ${s * (43 + o * 4)} ${neckY}`
  const body =
    `M-45 -5C-52 -4 -52 -4 -50 -8${side(-1)}` +
    line(front) +
    `L${r1(43 + o * 4)} ${neckY}C${45 + o * 3} -101 53 -97 ${56 + b} -88C${66 + b} -64 ${62 + b} -26 50 -8C52 -4 52 -4 45 -5` +
    'Q22 1 0 0Q-22 1 -45 -5Z'
  const inside = `M${-43 - o * 4} ${neckY}${line(back)}L${43 + o * 4} ${neckY}Z`
  // Two pressed lines across the seal. They bend with the lip.
  const seal = (dy: number, k: number) => `M${r1(-w + 1)} ${r1(-BAG_H + dy)}Q0 ${r1(-BAG_H + dy + o * 38 * k)} ${r1(w - 1)} ${r1(-BAG_H + dy)}`
  return { body, inside, seal: seal(13, 0.95) + seal(18, 0.85) }
}

const splitCubic = (a: Pt, b: Pt, c: Pt, d: Pt) => {
  const m = (p: Pt, q: Pt): Pt => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
  const ab = m(a, b)
  const bc = m(b, c)
  const cd = m(c, d)
  const x = m(ab, bc)
  const y = m(bc, cd)
  const mid = m(x, y)
  const f = (n: Pt) => `${r1(n[0])} ${r1(n[1])}`
  return { upper: `M${f(a)}C${f(ab)} ${f(x)} ${f(mid)}`, lower: `M${f(mid)}C${f(y)} ${f(cd)} ${f(d)}` }
}

/** A noodle: it keeps its length when it can, bends when there is slack, and stretches when pulled. */
function limb(a: Pt, d: Pt, len: number, bend: number, side: number, drag: Pt, over?: { k: number; b: Pt; c: Pt }) {
  const dx = d[0] - a[0]
  const dy = d[1] - a[1]
  const dist = Math.hypot(dx, dy) || 1
  const slack = Math.sqrt(Math.max(0, len * len - dist * dist))
  // Elbows and knees point away from the body, or down when the hand crosses in front.
  const lean = ((-dy / dist) * side + (dx / dist) * 0.55) * 3
  const h = slack * 0.62 * bend * Math.max(-1, Math.min(1, lean))
  const nx = -dy / dist
  const ny = dx / dist
  let b: Pt = [a[0] + dx * 0.28 + nx * h + drag[0] * 0.6, a[1] + dy * 0.28 + ny * h + drag[1] * 0.6]
  let c: Pt = [a[0] + dx * 0.74 + nx * h + drag[0], a[1] + dy * 0.74 + ny * h + drag[1]]
  if (over && over.k > 0) {
    b = [lerp(b[0], over.b[0], over.k), lerp(b[1], over.b[1], over.k)]
    c = [lerp(c[0], over.c[0], over.k), lerp(c[1], over.c[1], over.k)]
  }
  const thin = Math.min(1.08, Math.max(0.62, Math.sqrt(len / Math.max(dist, len * 0.86))))
  return { ...splitCubic(a, b, c, d), thin, angle: (Math.atan2(d[1] - c[1], d[0] - c[0]) * 180) / Math.PI }
}

/** Hand drawings point right, with the wrist at (0, 0). Each has lines for fingers and one palm. */
export const HANDS: Record<HandShape, { fingers: string; palm: string; lines: string }> = {
  open: { fingers: 'M13 -6L23 -11M15 0L27 0M13 6L23 10M6 -8L7 -18', palm: 'M-3 0C-3 -10 5 -12 11 -11C19 -10 21 -5 21 0C21 6 18 11 10 11C3 11 -3 9 -3 0Z', lines: '' },
  fist: { fingers: 'M7 -8L15 -10', palm: 'M-3 0C-4 -11 4 -14 12 -13C21 -12 24 -6 24 0C24 8 20 13 11 13C3 13 -3 9 -3 0Z', lines: 'M17 -7Q21 -6 21 -3M17 0Q22 0 22 3M15 7Q19 7 20 9' },
  grip: { fingers: 'M9 -9Q17 -17 24 -10M13 7Q22 9 25 1', palm: 'M-3 0C-3 -10 4 -12 10 -11C17 -10 19 -5 19 0C19 6 17 11 10 11C3 11 -3 9 -3 0Z', lines: '' },
  point: { fingers: 'M14 -5L31 -6M6 -8L10 -16', palm: 'M-3 0C-3 -10 5 -12 11 -11C19 -10 21 -5 21 0C21 7 18 12 10 12C3 12 -3 9 -3 0Z', lines: 'M14 2Q19 2 19 5M13 7Q17 8 17 10' },
  thumb: { fingers: 'M7 -7L6 -22', palm: 'M-3 0C-4 -11 4 -13 12 -12C21 -11 24 -6 24 0C24 8 20 13 11 13C3 13 -3 9 -3 0Z', lines: 'M17 -6Q21 -5 21 -2M17 1Q22 1 22 4M15 8Q19 8 20 10' },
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
]
export const CHIP_RIDGES = 'M-12 -7L-8 9M-5 -11L-1 12M3 -11L6 10'

const EYE = { x: 18, y: -76, rx: 14.5, ry: 18 }
export function eyelid(x: number, lid: number, low: number) {
  const { y, rx, ry } = EYE
  const w = rx + 3
  const top = y - ry - 3
  const happy = Math.max(0, Math.min(1, (low - 0.55) / 0.4))
  const cut = lerp(lerp(top, y + ry * 0.42, Math.min(1, lid)), y + ry * 0.35, happy)
  const sag = lerp(2, 5, lid)
  const bot = y + ry + 3
  const rise = lerp(bot, y - ry * 0.05, Math.min(1, low))
  // Fully closed: the lower lid comes up to meet the upper one, with the line between them.
  const shut = Math.max(0, Math.min(1, (lid - 0.82) / 0.18)) * (1 - happy)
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
  const y = -43 + p.mY
  const cy = y - p.smile * 4
  const o = Math.max(0, p.mOpen)
  // The upper lip bows down with a smile and up with a frown or an "oh".
  const top = y + p.smile * 7 - o * (p.smile > 0 ? 1 : 9)
  const low = y + p.smile * 7 + o * 34
  const round = lerp(0.62, 0.95, Math.min(1, o))
  const d = `M${r1(x - w)} ${r1(cy)}Q${r1(x)} ${r1(top + (top - cy) * 0.6)} ${r1(x + w)} ${r1(cy)}C${r1(x + w * round)} ${r1(low)} ${r1(x - w * round)} ${r1(low)} ${r1(x - w)} ${r1(cy)}Z`
  const depth = Math.max(0, (low - top) * 0.72)
  return { d, tongue: `translate(${r1(x)} ${r1(top + depth + 5 - p.tongue * 5)}) scale(${(w / 18).toFixed(2)} ${Math.max(0.2, Math.min(1.2, o)).toFixed(2)})`, teeth: `M${r1(x - w)} ${r1(cy - 6)}H${r1(x + w)}V${r1(top + 1 + o * 2)}Q${r1(x)} ${r1(top + 4 + o * 3)} ${r1(x - w)} ${r1(top + 1 + o * 2)}Z`, teethOn: o > 0.3 && p.smile > 0.2 ? 1 : 0, lineOnly: o < 0.05 }
}

export type Attrs = Record<string, string | number>
export type Frame = Record<string, Attrs>
/** How far each part trails behind the body. Worked out from the pose a moment ago. */
export interface Drag {
  hand: Pt
  arm: Pt
}
const NONE: Drag = { hand: [0, 0], arm: [0, 0] }

export function frame(p: Pose, drag: Drag = NONE): Frame {
  const m = bagMatrix(p)
  const b = bag(p)
  const out: Frame = {}
  const height = Math.max(0, -p.y)
  out.shadow = { transform: `translate(${r1(p.x)} 7) scale(${(1 - Math.min(0.55, height / 160)).toFixed(2)} 1)`, opacity: r1(Math.max(0.25, 1 - height / 120)) }
  out.bagBack = { transform: m.css }
  out.bagFront = { transform: m.css }
  out.inside = { d: b.inside }
  out.innerChips = { opacity: p.open > 0.12 ? 1 : 0, transform: `translate(0 ${r1(16 - Math.min(1, p.open) * 16)})` }
  out.body = { d: b.body }
  out.bodyClip = { d: b.body }
  out.seal = { d: b.seal }

  for (const s of ['L', 'R'] as const) {
    const k = s === 'L' ? -1 : 1
    const shoulder = m.at([k * 51, -60])
    const h0 = m.at([p[`h${s}x`], p[`h${s}y`]])
    const hand: Pt = [h0[0] + drag.hand[0], h0[1] + drag.hand[1]]
    // Reaching into the bag: the arm goes out, up over the rim, and down inside.
    const over = p[`z${s}`] === 'in' ? { k: Math.max(0, Math.min(1, (p[`h${s}y`] + 166) / 60)), b: m.at([k * 116, -92]), c: m.at([k * 20, -222]) } : undefined
    const a = limb(shoulder, hand, ARM, p[`h${s}b`], k, drag.arm, over)
    out[`armU${s}`] = out[`armUo${s}`] = { d: a.upper }
    out[`armD${s}`] = out[`armDo${s}`] = { d: a.lower }
    out[`armW${s}`] = { strokeWidth: r1(12 * a.thin) }
    out[`armWo${s}`] = { strokeWidth: r1(12 * a.thin + 6) }
    // Hands mirror so the thumb stays on the upper side.
    const flip = Math.abs(a.angle) > 90 ? -1 : 1
    out[`hand${s}`] = { transform: `translate(${r1(hand[0])} ${r1(hand[1])}) rotate(${r1(a.angle + p[`h${s}r`])}) scale(1 ${flip})` }
    const shape = HANDS[p[`hand${s}`]]
    out[`fingersO${s}`] = out[`fingers${s}`] = { d: shape.fingers }
    out[`palm${s}`] = { d: shape.palm }
    out[`lines${s}`] = { d: shape.lines || 'M0 0' }
    const size = p[`c${s}`]
    out[`held${s}`] = { opacity: size > 0.05 ? 1 : 0, transform: `translate(37 -5) rotate(-15) scale(${(size * 1.15).toFixed(2)})` }
    out[`heldShape${s}`] = { d: CHIP_SHAPES[Math.min(2, Math.round(p.bite))]! }

    const hip = m.at([k * 22, -6])
    const foot: Pt = [p[`f${s}x`], p[`f${s}y`] - 11]
    const l = limb(hip, foot, LEG, p[`k${s}`], k, [0, 0])
    out[`legU${s}`] = out[`legUo${s}`] = { d: l.upper }
    out[`legD${s}`] = out[`legDo${s}`] = { d: l.lower }
    out[`legW${s}`] = { strokeWidth: r1(13 * l.thin) }
    out[`legWo${s}`] = { strokeWidth: r1(13 * l.thin + 6) }
    out[`shoe${s}`] = { transform: `translate(${r1(foot[0])} ${r1(foot[1])}) rotate(${r1(p[`f${s}r`])}) scale(${k} 1)` }

    const e = eyelid(k * EYE.x, p[`lid${s}`], p.low)
    out[`lidU${s}`] = { d: e.upper }
    out[`lidUe${s}`] = { d: e.upperEdge, opacity: p[`lid${s}`] > 0.02 && p.low < 0.75 ? 1 : 0 }
    out[`lidD${s}`] = { d: e.lower }
    out[`lidDe${s}`] = { d: e.lowerEdge, opacity: p.low > 0.05 ? 1 : 0 }
    out[`eyeLine${s}`] = { opacity: p.low > 0.9 || p[`lid${s}`] > 0.97 ? 0.45 : 1 }
    out[`pupil${s}`] = { transform: `translate(${r1(k * EYE.x - k * 1.5 + p.lookX * 5.5)} ${r1(EYE.y + 1 + p.lookY * 7)}) scale(${p.pupil.toFixed(2)})` }
    out[`brow${s}`] = { transform: `translate(${k * EYE.x} ${r1(EYE.y - 25 - p.browY * 6)}) rotate(${r1(k * p[`brow${s}`])})` }
  }
  const mo = mouth(p)
  out.mouth = { d: mo.d }
  out.mouthClip = { d: mo.d }
  out.tongue = { transform: mo.tongue, opacity: mo.lineOnly ? 0 : 1 }
  out.teeth = { d: mo.teeth, opacity: mo.teethOn }
  const cheek = (0.55 + p.blush * 0.5).toFixed(2)
  out.blushL = { transform: `translate(-37 -51) scale(${cheek})` }
  out.blushR = { transform: `translate(37 -51) scale(${cheek})` }
  return out
}
export const EYES = EYE
