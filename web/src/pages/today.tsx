import { AnimatePresence, motion, useMotionValue, useTransform } from 'motion/react'
import { type ReactNode, type TouchEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Meal } from '@shared/config.ts'
import { dayGoals, goalStatus, type RingKey } from '@shared/goals.ts'
import { prettyDate } from '@shared/dates.ts'
import { type Amount, describeAmount, type FoodData, formatNumber, formatNutrient, type NutrientKey, nutrientInfo, nutrientsFor, sumNutrients } from '@shared/nutrition.ts'
import { seesNumbers } from '@shared/sharing.ts'
import type { Day, DayTotals, Entry, PlanItem } from '@shared/types.ts'
import { ApiError, del, errorText, patch, post, put } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { useMe, addDays, addWater, mealName, MEALS, pointsOf, qc, queueEntries, setWho, target, todayIn, useActive, useDay, usePeople, useRefresh, waterText } from '../data.ts'
import { AmountPicker, MealPicker, MissingFields, NutritionLabel, PointsTag } from '../food.tsx'
import { useFun } from '../fun.ts'
import { EntryThumb } from '../photo.tsx'
import { useKeys } from '../keys.ts'
import { Icon } from '../icons.tsx'
import { spring, time } from '../motion.ts'
import { unqueue } from '../offline.ts'
import { buzz, pop } from '../sound.ts'
import { HealthCard, useHealth, withHealth } from './health.tsx'
import { addPlanned, PlanItemSheet, PlannedRow } from './plan.tsx'
import { PrivateLine, useShown } from './sharing.tsx'
import { dayTotals, type DayWithHealth, isMove, RingCenter, ringItems, Rings, RingTiles, standing, top } from '../rings.tsx'
import { Alert, Avatar, Bar, Button, Card, cx, Empty, ErrorState, Field, H2, IconButton, Item, LinkButton, Loading, NumberInput, Page, partyOnce, Roll, Sheet, Stagger, toast } from '../ui.tsx'

export function Today() {
  const p = useActive()
  return <DayScreen key={p.id} personId={p.id} name={p.name} startDate={todayIn(p.timeZone)} mine />
}

/** One day of one person. Used for your own day and for looking at family. */
export function DayScreen({ personId, name, startDate, mine, preview }: { personId: string; name: string; startDate: string; mine?: boolean; /** Your own day, the way your family gets it. */ preview?: boolean }) {
  const [date, setDate] = useState(target.get().personId === personId || (mine && !target.get().personId) ? (target.get().date ?? startDate) : startDate)
  const [dir, setDir] = useState(0)
  const q = useDay(personId, date, preview)
  // Once something is private, a copy from before must not stay on the screen.
  const closed = q.error instanceof ApiError && q.error.code === 'not_shared'
  const go = (days: number) => {
    setDir(days)
    setDate((d) => addDays(d, days))
  }
  const today = q.data?.today ?? startDate
  const canLog = !closed && !!q.data?.access.log
  useEffect(() => {
    // Food added from here goes to this person and this day.
    target.set(mine || canLog ? { ...(mine ? {} : { personId, name }), ...(date === today ? {} : { date }) } : {})
  }, [personId, name, date, today, mine, canLog])
  useKeys({ ArrowLeft: () => go(-1), ArrowRight: () => go(1) })
  const [pull, bind] = usePull(async () => {
    await Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['me'] }), qc.invalidateQueries({ queryKey: ['health'] })])
  })
  const people = usePeople()
  const nav = useNavigate()

  return (
    <div {...bind}>
      <PullChip pull={pull} />
      <Page
        wide
        title={mine ? (people.length > 1 ? `${name}'s day` : `Hi ${name}!`) : `${name}'s day`}
        back={mine ? undefined : () => nav(-1)}
        actions={
          mine && people.length > 1 ? (
            <div className="flex gap-1" role="group" aria-label="Pick whose diary to use">
              {people.map((x) => (
                <button key={x.id} type="button" aria-pressed={x.id === personId} aria-label={`Use ${x.name}'s diary`} title={x.name} onClick={() => setWho(x.id)} className={cx('rounded-2xl border-2 p-0.5', x.id === personId ? 'border-brand' : 'border-transparent opacity-60')}>
                  <Avatar name={x.name} color={x.color} photo={x.photo} size={40} />
                </button>
              ))}
            </div>
          ) : undefined
        }
      >
        {/* Only the arrows change the day. Swiping did it too easily while scrolling. */}
        <div>
          <div className="mb-4 flex items-center rounded-2xl bg-card shadow-card">
            <IconButton icon="back" label="Day before" onClick={() => go(-1)} />
            <button type="button" className="num min-h-12 flex-1 text-[18px]" onClick={() => (setDir(date > today ? -1 : 1), setDate(today))} aria-label={date === today ? 'Today' : `${prettyDate(date, today)}. Tap to go back to today`}>
              {prettyDate(date, today)}
            </button>
            <IconButton icon="next" label="Day after" onClick={() => go(1)} />
          </div>
          <motion.div key={date} initial={{ opacity: 0, x: dir * 40 }} animate={{ opacity: 1, x: 0 }} transition={spring.page}>
            {closed ? (
              <Empty scene="sign" sign="Private" title="This is private">
                {errorText(q.error)}
              </Empty>
            ) : q.data ? (
              <DayBody day={q.data} mine={mine} preview={preview} stale={q.error} />
            ) : q.error ? (
              <ErrorState error={q.error} retry={() => void q.refetch()} />
            ) : (
              <Loading />
            )}
          </motion.div>
        </div>
      </Page>
    </div>
  )
}

