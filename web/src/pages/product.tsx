import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { MEDICAL_TEXT } from '@shared/goals.ts'
import { type Amount, defaultAmount, describeAmount, type Food, type NutrientKey, type Nutrients, nutrientsFor, sanityWarnings } from '@shared/nutrition.ts'
import type { FoodView } from '@shared/types.ts'
import { ApiError, del, errorText, get, post, put } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { logEntries, mealName, pointsOf, qc, recall, target, useActive, useFood, useRefresh, useSettings, useTarget } from '../data.ts'
import { AmountPicker, Barcode, DatePicker, Macros, MealPicker, MissingFields, NutritionLabel, OffCredit, PointsTag, SOURCE, TargetNote } from '../food.tsx'
import { Icon } from '../icons.tsx'
import { spring } from '../motion.ts'
import { PlanSheet } from './plan.tsx'
import { PhotoBox } from '../photo.tsx'
import { buzz } from '../sound.ts'
import { Alert, Avatar, Button, Card, caught, Confirm, cx, Empty, ErrorState, Field, H2, IconButton, LinkButton, Loading, NumberInput, Page, Roll, Sheet, toast, Toggle } from '../ui.tsx'

export function Product() {
  const ref = useParams().ref!
  const person = useActive()
  const q = useFood(ref, person.id)
  const nav = useNavigate()
  const food = q.data?.food ?? recall(ref)
  if (!food)
    return (
      <Page title="Food" back={() => nav(-1)}>
        {q.error ? (
          q.error instanceof ApiError && q.error.status === 404 ? (
            <Empty scene="shrug" title="We could not find that food">
              <LinkButton to="/search" look="soft" className="mt-3">
                Find another
              </LinkButton>
            </Empty>
          ) : (
            <ErrorState error={q.error} retry={() => void q.refetch()} />
          )
        ) : (
          <Loading />
        )}
      </Page>
    )
  return <ProductView key={food.ref} food={food} view={q.data} pageRef={ref} />
}

