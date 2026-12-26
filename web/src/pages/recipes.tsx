import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { type Amount, defaultAmount, describeAmount, type Food, type FoodData, formatNumber, nutrientsFor, recipePerServing, sumNutrients } from '@shared/nutrition.ts'
import type { Recipe, RecipeItem } from '@shared/types.ts'
import { del, errorText, get, post, put } from '../api.ts'
import { logEntries, mealName, pointsOf, target, useMe, useRecipes, useRefresh, useSettings, useTarget, useZeroMap } from '../data.ts'
import { AmountPicker, foodLine, MealPicker, NutritionLabel, PointsTag, TargetNote } from '../food.tsx'
import { Alert, Button, Card, caught, Choice, Confirm, Empty, Field, H2, IconButton, Input, Item, LinkButton, Load, Loading, NumberInput, Page, Select, Sheet, Stagger, toast } from '../ui.tsx'
import { PlanSheet } from './plan.tsx'
import { FoodSearch } from './search.tsx'

export const recipeAsFood = (r: Recipe): Food => ({
  ref: `recipe:${r.id}`,
  source: 'recipe',
  gtin: null,
  name: r.name,
  brand: r.mine ? (r.kind === 'meal' ? 'Meal' : 'Recipe') : `From ${r.ownerName}`,
  basis: 'serving',
  servingSize: null,
  servingUnit: null,
  household: null,
  nutrients: r.perServing,
  ingredients: null,
  allergens: null,
  zeroDefault: r.items.length > 0 && r.items.every((i) => i.zero),
})
const itemNutrients = (items: RecipeItem[]) => items.map((i) => nutrientsFor(i.food, i.amount)!).filter(Boolean)

