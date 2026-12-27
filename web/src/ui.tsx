import { animate, AnimatePresence, motion, useDragControls, useMotionValue, useSpring, useTransform, type HTMLMotionProps } from 'motion/react'
import { type ButtonHTMLAttributes, type ComponentProps, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useId, useRef, useState } from 'react'
import { Link, type LinkProps } from 'react-router'
import { formatNumber } from '@shared/nutrition.ts'
import { ApiError, errorText } from './api.ts'
import { Chip } from './chip/Chip.tsx'
import { LOADING_SCENES, type SceneName } from './chip/scenes.ts'
import { SPLASH_WAKE } from './chip/splash.ts'
import { useFun } from './fun.ts'
import { item, list, spring, time } from './motion.ts'
import { buzz } from './sound.ts'
import { Icon, type IconName } from './icons.tsx'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/* ---------- buttons ---------- */
type Look = 'main' | 'soft' | 'plain' | 'danger' | 'teal'
const LOOK: Record<Look, string> = {
  main: 'bg-brand text-white shadow-btn',
  teal: 'bg-teal text-[#10231f] shadow-btn',
  soft: 'bg-brand-soft text-brand-text',
  plain: 'bg-card text-ink border-[1.5px] border-line',
  danger: 'bg-coral-soft text-coral-text',
}
const btn = (look: Look, small?: boolean, wide?: boolean) =>
  cx(
    'inline-flex items-center justify-center gap-2 rounded-xl font-bold leading-tight select-none disabled:opacity-55 hover:brightness-105 transition-[filter] duration-100',
    small ? 'min-h-11 px-3.5 text-[15px]' : 'min-h-12 px-5 text-[16px]',
    wide && 'w-full',
    LOOK[look],
  )
interface BtnProps {
  look?: Look
  small?: boolean
  wide?: boolean
  icon?: IconName
  busy?: boolean
}
export function Button({ look = 'main', small, wide, icon, busy, children, className, disabled, ...p }: BtnProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <motion.button type="button" {...(p as HTMLMotionProps<'button'>)} disabled={disabled || busy} aria-busy={busy || undefined} whileTap={{ scale: 0.97 }} transition={spring.pop} className={cx(btn(look, small, wide), className)}>
      {icon && <Icon name={icon} />}
      {busy ? 'One moment...' : children}
    </motion.button>
  )
}
export function LinkButton({ look = 'main', small, wide, icon, children, className, ...p }: BtnProps & LinkProps) {
  return (
    <Link {...p} className={cx(btn(look, small, wide), 'active:scale-[.97] transition-transform', className)}>
      {icon && <Icon name={icon} />}
      {children}
    </Link>
  )
}
export function IconButton({ icon, label, className, ...p }: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <motion.button type="button" aria-label={label} title={label} {...(p as HTMLMotionProps<'button'>)} whileTap={{ scale: 0.9 }} transition={spring.pop} className={cx('grid size-11 shrink-0 place-items-center rounded-xl text-ink hover:bg-soft disabled:opacity-40', className)}>
      <Icon name={icon} size={23} />
    </motion.button>
  )
}

