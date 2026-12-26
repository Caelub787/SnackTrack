import { useEffect, useRef } from 'react'
/** Keyboard shortcuts. They never fire while someone types or while a sheet is open. */
export function useKeys(map: Record<string, () => void>) {
  const ref = useRef(map)
  ref.current = map
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const t = e.target as HTMLElement
      if (t.closest('input,textarea,select,[contenteditable],[role=radiogroup]') || document.querySelector('dialog[open]')) return
      const f = ref.current[e.key]
      if (!f) return
      e.preventDefault()
      f()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
}