function DayBody({ day: plain, mine, preview, stale }: { day: Day; mine?: boolean; preview?: boolean; stale: unknown }) {
  const access = plain.access
  const s = useShown(access)
  const me = useMe()
  const linked = me.googleReady && (access.manage ? !!mine : access.move || access.sleep || access.heart)
  const { data: report } = useHealth(plain.person.id, linked, preview)
  const day = useMemo(() => withHealth(plain, linked ? report : undefined), [plain, linked, report])
  const [edit, setEdit] = useState<string | null>(null)
  const totals = dayTotals(day)
  const { total } = totals
  const g = day.goals
  const entry = day.entries.find((e) => e.id === edit)
  const waiting = day.entries.some((e) => e.pending)
  // Small wins, once a day each. Never about eating less.
  const water = day.waterMl >= g.waterMl && g.waterMl > 0
  const protein = g.nutrientGoals.find((x) => x.key === 'protein' && x.kind !== 'max')
  const gotProtein = !!protein && (total.protein ?? 0) >= protein.amount
  const allMeals = ['breakfast', 'lunch', 'dinner'].every((m) => day.entries.some((e) => e.meal === m))
  const isToday = day.date === day.today
  const start = useRef({ water, gotProtein, allMeals })
  useEffect(() => {
    if (!isToday || !day.access.log) return
    const id = `${day.person.id}:${day.date}`
    if (water && !start.current.water) partyOnce(`water:${id}`, 'Water goal reached!')
    else if (gotProtein && !start.current.gotProtein) partyOnce(`protein:${id}`, 'Protein goal reached!')
    else if (allMeals && !start.current.allMeals) partyOnce(`meals:${id}`, 'Three meals logged!')
  }, [water, gotProtein, allMeals, isToday, day.access.log, day.person.id, day.date])

  // Goals for moving are often reached while the app is closed, so these show the next time it opens.
  const moved = ringItems(day, s).filter((i) => isMove(i.key) && i.key !== 'sleepMinutes' && i.value !== null && i.value >= i.goal.amount)
  const movedKeys = moved.map((i) => i.key).join('-')
  const movedText = moved.length === 1 ? `${moved[0]!.label} goal reached!` : `${moved.length} moving goals reached!`
  useEffect(() => {
    if (isToday && movedKeys && access.manage) partyOnce(`${movedKeys}:${day.person.id}:${day.date}`, movedText)
  }, [isToday, movedKeys, movedText, access.manage, day.person.id, day.date])

  return (
    <>
      {(stale || waiting) && (
        <p role="status" className="mb-3 flex items-center gap-2 rounded-2xl bg-chip-soft px-4 py-2 font-bold text-chip-text">
          <Icon name="info" />
          {day.unloaded ? 'No connection. Food you already logged for this day shows up when you are back online.' : waiting ? 'Saved on this phone. It will be sent when the server answers.' : 'Showing the last saved copy of this day.'}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Stagger className="contents gap-4 lg:grid">
          {(s.points || s.calories || ringItems(day, s).length > 0) && (
            <Item>
              <Summary day={day} totals={totals} />
            </Item>
          )}
          {day.access.log && (
            <Item className={cx('grid gap-2 lg:hidden', me.aiReady ? 'grid-cols-2' : 'grid-cols-3')}>
              <LinkButton to="/scan" icon="scan" className="col-span-full min-h-13 text-[18px]">
                Scan a barcode
              </LinkButton>
              <LinkButton to="/search" look="soft" icon="search" small className="min-h-13 px-2">
                Search
              </LinkButton>
              {me.aiReady && (
                <LinkButton to="/plate" look="soft" icon="photo" small className="min-h-13 px-2 whitespace-nowrap">
                  Meal photo
                </LinkButton>
              )}
              <LinkButton to="/quick" look="soft" icon="bolt" small className="min-h-13 px-2 whitespace-nowrap">
                Quick add
              </LinkButton>
              <LinkButton to="/plan" look="soft" icon="plan" small className="min-h-13 px-2">
                Plan
              </LinkButton>
            </Item>
          )}
          {access.water && (
            <Item className="order-2 lg:order-none">
              <Water day={day} units={s.units} />
            </Item>
          )}
          {linked && (
            <Item className="order-2 empty:hidden lg:order-none">
              <HealthCard personId={day.person.id} date={day.date} access={access.manage ? undefined : access} preview={preview} />
            </Item>
          )}
          {access.nutrients && (
            <Item className="order-2 lg:order-none">
              <Nutrients day={day} totals={totals} />
            </Item>
          )}
          {access.notes && (access.manage || day.note) && (
            <Item className="order-2 lg:order-none">
              <Note day={day} />
            </Item>
          )}
        </Stagger>
        <Stagger className="order-1 grid gap-4 lg:order-none">
          {day.access.log && (
            <Item className={cx('hidden gap-2 lg:grid', me.aiReady ? 'grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.4fr)_minmax(0,1fr)]' : 'grid-cols-4')}>
              <LinkButton to="/search" icon="search" small className="min-h-12 px-1 whitespace-nowrap">
                {me.aiReady ? 'Find' : 'Find food'}
              </LinkButton>
              <LinkButton to="/scan" look="soft" icon="scan" small className="min-h-12 px-1 whitespace-nowrap">
                Scan
              </LinkButton>
              {me.aiReady && (
                <LinkButton to="/plate" look="soft" icon="photo" small className="min-h-12 px-1 whitespace-nowrap">
                  Photo
                </LinkButton>
              )}
              <LinkButton to="/quick" look="soft" icon="bolt" small className="min-h-12 px-1 whitespace-nowrap">
                Quick add
              </LinkButton>
              <LinkButton to="/plan" look="soft" icon="plan" small className="min-h-12 px-1 whitespace-nowrap">
                Plan
              </LinkButton>
            </Item>
          )}
          <PrivateLine access={access} name={day.person.name} />
          {!access.foods ? (
            openPlan(day).length > 0 && MEALS.filter((m) => openPlan(day).some((i) => i.meal === m)).map((m) => (
              <Item key={m}>
                <MealCard day={day} meal={m} onEdit={setEdit} />
              </Item>
            ))
          ) : !day.entries.length && !openPlan(day).length && !access.log ? (
            <Empty scene="nap" title="Nothing logged yet">
              Check back a little later.
            </Empty>
          ) : (
            MEALS.map((m) => (
              <Item key={m}>
                <MealCard day={day} meal={m} onEdit={setEdit} />
              </Item>
            ))
          )}
        </Stagger>
      </div>
      {entry && <EntrySheet key={entry.id} entry={entry} day={day} onClose={() => setEdit(null)} />}
    </>
  )
}

/* ---------- what is left ---------- */
function Summary({ day, totals }: { day: DayWithHealth; totals: DayTotals }) {
  const s = useShown(day.access)
  const { points, unknown } = totals
  const calories = totals.total.calories ?? 0
  const missingCal = s.calories ? totals.missing.calories : 0
  const g = day.goals
  const items = ringItems(day, s)
  // With only a calorie goal, that one takes the main spot.
  const main = items.find((i) => i.key === 'points') ?? items.find((i) => i.key === 'calories') ?? (s.points || s.calories ? undefined : items[0])
  const [tapped, setTapped] = useState<RingKey | null>(null)
  const active = items.some((i) => i.key === tapped) ? tapped : null
  const now = items.find((i) => i.key === active) ?? main
  const mainPoints = main ? main.key === 'points' : s.points
  const word = mainPoints ? 'points' : 'calories'
  const planned = openPlan(day)
  const some = planned.some((i) => (mainPoints ? i.points : i.nutrients.calories) === null)
  const weekLeft = Math.max(0, g.weeklyExtraPoints - day.weekExtraUsed)
  const at = now && now.value !== null ? goalStatus(now.goal, now.value) : null
  const center = now ? standing(now) : { number: mainPoints ? points : calories, word }
  const unit = now?.unit === 'cal' ? 'calories' : now?.unit
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-4">
        <Rings items={items} active={active}>
          <RingCenter id={now?.key ?? 'none'} number={center.number} word={center.word} digits={now?.digits ?? 0} small={items.length > 2} />
        </Rings>
        <div className="min-w-0 flex-1">
          <p className="num text-[18px]">{!now ? 'So far' : at && at.over > 0 ? `${formatNumber(at.over, now.digits)} over, and that is okay` : active ? now.label : !now.value ? 'Fresh bag, fresh day' : at && at.fill === 1 ? 'Right on your goal' : 'Looking good'}</p>
          <p className="text-dim font-semibold">{!now ? (!day.access.goals ? 'Goals are private.' : g.goal === 'maintain' ? 'No daily goal set.' : 'Your goal still needs a daily number.') : now.value === null ? (isMove(now.key) ? 'Google has not sent this yet.' : 'No food today lists this.') : `${formatNumber(now.value, now.digits)} of ${formatNumber(top(now.goal), 1)} ${unit}${now.key === 'points' || now.key === 'calories' ? ' used' : ''}`}</p>
          {!main && !active && mainPoints && s.calories && (
            <p className="mt-1 font-bold">
              <Roll value={calories} /> calories
            </p>
          )}
          {day.earned && (
            <p className="text-brand-text font-bold" data-earned>
              {mainPoints && g.dailyPoints ? `${day.earned.points} points` : `${day.earned.calories} calories`} added for moving
            </p>
          )}
          {mainPoints && g.weeklyExtraPoints > 0 && <p className="text-dim font-semibold">{weekLeft} weekly extra left</p>}
          {planned.length > 0 && (s.points || s.calories) && (
            <p className="text-dim font-semibold">
              {some && 'At least '}
              {formatNumber(planned.reduce((t, i) => t + ((mainPoints ? i.points : i.nutrients.calories) ?? 0), 0), 0)} more {word} planned
            </p>
          )}
          {!main && day.access.manage && !day.protected && (
            <LinkButton to="/goals" look="soft" small className="mt-2">
              {g.goal === 'maintain' ? 'Set a goal' : 'Finish my goal'}
            </LinkButton>
          )}
        </div>
      </div>
      {items.length > 0 && (
        <div className="mt-4">
          <RingTiles items={items} active={active} onPick={(i) => setTapped(active === i.key ? null : i.key)} hint="Show it in the middle" />
        </div>
      )}
      {((mainPoints && unknown > 0) || missingCal > 0) && (
        <p className="mt-3 rounded-xl bg-chip-soft px-3 py-2 text-[14px] font-bold text-chip-text">
          {mainPoints && unknown > 0 ? `${unknown} ${unknown === 1 ? 'food has' : 'foods have'} no points yet.${day.access.log && seesNumbers(day.access) ? ' Tap it to fill in what is missing.' : ''}` : `${missingCal} ${missingCal === 1 ? 'food does' : 'foods do'} not list calories, so this may be low.`}
        </p>
      )}
    </Card>
  )
}

const MAIN: NutrientKey[] = ['carbs', 'fat', 'protein', 'fiber', 'sugar', 'sodium']
function Nutrients({ day, totals: { total, missing, foods } }: { day: Day; totals: DayTotals }) {
  const [all, setAll] = useState(false)
  const s = useShown(day.access)
  const goals = dayGoals(day.goals)
  const colors = new Map(ringItems(day, s).map((i) => [i.key, i.color]))
  const keys = [...new Set([...goals.map((g) => g.key), ...MAIN])].filter((k) => k !== 'calories' || s.calories)
  return (
    <Card>
      <div className="mb-2 flex items-center">
        <H2 className="flex-1">Nutrients</H2>
        <button type="button" className="text-brand-text min-h-11 rounded-xl px-2 font-bold" onClick={() => setAll(true)}>
          See all
        </button>
      </div>
      <ul className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
        {keys.map((k) => {
          const g = goals.find((x) => x.key === k)
          const v = total[k]
          const n = nutrientInfo(k)
          const at = g && goalStatus(g, v ?? 0)
          return (
            <li key={k} data-nutrient={k}>
              <div className="flex justify-between gap-2 text-[15px]">
                <span className="font-bold">{n.label.replace('Total ', '').replace('Dietary ', '').replace('Carbohydrate', 'Carbs')}</span>
                <span className="font-semibold">
                  {foods ? formatNutrient(k, v) : `0 ${n.unit}`}
                  {g && <span className="text-dim">{` of ${g.amount}${{ min: '+', max: ' max', target: '', range: ` to ${g.to}` }[g.kind]}`}</span>}
                </span>
              </div>
              {g && at && <Bar value={at.fill} marks={at.marks} color={colors.get(k)} />}
              {at && (at.over > 0 || at.inRange) && <p className="text-dim text-[13px] font-semibold">{at.inRange ? 'In your range' : `${formatNumber(at.over, k === 'calories' ? 0 : 1)} ${k === 'calories' ? 'calories' : n.unit} over`}</p>}
              {missing[k] > 0 && v !== null && <p className="text-dim text-[13px]">{missing[k]} {missing[k] === 1 ? 'food did' : 'foods did'} not list this</p>}
            </li>
          )
        })}
      </ul>
      <Sheet open={all} onClose={() => setAll(false)} title="The whole day">
        <NutritionLabel nutrients={total} noCalories={!day.access.calories} caption={`${foods} ${foods === 1 ? 'food' : 'foods'} logged`} />
        <p className="text-dim mt-3 text-[15px]">Foods that do not list a value are left out of that total.</p>
      </Sheet>
    </Card>
  )
}

/* ---------- water ---------- */
const ML_PER_OZ = 29.5735
function Water({ day, units }: { day: Day; units: 'us' | 'metric' }) {
  const goal = day.goals.waterMl
  const level = Math.min(1, goal ? day.waterMl / goal : 0)
  const fun = useFun()
  const us = units === 'us'
  const unit = us ? 'fl oz' : 'ml'
  const toMl = (n: number) => (us ? Math.round(n * ML_PER_OZ) : Math.round(n))
  const [other, setOther] = useState(false)
  const [typed, setTyped] = useState<number | null>(null)
  // The last size someone typed stays as a button of its own.
  const [own, setOwn] = useState<number | null>(() => Number(localStorage.getItem(`water-size-${units}`)) || null)
  const [last, setLast] = useState<number | null>(null)
  const sizes = [...new Set([...(us ? [8, 12, 16, 20] : [250, 350, 500, 750]), ...(own ? [own] : [])])].sort((x, y) => x - y)
  const add = (ml: number) => {
    addWater(day.person.id, day.date, ml)
    setLast(ml > 0 ? ml : null)
    buzz()
    pop()
  }
  const back = Math.min(last ?? toMl(sizes[0]!), day.waterMl)
  const ok = typed !== null && typed > 0 && toMl(typed) <= 5000
  const sendTyped = (sign: 1 | -1) => {
    const ml = toMl(typed!)
    add(sign === 1 ? ml : -Math.min(ml, day.waterMl))
    if (sign === 1) {
      localStorage.setItem(`water-size-${units}`, String(typed))
      setOwn(typed)
    }
    setOther(false)
    setTyped(null)
  }
  return (
    <Card className="relative overflow-hidden">
      <motion.div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-full" initial={false} animate={{ y: `${100 - level * 92}%` }} transition={fun === 'full' ? { ...spring.fill, stiffness: 60 } : { duration: 0 }}>
        <svg className="wave absolute -top-3 left-0 h-4 w-[200%]" viewBox="0 0 400 16" preserveAspectRatio="none">
          <path d="M0 9C25 0 25 0 50 9S75 18 100 9 125 0 150 9 175 18 200 9 225 0 250 9 275 18 300 9 325 0 350 9 375 18 400 9V17H0Z" fill="#9fd4ff" fillOpacity={0.55} />
        </svg>
        <div className="h-full bg-[#9fd4ff]/55 dark:bg-[#3d7fc0]/50" />
      </motion.div>
      <div className="relative flex items-center gap-3">
        <div className="flex-1">
          <H2>Water</H2>
          <p className="font-bold" data-water>
            {waterText(day.waterMl, units)} {goal > 0 && <span className="font-semibold">of {waterText(goal, units)}</span>}
          </p>
        </div>
        {day.access.log && <IconButton icon="minus" label={`Take away ${waterText(back, units)} of water`} disabled={day.waterMl <= 0} onClick={() => add(-back)} className="bg-card/80" />}
      </div>
      {day.access.log && (
        <div className="relative mt-3 flex flex-wrap gap-2">
          {sizes.map((n) => (
            <Button key={n} small look="plain" onClick={() => add(toMl(n))} aria-label={`Add ${n} ${unit} of water`} className="flex-1 px-2 whitespace-nowrap">
              {n} {us ? 'oz' : 'ml'}
            </Button>
          ))}
          <Button small look="soft" icon="drop" onClick={() => setOther(true)} className="flex-1">
            Other
          </Button>
        </div>
      )}
      <Sheet open={other} onClose={() => setOther(false)} title="How much water?">
        <Field label={us ? 'Fluid ounces' : 'Milliliters'} hint={us ? 'Up to 169 at a time.' : 'Up to 5000 at a time.'}>
          <NumberInput inputMode="decimal" autoFocus value={typed} onChange={setTyped} />
        </Field>
        <div className="mt-4 grid gap-2">
          <Button wide icon="plus" disabled={!ok} onClick={() => sendTyped(1)}>
            Add it
          </Button>
          <Button wide look="plain" icon="minus" disabled={!ok || day.waterMl <= 0} onClick={() => sendTyped(-1)}>
            Take it away
          </Button>
        </div>
      </Sheet>
    </Card>
  )
}

/* ---------- notes ---------- */
function Note({ day }: { day: Day }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(day.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = useRefresh()
  if (!day.access.manage && !day.note) return null
  return (
    <Card>
      <div className="flex items-center gap-2">
        <Icon name="note" className="text-brand-text" />
        <H2 className="flex-1">Note</H2>
        {day.access.manage && (
          <button type="button" className="text-brand-text min-h-11 rounded-xl px-2 font-bold" onClick={() => (setText(day.note ?? ''), setOpen(true))}>
            {day.note ? 'Change' : 'Write one'}
          </button>
        )}
      </div>
      {day.note && <p className="mt-1 break-words whitespace-pre-wrap">{day.note}</p>}
      <Sheet open={open} onClose={() => setOpen(false)} title="Note for the day">
        {error && <Alert>{error}</Alert>}
        <Field label="Your note" hint={day.access.manage ? 'Pick if your family can see notes under What family can see in Settings.' : undefined}>
          <textarea className="field min-h-32" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Button
          wide
          className="mt-4"
          busy={busy}
          onClick={async () => {
            setBusy(true)
            setError('')
            try {
              await put(`/api/people/${day.person.id}/note/${day.date}`, { text })
              await refresh('day')
              setOpen(false)
            } catch (e) {
              setError(errorText(e))
            }
            setBusy(false)
          }}
        >
          Save note
        </Button>
      </Sheet>
    </Card>
  )
}

/* ---------- meals ---------- */
/** Planned for this day and not in the diary yet. */
const openPlan = (day: Day) => (day.plan ?? []).filter((p) => !day.entries.some((e) => e.planId === p.id)).map((p) => ({ ...p, done: false }))
function MealCard({ day, meal, onEdit }: { day: Day; meal: Meal; onEdit: (id: string) => void }) {
  const s = useShown(day.access)
  // A planned food is copied into the diary from here, so all of its numbers are needed.
  const canPlan = day.access.log && seesNumbers(day.access)
  const nav = useNavigate()
  const list = day.entries.filter((e) => e.meal === meal)
  const pts = list.reduce((t, e) => t + (e.points ?? 0), 0)
  const { total: sum, missing } = sumNutrients(list.map((e) => e.nutrients))
  const cal = sum.calories
  // Carbs at each meal matter most with diabetes.
  const carbs = day.access.nutrients && day.goals.diet === 'diabetic' && (sum.carbs === null ? 'carbs not listed' : `${formatNumber(sum.carbs, 0)} g carbs${missing.carbs ? ', some not listed' : ''}`)
  const planned = openPlan(day).filter((i) => i.meal === meal)
  const [open, setOpen] = useState<PlanItem | null>(null)
  const [busy, setBusy] = useState(false)
  const refresh = useRefresh()
  const add = () => {
    target.set({ ...target.get(), meal })
    nav('/search')
  }
  const copy = async () => {
    setBusy(true)
    try {
      const r = await post(`/api/people/${day.person.id}/copy-day`, { from: addDays(day.date, -1), to: day.date, meal })
      await refresh('day')
      if (!r.copied) toast(`There was no ${meal} the day before.`)
    } catch (e) {
      toast(errorText(e))
    }
    setBusy(false)
  }
  return (
    <Card data-meal={meal} className="px-0 pb-2">
      <div className="flex items-center gap-2 px-4">
        <div className="min-w-0 flex-1">
          <H2>{mealName(meal)}</H2>
          {list.length > 0 && (
            <p className="text-dim text-[15px] font-semibold">
              {[s.points && `${pts} ${pts === 1 ? 'point' : 'points'}`, s.calories && cal !== null && `${formatNumber(cal, 0)} calories`, carbs].filter(Boolean).join(', ')}
            </p>
          )}
        </div>
        {day.access.log && <IconButton icon="plus" label={`Add food to ${meal}`} onClick={add} className="bg-brand-soft text-brand-text" />}
      </div>
      <ul className="mt-1">
        <AnimatePresence initial={false}>
          {list.map((e) => (
            <EntryRow key={e.id} entry={e} day={day} onEdit={() => onEdit(e.id)} />
          ))}
        </AnimatePresence>
      </ul>
      {planned.length > 0 && (
        <>
          <ul className={cx(list.length > 0 && 'border-line border-t border-dashed')}>
            {planned.map((i) => (
              <PlannedRow key={i.id} item={i} label="Planned" onOpen={canPlan ? () => setOpen(i) : undefined} onAdd={canPlan && day.date <= day.today ? () => addPlanned(day.person.id, [i]) : undefined} />
            ))}
          </ul>
          {planned.length > 1 && canPlan && day.date <= day.today && (
            <div className="px-4 pt-1 pb-2">
              <Button wide small look="soft" icon="plus" onClick={() => addPlanned(day.person.id, planned)}>
                Add all {planned.length} planned
              </Button>
            </div>
          )}
        </>
      )}
      {open && <PlanItemSheet item={open} personId={day.person.id} today={day.today} onClose={() => setOpen(null)} />}
      {!list.length && !planned.length && day.access.log && (
        <div className="flex items-center gap-2 px-4 pb-2">
          <p className="text-dim flex-1 font-semibold">Nothing here yet.</p>
          {day.access.past && (
            <Button small look="plain" icon="copy" busy={busy} onClick={() => void copy()} aria-label={`Copy ${meal} from the day before`}>
              {day.date === day.today ? 'Same as yesterday' : 'Same as day before'}
            </Button>
          )}
        </div>
      )}
    </Card>
  )
}

/** Takes it off the screen right away, then tells the server. */
async function removeEntry(e: Entry, day: Day, refresh: ReturnType<typeof useRefresh>) {
  const key = ['day', day.person.id, day.date]
  buzz()
  if (e.pending && unqueue(e.id)) {
    toast(`Removed ${e.name}`, { label: 'Undo', run: () => queueEntries(day.person.id, [e]) })
    return
  }
  const cut = () => qc.setQueryData<Day>(key, (d) => d && { ...d, entries: d.entries.filter((x) => x.id !== e.id) })
  const back = () => qc.setQueryData<Day>(key, (d) => (d && !d.entries.some((x) => x.id === e.id) ? { ...d, entries: [...d.entries, e].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) } : d))
  cut()
  const gone = del(`/api/entries/${e.id}`)
  toast(`Removed ${e.name}`, {
    label: 'Undo',
    run: () => {
      back()
      gone
        .then(() => post(`/api/entries/${e.id}/restore`))
        .catch((err) => toast(errorText(err)))
        .finally(() => void refresh('day', 'family', 'progress', 'plan', 'groceries'))
    },
  })
  try {
    await gone
    void refresh('family', 'progress', 'plan', 'groceries')
  } catch (err) {
    back()
    toast(`${e.name} is still there. ${errorText(err)}`)
  }
}

function EntryRow({ entry: e, day, onEdit }: { entry: Entry; day: Day; onEdit: () => void }) {
  const s = useShown(day.access)
  const x = useMotionValue(0)
  const show = useTransform(x, [-90, -20, 0], [1, 0.4, 0])
  const refresh = useRefresh()
  const moved = useRef(false)
  const can = day.access.log
  const line = [e.brand, e.amount && describeAmount(e.amount, e.food ?? { household: null, servingSize: null, servingUnit: null }), s.calories && e.nutrients.calories !== null && `${formatNumber(e.nutrients.calories, 0)} calories`].filter(Boolean).join(' · ')
  return (
    <motion.li data-row data-entry={e.id} className="relative overflow-hidden" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={spring.soft}>
      {can && (
        <motion.div aria-hidden="true" style={{ opacity: show }} className="absolute inset-y-1 right-2 left-1/3 flex items-center justify-end gap-2 rounded-2xl bg-coral-soft pr-5 font-bold text-coral-text">
          Remove <Icon name="trash" />
        </motion.div>
      )}
      <motion.div
        drag={can ? 'x' : false}
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0.7, right: 0 }}
        style={{ x }}
        onDragStart={() => (moved.current = true)}
        onDragEnd={(_e, i) => {
          setTimeout(() => (moved.current = false), 60)
          if (i.offset.x < -110 || i.velocity.x < -700) void removeEntry(e, day, refresh)
        }}
        className="relative touch-pan-y bg-card"
      >
        <button type="button" onClick={() => !moved.current && onEdit()} className="flex min-h-13 w-full items-center gap-3 px-4 py-2 text-left hover:bg-soft/60">
          <EntryThumb photo={e.photo} foodRef={e.ref} size={40} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-bold break-words">{e.name}</span>
            <span className="text-dim block truncate text-[14px] font-semibold">{e.pending ? 'Waiting to send' : line}</span>
          </span>
          {s.points && <PointsTag points={e.points} />}
        </button>
      </motion.div>
    </motion.li>
  )
}

