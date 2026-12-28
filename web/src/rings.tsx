import { dayGoals, goalStatus, type NutrientGoal, RING_COLORS, type RingColor, ringColors, type RingKey } from '@shared/goals.ts'
import type { HealthDay, MoveKey } from '@shared/health.ts'
import { formatNumber, nutrientInfo, sumNutrients } from '@shared/nutrition.ts'
import type { Day, DayTotals } from '@shared/types.ts'
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { useFun } from './fun.ts'
import { Icon } from './icons.tsx'
import { spring, squish } from './motion.ts'
import { Bar, cx, Roll, Sheet } from './ui.tsx'

export interface RingItem {
  key: RingKey
  label: string
  /** null when no food that day listed it. */
  value: number | null
  goal: NutrientGoal
  unit: string
  digits: number
  color: string
  picked: RingColor
}
const OZ = 29.5735
/** The numbers from Google Health for that day, when it is connected. */
export type DayWithHealth = Day & { health?: HealthDay; /** Added to today's food goals for moving past the goal. */ earned?: { calories: number; points: number } }
const MOVES: { key: MoveKey; label: string; unit: string; digits: number; by: number }[] = [
  { key: 'steps', label: 'Steps', unit: 'steps', digits: 0, by: 1 },
  { key: 'active', label: 'Active calories', unit: 'cal', digits: 0, by: 1 },
  { key: 'zoneMinutes', label: 'Active minutes', unit: 'min', digits: 0, by: 1 },
  { key: 'sleepMinutes', label: 'Sleep', unit: 'hours', digits: 1, by: 60 },
]
export const isMove = (k: RingKey) => MOVES.some((m) => m.key === k)
export const top = (g: NutrientGoal) => (g.kind === 'range' ? (g.to ?? g.amount) : g.amount)

/** Every goal of a day, in ring order from the outside in. */
/** Adds the day up, or uses the totals from the server when the foods are not shared. */
export function dayTotals(day: Pick<Day, 'entries' | 'totals'>): DayTotals {
  if (day.totals) return day.totals
  return {
    foods: day.entries.length,
    points: day.entries.reduce((t, e) => t + (e.points ?? 0), 0),
    unknown: day.entries.filter((e) => e.points === null).length,
    ...sumNutrients(day.entries.map((e) => e.nutrients)),
  }
}
export function ringItems(day: Pick<DayWithHealth, 'entries' | 'totals' | 'waterMl' | 'goals' | 'health'>, show: { points: boolean; calories: boolean; units: 'us' | 'metric' }): RingItem[] {
  const g = day.goals
  const { total, points, foods } = dayTotals(day)
  const list: Omit<RingItem, 'color' | 'picked'>[] = []
  // Points and water are whole numbers like calories, so they are rounded the same way.
  const whole = (kind: NutrientGoal['kind'], amount: number): NutrientGoal => ({ key: 'calories', kind, amount })
  if (show.points && g.dailyPoints) list.push({ key: 'points', label: 'Points', value: points, goal: whole('target', g.dailyPoints), unit: 'points', digits: 0 })
  const goals = dayGoals(g).filter((x) => top(x) > 0)
  const cal = goals.find((x) => x.key === 'calories')
  const add = (x: NutrientGoal) => {
    const n = nutrientInfo(x.key)
    const kcal = x.key === 'calories'
    list.push({ key: x.key, label: n.label.replace('Total ', '').replace('Dietary ', '').replace('Carbohydrate', 'Carbs'), value: foods ? total[x.key] : 0, goal: x, unit: kcal ? 'cal' : n.unit, digits: kcal || n.unit === 'mg' ? 0 : 1 })
  }
  if (cal && show.calories) add(cal)
  if (g.waterMl > 0) {
    const us = show.units === 'us'
    list.push({ key: 'water', label: 'Water', value: Math.round(us ? day.waterMl / OZ : day.waterMl), goal: whole('min', Math.round(us ? g.waterMl / OZ : g.waterMl)), unit: us ? 'fl oz' : 'ml', digits: 0 })
  }
  for (const m of day.health ? MOVES : []) {
    const goal = g.moveGoals?.[m.key]
    const v = day.health![m.key]
    if (goal) list.push({ key: m.key, label: m.label, value: v === null ? null : v / m.by, goal: whole('min', goal / m.by), unit: m.unit, digits: m.digits })
  }
  goals.filter((x) => x.key !== 'calories').forEach(add)
  const colors = ringColors(list.map((x) => x.key), g.goalColors)
  return list.map((x) => ({ ...x, picked: colors[x.key]!, color: `var(--g-${colors[x.key]})` }))
}
/** Short words for where a goal stands. Always kind. */
export function standing(i: RingItem): { number: number | null; word: string } {
  if (i.value === null) return { number: null, word: 'not listed' }
  const s = goalStatus(i.goal, i.value)
  const unit = i.unit === 'cal' ? 'calories' : i.unit
  if (s.over > 0) return { number: s.over, word: `${unit} over` }
  if (s.inRange) return { number: i.value, word: `${unit}, in range` }
  const left = Math.max(0, top(i.goal) - i.value)
  if (i.goal.kind === 'min') return left > 0 ? { number: left, word: `${unit} to go` } : { number: i.value, word: `${unit}, done` }
  return { number: left, word: `${unit} left` }
}
const goalWords = (i: RingItem) => `${i.goal.kind === 'range' ? `${formatNumber(i.goal.amount, 1)} to ` : ''}${formatNumber(top(i.goal), 1)}${i.goal.kind === 'max' ? ' max' : ''} ${i.unit}`

