import { useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { ALLERGENS } from '@shared/allergens.ts'
import { displayBarcode, normalizeBarcode } from '@shared/barcode.ts'
import { type Basis, emptyNutrients, type Food, type FoodData, NUTRIENTS, nutrientsFor, sanityWarnings } from '@shared/nutrition.ts'
import { ApiError, errorText, post, put } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { useActive, useFood, useRefresh } from '../data.ts'
import { Alert, Button, Card, CheckPill, Choice, cx, ErrorState, Field, H2, Input, Loading, NumberInput, Page, Select, toast } from '../ui.tsx'

const blank = (name = ''): FoodData => ({ name, brand: null, basis: 'serving', servingSize: null, servingUnit: 'g', household: null, nutrients: emptyNutrients(), ingredients: null, allergens: null })

export function AddFood() {
  const [params] = useSearchParams()
  const state = useLocation().state as { name?: string } | null
  const b = params.get('barcode')
  const code = b ? normalizeBarcode(b) : null
  return <Form title="Add a food" start={blank(state?.name)} barcode={code?.ok ? displayBarcode(code.gtin) : null} />
}
export function EditFood() {
  const ref = useParams().ref!
  const q = useFood(ref, useActive().id, true)
  const nav = useNavigate()
  if (q.data && q.isFetchedAfterMount) return <Form title="Check the label" start={q.data.food} food={q.data.food} barcode={q.data.food.gtin && displayBarcode(q.data.food.gtin)} />
  return (
    <Page title="Check the label" back={() => nav(-1)}>
      {q.error && q.isFetchedAfterMount ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Loading />}
    </Page>
  )
}

const clean = (n: FoodData['nutrients']) => Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v === null ? null : Math.round(v * 100) / 100])) as FoodData['nutrients']
/** The same food with its numbers written for another amount, or null when the serving size is not known. */
function rebase(f: FoodData, basis: Basis): FoodData | null {
  const n = nutrientsFor(f, basis === 'serving' ? { qty: 1, unit: 'serving' } : { qty: 100, unit: basis === '100g' ? 'g' : 'ml' })
  return n && { ...f, basis, nutrients: clean(n) }
}
const numbers = (f: FoodData) => JSON.stringify([f.basis, f.servingSize, f.servingSize && f.servingUnit, NUTRIENTS.map((n) => f.nutrients[n.key])])

