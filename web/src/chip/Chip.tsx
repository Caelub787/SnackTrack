import { type CSSProperties, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useFun } from '../fun.ts'
import { crunch } from '../sound.ts'
import { CHIPS, ChipSvg, type Props, propsFrame } from './ChipSvg.tsx'
import { frame, type Frame, type Pose } from './rig.ts'
import { RARE_SCENES, SCENES, type SceneName, TAP_SCENES } from './scenes.ts'
import { onFrame, pointer } from './ticker.ts'
import { mix } from './timeline.ts'

export interface ChipProps {
  scene?: SceneName
  /** Width in pixels. Height follows. */
  size?: number
  signText?: string
  className?: string
  style?: CSSProperties
  /** Tapping gives a random reaction. On by default. */
  tappable?: boolean
  onDone?: () => void
  /** Holds one moment, for the /chip page and screenshots. */
  freezeAt?: number
  /** Changes the pose directly, for things like pull to refresh. */
  tweak?: (p: Pose) => void
}

/** Turns numbers into attributes and touches only what changed. */
function painter(svg: SVGSVGElement) {
  const nodes = new Map<string, Element>()
  svg.querySelectorAll('[data-part]').forEach((n) => nodes.set((n as HTMLElement).dataset.part!, n))
  const arms = { L: svg.querySelector('[data-arm=L]')!, R: svg.querySelector('[data-arm=R]')! }
  const slot = (n: string) => svg.querySelector(`[data-slot=${n}]`)!
  const slots = { in: slot('in'), under: slot('under'), front: slot('front'), over: slot('over') }
  const chips = Array.from({ length: CHIPS }, (_, i) => svg.querySelector(`[data-chip-n="${i}"]`))
  const last = new Map<string, string | number>()
  const write = (part: string, attrs: Frame[string]) => {
    const n = nodes.get(part)
    if (!n) return
    for (const k in attrs) {
      const v = attrs[k]!
      const key = `${part}.${k}`
      if (last.get(key) === v) continue
      last.set(key, v)
      if (k === 'text') n.textContent = String(v)
      else n.setAttribute(k === 'strokeWidth' ? 'stroke-width' : k, String(v))
    }
  }
  return (f: Frame, p: Pose, props: Props) => {
    for (const s of ['L', 'R'] as const) {
      const to = slots[p[`z${s}`]]
      if (arms[s].parentNode !== to) to.appendChild(arms[s])
    }
    // A chip moves between layers, so it can sit inside the bag, under a hand, or over it.
    chips.forEach((n, i) => {
      const z = props.chips?.[i]?.z ?? 'over'
      const to = slots[z]
      if (!n || n.parentNode === to) return
      if (z === 'in') to.prepend(n)
      else to.appendChild(n)
    })
    for (const part in f) write(part, f[part]!)
    if (f.body) write('bodyLine', f.body)
    if (f.mouth) write('mouthLine', f.mouth)
  }
}

/** The same loose things at another size. */
function sized(p: Props, k: number): Props {
  if (k >= 1) return p
  const at = <T extends { s: number }>(o: T | undefined) => o && { ...o, s: o.s * k }
  return { ...p, chips: p.chips?.map((c) => at(c)!), marks: p.marks?.map((m) => at(m)!), crumbs: p.crumbs?.map((c) => at(c)!), ticks: p.ticks?.map((c) => at(c)!), sign: at(p.sign), card: at(p.card), letter: at(p.letter) }
}

/** Blinks at uneven times. */
function blinkAt(t: number, seed: number) {
  const slot = Math.floor(t / 3.1)
  const when = slot * 3.1 + 0.6 + ((Math.sin(slot * 12.9 + seed) + 1) / 2) * 2
  const d = t - when
  return d > 0 && d < 0.16 ? Math.sin((d / 0.16) * Math.PI) : 0
}

