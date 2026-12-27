import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { LIMITS } from '@shared/config.ts'
import { type Amount, availableUnits, defaultAmount, describeAmount, type Food, formatNumber, GRAMS_PER_OZ, ML_PER_FLOZ, nutrientsFor, sumNutrients } from '@shared/nutrition.ts'
import type { PlateFood } from '@shared/types.ts'
import { errorText, newId, post } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { logEntries, mealName, pointsOf, target, useMe, useSettings, useTarget, useZeroMap } from '../data.ts'
import { AmountPicker, DatePicker, MealPicker, PointsTag, TargetNote } from '../food.tsx'
import { Icon } from '../icons.tsx'
import { shrinkPhoto } from '../photo.tsx'
import { Alert, Button, Card, caught, cx, Empty, H2, Page, Sheet, toast } from '../ui.tsx'
import { FoodSearch } from './search.tsx'

/** One line of the list. `said` is what the AI called it, and is empty for food the person added. */
interface Line {
  id: string
  said: string
  grams: number | null
  foods: Food[]
  food: Food | null
  amount: Amount
}
const SIZES = [[1024, 0.8], [1024, 0.65], [896, 0.6], [768, 0.55], [640, 0.5]] as const

/** The guessed weight, in the units this person uses. */
function guessAmount(food: Food, grams: number | null, us: boolean): Amount {
  const units = availableUnits(food)
  if (!grams) return defaultAmount(food)
  if (food.basis === '100ml') return us && units.includes('floz') ? { qty: Math.max(0.5, Math.round((grams / ML_PER_FLOZ) * 2) / 2), unit: 'floz' } : { qty: grams, unit: 'ml' }
  if (us && units.includes('oz')) return { qty: Math.max(0.1, Math.round((grams / GRAMS_PER_OZ) * 10) / 10), unit: 'oz' }
  return units.includes('g') ? { qty: grams, unit: 'g' } : defaultAmount(food)
}