/* ---------- boxes ---------- */
/** Leans a little toward the mouse on a computer. */
function useTilt() {
  const fun = useFun()
  const x = useSpring(0, { stiffness: 260, damping: 20 })
  const y = useSpring(0, { stiffness: 260, damping: 20 })
  if (fun !== 'full') return {}
  return {
    style: { rotateX: x, rotateY: y, transformPerspective: 700 },
    onPointerMove: (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const r = e.currentTarget.getBoundingClientRect()
      y.set(((e.clientX - r.left) / r.width - 0.5) * 6)
      x.set(((e.clientY - r.top) / r.height - 0.5) * -6)
    },
    onPointerLeave: () => {
      x.set(0)
      y.set(0)
    },
  }
}
const CARD = 'rounded-[18px] bg-card p-4 shadow-card'
export function Card({ children, className, tilt, ...p }: { tilt?: boolean } & HTMLMotionProps<'section'>) {
  const t = useTilt()
  return (
    <motion.section {...p} {...(tilt ? t : {})} className={cx(CARD, className)}>
      {children}
    </motion.section>
  )
}
export const Stagger = ({ children, className }: { children: ReactNode; className?: string }) => (
  <motion.div variants={list} initial="hide" animate="show" className={className}>
    {children}
  </motion.div>
)
export const Item = ({ children, ...p }: HTMLMotionProps<'div'>) => (
  <motion.div variants={item} {...p}>
    {children}
  </motion.div>
)
export function Page({ title, sub, actions, children, wide, back }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean; back?: () => void }) {
  return (
    <div className={cx('mx-auto w-full px-4 pt-3 pb-6 lg:px-8 lg:pt-7', wide ? 'max-w-6xl' : 'max-w-3xl')}>
      <header className="mb-4 flex min-h-12 items-center gap-2">
        {back && <IconButton icon="back" label="Go back" onClick={back} className="-ml-3" />}
        <div className="min-w-0 flex-1">
          {title && (
            <h1 className="text-[24px] break-words lg:text-[30px]" tabIndex={-1} data-page-title>
              {title}
            </h1>
          )}
          {sub && <p className="text-dim font-semibold">{sub}</p>}
        </div>
        {actions}
      </header>
      {children}
    </div>
  )
}
export const H2 = ({ children, className }: { children: ReactNode; className?: string }) => <h2 className={cx('text-[18px]', className)}>{children}</h2>
export const PERSON_COLORS = ['#7ff0dc', '#ffd36b', '#ffa9b6', '#c6acff', '#9fd4ff', '#ffb98a']
/** The profile picture, or the first letter when there is none or it will not load. */
export function Avatar({ name, color, photo, size = 44 }: { name: string; color: number; photo?: string | null; size?: number }) {
  const [bad, setBad] = useState('')
  return (
    <span aria-hidden="true" className="num grid shrink-0 place-items-center overflow-hidden rounded-[36%] border-[1.5px] border-[#2b1b3d] text-[#2b1b3d]" style={{ width: size, height: size, fontSize: size * 0.48, background: PERSON_COLORS[color % 6] }}>
      {photo && bad !== photo ? <img src={photo} alt="" className="size-full object-cover" onError={() => setBad(photo)} /> : ([...name][0]?.toUpperCase() ?? '?')}
    </span>
  )
}

/* ---------- form parts ---------- */
export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block font-bold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[14px] text-dim">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-[15px] font-bold text-coral-text">{error}</span>}
    </label>
  )
}
export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input {...p} className={cx('field', className)} />
export const Select = ({ className, ...p }: ComponentProps<'select'>) => <select {...p} className={cx('field appearance-auto', className)} />
export const parseNum = (t: string): number | null => {
  const s = t.trim().replace(',', '.')
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null
  return Number(s)
}
/** A number box that keeps what was typed. Empty means null, which is never the same as 0. */
export function NumberInput({ value, onChange, className, ...p }: { value: number | null; onChange: (v: number | null) => void } & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  const [text, setText] = useState(value === null ? '' : formatNumber(value, 2))
  const last = useRef(value)
  useEffect(() => {
    if (value !== last.current) {
      last.current = value
      setText(value === null ? '' : formatNumber(value, 2))
    }
  }, [value])
  return (
    <input
      {...p}
      inputMode="decimal"
      autoComplete="off"
      className={cx('field', className)}
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,]/g, '')
        setText(t)
        const v = parseNum(t)
        last.current = v
        onChange(v)
      }}
    />
  )
}
export function Toggle({ on, onChange, label, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex min-h-12 items-center gap-3 py-1">
      <div className="min-w-0 flex-1">
        <span id={id} className="font-bold">
          {label}
        </span>
        {hint && <p className="text-[14px] text-dim">{hint}</p>}
      </div>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={id} disabled={disabled} onClick={() => (buzz(), onChange(!on))} className={cx('grid h-12 w-16 shrink-0 place-items-center disabled:opacity-50')}>
        <span className={cx('flex h-9 w-16 items-center rounded-full border-[1.5px] px-[3px] transition-colors', on ? 'justify-end border-brand bg-brand' : 'justify-start border-dim bg-soft')}>
          <motion.span layout transition={spring.tab} className={cx('size-6 rounded-full', on ? 'bg-white' : 'bg-dim')} />
        </span>
      </button>
    </div>
  )
}
export function Choice<T extends string>({ value, options, onChange, label, wrap }: { value: T; options: readonly { key: T; label: ReactNode }[]; onChange: (v: T) => void; label: string; wrap?: boolean }) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={label} className={cx('flex gap-1 rounded-[20px] bg-soft p-1', wrap && 'flex-wrap')}>
      {options.map((o) => (
        <button key={o.key} type="button" role="radio" aria-checked={o.key === value} onClick={() => (buzz(), onChange(o.key))} className="relative min-h-11 min-w-0 flex-1 rounded-2xl px-2 text-[15px] font-bold whitespace-nowrap">
          {o.key === value && <motion.span layoutId={id} transition={spring.tab} className="absolute inset-0 rounded-2xl bg-card shadow-card dark:bg-brand-soft" />}
          <span className={cx('relative', o.key === value ? 'text-brand-text' : 'text-dim')}>{o.label}</span>
        </button>
      ))}
    </div>
  )
}
export function CheckPill({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <motion.button type="button" aria-pressed={on} onClick={() => (buzz(), onChange(!on))} whileTap={{ scale: 0.92 }} transition={spring.pop} className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] px-4 text-[15px] font-bold', on ? 'border-brand bg-brand-soft text-brand-text' : 'border-line bg-card')}>
      <Icon name={on ? 'check' : 'plus'} size={18} />
      {children}
    </motion.button>
  )
}