/** Changes one thing in the diary. The product itself is never touched. */
function EntrySheet({ entry: e, day, onClose }: { entry: Entry; day: Day; onClose: () => void }) {
  const s = useShown(day.access)
  const refresh = useRefresh()
  const nav = useNavigate()
  const [amount, setAmount] = useState<Amount | null>(e.amount)
  const [meal, setMeal] = useState<Meal>(e.meal)
  const [food, setFood] = useState(e.food as FoodData | null)
  const [quick, setQuick] = useState(e.nutrients)
  const [mode, setMode] = useState(e.pointsMode)
  const [typed, setTyped] = useState<number | null>(e.points)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const n = food && amount && amount.qty > 0 ? nutrientsFor(food, amount) : food ? null : quick
  // The saved points are right until something changes. Working them out needs every number.
  const points = !seesNumbers(day.access) ? (amount === e.amount ? e.points : null) : mode === 'manual' ? typed : pointsOf(n, mode === 'zero')
  const can = day.access.log && !e.pending
  // With some numbers hidden, only the meal and the amount can change.
  const full = can && seesNumbers(day.access)
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await patch(`/api/entries/${e.id}`, full ? { meal, pointsMode: mode, points: mode === 'manual' ? typed : undefined, ...(food && amount ? { amount, food } : { nutrients: quick }) } : { meal, ...(food && amount && { amount }) })
      await refresh('day', 'family', 'progress')
      onClose()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }
  return (
    <Sheet open onClose={onClose} title={e.name}>
      {e.brand && <p className="text-dim -mt-1 mb-3 font-semibold">{e.brand}</p>}
      {error && <Alert>{error}</Alert>}
      {e.pending && <Alert look="info">This is waiting to be sent. You can change it after that, or remove it now.</Alert>}
      <div className="grid gap-4">
        {can && food && amount && <AmountPicker food={food} value={amount} onChange={setAmount} />}
        {full && !food && s.calories && (
          <Field label="Calories">
            <NumberInput value={quick.calories} onChange={(v) => setQuick({ ...quick, calories: v })} />
          </Field>
        )}
        {can && <MealPicker value={meal} onChange={setMeal} />}
        {s.points && (
          <div className="flex items-center gap-3">
            <PointsTag points={points} big />
            <p className="text-dim flex-1 text-[15px] font-semibold">{mode === 'manual' ? 'Points you typed in' : mode === 'zero' ? 'On your zero point list' : 'Estimated points'}</p>
            {full &&
              (mode === 'manual' ? (
                <Button small look="plain" onClick={() => setMode('auto')}>
                  Work it out
                </Button>
              ) : (
                <Button small look="plain" icon="edit" onClick={() => (setTyped(points ?? 0), setMode('manual'))}>
                  Type points
                </Button>
              ))}
          </div>
        )}
        {full && mode === 'manual' && (
          <Field label="Points">
            <NumberInput inputMode="numeric" value={typed} onChange={(v) => setTyped(v === null ? null : Math.round(v))} />
          </Field>
        )}
        {full && s.points && mode === 'auto' && food && amount && n && (
          <MissingFields nutrients={n} amountText={describeAmount(amount, food)} onFill={(k, v) => {
            const f = nutrientsFor({ ...food, nutrients: { ...food.nutrients, calories: 1 } }, amount)!.calories!
            setFood({ ...food, nutrients: { ...food.nutrients, [k]: v === null ? null : v / f } })
          }} />
        )}
        {can && (
          <Button wide busy={busy} disabled={!!food && !n} onClick={() => void save()}>
            Save
          </Button>
        )}
        {!day.access.nutrients && s.calories && n?.calories != null && <p className="font-bold">{formatNumber(n.calories, 0)} calories</p>}
        {day.access.nutrients && n && <NutritionLabel noCalories={!day.access.calories} food={food ?? undefined} amount={amount ?? undefined} nutrients={n} caption={food ? undefined : 'Added by hand'} />}
        <div className="grid grid-cols-2 gap-3">
          {e.ref && !e.ref.startsWith('recipe:') && (
            <Button look="soft" onClick={() => nav(`/food/${e.ref}`)}>
              Open product
            </Button>
          )}
          {day.access.log && (
            <Button
              look="danger"
              icon="trash"
              onClick={() => {
                onClose()
                void removeEntry(e, day, refresh)
              }}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  )
}

/* ---------- pull to refresh ---------- */
function usePull(run: () => Promise<unknown>) {
  const [pull, setPull] = useState(0)
  const from = useRef<{ x: number; y: number } | null>(null)
  const now = useRef(0)
  const set = (v: number) => {
    now.current = v
    setPull(v)
  }
  const bind = {
    onTouchStart: (e: TouchEvent) => {
      from.current = window.scrollY <= 0 && !document.querySelector('dialog[open]') ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } : null
    },
    onTouchMove: (e: TouchEvent) => {
      if (!from.current) return
      const dy = e.touches[0]!.clientY - from.current.y
      const dx = Math.abs(e.touches[0]!.clientX - from.current.x)
      if (now.current === 0 && (dy < 8 || dx > dy)) {
        if (dx > 12 || dy < -4) from.current = null
        return
      }
      set(Math.max(0, Math.min(130, (dy - 8) * 0.55)))
    },
    onTouchEnd: () => {
      if (now.current > 70) {
        buzz(15)
        set(-1)
        void run().finally(() => setTimeout(() => set(0), time.loadingDelay))
      } else set(0)
      from.current = null
    },
  }
  return [pull, bind] as const
}
/** Chip holds the edge of the page, and his arm gets longer as it is pulled. */
function PullChip({ pull }: { pull: number }): ReactNode {
  const busy = pull < 0
  const open = pull !== 0
  return (
    <motion.div aria-hidden={!busy} role={busy ? 'status' : undefined} className="grid place-items-center overflow-hidden" initial={false} animate={{ height: busy ? 96 : pull }} transition={open && !busy ? { duration: 0 } : spring.soft}>
      {open && (
        <div className="flex items-end gap-1">
          {busy ? (
            <Chip scene="eat" size={90} tappable={false} />
          ) : (
            <Chip
              scene="excited"
              size={90}
              tappable={false}
              tweak={(p) => {
                p.hRx = 70 + pull * 0.1
                p.hRy = -40 + pull * 0.2
                p.gR = 0.8
                p.sq = -pull * 0.0012
                p.lookX = 0.5
                p.lookY = 0.8
              }}
            />
          )}
          <span className="text-dim pb-3 font-bold">{busy ? 'Getting the latest...' : pull > 70 ? 'Let go to refresh' : 'Keep pulling'}</span>
        </div>
      )}
    </motion.div>
  )
}