/** A photo of a meal. The AI names the foods, the person checks them, and the numbers come from the USDA. */
export function PlatePage() {
  const me = useMe()
  const s = useSettings()
  const us = s.units === 'us'
  const t = useTarget()
  const zero = useZeroMap()
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [photo, setPhoto] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lines, setLines] = useState<Line[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [meal, setMeal] = useState(t.meal)
  const [date, setDate] = useState(t.date)
  useEffect(() => () => URL.revokeObjectURL(photo), [photo])
  // On a phone the list sits under the photo, out of sight.
  const read = !!lines && !busy
  useEffect(() => {
    if (read && innerWidth < 1024) list.current?.scrollIntoView({ block: 'start' })
  }, [read])

  const pick = async (file?: File) => {
    if (!file) return
    setError('')
    setLines(null)
    setPhoto(URL.createObjectURL(file))
    setBusy(true)
    try {
      const image = await shrinkPhoto(file, SIZES, LIMITS.plateMaxBytes).catch(() => null)
      if (!image) setError('That photo could not be used. Please try another one.')
      else {
        const { foods } = await post<{ foods: PlateFood[] }>('/api/plate', { image })
        setLines(foods.map((f) => ({ id: newId(), said: f.name, grams: f.grams, foods: f.foods, food: f.foods[0] ?? null, amount: f.foods[0] ? guessAmount(f.foods[0], f.grams, us) : { qty: 1, unit: 'serving' } })))
      }
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  const change = (id: string, x: Partial<Line>) => setLines((l) => l && l.map((i) => (i.id === id ? { ...i, ...x } : i)))
  const numbers = (l: Line) => (l.food && l.amount.qty > 0 ? nutrientsFor(l.food, l.amount) : null)
  const good = (lines ?? []).filter((l) => l.food && l.amount.qty > 0)
  const missed = (lines ?? []).length - good.length
  const total = sumNutrients(good.flatMap((l) => numbers(l) ?? []))
  const points = good.map((l) => pointsOf(numbers(l), zero(l.food!)))
  const save = () => {
    logEntries({ personId: t.personId, date, meal }, good.map((l) => ({ name: l.food!.name, brand: l.food!.brand, ref: l.food!.ref, food: l.food!, amount: l.amount, pointsMode: zero(l.food!) ? 'zero' : 'auto' })))
    caught(good[0]!.food!.name)
    toast(`Added ${good.length} ${good.length === 1 ? 'food' : 'foods'} to ${t.other ? `${t.name}'s ` : ''}${mealName(meal).toLowerCase()}`)
    if (t.other) nav(`/person/${t.personId}`)
    else {
      target.set(date === t.today ? {} : { date })
      nav('/')
    }
  }
  const line = lines?.find((l) => l.id === open)
  const choose = () => input.current?.click()
  return (
    <Page title="Meal photo" sub="Take a picture of your food and check the guess." back={() => nav(-1)}>
      <TargetNote />
      <input ref={input} type="file" accept="image/*" hidden data-plate-input onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
      {!me.aiReady ? (
        <Empty scene="tangled" title="Not set up yet">
          Whoever runs this app needs to add a free key first. The steps are in the README.
        </Empty>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card className="grid gap-4">
            {photo ? <img src={photo} alt="Your meal" className="bg-soft max-h-[38dvh] w-full rounded-2xl object-contain" /> : <Chip scene="eat" size={150} className="mx-auto" />}
            {busy ? (
              <p role="status" className="flex items-center justify-center gap-2 text-center font-bold">
                <Chip scene="thinking" size={56} /> Looking at your food...
              </p>
            ) : (
              <Button wide look={lines ? 'plain' : 'main'} icon="photo" onClick={choose}>
                {photo ? 'Use another photo' : 'Take or pick a photo'}
              </Button>
            )}
            {error && <Alert>{error}</Alert>}
            <p className="text-dim text-[14px] font-semibold">The photo is sent to an AI at Cloudflare to name the food. This app does not save it. The nutrition comes from the USDA, not the AI.</p>
          </Card>
          {lines && !busy && (
            <div ref={list} className="scroll-mt-20">
            <Card className="grid gap-4">
              {lines.length === 0 ? (
                <Empty scene="shrug" size={130} title="No food found">
                  Try a brighter photo from above, or add the food yourself.
                </Empty>
              ) : (
                <>
                  <div>
                    <H2>Does this look right?</H2>
                    <p className="text-dim mt-1 text-[15px] font-semibold">This is a guess. Tap a food to fix it. A photo cannot show oil, butter, sugar, or allergens, so always check.</p>
                  </div>
                  <ul className="grid gap-2">
                    {lines.map((l) => {
                      const n = numbers(l)
                      return (
                        <li key={l.id} data-plate-line>
                          <button type="button" onClick={() => setOpen(l.id)} className={cx('flex min-h-14 w-full items-center gap-3 rounded-2xl border-[1.5px] p-3 text-left', l.food ? 'border-line' : 'border-dashed border-chip')}>
                            <span className="min-w-0 flex-1">
                              <span className="block font-bold break-words">{l.said || l.food?.name}</span>
                              {l.food ? (
                                <>
                                  {l.said && <span className="text-dim line-clamp-2 text-[14px] font-semibold">{l.food.name}</span>}
                                  <span className="text-dim block text-[14px] font-semibold">
                                    {describeAmount(l.amount, l.food)}
                                    {s.calories && ` · ${n?.calories == null ? 'calories not listed' : `${formatNumber(n.calories, 0)} calories`}`}
                                  </span>
                                </>
                              ) : (
                                <span className="text-dim block text-[14px] font-semibold">No match found. Tap to pick it.</span>
                              )}
                            </span>
                            {l.food && s.points && <PointsTag points={pointsOf(n, zero(l.food))} />}
                            <Icon name="next" size={18} />
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
              <Button look="soft" icon="plus" onClick={() => setAdding(true)}>
                Add something it missed
              </Button>
              {good.length > 0 && (
                <>
                  <p className="font-bold" data-plate-total>
                    {[s.points && `${points.reduce<number>((a, b) => a + (b ?? 0), 0)} points${points.includes(null) ? ', some not known' : ''}`, s.calories && total.total.calories !== null && `${formatNumber(total.total.calories, 0)} calories${total.missing.calories ? ', some not listed' : ''}`].filter(Boolean).join(' and ')} in all
                  </p>
                  <MealPicker value={meal} onChange={setMeal} />
                  <DatePicker value={date} today={t.today} onChange={setDate} />
                  {missed > 0 && <p className="text-dim text-[15px] font-semibold">{missed === 1 ? '1 food has no match and will be left out.' : `${missed} foods have no match and will be left out.`}</p>}
                  <Button wide icon="plus" onClick={save} className="min-h-13 text-[18px]">
                    Add {good.length} {good.length === 1 ? 'food' : 'foods'} to {mealName(meal)}
                  </Button>
                </>
              )}
            </Card>
            </div>
          )}
        </div>
      )}
      {line && <LineSheet key={line.id} line={line} us={us} onChange={(x) => change(line.id, x)} onRemove={() => (setLines((l) => l && l.filter((i) => i !== line)), setOpen(null))} onClose={() => setOpen(null)} />}
      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a food">
        <FoodSearch
          onPick={(f) => {
            setLines((l) => [...(l ?? []), { id: newId(), said: '', grams: null, foods: [], food: f, amount: defaultAmount(f) }])
            setAdding(false)
          }}
        />
      </Sheet>
    </Page>
  )
}

/** Fixes one line: how much, a closer match, or another food. */
function LineSheet({ line: l, us, onChange, onRemove, onClose }: { line: Line; us: boolean; onChange: (x: Partial<Line>) => void; onRemove: () => void; onClose: () => void }) {
  const s = useSettings()
  const zero = useZeroMap()
  const [find, setFind] = useState(!l.food)
  const n = l.food && l.amount.qty > 0 ? nutrientsFor(l.food, l.amount) : null
  const swap = (food: Food) => {
    // The amount carries over when the new food can be measured the same way.
    onChange({ food, amount: l.food && availableUnits(food).includes(l.amount.unit) && l.amount.unit !== 'serving' && l.amount.unit !== 'household' ? l.amount : guessAmount(food, l.grams, us) })
    setFind(false)
  }
  return (
    <Sheet open onClose={onClose} title={find ? `Find ${l.said ? l.said.toLowerCase() : 'another food'}` : l.said || l.food!.name}>
      {find || !l.food ? (
        <div className="grid gap-3">
          <FoodSearch onPick={swap} start={l.said} />
          <Button look="danger" icon="trash" onClick={onRemove}>
            Take it off the list
          </Button>
        </div>
      ) : (
        <div className="grid gap-4">
          <AmountPicker food={l.food} value={l.amount} onChange={(amount) => onChange({ amount })} />
          <div className="flex items-center gap-3">
            {s.points && <PointsTag points={pointsOf(n, zero(l.food))} big />}
            {s.calories && <p className="font-bold">{n?.calories == null ? 'Calories not listed' : `${formatNumber(n.calories, 0)} calories`}</p>}
          </div>
          {l.foods.length > 1 && (
            <div role="radiogroup" aria-label="Closest match" className="grid gap-2">
              <p className="font-bold">Which is closest?</p>
              {l.foods.map((f) => (
                <button key={f.ref} type="button" role="radio" aria-checked={f.ref === l.food!.ref} onClick={() => swap(f)} className={cx('min-h-11 rounded-xl border-[1.5px] px-3 py-2 text-left text-[15px] font-semibold', f.ref === l.food!.ref ? 'border-brand bg-brand-soft text-brand-text' : 'border-line')}>
                  {f.name}
                </button>
              ))}
            </div>
          )}
          <Button wide icon="check" onClick={onClose}>
            Done
          </Button>
          <div className="grid grid-cols-2 gap-3">
            <Button look="plain" icon="search" onClick={() => setFind(true)}>
              Other food
            </Button>
            <Button look="danger" icon="trash" onClick={onRemove}>
              Take off
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
