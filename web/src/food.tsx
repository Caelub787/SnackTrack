import { motion } from 'motion/react'
import { type ReactNode, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { displayBarcode } from '@shared/barcode.ts'
import type { Meal } from '@shared/config.ts'
import { type Amount, type AmountUnit, availableUnits, defaultAmount, describeAmount, type Food, type FoodData, formatNumber, formatNutrient, GRAMS_PER_OZ, ML_PER_FLOZ, type NutrientKey, NUTRIENTS, type Nutrients, nutrientsFor, parseHousehold } from '@shared/nutrition.ts'
import { calcPoints } from '@shared/points.ts'
import { addDays, mealName, MEALS, pointsOf, remember, target, useSettings, useTarget, useZeroMap } from './data.ts'
import { spring } from './motion.ts'
import { Thumb } from './photo.tsx'
import { Choice, cx, IconButton, NumberInput, Roll, Select } from './ui.tsx'
import { prettyDate } from '@shared/dates.ts'

export const SOURCE: Record<Food['source'], string> = { mine: 'Only you see this', shared: 'Shared by people here', usda: 'USDA FoodData Central', off: 'Open Food Facts', recipe: 'Recipe' }

/** The gold tag with points. "?" means a needed number is missing. */
export function PointsTag({ points, big }: { points: number | null; big?: boolean }) {
  return (
    <span className={cx('num inline-flex shrink-0 flex-col items-center justify-center rounded-2xl bg-chip leading-none text-[#2b1b3d]', big ? 'min-w-20 px-3 py-2 text-[34px]' : 'min-w-13 px-2 py-1.5 text-[18px]')}>
      <span aria-hidden="true">{points === null ? '?' : <Roll value={points} />}</span>
      <span aria-hidden="true" className={cx('font-sans font-bold', big ? 'text-[13px]' : 'text-[11px]')}>
        {points === 1 ? 'point' : 'points'}
      </span>
      <span className="sr-only">{points === null ? 'Points unknown' : `${points} points`}</span>
    </span>
  )
}
export function CalTag({ calories }: { calories: number | null }) {
  return (
    <span className="num inline-flex min-w-13 shrink-0 flex-col items-center rounded-2xl bg-teal-soft px-2 py-1.5 text-[18px] leading-none text-teal-text">
      {calories === null ? '?' : formatNumber(calories, 0)}
      <span className="font-sans text-[11px] font-bold">cal</span>
    </span>
  )
}
/** A small line such as "2 cookies, 160 calories". */
export function foodLine(food: FoodData, amount: Amount, calories: boolean) {
  const n = nutrientsFor(food, amount)
  const cal = n?.calories
  const size = amount.unit === 'serving' && amount.qty === 1 && food.household ? food.household : describeAmount(amount, food)
  return [size, calories && (cal === null || cal === undefined ? 'calories not listed' : `${formatNumber(cal, 0)} calories`)].filter(Boolean).join(', ')
}

export function FoodCard({ food, onAdd, onPick }: { food: Food; onAdd?: (f: Food) => void; onPick?: (f: Food) => void }) {
  const s = useSettings()
  const zero = useZeroMap()
  const amount = defaultAmount(food)
  const points = pointsOf(nutrientsFor(food, amount), zero(food))
  const inside = (
    <>
      <Thumb food={food} />
      <span className="min-w-0 flex-1 text-left">
        <span className="line-clamp-2 text-[16px] leading-snug font-bold break-words">{food.name}</span>
        <span className="text-dim block truncate text-[14px] font-semibold">{[food.brand, foodLine(food, amount, s.calories)].filter(Boolean).join(' · ')}</span>
      </span>
      {s.points ? <PointsTag points={points} /> : <CalTag calories={nutrientsFor(food, amount)?.calories ?? null} />}
    </>
  )
  const box = 'flex min-w-0 flex-1 items-center gap-3 p-3'
  return (
    <motion.div layoutId={`food-${food.ref}`} transition={spring.page} whileHover={{ y: -3 }} className="flex items-center rounded-2xl bg-card shadow-card" data-food={food.ref}>
      {onPick ? (
        <button type="button" className={box} onClick={() => onPick(food)}>
          {inside}
        </button>
      ) : (
        <Link to={food.ref.startsWith('recipe:') ? `/recipes/${food.ref.slice(7)}` : `/food/${food.ref}`} className={box} onClick={() => remember(food)}>
          {inside}
        </Link>
      )}
      {onAdd && <IconButton icon="plus" label={`Add ${food.name}`} onClick={() => onAdd(food)} className="mr-2 bg-brand-soft text-brand-text" />}
    </motion.div>
  )
}

const unitName = (u: AmountUnit, food: FoodData) => {
  if (u === 'household') return parseHousehold(food.household)?.label ?? 'pieces'
  return { serving: 'servings', g: 'grams', oz: 'ounces', ml: 'ml', floz: 'fluid ounces' }[u]
}
/** Changes the unit but keeps the same amount of food where that can be worked out. */
function convert(food: FoodData, a: Amount, to: AmountUnit): Amount {
  const base = (u: AmountUnit): number | null => {
    if (u === 'g' || u === 'ml') return 1
    if (u === 'oz') return GRAMS_PER_OZ
    if (u === 'floz') return ML_PER_FLOZ
    const h = u === 'household' ? parseHousehold(food.household)!.count : 1
    return food.servingSize ? food.servingSize / h : null
  }
  const h = parseHousehold(food.household)?.count
  let qty: number
  if (a.unit === 'serving' && to === 'household') qty = a.qty * h!
  else if (a.unit === 'household' && to === 'serving') qty = a.qty / h!
  else {
    const f = base(a.unit)
    const t = base(to)
    if (!f || !t) return { qty: 1, unit: to }
    qty = (a.qty * f) / t
  }
  const digits = to === 'g' || to === 'ml' ? 0 : 2
  return { qty: Math.max(0.01, Number(qty.toFixed(digits)) || Number(qty.toFixed(2))), unit: to }
}
const stepOf = (a: Amount) => (a.unit === 'g' || a.unit === 'ml' ? 10 : a.unit === 'household' ? 1 : 0.5)
export function AmountPicker({ food, value, onChange }: { food: FoodData; value: Amount; onChange: (a: Amount) => void }) {
  const units = availableUnits(food)
  const step = stepOf(value)
  const set = (qty: number) => onChange({ ...value, qty: Math.round(qty * 100) / 100 })
  return (
    <div className="grid gap-3">
      <div className="flex items-stretch gap-2">
        <IconButton icon="minus" label="Less" className="h-14 bg-brand-soft text-brand-text" disabled={value.qty <= step / 2} onClick={() => set(value.qty > step ? value.qty - step : value.qty / 2)} />
        <NumberInput aria-label="Amount" value={value.qty || null} onChange={(v) => onChange({ ...value, qty: v ?? 0 })} className="num w-20 min-w-0 flex-1 text-center text-[20px]" />
        <IconButton icon="plus" label="More" className="h-14 bg-brand-soft text-brand-text" onClick={() => set(value.qty < step ? step : value.qty + step)} />
        <Select aria-label="Unit" value={value.unit} onChange={(e) => onChange(convert(food, value, e.target.value as AmountUnit))} className="min-w-0 flex-[1.6]">
          {units.map((u) => (
            <option key={u} value={u}>
              {unitName(u, food)}
            </option>
          ))}
        </Select>
      </div>
      {value.unit === 'serving' && (
        <div className="flex gap-2" role="group" aria-label="Quick amounts">
          {[0.25, 0.5, 1, 1.5, 2].map((q) => (
            <button key={q} type="button" aria-pressed={value.qty === q} onClick={() => set(q)} className={cx('num min-h-11 flex-1 rounded-xl border-[1.5px] text-[16px]', value.qty === q ? 'border-brand bg-brand-soft text-brand-text' : 'border-line bg-card')}>
              {{ 0.25: '¼', 0.5: '½', 1: '1', 1.5: '1½', 2: '2' }[q]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function MealPicker({ value, onChange }: { value: Meal; onChange: (m: Meal) => void }) {
  return <Choice label="Meal" value={value} onChange={onChange} options={MEALS.map((m) => ({ key: m, label: mealName(m) }))} />
}
/** Says where food will go when that is not simply "me, today". */
export function TargetNote() {
  const t = useTarget()
  if (!t.other && t.date === t.today && !t.chosen) return null
  const where = [t.other && `${t.name}'s diary`, t.chosen && mealName(t.meal), t.date !== t.today && prettyDate(t.date, t.today)].filter(Boolean).join(', ')
  return (
    <div className="mb-3 flex items-center gap-2 rounded-2xl bg-chip-soft py-1 pr-1 pl-4 font-bold text-chip-text">
      <span className="min-w-0 flex-1">Adding to {where}</span>
      <IconButton icon="close" label="Add to my day instead" onClick={() => target.set({})} className="text-chip-text" />
    </div>
  )
}
export function DatePicker({ value, today, onChange }: { value: string; today: string; onChange: (d: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <IconButton icon="back" label="Day before" onClick={() => onChange(addDays(value, -1))} />
      <span className="num min-w-24 flex-1 text-center text-[18px]">{prettyDate(value, today)}</span>
      <IconButton icon="next" label="Day after" onClick={() => onChange(addDays(value, 1))} />
    </div>
  )
}

/** The label people know from the package. */
export function NutritionLabel({ food, amount, nutrients, caption, noCalories }: { /** For when calories are not shared. */ noCalories?: boolean; food?: FoodData; amount?: Amount; nutrients: Nutrients; caption?: ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-ink bg-card p-3" data-label>
      <h2 className="text-[30px]">Nutrition</h2>
      <p className="border-b-[8px] border-ink pb-1 font-bold">
        {caption ?? (
          <>
            {food && amount && describeAmount(amount, food)}
            {food?.servingSize && (
              <span className="text-dim font-semibold">
                {' '}
                (1 serving is {[food.household, `${formatNumber(food.servingSize, 1)} ${food.servingUnit}`].filter(Boolean).join(', ')})
              </span>
            )}
          </>
        )}
      </p>
      <table className="w-full text-[16px]">
        <caption className="sr-only">Nutrition for this amount</caption>
        <thead className="sr-only">
          <tr>
            <th>Nutrient</th>
            <th>Amount</th>
            <th>Daily value</th>
          </tr>
        </thead>
        <tbody>
          {NUTRIENTS.filter((n) => !noCalories || n.key !== 'calories').map((n) => {
            const v = nutrients[n.key]
            const cal = n.key === 'calories'
            const bold = n.indent === 0 && !['vitaminD', 'calcium', 'iron', 'potassium'].includes(n.key)
            return (
              <tr key={n.key} className={cal ? 'border-b-[5px] border-ink' : n.key === 'vitaminD' ? 'border-t-[6px] border-ink' : n.key === 'fat' ? '' : 'border-line border-t-[1.5px]'}>
                <th scope="row" className={cx('py-1.5 text-left', bold ? 'font-bold' : 'font-semibold', cal && 'num text-[21px]')} style={{ paddingLeft: n.indent * 16 }}>
                  {n.label}
                </th>
                <td className={cx('text-right', v === null ? 'text-dim font-semibold italic' : 'font-bold', cal && v !== null && 'num text-[24px]')}>
                  {v === null ? 'not listed' : cal ? <Roll value={v} /> : <><Roll value={v} digits={n.digits} /> {n.unit}</>}
                </td>
                <td className="w-15 text-right font-bold">
                  {n.dv && v !== null ? (
                    <>
                      {Math.round((v / n.dv) * 100)}%<span className="sr-only"> of daily value</span>
                    </>
                  ) : null}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="text-dim border-t-[6px] border-ink pt-1 text-[13px]">The percent shows how much of a 2,000 calorie day this is.</p>
    </div>
  )
}

/** Quick boxes for the values the points need. The numbers are for the amount shown. */
export function MissingFields({ nutrients, amountText, onFill }: { nutrients: Nutrients; amountText: string; onFill: (key: NutrientKey, v: number | null) => void }) {
  const p = calcPoints(nutrients)
  const [keys, setKeys] = useState<NutrientKey[]>([])
  const now = p.ok ? '' : p.missing.join()
  // A box stays while someone types in it, even though the value is no longer missing.
  useEffect(() => {
    if (now) setKeys((k) => [...new Set([...k, ...(now.split(',') as NutrientKey[])])])
  }, [now])
  if (!keys.length) return null
  const names = { calories: 'calories', satFat: 'saturated fat', sugar: 'sugar', protein: 'protein' } as Record<string, string>
  return (
    <div className="rounded-2xl bg-chip-soft p-3 text-chip-text">
      <p className="font-bold">Points need: {keys.map((k) => names[k]).join(', ')}</p>
      <p className="mb-2 text-[14px]">Type it from the package for {amountText}. This only changes what you log.</p>
      <div className="grid grid-cols-2 gap-2">
        {keys.map((k) => (
          <label key={k} className="block">
            <span className="block text-[14px] font-bold">
              {names[k]![0]!.toUpperCase() + names[k]!.slice(1)} {k !== 'calories' && '(g)'}
            </span>
            <NumberInput value={nutrients[k]} onChange={(v) => onFill(k, v)} />
          </label>
        ))}
      </div>
    </div>
  )
}
export function Macros({ nutrients }: { nutrients: Nutrients }) {
  return (
    <dl className="grid grid-cols-4 gap-2 text-center">
      {(['carbs', 'fat', 'protein', 'fiber'] as const).map((k) => (
        <div key={k} className="rounded-2xl bg-soft px-1 py-2">
          <dt className="text-[13px] font-bold capitalize">{k}</dt>
          <dd className={cx('leading-tight', nutrients[k] === null ? 'text-dim text-[13px] font-semibold' : 'num text-[18px]')}>{nutrients[k] === null ? 'not listed' : formatNutrient(k, nutrients[k])}</dd>
        </div>
      ))}
    </dl>
  )
}
export const OffCredit = () => (
  <p className="text-dim text-[14px]">
    This information comes from{' '}
    <a className="text-brand-text font-bold underline" href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">
      Open Food Facts
    </a>{' '}
    and is shared under the{' '}
    <a className="text-brand-text font-bold underline" href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
      ODbL license
    </a>
    .
  </p>
)
export const Barcode = ({ gtin }: { gtin: string }) => <span className="tabular-nums">{displayBarcode(gtin)}</span>
