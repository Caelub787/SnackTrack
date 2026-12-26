/** One shared animation loop for every Chip on screen. It stops when nobody needs it. */
type Fn = (now: number) => void
const fns = new Set<Fn>()
let id = 0
function run(now: number) {
  for (const f of fns) f(now)
  id = fns.size ? requestAnimationFrame(run) : 0
}
export function onFrame(f: Fn): () => void {
  fns.add(f)
  if (!id) id = requestAnimationFrame(run)
  return () => void fns.delete(f)
}

/** Where the mouse is, or where the last tap was. */
export const pointer = { x: -1, y: -1 }
if (typeof window !== 'undefined') {
  const set = (e: PointerEvent) => {
    pointer.x = e.clientX
    pointer.y = e.clientY
  }
  window.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && set(e), { passive: true })
  window.addEventListener('pointerdown', set, { passive: true })
}
