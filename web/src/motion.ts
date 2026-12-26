/** Every spring and timing in the app. Change them here so everything keeps feeling like one app. */
import type { Transition, Variants } from 'motion/react'

export const spring = {
  /** Buttons and small things */
  pop: { type: 'spring', stiffness: 600, damping: 22, mass: 0.7 },
  /** Cards coming in */
  soft: { type: 'spring', stiffness: 340, damping: 26, mass: 0.8 },
  /** Pages and shared cards */
  page: { type: 'spring', stiffness: 420, damping: 36, mass: 0.8 },
  /** Sheets */
  sheet: { type: 'spring', stiffness: 420, damping: 38 },
  /** The tab marker */
  tab: { type: 'spring', stiffness: 520, damping: 30, mass: 0.8 },
  /** Rings, bars, and rolling numbers */
  fill: { type: 'spring', stiffness: 120, damping: 15 },
} satisfies Record<string, Transition>

export const time = {
  fade: 0.14,
  stagger: 0.035,
  /** Loading scenes only show after this many ms, so quick loads do not flash. */
  loadingDelay: 300,
  /** Each waiting scene plays for about this long. */
  sceneMs: 6600,
  messageMs: 3200,
  toastMs: 5000,
} as const

export const pageMove: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 28, scale: dir ? 1 : 0.985 }),
  center: { opacity: 1, x: 0, scale: 1, transition: { ...spring.page, opacity: { duration: time.fade } } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -20, transition: { duration: 0.1 } }),
}
export const list: Variants = { show: { transition: { staggerChildren: time.stagger } } }
export const item: Variants = { hide: { opacity: 0, y: 14, scale: 0.97 }, show: { opacity: 1, y: 0, scale: 1, transition: spring.soft } }
export const squish = { whileTap: { scale: 0.93, scaleY: 0.89 }, transition: spring.pop } as const