/** A saved meal goes in food by food, so each one can be changed or removed later. */
function useLogMeal() {
  const t = useTarget()
  return (r: Recipe, meal = t.meal) => {
    logEntries({ ...t, meal }, r.items.map((i) => ({ name: i.name, brand: i.brand, ref: i.ref, food: i.food, amount: i.amount, pointsMode: i.zero ? ('zero' as const) : ('auto' as const) })))
    caught(r.name)
    toast(`Added to ${t.other ? `${t.name}'s ` : ''}${mealName(meal).toLowerCase()}`)
  }
}

export function Recipes() {
  const q = useRecipes()
  const s = useSettings()
  const log = useLogMeal()
  const nav = useNavigate()
  return (
    <Page title="Recipes and meals" wide actions={<LinkButton to="/recipes/new" small icon="plus">New</LinkButton>}>
      <TargetNote />
      <Load q={q}>
        {(all) =>
          all.length ? (
            <Stagger className="grid gap-3 md:grid-cols-2">
              {all.map((r) => {
                const f = recipeAsFood(r)
                return (
                  <Item key={r.id}>
                    <Card tilt className="flex items-center gap-3">
                      <button type="button" className="min-h-12 min-w-0 flex-1 text-left" onClick={() => nav(`/recipes/${r.id}`)}>
                        <span className="block text-[18px] font-bold break-words">{r.name}</span>
                        <span className="text-dim block text-[14px] font-semibold">
                          {[r.mine ? null : `From ${r.ownerName}`, r.kind === 'meal' ? `${r.items.length} ${r.items.length === 1 ? 'food' : 'foods'}` : `Makes ${formatNumber(r.servings, 2)}`, s.calories && foodLine(f, { qty: 1, unit: 'serving' }, true).split(', ')[1]].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                      {s.points && <PointsTag points={pointsOf(r.perServing, f.zeroDefault)} />}
                      {r.kind === 'meal' && <IconButton icon="plus" label={`Add ${r.name}`} className="bg-brand-soft text-brand-text" onClick={() => log(r)} />}
                    </Card>
                  </Item>
                )
              })}
            </Stagger>
          ) : (
            <Empty scene="sign" sign="Cook me!" title="Nothing saved yet">
              <p>A recipe makes a number of servings. A meal is a set of foods you often eat together, ready to add in one tap.</p>
              <LinkButton to="/recipes/new" icon="plus" className="mt-4">
                Make the first one
              </LinkButton>
            </Empty>
          )
        }
      </Load>
    </Page>
  )
}

const useRecipe = (id: string, newest = false) => useQuery<Recipe>({ queryKey: ['recipes', id], queryFn: () => get(`/api/recipes/${id}`), refetchOnMount: newest ? 'always' : true })

export function RecipePage() {
  const id = useParams().id!
  const q = useRecipe(id)
  const nav = useNavigate()
  const s = useSettings()
  const t = useTarget()
  const refresh = useRefresh()
  const logMeal = useLogMeal()
  const [amount, setAmount] = useState<Amount>({ qty: 1, unit: 'serving' })
  const [meal, setMeal] = useState(t.meal)
  const [gone, setGone] = useState(false)
  const [plan, setPlan] = useState(false)
  const done = () => {
    if (t.other) nav(`/person/${t.personId}`)
    else {
      target.set(t.date === t.today ? {} : { date: t.date })
      nav('/')
    }
  }
  return (
    <Load q={q}>
      {(r) => {
        const f = recipeAsFood(r)
        const n = amount.qty > 0 ? nutrientsFor(f, amount) : null
        return (
          <Page
            wide
            title={r.name}
            sub={[r.kind === 'meal' ? 'Meal' : `Makes ${formatNumber(r.servings, 2)} ${r.servings === 1 ? 'serving' : 'servings'}`, !r.mine && `from ${r.ownerName}`, r.mine && r.familyId && 'shared with family'].filter(Boolean).join(', ')}
            back={() => nav(-1)}
            actions={r.mine && <IconButton icon="edit" label="Edit" onClick={() => nav(`/recipes/${id}/edit`)} />}
          >
            <TargetNote />
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <div className="grid gap-4">
                <Card className="grid gap-3">
                  <div className="flex items-center gap-3">
                    {s.points && <PointsTag points={pointsOf(n, f.zeroDefault)} big />}
                    <p className="num text-[20px]">{s.calories && (n?.calories == null ? 'Calories not listed' : `${formatNumber(n.calories, 0)} calories`)}</p>
                  </div>
                  {r.kind === 'recipe' && <AmountPicker food={f} value={amount} onChange={setAmount} />}
                  <MealPicker value={meal} onChange={setMeal} />
                  <Button
                    wide
                    icon="plus"
                    disabled={!n}
                    className="min-h-13 text-[18px]"
                    onClick={() => {
                      if (r.kind === 'meal') logMeal(r, meal)
                      else {
                        logEntries({ ...t, meal }, [{ name: r.name, brand: null, ref: f.ref, food: f, amount, pointsMode: f.zeroDefault ? 'zero' : 'auto' }])
                        caught(r.name)
                        toast(`Added to ${t.other ? `${t.name}'s ` : ''}${mealName(meal).toLowerCase()}`)
                      }
                      done()
                    }}
                  >
                    Add to {mealName(meal)}
                  </Button>
                  <Button wide look="soft" icon="plan" disabled={!n} onClick={() => setPlan(true)}>
                    Plan for later
                  </Button>
                </Card>
                <Card>
                  <H2>What is in it</H2>
                  <ul className="mt-2 grid gap-2">
                    {r.items.map((i, n) => (
                      <li key={n} className="border-line border-t-2 pt-2 font-semibold first:border-0 first:pt-0">
                        <b className="break-words">{i.name}</b>
                        <span className="text-dim block text-[14px]">{[i.brand, foodLine(i.food, i.amount, s.calories)].filter(Boolean).join(' · ')}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
                {r.mine && (
                  <Button look="danger" icon="trash" onClick={() => setGone(true)}>
                    Delete this {r.kind}
                  </Button>
                )}
              </div>
              {n && <NutritionLabel nutrients={n} caption={r.kind === 'meal' ? 'The whole meal' : describeAmount(amount, f)} />}
            </div>
            {plan && <PlanSheet start={f} amount={amount} meal={meal} onClose={() => setPlan(false)} />}
            <Confirm
              open={gone}
              onClose={() => setGone(false)}
              danger
              title={`Delete ${r.name}?`}
              text="Days you already logged stay the same."
              yes="Delete"
              onYes={async () => {
                await del(`/api/recipes/${id}`)
                nav('/recipes', { replace: true })
                await refresh('recipes', 'foods')
              }}
            />
          </Page>
        )
      }}
    </Load>
  )
}

export const NewRecipe = () => <Builder />
export function EditRecipe() {
  const q = useRecipe(useParams().id!, true)
  return q.isFetchedAfterMount ? <Load q={q}>{(r) => <Builder start={r} />}</Load> : <Loading />
}

function Builder({ start }: { start?: Recipe }) {
  const nav = useNavigate()
  const me = useMe()
  const s = useSettings()
  const zero = useZeroMap()
  const refresh = useRefresh()
  const [kind, setKind] = useState<Recipe['kind']>(start?.kind ?? 'recipe')
  const [name, setName] = useState(start?.name ?? '')
  const [servings, setServings] = useState<number | null>(start?.servings ?? 4)
  const [items, setItems] = useState<RecipeItem[]>(start?.items ?? [])
  const [familyId, setFamilyId] = useState(start?.familyId ?? '')
  const [picking, setPicking] = useState(false)
  const [edit, setEdit] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const count = kind === 'meal' ? 1 : servings || 1
  const list = itemNutrients(items)
  const per = recipePerServing(list, count)
  const hidden = sumNutrients(list).missing
  const pick = async (f: Food) => {
    setPicking(false)
    // Lists leave the ingredients out, so ask for the full food. That keeps allergy checks working.
    let full: FoodData = f
    try {
      full = (await get<{ food: Food }>(`/api/foods/${f.ref}`)).food
    } catch {}
    const { name, brand, basis, servingSize, servingUnit, household, nutrients, ingredients, allergens } = full
    setItems((x) => {
      setEdit(x.length)
      return [...x, { ref: f.ref, name, brand, amount: defaultAmount(full), food: { name, brand, basis, servingSize, servingUnit, household, nutrients, ingredients, allergens }, zero: zero(f) }]
    })
  }
  const save = async () => {
    setError('')
    if (!name.trim()) return setError('Please give it a name.')
    if (!items.length) return setError('Add at least one food.')
    if (kind === 'recipe' && !servings) return setError('How many servings does it make?')
    if (items.some((i) => !(i.amount.qty > 0))) return setError('Each food needs an amount above 0.')
    setBusy(true)
    try {
      const body = { kind, name, servings: count, items, familyId: familyId || null }
      const r = start ? await put(`/api/recipes/${start.id}`, body) : await post('/api/recipes', body)
      await refresh('recipes', 'foods')
      nav(`/recipes/${r.id}`, { replace: true })
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  const cur = edit === null ? undefined : items[edit]
  return (
    <Page wide title={start ? 'Edit' : 'New recipe or meal'} back={() => nav(-1)}>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <Card className="grid gap-4">
            <Choice label="Kind" value={kind} onChange={setKind} options={[{ key: 'recipe', label: 'Recipe' }, { key: 'meal', label: 'Meal' }]} />
            <p className="text-dim -mt-2 text-[15px] font-semibold">{kind === 'recipe' ? 'You cook it once and it makes some servings.' : 'Foods you eat together. Add them all in one tap.'}</p>
            <Field label="Name">
              <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            </Field>
            {kind === 'recipe' && (
              <Field label="How many servings does it make?">
                <NumberInput value={servings} onChange={setServings} />
              </Field>
            )}
            {me.families.length > 0 && (
              <Field label="Who can use it?">
                <Select value={familyId} onChange={(e) => setFamilyId(e.target.value)}>
                  <option value="">Only me</option>
                  {me.families.map((f) => (
                    <option key={f.id} value={f.id}>
                      Everyone in {f.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </Card>
          <Card>
            <H2>Foods</H2>
            {items.length === 0 && <p className="text-dim mt-1 font-semibold">Nothing in the pot yet.</p>}
            <ul className="mt-1">
              {items.map((i, n) => (
                <li key={n} className="border-line flex items-center gap-1 border-t-2 first:border-0">
                  <button type="button" className="min-h-12 min-w-0 flex-1 py-2 text-left" onClick={() => setEdit(n)}>
                    <b className="block break-words">{i.name}</b>
                    <span className="text-dim text-[14px] font-semibold">{foodLine(i.food, i.amount, s.calories)}</span>
                  </button>
                  <IconButton icon="trash" label={`Take out ${i.name}`} onClick={() => setItems((x) => x.filter((_, k) => k !== n))} />
                </li>
              ))}
            </ul>
            <Button look="soft" icon="plus" wide className="mt-3" onClick={() => setPicking(true)}>
              Add a food
            </Button>
          </Card>
        </div>
        <div className="grid gap-4">
          {items.length > 0 && (
            <>
              {s.points && (
                <Card className="flex items-center gap-3">
                  <PointsTag points={pointsOf(per, items.every((i) => i.zero))} big />
                  <p className="font-bold">Estimated points {kind === 'meal' ? 'for the meal' : 'per serving'}</p>
                </Card>
              )}
              <NutritionLabel nutrients={per} caption={kind === 'meal' ? 'The whole meal' : '1 serving'} />
              {Object.values(hidden).some((v) => v > 0) && <p className="text-dim text-[14px]">If one food does not list a value, the total for that value shows as not listed too. A partial number would be wrong.</p>}
            </>
          )}
          {error && <Alert>{error}</Alert>}
          <Button wide busy={busy} onClick={() => void save()} className="min-h-13 text-[18px]">
            Save
          </Button>
        </div>
      </div>
      <Sheet open={picking} onClose={() => setPicking(false)} title="Add a food">
        <FoodSearch onPick={(f) => void pick(f)} />
      </Sheet>
      <Sheet open={!!cur} onClose={() => setEdit(null)} title={cur?.name ?? ''}>
        {cur && (
          <div className="grid gap-4">
            <AmountPicker food={cur.food} value={cur.amount} onChange={(amount) => setItems((x) => x.map((i, k) => (k === edit ? { ...i, amount } : i)))} />
            <p className="font-bold">{foodLine(cur.food, cur.amount, true)}</p>
            <Button wide disabled={!(cur.amount.qty > 0)} onClick={() => setEdit(null)}>
              Done
            </Button>
          </div>
        )}
      </Sheet>
    </Page>
  )
}
