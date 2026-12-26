import { memo } from 'react'
import { CHIP_RIDGES, CHIP_SHAPES, COLORS as C, EYES, type Attrs, frame, type Frame, type Pose } from './rig.ts'
import type { Props } from './scenes.ts'

export const VIEW = { x: -130, y: -222, w: 260, h: 240 }
const INK = { stroke: C.ink, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** Attributes for the loose things around him. They use the same path from numbers to SVG as the body. */
export function propsFrame(p: Props): Frame {
  const f: Frame = {}
  const spot = (o: { x: number; y: number; r: number; s: number } | undefined): Attrs =>
    o ? { transform: `translate(${o.x.toFixed(1)} ${o.y.toFixed(1)}) rotate(${o.r.toFixed(1)}) scale(${Math.max(0.01, o.s).toFixed(2)})`, opacity: 1 } : { opacity: 0 }
  for (let i = 0; i < 3; i++) {
    const c = p.chips?.[i]
    f[`loose${i}`] = spot(c && { ...c })
    const m = p.marks?.[i]
    f[`mark${i}`] = m ? { transform: `translate(${m.x.toFixed(1)} ${m.y.toFixed(1)}) scale(${(m.s / 20).toFixed(2)})`, opacity: Math.max(0, m.o).toFixed(2) } : { opacity: 0 }
    f[`markText${i}`] = { text: m?.t ?? '' }
  }
  for (let i = 0; i < 18; i++) {
    const c = p.crumbs?.[i]
    f[`crumb${i}`] = c ? { cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: Math.max(0.1, c.s).toFixed(1), opacity: 1 } : { opacity: 0 }
  }
  f.sign = spot(p.sign)
  f.card = spot(p.card)
  f.letter = spot(p.letter)
  f.cord = p.cord ? { d: p.cord.d, opacity: 1 } : { opacity: 0, d: 'M0 0' }
  f.cordO = f.cord
  f.plug = p.cord ? { transform: `translate(${p.cord.x.toFixed(1)} ${p.cord.y.toFixed(1)}) rotate(${p.cord.r.toFixed(1)})`, opacity: 1 } : { opacity: 0 }
  return f
}

export function ChipShape({ d = CHIP_SHAPES[0]!, part }: { d?: string; part?: Record<string, unknown> }) {
  return (
    <>
      <path d={d} fill={C.chip} strokeWidth={3} {...INK} {...part} />
      <path d={CHIP_RIDGES} fill="none" stroke={C.chipDark} strokeWidth={2.4} strokeLinecap="round" opacity={0.75} />
    </>
  )
}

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
      <g fill="none" {...INK} {...p(`armWo${s}`)}>
        <path {...p(`armUo${s}`)} />
        <path {...p(`armDo${s}`)} />
      </g>
      <g fill="none" stroke={C.limb} strokeLinecap="round" {...p(`armW${s}`)}>
        <path data-name={`upper-arm-${s}`} {...p(`armU${s}`)} />
        <path data-name={`lower-arm-${s}`} {...p(`armD${s}`)} />
      </g>
      <g data-name={`hand-${s}`} {...p(`hand${s}`)}>
        <g {...p(`held${s}`)}>
          <ChipShape part={p(`heldShape${s}`)} />
        </g>
        <path fill="none" strokeWidth={14} {...INK} {...p(`fingersO${s}`)} />
        <path fill={C.glove} strokeWidth={3} {...INK} {...p(`palm${s}`)} />
        <path fill="none" stroke={C.glove} strokeWidth={8.5} strokeLinecap="round" {...p(`fingers${s}`)} />
        <path fill="none" strokeWidth={2} {...INK} {...p(`lines${s}`)} />
      </g>
    </g>
  )
  const leg = (s: 'L' | 'R') => (
    <g key={s}>
      <g fill="none" {...INK} {...p(`legWo${s}`)}>
        <path {...p(`legUo${s}`)} />
        <path {...p(`legDo${s}`)} />
      </g>
      <g fill="none" stroke={C.limb} strokeLinecap="round" {...p(`legW${s}`)}>
        <path data-name={`upper-leg-${s}`} {...p(`legU${s}`)} />
        <path data-name={`lower-leg-${s}`} {...p(`legD${s}`)} />
      </g>
      <g data-name={`shoe-${s}`} {...p(`shoe${s}`)}>
        <path d="M-9 -7C-3 -11 6 -9 11 -4C17 -2 26 -1 26 7H-10C-12 2 -11 -4 -9 -7Z" fill={C.shoe} strokeWidth={3} {...INK} />
        <path d="M-11 6H26C28 6 28 11 25 11H-9C-12 11 -12 7 -11 6Z" fill={C.sole} strokeWidth={3} {...INK} />
        <path d="M4 -4L8 0M8 -5L12 -1" stroke={C.sole} strokeWidth={2.4} strokeLinecap="round" />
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
            <ellipse rx={7.6} ry={9.4} fill={C.ink} />
            <circle cx={2.8} cy={-3.6} r={3} fill="#fff" />
            <circle cx={-2.6} cy={3.6} r={1.5} fill="#fff" opacity={0.85} />
          </g>
          <path data-name={`eyelid-${s}`} fill={C.lid} {...p(`lidU${s}`)} />
          <path fill={C.lid} {...p(`lidD${s}`)} />
          <path fill="none" strokeWidth={3} {...INK} {...p(`lidUe${s}`)} />
          <path fill="none" strokeWidth={3} {...INK} {...p(`lidDe${s}`)} />
        </g>
        <ellipse cx={x} cy={EYES.y} rx={EYES.rx} ry={EYES.ry} fill="none" strokeWidth={3} {...INK} {...p(`eyeLine${s}`)} />
        <g data-name={`brow-${s}`} {...p(`brow${s}`)}>
          <path d="M-9 2Q0 -4 9 2" fill="none" strokeWidth={5} {...INK} />
        </g>
      </g>
    )
  }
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
      <ellipse rx={52} ry={7} fill={C.ink} fillOpacity={0.16} {...p('shadow')} />
      <path fill="none" strokeWidth={8} {...INK} {...p('cordO')} />
      <path fill="none" stroke={C.chip} strokeWidth={4} strokeLinecap="round" {...p('cord')} />
      <g data-slot="back">{pose.zL === 'back' && arm('L')}{pose.zR === 'back' && arm('R')}</g>
      <g data-name="legs">{leg('L')}{leg('R')}</g>
      <g data-name="bag-top" {...p('bagBack')}>
        <path fill={C.inside} strokeWidth={3.5} {...INK} {...p('inside')} />
        <g {...p('innerChips')}>
          <g transform="translate(-24 -113) rotate(-25) scale(.95)"><ChipShape /></g>
          <g transform="translate(23 -114) rotate(40) scale(.95)"><ChipShape /></g>
          <g transform="translate(0 -117) rotate(8)"><ChipShape /></g>
        </g>
      </g>
      <g data-slot="in">{pose.zL === 'in' && arm('L')}{pose.zR === 'in' && arm('R')}</g>
      <g data-name="body" {...p('bagFront')}>
        <path fill={C.bag} {...p('body')} />
        <g clipPath={`url(#${id}body)`}>
          <path d="M70 -140C46 -90 74 -40 34 6H80V-140Z" fill={C.bagDark} opacity={0.55} />
          <path d="M-60 -20C-30 4 30 6 60 -14V10H-60Z" fill={C.bagDark} opacity={0.55} />
          <path d="M-47 -88C-54 -66 -53 -46 -48 -30" fill="none" stroke={C.bagLight} strokeWidth={6} strokeLinecap="round" />
          <path d="M-45 -20L-43 -16" fill="none" stroke={C.bagLight} strokeWidth={6} strokeLinecap="round" />
          <path d="M-35 -101Q-31 -96 -32 -90M35 -101Q30 -97 31 -91M50 -52Q42 -50 39 -44M-30 -8Q-27 -13 -29 -18M29 -8Q27 -13 30 -19M8 -4Q8 -9 5 -12" fill="none" stroke={C.ink} strokeOpacity={0.34} strokeWidth={2.4} strokeLinecap="round" />
          <path fill="none" stroke={C.ink} strokeOpacity={0.34} strokeWidth={2.4} strokeLinecap="round" {...p('seal')} />
        </g>
        <path fill="none" strokeWidth={4} {...INK} d={String(f.body!.d)} data-part="bodyLine" />
        <g data-name="face">
          <ellipse rx={8.5} ry={5.5} fill={C.blush} {...p('blushL')} />
          <ellipse rx={8.5} ry={5.5} fill={C.blush} {...p('blushR')} />
          {eye('L')}
          {eye('R')}
          <g data-name="mouth">
            <path fill={C.mouth} {...p('mouth')} />
            <g clipPath={`url(#${id}mouth)`}>
              <ellipse rx={12} ry={9} fill={C.tongue} {...p('tongue')} />
              <path fill="#fff" {...p('teeth')} />
            </g>
            <path fill="none" strokeWidth={3.4} {...INK} d={String(f.mouth!.d)} data-part="mouthLine" />
          </g>
        </g>
      </g>
      <g {...p('sign')}>
        <rect x={-62} y={-17} width={124} height={34} rx={8} fill={C.glove} strokeWidth={3.5} {...INK} />
        <text textAnchor="middle" y={5} fontSize={14.5} fontFamily="Lilita One, Nunito, sans-serif" fill={C.ink}>{signText ?? 'Hi!'}</text>
      </g>
      <g data-slot="front">{pose.zL === 'front' && arm('L')}{pose.zR === 'front' && arm('R')}</g>
      <g {...p('plug')}>
        <path d="M-5 -16V-26M5 -16V-26" strokeWidth={4.5} {...INK} />
        <path d="M-11 -16H11V-6C11 3 4 7 0 7C-4 7 -11 3 -11 -6Z" fill={C.chip} strokeWidth={3.5} {...INK} />
      </g>
      <g {...p('card')}>
        <rect x={-21} y={-27} width={42} height={54} rx={6} fill={C.glove} strokeWidth={3.5} {...INK} />
        <path d="M-12 -14H12M-12 -4H12M-12 6H4" stroke={C.limb} strokeWidth={4} strokeLinecap="round" />
        <circle cx={10} cy={16} r={6} fill={C.shoe} />
        <path d="M10 13V19M7 16H13" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
      </g>
      <g {...p('letter')}>
        <rect x={-26} y={-18} width={52} height={36} rx={5} fill={C.glove} strokeWidth={3.5} {...INK} />
        <path d="M-24 -15L0 4L24 -15" fill="none" strokeWidth={3.5} {...INK} />
        <path d="M0 10C-7 4 -6 -3 -2 -3C-0.6 -3 0 -1.5 0 -1.5C0 -1.5 0.6 -3 2 -3C6 -3 7 4 0 10Z" fill={C.shoe} strokeWidth={2} {...INK} />
      </g>
      {[0, 1, 2].map((i) => <g key={i} {...p(`loose${i}`)}><ChipShape /></g>)}
      <g fill={C.chip} stroke={C.chipDark} strokeWidth={1}>
        {Array.from({ length: 18 }, (_, i) => <circle key={i} {...p(`crumb${i}`)} />)}
      </g>
      {[0, 1, 2].map((i) => (
        <g key={i} {...p(`mark${i}`)}>
          <text textAnchor="middle" fontSize={20} fontFamily="Lilita One, Nunito, sans-serif" fill={C.limb} stroke={C.glove} strokeWidth={4} paintOrder="stroke" data-part={`markText${i}`}>{String(f[`markText${i}`]?.text ?? '')}</text>
        </g>
      ))}
    </svg>
  )
})