/* ---------- numbers that move ---------- */
/** Rolls to its new value. Everything but Full just changes. */
export function Roll({ value, digits = 0 }: { value: number | null; digits?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const now = useRef(value ?? 0)
  const fun = useFun()
  const show = (v: number) => formatNumber(v, digits)
  const first = useRef(show(value ?? 0))
  useEffect(() => {
    const el = ref.current
    if (!el || value === null) return
    if (fun !== 'full' || Math.abs(now.current - value) < 0.5 / 10 ** digits) {
      now.current = value
      el.textContent = show(value)
      return
    }
    const a = animate(now.current, value, {
      ...spring.fill,
      damping: 20,
      onUpdate: (v) => {
        now.current = v
        el.textContent = show(Math.max(0, v))
      },
      onComplete: () => (el.textContent = show(value)),
    })
    return () => a.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, fun, digits])
  if (value === null) return <span>?</span>
  return <span ref={ref}>{first.current}</span>
}
export function Ring({ value, color, size = 132, width = 14, children, label }: { value: number; color: string; size?: number; width?: number; children?: ReactNode; label: string }) {
  const r = (size - width) / 2
  const c = 2 * Math.PI * r
  const v = Math.min(1, Math.max(0, value))
  const fun = useFun()
  return (
    <div role="img" aria-label={label} className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--soft)" strokeWidth={width} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - v), opacity: v > 0.004 ? 1 : 0 }} transition={fun === 'full' ? spring.fill : { duration: 0 }} />
      </svg>
      <div className="relative text-center" aria-hidden="true">
        {children}
      </div>
    </div>
  )
}
export function Bar({ value, color = 'var(--brand)', marks = [] }: { value: number; color?: string; /** Lines that show where a goal is, from 0 to 1. */ marks?: number[] }) {
  const fun = useFun()
  return (
    <div className="relative h-3 overflow-hidden rounded-full bg-soft" aria-hidden="true">
      <motion.div className="h-full w-full origin-left rounded-full" style={{ background: color }} initial={{ scaleX: 0 }} animate={{ scaleX: Math.min(1, Math.max(0, value)) }} transition={fun === 'full' ? spring.fill : { duration: 0 }} />
      {marks.map((m) => (
        <span key={m} data-mark className="bg-ink absolute inset-y-0 w-[3px] -translate-x-1/2" style={{ left: `${m * 100}%` }} />
      ))}
    </div>
  )
}