/** One ring inside the other, up to 8. Any goal after that only has a bar. */
export function Rings({ items, size = 172, active, children }: { items: RingItem[]; size?: number; active?: RingKey | null; children?: ReactNode }) {
  const fun = useFun()
  const rings = items.slice(0, 8)
  const step = Math.min(15, 50 / Math.max(1, rings.length))
  const width = step - Math.min(3, step * 0.25)
  const label = items.map((i) => `${i.label}: ${i.value === null ? 'not listed' : formatNumber(i.value, i.digits)} of ${goalWords(i)}`).join('. ')
  return (
    <div role="img" aria-label={label || 'No goals yet'} className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden="true">
        {!rings.length && <circle cx={size / 2} cy={size / 2} r={size / 2 - 7} fill="none" stroke="var(--soft)" strokeWidth={14} />}
        {rings.map((i, n) => {
          const r = size / 2 - width / 2 - n * step
          const c = 2 * Math.PI * r
          const part = (i.value ?? 0) / (top(i.goal) || 1)
          const arcs = [{ part: Math.min(1, part), color: i.color }]
          // Going over starts a second, lighter lap.
          if (i.goal.kind !== 'min' && part > 1) arcs.push({ part: Math.min(1, part - 1), color: `color-mix(in oklab, ${i.color} 50%, white)` })
          return (
            <motion.g key={i.key} data-arc={i.key} initial={false} animate={{ opacity: active && active !== i.key ? 0.28 : 1 }} transition={{ duration: fun === 'full' ? 0.2 : 0 }}>
              <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`color-mix(in oklab, ${i.color} 20%, var(--card))`} strokeWidth={width} />
              {arcs.map((a, lap) => (
                <motion.circle
                  key={lap}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  strokeWidth={width}
                  strokeLinecap="round"
                  strokeDasharray={c}
                  style={{ stroke: a.color, transition: 'stroke 0.3s' }}
                  initial={{ strokeDashoffset: c, opacity: 0 }}
                  animate={{ strokeDashoffset: c * (1 - a.part), opacity: a.part > 0.004 ? 1 : 0 }}
                  transition={fun === 'full' ? { ...spring.fill, delay: n * 0.06 + lap * 0.35 } : { duration: 0 }}
                />
              ))}
            </motion.g>
          )
        })}
      </svg>
      <div className="relative grid place-items-center text-center" aria-hidden="true">
        {children}
      </div>
    </div>
  )
}
/** The number in the middle. It swaps when another goal is picked. */
export function RingCenter({ id, number, word, digits, small }: { id: string; number: number | null; word: string; digits: number; small: boolean }) {
  const fun = useFun()
  const go = fun === 'full'
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div key={id} initial={go ? { opacity: 0, scale: 0.7 } : false} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: go ? 0.7 : 1 }} transition={go ? spring.pop : { duration: 0 }}>
        {number !== null && (
          <div className={cx('num leading-none', small ? 'text-[25px]' : 'text-[36px]')}>
            <Roll value={number} digits={digits && number < 100 ? digits : 0} />
          </div>
        )}
        <div className={cx('mx-auto max-w-[76px] leading-tight font-bold', small ? 'text-[12px]' : 'text-[14px]')}>{word}</div>
      </motion.div>
    </AnimatePresence>
  )
}
export function RingTiles({ items, active, onPick, hint }: { items: RingItem[]; active?: RingKey | null; onPick: (i: RingItem) => void; /** What a tap does, for screen readers. */ hint: string }) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {items.map((i) => {
        const s = goalStatus(i.goal, i.value ?? 0)
        const on = active === i.key
        return (
          <li key={i.key} className="last:odd:col-span-2">
            <motion.button {...squish} type="button" data-ring={i.key} data-color={i.picked} aria-pressed={active === undefined ? undefined : on} aria-label={`${i.label}. ${i.value === null ? 'Not listed' : formatNumber(i.value, i.digits)} of ${goalWords(i)}. ${hint}`} onClick={() => onPick(i)} className="bg-soft/60 block h-full w-full rounded-2xl p-3 text-left" style={{ boxShadow: `inset 0 0 0 2px ${on ? i.color : 'transparent'}`, transition: 'box-shadow 0.2s' }}>
              <span className="flex items-center gap-2 text-[14px] font-bold">
                <span className="size-3 shrink-0 rounded-full" style={{ background: i.color, transition: 'background 0.3s' }} />
                <span className="truncate">{i.label}</span>
              </span>
              <span className="mt-0.5 mb-2 block text-[14px] leading-snug">
                <b className="num text-[17px]">{i.value === null ? 'not listed' : <Roll value={i.value} digits={i.digits} />}</b> <span className="text-dim font-semibold">of {goalWords(i)}</span>
              </span>
              <Bar value={s.fill} marks={s.marks} color={i.color} />
              {(s.over > 0 || s.inRange) && <span className="text-dim mt-1 block text-[13px] font-semibold">{s.inRange ? 'In your range' : `${formatNumber(s.over, i.digits)} ${i.unit} over`}</span>}
            </motion.button>
          </li>
        )
      })}
    </ul>
  )
}
export function ColorSheet({ item, onClose, onPick }: { item: RingItem | null; onClose: () => void; onPick: (c: RingColor) => void }) {
  return (
    <Sheet open={!!item} onClose={onClose} title={item ? `Color for ${item.label}` : ''}>
      {item && (
        <div role="group" aria-label="Colors" className="grid grid-cols-4 gap-3 pb-2">
          {RING_COLORS.map((c) => {
            const on = item.picked === c
            return (
              <motion.button key={c} {...squish} type="button" aria-label={c[0]!.toUpperCase() + c.slice(1)} aria-pressed={on} onClick={() => onPick(c)} className="grid min-h-16 place-items-center rounded-2xl text-white" style={{ background: `var(--g-${c})`, boxShadow: on ? '0 0 0 3px var(--card), 0 0 0 6px var(--ink)' : undefined }}>
                {on && <Icon name="check" />}
              </motion.button>
            )
          })}
        </div>
      )}
    </Sheet>
  )
}