/** Laid out like a US nutrition label, so it can be copied from top to bottom. */
function Form({ title, start, food, barcode }: { title: string; start: FoodData; food?: Food; barcode: string | null }) {
  const nav = useNavigate()
  const refresh = useRefresh()
  // Packages list one serving, so that is what an existing food opens with.
  const [first] = useState<FoodData>(() => {
    const view = (food && start.basis !== 'serving' && start.servingSize && rebase(start, 'serving')) || start
    return { ...view, servingUnit: view.servingUnit ?? (view.basis === '100ml' ? 'ml' : 'g') }
  })
  const [f, setF] = useState(first)
  const [code, setCode] = useState(barcode ?? '')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [exists, setExists] = useState(false)
  const set = (x: Partial<FoodData>) => setF((o) => ({ ...o, ...x }))
  const warnings = sanityWarnings(f)
  const listed = NUTRIENTS.some((n) => f.nutrients[n.key] !== null)
  const per = f.basis === 'serving' ? 'one serving' : f.basis === '100g' ? '100 grams' : '100 ml'

  const save = async (scope: 'everyone' | 'mine') => {
    setError('')
    setExists(false)
    if (!f.name.trim()) return setError('Please type a name.')
    if (!listed) return setError('Please fill in at least one number from the label.')
    if (code.trim() && !barcode) {
      const c = normalizeBarcode(code.trim())
      if (!c.ok) return setError('That barcode does not look right. Check the numbers, or leave it empty.')
    }
    setBusy(scope)
    try {
      const data: FoodData = { name: f.name, brand: f.brand, basis: f.basis, servingSize: f.servingSize || null, servingUnit: f.servingSize ? f.servingUnit : null, household: f.household, nutrients: f.nutrients, ingredients: f.ingredients, allergens: f.allergens }
      // Numbers nobody touched are sent back as they came, so rounding never changes them.
      if (food && numbers(f) === numbers(first)) Object.assign(data, { basis: start.basis, servingSize: start.servingSize, servingUnit: start.servingUnit, nutrients: start.nutrients })
      const r = food ? await put<{ ref: string }>(`/api/foods/${food.ref}`, { scope, data }) : await post<{ ref: string }>('/api/foods', { scope, data, barcode: code.trim() || null })
      await refresh('foods', 'food', 'search')
      toast(scope === 'everyone' ? 'Saved for everyone. Thank you!' : 'Saved just for you.')
      nav(`/food/${r.ref}`, { replace: true })
    } catch (e) {
      setError(errorText(e))
      setExists(e instanceof ApiError && e.code === 'exists')
      setBusy(null)
    }
  }
  return (
    <Page title={title} sub={food ? 'Fix anything that does not match the package.' : 'Copy it from the package, top to bottom.'} back={() => nav(-1)} actions={<Chip scene="hungry" size={72} />}>
      <form className="grid gap-4" onSubmit={(e) => e.preventDefault()} noValidate>
        <Card className="grid gap-3">
          <Field label="Name">
            <Input value={f.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
          </Field>
          <Field label="Brand" hint="Leave empty if there is none.">
            <Input value={f.brand ?? ''} maxLength={80} onChange={(e) => set({ brand: e.target.value || null })} autoComplete="off" />
          </Field>
          <Field label="Barcode" hint={barcode ? undefined : 'If you add it, the next scan will find this food.'}>
            <Input inputMode="numeric" value={code} readOnly={!!barcode} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} autoComplete="off" className={cx('tabular-nums', barcode && 'bg-soft')} />
          </Field>
        </Card>

        <div className="rounded-2xl border-2 border-ink bg-card p-4">
          <h2 className="mb-3 text-[30px]">Nutrition Facts</h2>
          <div className="grid gap-3">
            <div>
              <p className="mb-1 font-bold">The numbers on the label are for</p>
              <Choice<Basis> label="What the numbers are for" value={f.basis} onChange={(basis) => setF((o) => (food && rebase(o, basis)) || { ...o, basis, servingUnit: basis === '100ml' ? 'ml' : basis === '100g' ? 'g' : o.servingUnit })} options={[{ key: 'serving', label: '1 serving' }, { key: '100g', label: '100 g' }, { key: '100ml', label: '100 ml' }]} />
            </div>
            <Field label="Serving size in words" hint="Like 2 cookies or 1 cup">
              <Input value={f.household ?? ''} maxLength={80} onChange={(e) => set({ household: e.target.value || null })} autoComplete="off" />
            </Field>
            <div className="grid grid-cols-[1fr_110px] gap-2">
              <Field label="Serving size by weight">
                <NumberInput value={f.servingSize} onChange={(servingSize) => set({ servingSize })} />
              </Field>
              <Field label="Unit">
                <Select value={f.servingUnit ?? 'g'} onChange={(e) => set({ servingUnit: e.target.value as 'g' | 'ml' })}>
                  <option value="g">g</option>
                  <option value="ml">ml</option>
                </Select>
              </Field>
            </div>
          </div>
          <p className="mt-4 border-t-[8px] border-ink pt-2 text-[15px] font-bold">
            Amount in {per}. Leave a box empty if the label does not list it. Only type 0 if the label says 0.
          </p>
          <div className="mt-1">
            {NUTRIENTS.map((n) => (
              <label key={n.key} className={cx('flex items-center gap-3 border-line py-1.5', n.key === 'vitaminD' ? 'border-t-[6px] border-ink' : 'border-t-[1.5px]', n.key === 'calories' && 'border-t-0')} style={{ paddingLeft: n.indent * 14 }}>
                <span className={cx('min-w-0 flex-1', n.key === 'calories' ? 'num text-[21px]' : n.indent ? 'font-semibold' : 'font-bold')}>{n.key === 'addedSugar' ? 'Includes Added Sugars' : n.label}</span>
                <NumberInput value={f.nutrients[n.key]} onChange={(v) => setF((o) => ({ ...o, nutrients: { ...o.nutrients, [n.key]: v } }))} className="num w-26 min-w-0 text-right text-[18px]" placeholder="" aria-label={`${n.label}${n.unit === 'kcal' ? '' : ` in ${{ g: 'grams', mg: 'milligrams', mcg: 'micrograms' }[n.unit]}`}`} />
                <span className="w-9 font-bold">{n.unit === 'kcal' ? 'cal' : n.unit}</span>
              </label>
            ))}
          </div>
        </div>

        <Card className="grid gap-4">
          <Field label="Ingredients" hint="This is how the app finds allergy warnings.">
            <textarea className="field min-h-28" maxLength={4000} value={f.ingredients ?? ''} onChange={(e) => set({ ingredients: e.target.value || null })} />
          </Field>
          <div>
            <H2>The label says it contains</H2>
            <p className="text-dim mb-2 text-[14px]">Tap only the ones that are printed on the package.</p>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const on = f.allergens?.includes(a.key) ?? false
                return (
                  <CheckPill key={a.key} on={on} onChange={() => {
                    const next = on ? f.allergens!.filter((x) => x !== a.key) : [...(f.allergens ?? []), a.key]
                    set({ allergens: next.length ? next : start.allergens === null ? null : [] })
                  }}>
                    {a.label}
                  </CheckPill>
                )
              })}
            </div>
          </div>
        </Card>

        {warnings.length > 0 && (
          <Alert look="info">
            Please check the label once more. {warnings.join(' ')} You can still save if it is right.
          </Alert>
        )}
        {error && (
          <Alert>
            {error}
            {exists && (
              <Button small look="plain" className="mt-2" onClick={() => nav(`/scan?code=${code.replace(/\s/g, '')}`)}>
                Open it
              </Button>
            )}
          </Alert>
        )}
        <Card className="grid gap-3 sm:grid-cols-2">
          <div>
            <Button wide busy={busy === 'everyone'} disabled={!!busy || food?.locked} onClick={() => void save('everyone')}>
              {food ? 'Fix for everyone' : 'Save for everyone'}
            </Button>
            <p className="text-dim mt-1 text-center text-[14px]">{food?.locked ? 'The admin locked this one.' : 'Anyone who scans it sees this.'}</p>
          </div>
          <div>
            <Button wide look="soft" busy={busy === 'mine'} disabled={!!busy} onClick={() => void save('mine')}>
              {food ? 'Only change mine' : 'Only for me'}
            </Button>
            <p className="text-dim mt-1 text-center text-[14px]">Nobody else sees this version.</p>
          </div>
        </Card>
      </form>
    </Page>
  )
}