/* ---------- sheet ---------- */
/** Slides up on a phone and can be flicked away. On a computer it sits in the middle. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return open ? (
    <SheetBody onClose={onClose} title={title}>
      {children}
    </SheetBody>
  ) : null
}
function SheetBody({ onClose, title, children }: { onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const y = useMotionValue(0)
  const shade = useTransform(y, [0, 400], [1, 0])
  const drag = useDragControls()
  const id = useId()
  const inside = useRef<HTMLDivElement>(null)
  // A new title means a new step, which starts at the top.
  useLayoutEffect(() => {
    if (inside.current) inside.current.scrollTop = 0
  }, [title])
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = old
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        if (e.target !== ref.current) return
        e.preventDefault()
        onClose()
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-clip bg-transparent p-0 text-ink backdrop:bg-transparent"
    >
      <motion.div className="absolute inset-0 bg-[#1a0f28]/55" style={{ opacity: shade }} onClick={onClose} />
      <motion.div
        drag="y"
        dragControls={drag}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.04, bottom: 1 }}
        style={{ y }}
        initial={{ y: 260, opacity: 0.4 }}
        animate={{ y: 0, opacity: 1 }}
        transition={spring.sheet}
        onDragEnd={(_e, i) => {
          if (i.offset.y > 120 || i.velocity.y > 500) {
            animate(y, window.innerHeight, { duration: 0.14, onComplete: onClose })
          }
        }}
        className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] max-w-xl flex-col rounded-t-[32px] bg-bg shadow-2xl lg:bottom-auto lg:top-[8vh] lg:max-h-[84vh] lg:rounded-3xl"
      >
        <div className="flex shrink-0 cursor-grab touch-none flex-col px-5 pt-2" onPointerDown={(e) => !(e.target as Element).closest('button') && drag.start(e)}>
          <span className="mx-auto h-1.5 w-12 rounded-full bg-dim/40 lg:hidden" aria-hidden="true" />
          <div className="flex items-center gap-2 pt-1">
            <h2 id={id} className="min-w-0 flex-1 text-[21px] break-words">
              {title}
            </h2>
            <IconButton icon="close" label="Close" onClick={onClose} className="-mr-2" />
          </div>
        </div>
        <div ref={inside} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-[max(20px,env(safe-area-inset-bottom))]">{children}</div>
        {/* Keeps the gap below filled while the sheet bounces. */}
        <div className="absolute inset-x-0 top-full h-40 bg-bg lg:hidden" />
      </motion.div>
    </dialog>
  )
}
export function Confirm({ open, onClose, title, text, yes, onYes, danger }: { open: boolean; onClose: () => void; title: string; text: ReactNode; yes: string; onYes: () => Promise<unknown> | void; danger?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="text-dim mb-5 font-semibold">{text}</div>
      {error && <Alert>{error}</Alert>}
      <div className="grid grid-cols-2 gap-3">
        <Button look="plain" onClick={onClose}>
          Go back
        </Button>
        <Button
          look={danger ? 'danger' : 'main'}
          busy={busy}
          onClick={async () => {
            setBusy(true)
            setError('')
            try {
              await onYes()
              onClose()
            } catch (e) {
              setError(errorText(e))
            }
            setBusy(false)
          }}
        >
          {yes}
        </Button>
      </div>
    </Sheet>
  )
}

