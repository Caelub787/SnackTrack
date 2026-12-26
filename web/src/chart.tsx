import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import { formatNumber } from '@shared/nutrition.ts'

export interface Point {
  date: string
  value: number | null
}
const short = (d: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`))
const long = (d: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`))

function ticks(lo: number, hi: number): number[] {
  const span = hi - lo || 1
  const raw = span / 3
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)!
  const out: number[] = []
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(Number(v.toFixed(6)))
  return out
}

/** One series over time. Bars start at zero. Lines join only the days that have a value. */
export function TimeChart({ points, kind, unit, digits = 0, goal, title }: { points: Point[]; kind: 'bar' | 'line'; unit: string; digits?: number; goal?: { value: number; label: string } | null; title: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [on, setOn] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  useEffect(() => {
    const el = box.current!
    const o = new ResizeObserver(([e]) => setW(e!.contentRect.width))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const h = 210
  const pad = { l: 44, r: 14, t: 22, b: 26 }
  const has = points.map((p, i) => ({ ...p, i })).filter((p): p is { date: string; value: number; i: number } => p.value !== null)
  const vals = [...has.map((p) => p.value), ...(goal ? [goal.value] : [])]
  const t = ticks(kind === 'bar' ? 0 : Math.min(...vals) - Math.max(1, (Math.max(...vals) - Math.min(...vals)) * 0.1), Math.max(...vals) + (kind === 'bar' ? 0 : 1) || 1)
  const lo = t[0]!
  const hi = t.at(-1)!
  const n = points.length
  // Lines use the real dates, so gaps between weigh ins look like gaps.
  const t0 = Date.parse(points[0]!.date)
  const t1 = Date.parse(points[n - 1]!.date)
  const slot = (w - pad.l - pad.r) / (kind === 'bar' ? n : 1)
  const X = (i: number) => (kind === 'bar' ? pad.l + slot * (i + 0.5) : pad.l + 6 + (w - pad.l - pad.r - 12) * (t1 === t0 ? 0.5 : (Date.parse(points[i]!.date) - t0) / (t1 - t0)))
  const Y = (v: number) => pad.t + (h - pad.t - pad.b) * (1 - (v - lo) / (hi - lo))
  const bar = Math.max(1.5, Math.min(24, slot - 2))
  const near = (e: PointerEvent) => {
    const x = e.clientX - box.current!.getBoundingClientRect().left
    let best = has[0]
    for (const p of has) if (Math.abs(X(p.i) - x) < Math.abs(X(best!.i) - x)) best = p
    setOn(best?.i ?? null)
  }
  const key = (e: KeyboardEvent) => {
    const at = has.findIndex((p) => p.i === on)
    const to = { ArrowLeft: at < 0 ? has.length - 1 : at - 1, ArrowRight: at + 1, Home: 0, End: has.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setOn(has[Math.max(0, Math.min(has.length - 1, to))]?.i ?? null)
  }
  const say = (v: number) => `${formatNumber(v, digits)} ${unit}`
  const cur = on === null ? null : points[on]
  const labels = n <= 1 ? [0] : [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i)
  const last = has.at(-1)
  return (
    <div>
      <div ref={box} className="relative" style={{ height: h }} tabIndex={0} role="img" aria-label={`${title}. ${has.length} days with numbers. ${last ? `Latest ${say(last.value)} on ${long(last.date)}.` : ''} Use the arrow keys to move, or open the list below.`} onPointerMove={near} onPointerDown={near} onPointerLeave={() => setOn(null)} onKeyDown={key} onBlur={() => setOn(null)}>
        {w > 0 && has.length > 0 && (
          <svg width={w} height={h} aria-hidden="true" className="block touch-pan-y">
            {t.map((v) => (
              <g key={v}>
                <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} stroke="var(--line)" />
                <text x={pad.l - 8} y={Y(v) + 4} textAnchor="end" fontSize={12} fontWeight={600} fill="var(--dim)">
                  {v.toLocaleString('en-US')}
                </text>
              </g>
            ))}
            {kind === 'bar' &&
              has.map((p) => {
                const y = Y(p.value)
                const r = Math.min(4, bar / 2, Y(0) - y)
                const x = X(p.i) - bar / 2
                return p.value > 0 ? <path key={p.i} d={`M${x} ${Y(0)}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bar - r}Q${x + bar} ${y} ${x + bar} ${y + r}V${Y(0)}Z`} fill="var(--chart)" opacity={on === null || on === p.i ? 1 : 0.45} /> : null
              })}
            {goal && (
              <>
                <line x1={pad.l} x2={w - pad.r} y1={Y(goal.value)} y2={Y(goal.value)} stroke="var(--dim)" strokeWidth={1.5} strokeDasharray="6 4" />
                <text x={w - pad.r} y={Y(goal.value) - 6} textAnchor="end" fontSize={12} fontWeight={800} fill="var(--ink)" stroke="var(--card)" strokeWidth={4} paintOrder="stroke">
                  {goal.label} {formatNumber(goal.value, digits)}
                </text>
              </>
            )}
            {kind === 'line' && (
              <>
                {on !== null && <line x1={X(on)} x2={X(on)} y1={pad.t} y2={h - pad.b} stroke="var(--dim)" />}
                <path d={has.map((p, k) => `${k ? 'L' : 'M'}${X(p.i).toFixed(1)} ${Y(p.value).toFixed(1)}`).join('')} fill="none" stroke="var(--chart)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {has.filter((p) => has.length < 20 || p.i === on || p === last).map((p) => (
                  <circle key={p.i} cx={X(p.i)} cy={Y(p.value)} r={p.i === on ? 6 : 4.5} fill="var(--chart)" stroke="var(--card)" strokeWidth={2} />
                ))}
              </>
            )}
            {labels.map((i) => (
              <text key={i} x={X(i)} y={h - 6} textAnchor={n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle'} fontSize={12} fontWeight={600} fill="var(--dim)">
                {short(points[i]!.date)}
              </text>
            ))}
          </svg>
        )}
        {cur && cur.value !== null && (
          <div className="pointer-events-none absolute top-0 z-10 rounded-xl bg-[#2b1b3d] px-3 py-1.5 text-[14px] whitespace-nowrap text-white shadow-lg dark:bg-[#fbf4ff] dark:text-[#2b1b3d]" style={{ left: Math.max(0, Math.min(w - 170, X(on!) - 85)) }}>
            <b>{say(cur.value)}</b> {long(cur.date)}
          </div>
        )}
      </div>
      <button type="button" aria-expanded={table} onClick={() => setTable(!table)} className="text-grape-text min-h-11 rounded-xl font-extrabold">
        {table ? 'Hide the list' : 'Show as a list'}
      </button>
      {table && (
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full">
            <caption className="sr-only">{title}</caption>
            <tbody>
              {[...has].reverse().map((p) => (
                <tr key={p.date} className="border-line border-t">
                  <th scope="row" className="py-1.5 text-left font-semibold">
                    {long(p.date)}
                  </th>
                  <td className="text-right font-bold tabular-nums">{say(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