export function Chip({ scene = 'idle', size = 160, signText, className, style, tappable = true, onDone, freezeAt, tweak }: ChipProps) {
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const fun = useFun()
  const box = useRef<HTMLDivElement>(null)
  const [tap, setTap] = useState<{ name: SceneName; n: number } | null>(null)
  const name = tap?.name ?? scene
  const moving = fun === 'full' && freezeAt === undefined
  // Drawn once. The loop below takes over from here.
  const first = useMemo(() => {
    const s = SCENES[scene]
    const t = freezeAt ?? s.still
    const p = s.pose(t)
    tweak?.(p)
    return { pose: p, props: s.props?.(t) ?? {} }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const lastPose = useRef<Pose>(first.pose)
  const lastProps = useRef<Props>(first.props)
  const ran = useRef(false)
  const done = useRef(onDone)
  done.current = onDone
  const tweakRef = useRef(tweak)
  tweakRef.current = tweak

  useEffect(() => {
    const svg = box.current?.querySelector('svg')
    if (!svg) return
    const paint = painter(svg)
    const s = SCENES[name]
    if (!moving) {
      const t = freezeAt ?? s.still
      const p = s.pose(t)
      tweakRef.current?.(p)
      lastPose.current = p
      const props = s.props?.(t) ?? {}
      paint({ ...frame(p), ...propsFrame(props) }, p, props)
      if (!s.loop) {
        const timer = setTimeout(() => (tap ? setTap(null) : done.current?.()), 900)
        return () => clearTimeout(timer)
      }
      return
    }
    // A full turn counts as no turn, so he never unwinds after a flip.
    const from = { ...lastPose.current, rot: ((((lastPose.current.rot + 180) % 360) + 360) % 360) - 180 }
    const before = lastProps.current
    const fresh = !ran.current
    ran.current = true
    const seed = id.length + id.charCodeAt(id.length - 1)
    let start = 0
    let visible = true
    let finished = false
    const look = { x: 0, y: 0 }
    const watch = new IntersectionObserver(([e]) => (visible = e!.isIntersecting), { rootMargin: '60px' })
    watch.observe(svg)
    let lastCrunch = -1
    const stop = onFrame((now) => {
      if (!start) start = now
      if (!visible) return
      const total = (now - start) / 1000
      const t = s.loop ? total % s.dur : Math.min(total, s.dur)
      let p = s.pose(t)
      if (s.alive) {
        const b = Math.sin(total * 2.1)
        p.puff += b * 0.5
        p.sq -= b * 0.012
        p.hLy += Math.sin(total * 2.1 - 0.6) * 1.2
        p.hRy += Math.sin(total * 2.1 - 0.9) * 1.2
        const blink = blinkAt(total, seed)
        p.lidL = Math.max(p.lidL, blink)
        p.lidR = Math.max(p.lidR, blink)
      }
      if (s.follow && pointer.x >= 0) {
        const r = svg.getBoundingClientRect()
        const dx = pointer.x - (r.left + r.width / 2)
        const dy = pointer.y - (r.top + r.height * 0.45)
        const d = Math.hypot(dx, dy) || 1
        const k = Math.min(1, d / 140)
        look.x += ((dx / d) * k - look.x) * 0.14
        look.y += ((dy / d) * k - look.y) * 0.14
        p.lookX = look.x
        p.lookY = look.y
      }
      tweakRef.current?.(p)
      if (total < 0.22) p = mix(from, p, 1 - (1 - total / 0.22) ** 3)
      lastPose.current = p
      // The chips on his head bounce, based on where the body was a moment ago.
      const past = total < 0.3 ? p : s.pose(s.loop ? (t - 0.07 + s.dur) % s.dur : Math.max(0, t - 0.07))
      // Loose things from the last scene shrink away first, then the new ones grow in. Nothing pops.
      const props = fresh ? (s.props?.(t) ?? {}) : total < 0.12 ? sized(before, 1 - total / 0.12) : sized(s.props?.(t) ?? {}, Math.min(1, (total - 0.12) / 0.2))
      lastProps.current = props
      paint({ ...frame(p, past), ...propsFrame(props) }, p, props)
      if (props.crumbs?.length && total - lastCrunch > 0.38) {
        lastCrunch = total
        crunch()
      }
      if (!s.loop && total >= s.dur && !finished) {
        finished = true
        if (tap) setTap(null)
        else done.current?.()
      }
    })
    return () => {
      stop()
      watch.disconnect()
    }
  }, [name, tap, moving, freezeAt, id])

  const react = useCallback(() => {
    const list = Math.random() < 0.08 ? RARE_SCENES : TAP_SCENES
    setTap((old) => {
      const pick = list.filter((x) => x !== old?.name)
      return { name: pick[Math.floor(Math.random() * pick.length)]!, n: (old?.n ?? 0) + 1 }
    })
  }, [])

  return (
    // He is decoration, so screen readers skip him. Tapping him never does anything important.
    <div ref={box} aria-hidden="true" data-chip={name} className={className} onClick={tappable && freezeAt === undefined ? react : undefined} style={{ width: size, height: (size * 240) / 260, touchAction: 'manipulation', cursor: tappable ? 'pointer' : undefined, flexShrink: 0, WebkitTapHighlightColor: 'transparent', ...style }}>
      <ChipSvg pose={first.pose} props={first.props} id={id} signText={signText} />
    </div>
  )
}
