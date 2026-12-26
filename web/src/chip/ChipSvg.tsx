import { memo } from 'react'
import { type Attrs, BAG_H, CHIP_RIDGES, CHIP_SHAPES, EYES, frame, type Frame, paint as c, PALM, type Pose } from './rig.ts'

export const VIEW = { x: -130, y: -222, w: 260, h: 240 }
const INK = { stroke: c('ink'), strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const FONT = 'Lilita One, Nunito, sans-serif'
export const CHIPS = 4
export const CRUMBS = 18
export const MARKS = 3
export const TICKS = 5

type Spot = { x: number; y: number; r: number; s: number }
/** The loose things around him. */
export interface Props {
  /** Chips: place, size, turn, bites, and whether they sit inside the bag, under his hands, or over them. */
  chips?: (Spot & { b?: number; z?: 'in' | 'under' | 'over' })[]
  crumbs?: { x: number; y: number; s: number }[]
  sign?: Spot
  card?: Spot
  letter?: Spot
  /** A cord as a path, plus where the plug sits. */
  cord?: { d: string; x: number; y: number; r: number; over?: string }
  /** Small letters or marks: text, place, size. They grow and shrink, they never fade. */
  marks?: { t: string; x: number; y: number; s: number; r?: number }[]
  /** Little lines on the ground that slide past when he runs. */
  ticks?: { x: number; s: number }[]
}

const HIDE = 'translate(0 400) scale(0.01)'
const spot = (o: Spot | undefined): Attrs => ({ transform: o && o.s > 0.02 ? `translate(${o.x.toFixed(1)} ${o.y.toFixed(1)}) rotate(${o.r.toFixed(1)}) scale(${o.s.toFixed(3)})` : HIDE })

/** Attributes for the loose things. They use the same path from numbers to SVG as the body. */
export function propsFrame(p: Props): Frame {
  const f: Frame = {}
  for (let i = 0; i < CHIPS; i++) {
    const chip = p.chips?.[i]
    const b = Math.max(0, Math.min(3, Math.round(chip?.b ?? 0)))
    f[`loose${i}`] = spot(chip)
    f[`looseShape${i}`] = { d: CHIP_SHAPES[b]! }
    f[`looseRidge${i}`] = { d: CHIP_RIDGES[b]! }
  }
  for (let i = 0; i < MARKS; i++) {
    const m = p.marks?.[i]
    f[`mark${i}`] = spot(m && { x: m.x, y: m.y, r: m.r ?? 0, s: m.s })
    f[`markText${i}`] = { text: m?.t ?? '' }
  }
  for (let i = 0; i < CRUMBS; i++) {
    const k = p.crumbs?.[i]
    f[`crumb${i}`] = k && k.s > 0.15 ? { cx: k.x.toFixed(1), cy: k.y.toFixed(1), r: k.s.toFixed(1) } : { cx: 0, cy: 400, r: 0.1 }
  }
  for (let i = 0; i < TICKS; i++) {
    const k = p.ticks?.[i]
    f[`tick${i}`] = { transform: k && k.s > 0.03 ? `translate(${k.x.toFixed(1)} 9) scale(${k.s.toFixed(2)} 1)` : HIDE }
  }
  f.sign = spot(p.sign)
  f.card = spot(p.card)
  f.letter = spot(p.letter)
  f.cord = { d: p.cord?.d ?? 'M0 400' }
  f.cordO = f.cord
  f.cordTop = { d: p.cord?.over ?? 'M0 400' }
  f.cordTopO = f.cordTop
  f.plug = spot(p.cord && { x: p.cord.x, y: p.cord.y, r: p.cord.r, s: 1 })
  return f
}

export function ChipShape({ shape, ridge }: { shape?: Record<string, unknown>; ridge?: Record<string, unknown> }) {
  return (
    <>
      <path d={CHIP_SHAPES[0]} fill={c('chip')} strokeWidth={3} {...INK} {...shape} />
      <path d={CHIP_RIDGES[0]} fill="none" stroke={c('chipDark')} strokeWidth={2.4} strokeLinecap="round" {...ridge} />
    </>
  )
}

/** The pressed lines along the rim, drawn once. */
const RIM_LINES = Array.from({ length: 8 }, (_, i) => {
  const x = -33.4 + i * 9.56
  const y = -BAG_H + 7 * (1 - (x / 43) ** 2)
  return `M${x.toFixed(1)} ${(y + 3).toFixed(1)}V${(y + 9).toFixed(1)}`
}).join('')
const SEAL_LINES = Array.from({ length: 9 }, (_, i) => `M${-32 + i * 8} -7V-2`).join('')

/**
 * Draws Chip once. After that the player changes only the attributes that moved.
 * Every moving part has a data-part name.
 */
export const ChipSvg = memo(function ChipSvg({ pose, props, id, signText, className }: { pose: Pose; props: Props; id: string; signText?: string; className?: string }) {
  const f: Frame = { ...frame(pose), ...propsFrame(props) }
  const p = (name: string) => {
    const { text: _t, ...a } = f[name] ?? {}
    return { 'data-part': name, ...a }
  }
  const arm = (s: 'L' | 'R') => (
    <g key={s} data-arm={s}>
      <path fill="none" {...INK} {...p(`armO${s}`)} />
      <path fill="none" stroke={c('bag')} strokeLinecap="round" {...p(`arm${s}`)} />
      <g data-name={`hand-${s}`} {...p(`hand${s}`)}>
        <path fill="none" strokeWidth={15} {...INK} {...p(`fingersO${s}`)} />
        <path d={PALM} fill={c('glove')} strokeWidth={3} {...INK} />
        <path fill="none" stroke={c('glove')} strokeWidth={9} strokeLinecap="round" {...p(`fingers${s}`)} />
      </g>
    </g>
  )
  const leg = (s: 'L' | 'R') => (
    <g key={s}>
      <path fill="none" {...INK} {...p(`legO${s}`)} />
      <path fill="none" stroke={c('bag')} strokeLinecap="round" {...p(`leg${s}`)} />
      <g data-name={`shoe-${s}`} {...p(`shoe${s}`)}>
        <path d="M-9 -6C-7 -12 3 -13 8 -8C13 -3 26 -6 27 5V7H-10C-12 3 -11 -3 -9 -6Z" fill={c('shoe')} strokeWidth={3} {...INK} />
        <path d="M-11 5H27C29 5 29 10.500 26 10.500H-9C-12 10.500 -12 6 -11 5Z" fill={c('sole')} strokeWidth={3} {...INK} />
      </g>
    </g>
  )
  const eye = (s: 'L' | 'R') => {
    const x = (s === 'L' ? -1 : 1) * EYES.x
    return (
      <g key={s}>
        <g clipPath={`url(#${id}eye${s})`}>
          <ellipse cx={x} cy={EYES.y} rx={EYES.rx} ry={EYES.ry} fill="#fff" />
          <g data-name={`eye-${s}`} {...p(`pupil${s}`)}>
            <ellipse rx={7.4} ry={9.2} fill={c('ink')} />
            <circle cx={2.8} cy={-3.6} r={3} fill="#fff" />
            <circle cx={-2.6} cy={3.6} r={1.5} fill="#fff" />
          </g>
          <path data-name={`eyelid-${s}`} fill={c('bag')} {...p(`lidU${s}`)} />
          <path fill={c('bag')} {...p(`lidD${s}`)} />
          <path fill="none" strokeWidth={3} {...INK} {...p(`lidUe${s}`)} />
          <path fill="none" strokeWidth={3} {...INK} {...p(`lidDe${s}`)} />
        </g>
        <ellipse cx={x} cy={EYES.y} rx={EYES.rx} ry={EYES.ry} fill="none" strokeWidth={3} {...INK} />
        <g data-name={`brow-${s}`} {...p(`brow${s}`)}>
          <path d="M-8 2Q0 -4 8 2" fill="none" strokeWidth={4.5} {...INK} />
        </g>
      </g>
    )
  }
  const chips = (z: 'in' | 'under' | 'over') =>
    Array.from({ length: CHIPS }, (_, i) =>
      (props.chips?.[i]?.z ?? 'over') === z ? (
        <g key={i} data-chip-n={i} {...p(`loose${i}`)}>
          <ChipShape shape={p(`looseShape${i}`)} ridge={p(`looseRidge${i}`)} />
        </g>
      ) : null,
    )
  return (
    <svg viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`} width="100%" height="100%" className={className} aria-hidden="true" focusable="false" style={{ overflow: 'visible', display: 'block' }}>
      <defs>
        <clipPath id={`${id}body`}>
          <path {...p('bodyClip')} />
        </clipPath>
        <clipPath id={`${id}mouth`}>
          <path {...p('mouthClip')} />
        </clipPath>
        {(['L', 'R'] as const).map((s) => (
          <clipPath key={s} id={`${id}eye${s}`}>
            <ellipse cx={(s === 'L' ? -1 : 1) * EYES.x} cy={EYES.y} rx={EYES.rx} ry={EYES.ry} />
          </clipPath>
        ))}
      </defs>
      <ellipse rx={46} ry={6} fill={c('ink')} fillOpacity={0.14} {...p('shadow')} />
      <g fill="none" strokeWidth={3} {...INK} strokeOpacity={0.35}>
        {Array.from({ length: TICKS }, (_, i) => <path key={i} d="M-7 0H7" {...p(`tick${i}`)} />)}
      </g>
      <path fill="none" strokeWidth={8} {...INK} {...p('cordO')} />
      <path fill="none" stroke={c('chip')} strokeWidth={4} strokeLinecap="round" {...p('cord')} />
      <g data-name="legs">{leg('L')}{leg('R')}</g>
      <g data-name="bag-top" {...p('bagBack')}>
        <path fill={c('inside')} strokeWidth={3.5} {...INK} {...p('inside')} />
      </g>
      <g data-slot="in">{chips('in')}{pose.zL === 'in' && arm('L')}{pose.zR === 'in' && arm('R')}</g>
      <g data-name="tuft" {...p('tuft')}>
        <g transform={`translate(-21 ${-BAG_H - 5}) rotate(-24) scale(.92)`}><ChipShape /></g>
        <g transform={`translate(22 ${-BAG_H - 6}) rotate(32) scale(.92)`}><ChipShape /></g>
        <g transform={`translate(1 ${-BAG_H - 13}) rotate(6)`}><ChipShape /></g>
      </g>
      <g data-name="body" {...p('bagFront')}>
        <path fill={c('bag')} {...p('body')} />
        <g clipPath={`url(#${id}body)`}>
          <path d="M62 -130C42 -90 64 -40 30 6H70V-130Z" fill={c('bagDark')} opacity={0.5} />
          <path fill={c('bagLight')} {...p('band')} />
          <path d="M-60 -9H60V6H-60Z" fill={c('bagLight')} />
          <path d="M-60 -24Q-45 -30 -30 -24T0 -24T30 -24T60 -24V-15Q45 -21 30 -15T0 -15T-30 -15T-60 -15Z" fill={c('band')} />
          <path d={RIM_LINES + SEAL_LINES} fill="none" stroke={c('ink')} strokeOpacity={0.3} strokeWidth={2.2} strokeLinecap="round" />
          <path d="M-60 -9H60" fill="none" stroke={c('ink')} strokeOpacity={0.3} strokeWidth={2.2} />
          <path d="M-45 -92C-49 -76 -49 -60 -46 -46" fill="none" stroke="#fff" strokeOpacity={0.55} strokeWidth={5} strokeLinecap="round" />
          <path d="M-45 -36L-44 -33" fill="none" stroke="#fff" strokeOpacity={0.55} strokeWidth={5} strokeLinecap="round" />
        </g>
        <path fill="none" strokeWidth={3.5} {...INK} d={String(f.body!.d)} data-part="bodyLine" />
        <g data-name="face">
          <ellipse rx={8} ry={5} fill={c('blush')} {...p('blushL')} />
          <ellipse rx={8} ry={5} fill={c('blush')} {...p('blushR')} />
          {eye('L')}
          {eye('R')}
          <g data-name="mouth">
            <path fill={c('mouth')} {...p('mouth')} />
            <g clipPath={`url(#${id}mouth)`}>
              <ellipse rx={12} ry={9} fill={c('tongue')} {...p('tongue')} />
              <path fill="#fff" {...p('teeth')} />
            </g>
            <path fill="none" strokeWidth={3.2} {...INK} d={String(f.mouth!.d)} data-part="mouthLine" />
          </g>
        </g>
      </g>
      <g {...p('sign')}>
        <rect x={-62} y={-17} width={124} height={34} rx={8} fill={c('glove')} strokeWidth={3.5} {...INK} />
        <text textAnchor="middle" y={5.5} fontSize={15} fontFamily={FONT} fill={c('ink')}>{signText ?? 'Hi!'}</text>
      </g>
      <g {...p('plug')}>
        <path d="M-5 -16V-26M5 -16V-26" strokeWidth={4.5} {...INK} />
        <path d="M-11 -16H11V-6C11 3 4 7 0 7C-4 7 -11 3 -11 -6Z" fill={c('chip')} strokeWidth={3.5} {...INK} />
      </g>
      <g {...p('card')}>
        <rect x={-19} y={-25} width={38} height={50} rx={6} fill={c('glove')} strokeWidth={3.5} {...INK} />
        <path d="M-10 -13H10M-10 -4H10M-10 5H3" stroke={c('ink')} strokeOpacity={0.45} strokeWidth={3.5} strokeLinecap="round" />
      </g>
      <g {...p('letter')}>
        <rect x={-25} y={-17} width={50} height={34} rx={5} fill={c('glove')} strokeWidth={3.5} {...INK} />
        <path d="M-23 -14L0 4L23 -14" fill="none" strokeWidth={3.5} {...INK} />
        <path d="M0 11C-7 5 -6 -2 -2 -2C-0.6 -2 0 -0.500 0 -0.500C0 -0.500 0.6 -2 2 -2C6 -2 7 5 0 11Z" fill={c('bag')} strokeWidth={2} {...INK} />
      </g>
      <g data-slot="under">{chips('under')}</g>
      <g data-slot="front">{pose.zL === 'front' && arm('L')}{pose.zR === 'front' && arm('R')}</g>
      <path fill="none" strokeWidth={8} {...INK} {...p('cordTopO')} />
      <path fill="none" stroke={c('chip')} strokeWidth={4} strokeLinecap="round" {...p('cordTop')} />
      <g data-slot="over">{chips('over')}</g>
      <g fill={c('chip')} stroke={c('chipDark')} strokeWidth={1}>
        {Array.from({ length: CRUMBS }, (_, i) => <circle key={i} {...p(`crumb${i}`)} />)}
      </g>
      {Array.from({ length: MARKS }, (_, i) => (
        <g key={i} {...p(`mark${i}`)}>
          <text textAnchor="middle" y={7} fontSize={22} fontFamily={FONT} fill={c('ink')} stroke={c('glove')} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke" data-part={`markText${i}`}>{String(f[`markText${i}`]?.text ?? '')}</text>
        </g>
      ))}
    </svg>
  )
})
