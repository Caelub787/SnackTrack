import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'
import { MEALS, type Meal } from '@shared/config.ts'
import { prettyDate } from '@shared/dates.ts'
import { groceryText } from '@shared/groceries.ts'
import { type Amount, defaultAmount, describeAmount, type Food, type FoodData, formatNumber, nutrientsFor, sumNutrients } from '@shared/nutrition.ts'
import type { GroceryLine, Plan, PlanItem } from '@shared/types.ts'
import { del, errorText, get, patch, post, put } from '../api.ts'
import { addDays, logEntries, mealName, mealNow, pointsOf, qc, todayIn, useActive, useRecipes, useRefresh, useSettings, useZeroMap } from '../data.ts'
import { AmountPicker, DatePicker, MealPicker, PointsTag } from '../food.tsx'
import { Icon } from '../icons.tsx'
import { usePending } from '../offline.ts'
import { EntryThumb } from '../photo.tsx'
import { buzz } from '../sound.ts'
import { Alert, Button, Card, Choice, cx, Empty, H2, IconButton, Input, Item, LinkButton, Load, Loading, Page, Sheet, Stagger, toast, Toggle } from '../ui.tsx'
import { FoodSearch } from './search.tsx'

const usePlanRefresh = () => {
  const refresh = useRefresh()
  return () => refresh('plan', 'day', 'groceries')
}
const mealsOf = (items: PlanItem[]) => MEALS.filter((m) => items.some((i) => i.meal === m))

/** Puts planned food in the diary. It goes through the same queue as all food, so it works without a connection. */
export function addPlanned(personId: string, items: PlanItem[]) {
  for (const date of new Set(items.map((i) => i.date)))
    for (const meal of mealsOf(items)) {
      const some = items.filter((i) => i.date === date && i.meal === meal)
      if (some.length) logEntries({ personId, date, meal }, some.map((i) => ({ name: i.name, brand: i.brand, ref: i.ref, food: i.food as FoodData, amount: i.amount, pointsMode: i.zero ? 'zero' : 'auto', planId: i.id })))
    }
  buzz()
  toast(items.length === 1 ? `Added ${items[0]!.name} to your diary` : `Added ${items.length} foods to your diary`)
}

/** Points and calories in one short line. A missing value is never counted as 0. */
function useTotals() {
  const s = useSettings()
  return (items: PlanItem[]) => {
    const { total, missing } = sumNutrients(items.map((i) => i.nutrients))
    const points = items.reduce((t, i) => t + (i.points ?? 0), 0)
    const unknown = items.filter((i) => i.points === null).length
    return [s.points && `${points} ${points === 1 ? 'point' : 'points'}${unknown ? ` and ${unknown} not known` : ''}`, s.calories && total.calories !== null && `${formatNumber(total.calories, 0)} calories${missing.calories ? ` and ${missing.calories} not listed` : ''}`].filter(Boolean).join(', ')
  }
}

/** One planned food. The plus puts it in the diary, a tap opens it to change it first. */
export function PlannedRow({ item: i, onOpen, onAdd, label }: { item: PlanItem; onOpen?: () => void; onAdd?: () => void; label?: string }) {
  const s = useSettings()
  const line = [label, describeAmount(i.amount, i.food), s.calories && i.nutrients.calories !== null && `${formatNumber(i.nutrients.calories, 0)} calories`, s.points && i.points !== null && `${i.points} ${i.points === 1 ? 'point' : 'points'}`].filter(Boolean).join(' · ')
  const inside = (
    <>
      <EntryThumb photo={i.photo} foodRef={i.ref} size={40} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-bold break-words">{i.name}</span>
        <span className="text-dim block text-[14px] font-semibold">{line}</span>
      </span>
    </>
  )
  const box = 'flex min-h-13 min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-left'
  return (
    <li data-planned={i.id} data-done={i.done || undefined} className="flex items-center gap-2 pr-4">
      {onOpen && !i.done ? (
        <button type="button" onClick={onOpen} className={cx(box, 'hover:bg-soft/60')}>
          {inside}
        </button>
      ) : (
        <div className={box}>{inside}</div>
      )}
      {i.done ? (
        <span className="flex items-center gap-1 text-[14px] font-bold text-teal-text">
          <Icon name="check" size={18} /> In diary
        </span>
      ) : (
        onAdd && <IconButton icon="plus" label={`Add ${i.name} to the diary`} onClick={onAdd} className="bg-brand-soft text-brand-text" />
      )}
    </li>
  )
}