function ProductView({ food, view, pageRef }: { food: Food; view?: FoodView; pageRef: string }) {
  const s = useSettings()
  const t = useTarget()
  const person = useActive()
  const nav = useNavigate()
  const loc = useLocation()
  const refresh = useRefresh()
  const [amount, setAmount] = useState<Amount>(() => defaultAmount(food))
  const [meal, setMeal] = useState(t.meal)
  const [date, setDate] = useState(t.date)
  const [filled, setFilled] = useState<Partial<Nutrients>>({})
  const [typed, setTyped] = useState<number | null>(null)
  const [hand, setHand] = useState(false)
  const [more, setMore] = useState(false)
  const [flag, setFlag] = useState(false)
  const [history, setHistory] = useState(false)
  const [gone, setGone] = useState(false)
  const [plan, setPlan] = useState(false)
  // Values someone fills in here are only for this log. They are kept per stored basis.
  const used: Food = { ...food, nutrients: { ...food.nutrients, ...filled } }
  const ok = amount.qty > 0
  const n = ok ? nutrientsFor(used, amount) : null
  const zero = view?.zero ?? food.zeroDefault
  const points = hand ? typed : pointsOf(n, zero)
  const look = sanityWarnings(food)
  const setView = (f: (v: FoodView) => FoodView) => qc.setQueryData<FoodView>(['food', pageRef, person.id], (v) => v && f(v))

  const star = async () => {
    const on = !view!.favorite
    buzz()
    setView((v) => ({ ...v, favorite: on }))
    try {
      await put(`/api/foods/${food.ref}/favorite`, { on, personId: person.id })
      void qc.invalidateQueries({ queryKey: ['foods', 'favorites'] })
    } catch (e) {
      setView((v) => ({ ...v, favorite: !on }))
      toast(errorText(e))
    }
  }
  const setZero = async (on: boolean) => {
    const old = view!.zero
    const zero = on === food.zeroDefault ? null : on
    setView((v) => ({ ...v, zero }))
    try {
      await put(`/api/people/${person.id}/zero`, { ref: food.ref, name: food.name, zero })
      void refresh('zero')
    } catch (e) {
      setView((v) => ({ ...v, zero: old }))
      toast(errorText(e))
    }
  }
  const log = () => {
    logEntries({ personId: t.personId, date, meal }, [{ name: food.name, brand: food.brand, ref: food.ref, food: used, amount, pointsMode: hand ? 'manual' : zero ? 'zero' : 'auto', points: typed }])
    caught(food.name)
    if (t.other) nav(`/person/${t.personId}`)
    else {
      target.set(date === t.today ? {} : { date })
      nav('/')
    }
    toast(`Added to ${t.other ? `${t.name}'s ` : ''}${mealName(meal).toLowerCase()}`)
  }
  const warn = view?.warnings
  return (
    <Page title="" back={() => (loc.key === 'default' ? nav('/search') : nav(-1))} wide actions={
      <>
        {view && <IconButton icon="star" label={view.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={view.favorite} onClick={() => void star()} className={view.favorite ? 'text-[#e8932a] [&_path]:fill-[#ffc23d]' : ''} />}
        <IconButton icon="edit" label="Edit" onClick={() => nav(`/food/${food.ref}/edit`)} />
      </>
    }>
      <TargetNote />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <motion.section layoutId={`food-${pageRef}`} transition={spring.page} className="rounded-[18px] bg-card p-4 shadow-card">
            <div className="flex items-start gap-3">
              <PhotoBox food={food} />
              <div className="min-w-0 flex-1">
                <h1 className="text-[27px] break-words" tabIndex={-1} data-page-title>{food.name}</h1>
                {food.brand && <p className="text-dim text-[16px] font-bold break-words">{food.brand}</p>}
              </div>
              {s.points && <PointsTag points={points} big />}
            </div>
            {s.calories && (
              <p className="num mt-2 text-[21px]">
                {n && n.calories !== null ? (
                  <>
                    <Roll value={n.calories} /> calories
                  </>
                ) : (
                  <span className="text-dim font-sans text-[16px] font-semibold">Calories not listed</span>
                )}
              </p>
            )}
            <div className="mt-3">
              <AmountPicker food={food} value={amount} onChange={setAmount} />
            </div>
            <div className="mt-3">{n && <Macros nutrients={n} />}</div>
          </motion.section>

          {warn ? <Warnings view={view!} name={person.name} /> : <Card className="text-dim font-semibold">Checking your allergy list...</Card>}

          {s.points && !hand && !zero && n && (
            <MissingFields
              nutrients={n}
              amountText={describeAmount(amount, food)}
              onFill={(k: NutrientKey, v) => {
                const f = nutrientsFor({ ...food, nutrients: { ...food.nutrients, calories: 1 } }, amount)!.calories!
                setFilled((x) => ({ ...x, [k]: v === null ? null : v / f }))
              }}
            />
          )}

          <Card>
            <MealPicker value={meal} onChange={setMeal} />
            {more && (
              <div className="mt-3 grid gap-3">
                <DatePicker value={date} today={t.today} onChange={setDate} />
                {s.points && (
                  <>
                    {view && <Toggle on={zero} onChange={(v) => void setZero(v)} label="Zero point food" hint="On your own list. Calories still count." />}
                    <Toggle on={hand} onChange={(v) => (setTyped(points), setHand(v))} label="Type the points myself" />
                    {hand && (
                      <Field label="Points for this amount">
                        <NumberInput inputMode="numeric" value={typed} onChange={(v) => setTyped(v === null ? null : Math.round(v))} />
                      </Field>
                    )}
                  </>
                )}
              </div>
            )}
            {/* The big button stays in reach on a phone. */}
            <div className="mt-3 grid gap-2">
              <Button wide icon="plus" disabled={!n || (hand && typed === null)} onClick={log} className="min-h-13 text-[18px]" data-log>
                Add to {mealName(meal)}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button look="plain" small onClick={() => setMore(!more)} aria-expanded={more} className="px-2">
                  {more ? 'Fewer choices' : 'Change day or points'}
                </Button>
                <Button look="soft" small icon="plan" disabled={!n} onClick={() => setPlan(true)} className="px-2">
                  Plan for later
                </Button>
              </div>
              {plan && <PlanSheet start={used} amount={amount} meal={meal} onClose={() => setPlan(false)} />}
            </div>
          </Card>
        </div>

        <div className="grid gap-4">
          {look.length > 0 && (
            <Alert look="info">
              Some numbers look off. {look.join(' ')} Please check the package.
            </Alert>
          )}
          {n && <NutritionLabel food={food} amount={amount} nutrients={n} />}
          <Card>
            <H2>Ingredients</H2>
            <p className="mt-1 break-words">{food.ingredients ?? (view ? 'Not listed' : 'Loading...')}</p>
          </Card>
          <Card className="grid gap-3">
            <div>
              <H2>Where this came from</H2>
              <p className="font-bold">
                {SOURCE[food.source]}
                {food.source === 'shared' && food.baseRef && ` (a fix of ${food.baseRef.startsWith('off:') ? 'Open Food Facts' : 'USDA data'})`}
              </p>
              {food.gtin && (
                <p className="text-dim font-semibold">
                  Barcode <Barcode gtin={food.gtin} />
                </p>
              )}
              {(food.source === 'off' || food.baseRef?.startsWith('off:')) && <OffCredit />}
              {food.locked && <p className="mt-1 flex gap-1 font-bold"><Icon name="lock" /> Locked by the admin</p>}
            </div>
            <LinkButton to={`/food/${food.ref}/edit`} look="soft" icon="edit">
              Does this match the label?
            </LinkButton>
            <div className="flex flex-wrap gap-2">
              {food.source === 'shared' && (
                <Button small look="plain" onClick={() => setHistory(true)}>
                  See changes
                </Button>
              )}
              {food.source !== 'mine' && (
                <Button small look="plain" icon="flag" onClick={() => setFlag(true)}>
                  Report a problem
                </Button>
              )}
              {food.source === 'mine' && (
                <Button small look="danger" icon="trash" onClick={() => setGone(true)}>
                  {food.baseRef || view?.hasShared ? 'Use the shared version' : 'Delete'}
                </Button>
              )}
            </div>
          </Card>
          <p className="text-dim text-[14px]">Points are estimated. {MEDICAL_TEXT}</p>
        </div>
      </div>
      <FlagSheet open={flag} onClose={() => setFlag(false)} food={food} />
      {history && <HistorySheet food={food} onClose={() => setHistory(false)} />}
      <Confirm
        open={gone}
        onClose={() => setGone(false)}
        danger
        title="Remove your version?"
        text="This takes away the changes that only you see. Days you already logged stay the same."
        yes="Remove it"
        onYes={async () => {
          const r = await del<{ ref: string | null }>(`/api/foods/${food.ref}`)
          await refresh('foods', 'food', 'search')
          nav(r.ref ? `/food/${r.ref}` : '/search', { replace: true })
        }}
      />
    </Page>
  )
}

/** The warning comes first. Chip stays small and calm here. */
export function Warnings({ view, name }: { view: FoodView; name: string }) {
  const w = view.warnings
  const strong = w.warnings.length > 0
  // Nothing to say when this person has no allergy list and the food has a full label.
  if (!strong && !w.message && !view.family.length) return null
  return (
    <section aria-label="Allergy and diet check" data-warnings={w.status} className={cx('rounded-[18px] border-2 p-4', strong ? 'border-coral bg-coral-soft text-coral-text' : 'border-line bg-card')}>
      <div className="flex items-start gap-3">
        {strong && <Icon name="warn" size={34} />}
        <div className="min-w-0 flex-1">
          {strong && (
            <ul className="grid gap-0.5 text-[18px] leading-snug font-bold">
              {w.warnings.map((x) => (
                <li key={x.key + x.text}>{x.text}</li>
              ))}
            </ul>
          )}
          {w.message && <p className={cx('font-bold', strong && 'mt-1')}>{w.message}</p>}
          {strong && <p className="mt-1 font-semibold">For {name}. Always check the label too.</p>}
        </div>
        {strong && <Chip scene="thinking" size={54} tappable={false} freezeAt={0} />}
      </div>
      {view.family.length > 0 && (
        <div className="mt-3 border-t-2 border-current/25 pt-3 text-ink">
          <p className="mb-2 font-bold">May be a problem for</p>
          <ul className="grid gap-2">
            {view.family.map((p) => (
              <li key={p.personId} className="flex items-center gap-2">
                <Avatar name={p.name} color={p.color} photo={p.photo} size={36} />
                <span className="min-w-0">
                  <b>{p.name}</b>: {p.warnings.warnings.map((x) => x.text).join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function FlagSheet({ open, onClose, food }: { open: boolean; onClose: () => void; food: Food }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Sheet open={open} onClose={onClose} title="Report a problem">
      {error && <Alert>{error}</Alert>}
      <Field label="What is wrong?" hint="The admin of this app will take a look.">
        <textarea className="field min-h-28" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button
        wide
        className="mt-4"
        busy={busy}
        disabled={!reason.trim()}
        onClick={async () => {
          setBusy(true)
          setError('')
          try {
            await post(`/api/foods/${food.ref}/flag`, { reason })
            toast('Thanks! The admin will take a look.')
            setReason('')
            onClose()
          } catch (e) {
            setError(errorText(e))
          }
          setBusy(false)
        }}
      >
        Send
      </Button>
    </Sheet>
  )
}
function HistorySheet({ food, onClose }: { food: Food; onClose: () => void }) {
  const q = useQuery<{ version: number; action: string; at: string; by: string | null }[]>({ queryKey: ['history', food.ref], queryFn: () => get(`/api/foods/${food.ref}/history`) })
  return (
    <Sheet open onClose={onClose} title="Changes">
      {q.data ? (
        <ol className="grid gap-2">
          {q.data.map((v) => (
            <li key={v.version} className="rounded-2xl bg-card p-3 font-semibold">
              <b>{{ create: 'Added', edit: 'Changed', undo: 'Put back' }[v.action] ?? v.action}</b> by {v.by ?? 'someone who left'}
              <span className="text-dim block text-[14px]">{new Date(v.at).toLocaleString()}</span>
            </li>
          ))}
        </ol>
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} small />
      ) : (
        <Loading small />
      )}
    </Sheet>
  )
}