/* ---------- messages ---------- */
export const Alert = ({ children, look = 'warn' }: { children: ReactNode; look?: 'warn' | 'info' }) => (
  <div role="alert" className={cx('mb-3 flex gap-2 rounded-2xl p-3 font-bold', look === 'warn' ? 'bg-coral-soft text-coral-text' : 'bg-chip-soft text-chip-text')}>
    <Icon name={look === 'warn' ? 'warn' : 'info'} className="mt-0.5 shrink-0" />
    <div className="min-w-0">{children}</div>
  </div>
)
interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}
let addToast: (t: Toast) => void = () => {}
let toastId = 0
export const toast = (text: string, action?: Toast['action']) => addToast({ id: ++toastId, text, action })
export function Toasts() {
  const [all, setAll] = useState<Toast[]>([])
  useEffect(() => {
    addToast = (t) => {
      setAll((a) => [...a.slice(-1), t])
      setTimeout(() => setAll((a) => a.filter((x) => x.id !== t.id)), time.toastMs)
    }
  }, [])
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(98px+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-col gap-2 px-4 lg:bottom-6">
      <AnimatePresence initial={false}>
        {all.map((t) => (
          <motion.div key={t.id} layout initial={{ y: 40, opacity: 0, scale: 0.9 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={spring.soft} className={cx('flex min-h-12 items-center gap-3 rounded-2xl bg-[#2b1b3d] px-4 py-2 font-bold text-white shadow-xl dark:bg-[#fbf4ff] dark:text-[#2b1b3d]', t.action && 'pointer-events-auto')}>
            <span className="min-w-0 flex-1">{t.text}</span>
            {t.action && (
              <button
                type="button"
                className="min-h-11 rounded-xl px-3 font-bold text-[#ffd36b] underline underline-offset-4 dark:text-[#08685c]"
                onClick={() => {
                  t.action!.run()
                  setAll((a) => a.filter((x) => x.id !== t.id))
                }}
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

/* ---------- loading, empty, and error ---------- */
export const JOKES = [
  'Shaking the crumbs to the bottom...',
  'Counting every chip. Twice.',
  'Asking the dip for directions...',
  'Fluffing up the bag...',
  'Looking for the biggest chip...',
  'Warming up for a juggle...',
  'Teaching a chip to do a backflip...',
  'Folding the bag back up neatly...',
]
/** Shows nothing for quick loads. Long waits move through Chip's scenes. */
export function Loading({ small, text }: { small?: boolean; text?: string }) {
  const [ms, setMs] = useState(0)
  const start = useRef(Math.floor(Math.random() * JOKES.length))
  useEffect(() => {
    const t0 = Date.now()
    const first = setTimeout(() => setMs(time.loadingDelay), time.loadingDelay)
    const t = setInterval(() => setMs(Date.now() - t0), 800)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [])
  const scene = LOADING_SCENES[Math.floor(ms / time.sceneMs) % LOADING_SCENES.length]!
  return (
    <div role="status" className={cx('grid place-items-center text-center', small ? 'min-h-32 py-4' : 'min-h-[55dvh] py-8')}>
      <span className="sr-only">Loading</span>
      {ms >= time.loadingDelay && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid place-items-center gap-2">
          <Chip scene={scene} size={small ? 120 : 210} />
          <p aria-hidden="true" className="num text-[17px]">
            {text ?? JOKES[(start.current + Math.floor(ms / time.messageMs)) % JOKES.length]}
          </p>
          {ms > 4500 && (
            <>
              <div className="bg-soft mt-1 h-2 w-48 overflow-hidden rounded-full">
                <motion.i className="bg-brand block h-full origin-left rounded-full" initial={{ scaleX: 0 }} animate={{ scaleX: 0.95 }} transition={{ duration: 55, ease: [0.15, 0.7, 0.3, 1] }} />
              </div>
              <p className="text-dim max-w-72 font-semibold">{SPLASH_WAKE}</p>
            </>
          )}
        </motion.div>
      )}
    </div>
  )
}
export function Empty({ scene = 'rummage', sign, title, children, size = 170 }: { scene?: SceneName; sign?: string; title: string; children?: ReactNode; size?: number }) {
  return (
    <div className="grid place-items-center gap-2 px-4 py-6 text-center">
      <Chip scene={scene} signText={sign} size={size} />
      <h2 className="text-[20px]">{title}</h2>
      <div className="text-dim max-w-sm font-semibold">{children}</div>
    </div>
  )
}
export function ErrorState({ error, retry, small }: { error: unknown; retry?: () => void; small?: boolean }) {
  const offline = error instanceof ApiError && error.offline
  return (
    <div role="alert" className="grid place-items-center gap-3 px-4 py-6 text-center">
      <Chip scene={offline ? 'cord' : 'tangled'} size={small ? 120 : 190} />
      <h2 className="text-[20px]">{offline ? 'We lost the connection' : 'That got tangled'}</h2>
      <p className="text-dim max-w-sm font-semibold">{errorText(error)}</p>
      {retry && (
        <Button look="soft" icon="refresh" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  )
}
interface Q<T> {
  data: T | undefined
  error: unknown
  isPending: boolean
  refetch: () => unknown
}
/** Loading, trouble, or the real thing. Saved data keeps showing if a refresh fails. */
export function Load<T>({ q, children, small }: { q: Q<T>; children: (d: T) => ReactNode; small?: boolean }) {
  if (q.data !== undefined) return <>{children(q.data)}</>
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} small={small} />
  return <Loading small={small} />
}

/* ---------- a full moment ---------- */
type Moment = { id: number; kind: 'catch' | 'party'; text: string }
let addMoment: (m: Moment) => void = () => {}
export const caught = (text: string) => addMoment({ id: ++toastId, kind: 'catch', text })
export const party = (text: string) => addMoment({ id: ++toastId, kind: 'party', text })
/** Once a day for each thing, so it stays special. */
export function partyOnce(key: string, text: string) {
  const k = `party:${key}`
  try {
    if (localStorage.getItem(k)) return
    for (const old of Object.keys(localStorage)) if (old.startsWith('party:') && old.slice(-10) < key.slice(-10)) localStorage.removeItem(old)
    localStorage.setItem(k, '1')
  } catch {}
  party(text)
}
const CONFETTI = Array.from({ length: 24 }, (_, i) => ({ x: ((i * 0.618) % 1) * 100, r: (i * 97) % 360, d: (i % 6) * 0.05, s: 0.6 + ((i * 7) % 5) * 0.13 }))
/** Chip's big moments. Nothing here can be tapped, so it never gets in the way. */
export function Moments() {
  const [m, setM] = useState<Moment | null>(null)
  const fun = useFun()
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    addMoment = (x) => {
      clearTimeout(t)
      setM((old) => (old?.kind === 'party' && x.kind === 'catch' ? old : x))
      buzz(x.kind === 'party' ? [20, 40, 20] : 15)
      t = setTimeout(() => setM(null), x.kind === 'party' ? 3200 : 1700)
    }
    return () => clearTimeout(t)
  }, [])
  if (fun === 'off') return null
  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden="true">
      <AnimatePresence>
        {m && (
          <motion.div key={m.id} exit={{ opacity: 0, transition: { duration: 0.15 } }} className="absolute inset-0">
            {m.kind === 'party' && fun === 'full' &&
              CONFETTI.map((c, i) => (
                <motion.svg key={i} viewBox="-18 -15 36 30" className="absolute top-0 w-9" style={{ left: `${c.x}%` }} initial={{ y: -60, rotate: c.r, scale: c.s }} animate={{ y: window.innerHeight + 60, rotate: c.r + 400 }} transition={{ duration: 1.7 + c.s, delay: c.d, ease: [0.3, 0.1, 0.7, 1] }}>
                  <path d="M-15 1C-14 -9 -5 -13 3 -12C12 -11 16 -4 14 3C12 11 3 13 -4 12C-11 11 -16 8 -15 1Z" fill={i % 3 ? '#ffc23d' : i % 2 ? '#19c5ae' : '#ff5d73'} stroke="#2b1b3d" strokeWidth={2.5} />
                </motion.svg>
              ))}
            <motion.div initial={{ y: 170 }} animate={{ y: 0 }} transition={spring.soft} className="absolute inset-x-0 bottom-[calc(150px+env(safe-area-inset-bottom))] grid place-items-center lg:bottom-24">
              <Chip scene={m.kind === 'party' ? 'dance' : 'catch'} size={m.kind === 'party' ? 200 : 150} tappable={false} />
              {m.kind === 'party' && <p className="num -mt-1 rounded-2xl border-2 border-[#2b1b3d] bg-[#ffc23d] px-4 py-2 text-center text-[18px] text-[#2b1b3d]">{m.text}</p>}
            </motion.div>
            {m.kind === 'catch' && fun === 'full' && (
              <motion.div initial={{ y: '34vh', scale: 1, opacity: 1 }} animate={{ y: ['34vh', '26vh', '62vh'], scale: [1, 1.08, 0.2], opacity: [1, 1, 0] }} transition={{ duration: 0.5, times: [0, 0.35, 1], ease: 'easeIn' }} className="absolute inset-x-0 top-0 grid place-items-center">
                <span className="max-w-64 truncate rounded-2xl bg-card px-4 py-3 font-bold shadow-card">{m.text}</span>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
