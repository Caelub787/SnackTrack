import { useSyncExternalStore } from 'react'
import type { PersonSettings } from '@shared/types.ts'

export type Fun = PersonSettings['fun']
const reduce = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)')
let chosen: Fun = 'full'
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())
reduce?.addEventListener('change', tell)

export function setFun(f: Fun) {
  if (f === chosen) return
  chosen = f
  document.documentElement.dataset.fun = getFun()
  tell()
}
/** The phone's reduce motion setting always wins over Full. */
export const getFun = (): Fun => (chosen === 'full' && reduce?.matches ? 'calm' : chosen)
export const useFun = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), getFun, () => 'full' as Fun)