/* ---------- plan something ---------- */
type NewItem = { name: string; brand: string | null; ref: string | null; amount: Amount; food: FoodData; zero: boolean }

/** Picks a food or recipe, how much, which meal, and one or more days. */
export function PlanSheet({ start, amount: startAmount, date, meal: startMeal, onClose }: { start?: Food; amount?: Amount; date?: string; meal?: Meal; onClose: () => void }) {
  const p = useActive()
  const s = useSettings()
  const zero = useZeroMap()
  const recipes = useRecipes()
  const refresh = usePlanRefresh()
  const today = todayIn(p.timeZone)
  const [food, setFood] = useState<Food | undefined>(start)
  const [amount, setAmount] = useState<Amount>(startAmount ?? (start ? defaultAmount(start) : { qty: 1, unit: 'serving' }))
  const [meal, setMeal] = useState<Meal>(startMeal ?? mealNow(p.timeZone))
  const [days, setDays] = useState<string[]>([date ?? today])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const choices = [...new Set([...Array.from({ length: 14 }, (_, i) => addDays(today, i)), ...(date ? [date] : [])])].sort()
  const recipe = food?.ref.startsWith('recipe:') ? recipes.data?.find((r) => `recipe:${r.id}` === food.ref) : undefined
  // A saved meal is planned food by food, so each one can be changed or taken out.
  const waiting = !!food?.ref.startsWith('recipe:') && !recipes.data && !recipes.error
  const items: NewItem[] = !food ? [] : recipe?.kind === 'meal' ? recipe.items.map((i) => ({ name: i.name, brand: i.brand, ref: i.ref, amount: i.amount, food: i.food, zero: i.zero })) : [{ name: food.name, brand: food.source === 'recipe' ? null : food.brand, ref: food.ref, amount, food, zero: zero(food) }]
  const n = sumNutrients(items.flatMap((i) => (i.amount.qty > 0 ? (nutrientsFor(i.food, i.amount) ?? []) : [])))
  const points = items.length === 1 ? pointsOf(nutrientsFor(items[0]!.food, items[0]!.amount), items[0]!.zero) : null
  const ready = !waiting && days.length > 0 && items.every((i) => i.amount.qty > 0)
  const pick = (f: Food) => {
    setFood(f)
    setAmount(defaultAmount(f))
    setError('')
  }
  const save = async (again: boolean) => {
    setBusy(true)
    setError('')
    try {
      await post(`/api/people/${p.id}/plan`, { items, dates: days, meal })
      toast(`Planned ${food!.name} for ${days.length > 1 ? `${days.length} days` : days[0] === today ? 'today' : days[0] === addDays(today, 1) ? 'tomorrow' : prettyDate(days[0]!)}`)
      void refresh()
      if (again) setFood(undefined)
      else onClose()
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  return (
    <Sheet open onClose={onClose} title={food ? food.name : 'Plan a food'}>
      {!food ? (
        <FoodSearch onPick={pick} recipes />
      ) : (
        <div className="grid gap-4">
          {recipe?.kind === 'meal' ? (
            <ul className="grid gap-1 font-semibold">
              {recipe.items.map((i, k) => (
                <li key={k}>
                  <b>{i.name}</b> <span className="text-dim">{describeAmount(i.amount, i.food)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <AmountPicker food={food} value={amount} onChange={setAmount} />
          )}
          <div className="flex items-center gap-3">
            {s.points && items.length === 1 && <PointsTag points={points} big />}
            {s.calories && <p className="font-bold">{n.total.calories === null ? 'Calories not listed' : `${formatNumber(n.total.calories, 0)} calories${n.missing.calories ? ', some not listed' : ''}`}</p>}
          </div>
          <MealPicker value={meal} onChange={setMeal} />
          <div>
            <p className="mb-2 font-bold">Which days? Pick as many as you like.</p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-7" role="group" aria-label="Days">
              {choices.map((d) => {
                const on = days.includes(d)
                return (
                  <button key={d} type="button" aria-pressed={on} aria-label={prettyDate(d, today)} onClick={() => (buzz(), setDays((x) => (on ? x.filter((y) => y !== d) : [...x, d].sort())))} className={cx('min-h-11 rounded-xl border-[1.5px] text-[14px] font-bold', on ? 'border-brand bg-brand-soft text-brand-text' : 'border-line bg-card')}>
                    {d === today ? 'Today' : `${prettyDate(d).slice(0, 3)} ${Number(d.slice(8))}`}
                  </button>
                )
              })}
            </div>
          </div>
          {error && <Alert>{error}</Alert>}
          <Button wide icon="plus" busy={busy} disabled={!ready} onClick={() => void save(false)}>
            Add to plan
          </Button>
          {!start && (
            <div className="grid grid-cols-2 gap-3">
              <Button look="soft" disabled={busy || !ready} onClick={() => void save(true)}>
                Add and pick more
              </Button>
              <Button look="plain" icon="back" disabled={busy} onClick={() => setFood(undefined)}>
                Other food
              </Button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  )
}

/** Changes a planned food, or puts it in the diary with the amount shown here. */
export function PlanItemSheet({ item: i, personId, today, onClose }: { item: PlanItem; personId: string; today: string; onClose: () => void }) {
  const s = useSettings()
  const refresh = usePlanRefresh()
  const [amount, setAmount] = useState(i.amount)
  const [meal, setMeal] = useState(i.meal)
  const [date, setDate] = useState(i.date)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const n = amount.qty > 0 ? nutrientsFor(i.food as FoodData, amount) : null
  const run = async (job: () => Promise<unknown>, text: string) => {
    setBusy(true)
    setError('')
    try {
      await job()
      toast(text)
      void refresh()
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Sheet open onClose={onClose} title={i.name}>
      <div className="grid gap-4">
        <AmountPicker food={i.food as FoodData} value={amount} onChange={setAmount} />
        <div className="flex items-center gap-3">
          {s.points && <PointsTag points={pointsOf(n, i.zero)} big />}
          {s.calories && <p className="font-bold">{n?.calories == null ? 'Calories not listed' : `${formatNumber(n.calories, 0)} calories`}</p>}
        </div>
        <MealPicker value={meal} onChange={setMeal} />
        <DatePicker value={date} today={today} onChange={setDate} />
        {error && <Alert>{error}</Alert>}
        {date <= today && (
          <Button wide icon="plus" disabled={!n || busy} onClick={() => (addPlanned(personId, [{ ...i, amount, meal, date }]), onClose())}>
            Add to diary
          </Button>
        )}
        <Button wide look={date <= today ? 'soft' : 'main'} busy={busy} disabled={!n} onClick={() => void run(() => patch(`/api/plan/${i.id}`, { amount, meal, date }), 'Plan changed.')}>
          Save the plan
        </Button>
        <div className="grid grid-cols-2 gap-3">
          {i.ref ? (
            <LinkButton look="plain" to={i.ref.startsWith('recipe:') ? `/recipes/${i.ref.slice(7)}` : `/food/${i.ref}`}>
              Open {i.ref.startsWith('recipe:') ? 'recipe' : 'food'}
            </LinkButton>
          ) : (
            <span />
          )}
          <Button look="danger" icon="trash" disabled={busy} onClick={() => void run(() => del(`/api/plan/${i.id}`), `Took ${i.name} off the plan`)}>
            Take off
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

/* ---------- the plan ---------- */
const usePlan = (personId: string, from: string, days: number) => useQuery<Plan>({ queryKey: ['plan', personId, from, days], queryFn: () => get(`/api/people/${personId}/plan?from=${from}&days=${days}`) })

export function PlanPage() {
  const p = useActive()
  return <PlanWeek key={p.id} />
}
function PlanWeek() {
  const p = useActive()
  const today = todayIn(p.timeZone)
  const [from, setFrom] = useState(today)
  const [add, setAdd] = useState<string | null>(null)
  const [open, setOpen] = useState<PlanItem | null>(null)
  const q = usePlan(p.id, from, 7)
  // Added on this phone and still on the way to the server.
  const sent = new Set(usePending().flatMap((j) => j.entries?.map((e) => e.planId) ?? []))
  const totals = useTotals()
  const s = useSettings()
  return (
    <Page
      wide
      title={p.managed ? `${p.name}'s meal plan` : 'Meal plan'}
      sub="Planned food only counts once you add it to your diary."
      actions={
        <LinkButton to="/groceries" look="soft" small icon="cart">
          Groceries
        </LinkButton>
      }
    >
      <div className="mb-4 flex items-center rounded-2xl bg-card shadow-card">
        <IconButton icon="back" label="Week before" onClick={() => setFrom(addDays(from, -7))} />
        <button type="button" className="num min-h-12 flex-1 text-[17px]" onClick={() => setFrom(today)} aria-label={from === today ? 'The next 7 days' : `${prettyDate(from)} to ${prettyDate(addDays(from, 6))}. Tap to go back to this week`}>
          {from === today ? 'Next 7 days' : `${prettyDate(from)} to ${prettyDate(addDays(from, 6))}`}
        </button>
        <IconButton icon="next" label="Week after" onClick={() => setFrom(addDays(from, 7))} />
      </div>
      <Load q={q}>
        {(plan) => (
          <Stagger className="grid items-start gap-4 lg:grid-cols-2">
            {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
              const items = plan.items.filter((i) => i.date === d).map((i) => (sent.has(i.id) ? { ...i, done: true } : i))
              const goal = s.points && plan.dailyPoints ? `${plan.dailyPoints} points` : s.calories && plan.dailyCalories && `${plan.dailyCalories} calories`
              const open_ = items.filter((i) => !i.done)
              return (
                <Item key={d}>
                  <Card className="px-0 pb-2" data-plan-day={d}>
                    <div className="flex items-center gap-2 px-4">
                      <div className="min-w-0 flex-1">
                        <H2>{prettyDate(d, plan.today)}</H2>
                        <p className="text-dim text-[15px] font-semibold">{items.length ? `${totals(items)}${goal ? `. Goal is ${goal}.` : ''}` : 'Nothing planned.'}</p>
                      </div>
                      <IconButton icon="plus" label={`Plan food for ${prettyDate(d, plan.today)}`} onClick={() => setAdd(d)} className="bg-brand-soft text-brand-text" />
                    </div>
                    {mealsOf(items).map((m) => (
                      <section key={m} className="mt-2">
                        <h3 className="px-4 text-[15px]">{mealName(m)}</h3>
                        <ul>
                          {items
                            .filter((i) => i.meal === m)
                            .map((i) => (
                              <PlannedRow key={i.id} item={i} onOpen={() => setOpen(i)} onAdd={d <= plan.today ? () => addPlanned(p.id, [i]) : undefined} />
                            ))}
                        </ul>
                      </section>
                    ))}
                    {d <= plan.today && open_.length > 1 && (
                      <div className="px-4 pt-1 pb-2">
                        <Button wide small look="soft" icon="plus" onClick={() => addPlanned(p.id, open_)}>
                          Add all {open_.length} to diary
                        </Button>
                      </div>
                    )}
                  </Card>
                </Item>
              )
            })}
          </Stagger>
        )}
      </Load>
      <Card className="mt-4 flex flex-wrap items-center gap-3">
        <p className="min-w-48 flex-1 font-semibold">Cooking something with a few ingredients? Save it as a recipe, then plan it by the serving.</p>
        <LinkButton to="/recipes/new" look="soft" small icon="recipe">
          New recipe
        </LinkButton>
      </Card>
      {add && <PlanSheet date={add} onClose={() => setAdd(null)} />}
      {open && <PlanItemSheet item={open} personId={p.id} today={today} onClose={() => setOpen(null)} />}
    </Page>
  )
}

/* ---------- groceries ---------- */
const DAYS = [
  { key: '3', label: '3 days' },
  { key: '7', label: '7 days' },
  { key: '14', label: '14 days' },
] as const
type Lines = { lines: GroceryLine[] }

export function Groceries() {
  const p = useActive()
  return <GroceryList key={p.id} />
}
function GroceryList() {
  const p = useActive()
  const s = useSettings()
  const us = s.units === 'us'
  const nav = useNavigate()
  const refresh = useRefresh()
  const [days, setDays] = useState<'3' | '7' | '14'>(() => DAYS.find((d) => d.key === localStorage.getItem('grocery-days'))?.key ?? '7')
  const [whole, setWhole] = useState(() => localStorage.getItem('grocery-whole') !== '0')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = ['groceries', p.id, days, whole]
  const q = useQuery<Lines>({ queryKey: key, queryFn: () => get(`/api/people/${p.id}/groceries?days=${days}&whole=${whole ? 1 : 0}`) })
  const tick = async (l: GroceryLine) => {
    const set = (got: boolean) => qc.setQueryData<Lines>(key, (d) => d && { lines: d.lines.map((x) => (x.key === l.key ? { ...x, got } : x)) })
    buzz()
    await qc.cancelQueries({ queryKey: ['groceries'] })
    set(!l.got)
    try {
      await put(`/api/people/${p.id}/groceries/tick`, { key: l.key, got: !l.got, planIds: l.planIds })
    } catch (e) {
      set(l.got)
      toast(errorText(e))
    }
  }
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await job()
      await refresh('groceries')
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  const text = (l: GroceryLine) => [l.name, groceryText(l, us)].filter(Boolean).join(', ')
  const share = async (lines: GroceryLine[]) => {
    const list = lines.map(text).join('\n')
    try {
      if (navigator.share) await navigator.share({ title: 'Groceries', text: list })
      else {
        await navigator.clipboard.writeText(list)
        toast('List copied.')
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast('The list could not be shared.')
    }
  }
  const rows = (lines: GroceryLine[]): ReactNode => (
    <ul>
      {lines.map((l) => (
        <li key={l.key} className="border-line border-t first:border-0">
          <button type="button" role="checkbox" aria-checked={l.got} data-grocery={l.key} onClick={() => void tick(l)} className="flex min-h-13 w-full items-center gap-3 px-4 py-2 text-left hover:bg-soft/60">
            <span className={cx('grid size-7 shrink-0 place-items-center rounded-lg border-2', l.got ? 'border-brand bg-brand text-white' : 'border-line')}>{l.got && <Icon name="check" size={18} />}</span>
            <span className="min-w-0 flex-1">
              <span className={cx('block font-bold break-words', l.got && 'text-dim line-through')}>{l.name}</span>
              <span className="text-dim block text-[14px] font-semibold break-words">{[l.brand, groceryText(l, us), l.recipes.length && `for ${l.recipes.join(', ')}`].filter(Boolean).join(' · ')}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
  return (
    <Page title="Groceries" sub="Made from your meal plan, starting today." back={() => nav('/plan')}>
      <div className="grid gap-4">
        <Card className="grid gap-3">
          <Choice label="How many days" value={days} onChange={(d) => (localStorage.setItem('grocery-days', d), setDays(d))} options={DAYS} />
          <Toggle on={whole} onChange={(on) => (localStorage.setItem('grocery-whole', on ? '1' : '0'), setWhole(on))} label="Buy for whole recipes" hint="Off buys only for the servings you planned." />
        </Card>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) void run(() => post(`/api/people/${p.id}/groceries`, { name })).then((ok) => ok && setName(''))
          }}
        >
          <Input aria-label="Something else to buy" placeholder="Something else, like paper towels" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className="min-w-0 flex-1" />
          <Button type="submit" look="soft" busy={busy} disabled={!name.trim()}>
            Add
          </Button>
        </form>
        {error && <Alert>{error}</Alert>}
        {q.data || q.error ? (
          <Load q={q}>
            {({ lines }) => {
              const need = lines.filter((l) => !l.got)
              const got = lines.filter((l) => l.got)
              if (!lines.length)
                return (
                  <Empty scene="rummage" title="Nothing to buy yet">
                    <p>Plan some meals and the ingredients show up here.</p>
                    <LinkButton to="/plan" icon="plan" className="mt-4">
                      Plan meals
                    </LinkButton>
                  </Empty>
                )
              return (
                <>
                  <Card className="px-0 pb-1">
                    <div className="mb-1 flex items-center gap-2 px-4">
                      <H2 className="flex-1">To buy</H2>
                      {need.length > 0 && (
                        <Button small look="plain" icon="share" onClick={() => void share(need)}>
                          Share
                        </Button>
                      )}
                    </div>
                    {need.length ? rows(need) : <p className="text-dim px-4 pb-3 font-semibold">You have everything.</p>}
                  </Card>
                  {got.length > 0 && (
                    <Card className="px-0 pb-1">
                      <div className="mb-1 flex items-center gap-2 px-4">
                        <H2 className="flex-1">Got it</H2>
                        {got.some((l) => l.byHand) && (
                          <Button small look="plain" icon="trash" disabled={busy} onClick={() => void run(() => post(`/api/people/${p.id}/groceries/clear`, {}))}>
                            Clear extras
                          </Button>
                        )}
                      </div>
                      {rows(got)}
                    </Card>
                  )}
                  <p className="text-dim text-[14px] font-semibold">Amounts come from your plan and recipes. Check what you already have at home.</p>
                </>
              )
            }}
          </Load>
        ) : (
          <Loading small />
        )}
      </div>
    </Page>
  )
}
