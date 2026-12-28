import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'
import { ALLERGENS } from '@shared/allergens.ts'
import { ACTIVITY, type ActivityKey, ageOn, caloriesGoal, DIABETIC_TEXT, DIET_GOALS, type DietKey, DIETS, DOCTOR_TEXT, GOAL_KINDS, isProtected, kgToLb, lbToKg, MEDICAL_TEXT, type NutrientGoal, STAGE_FLOOR, type StageKey, STAGES, suggestCalories, type RingColor, type RingKey } from '@shared/goals.ts'
import { type HealthDay, type MoveGoals, type MoveKey, usual } from '@shared/health.ts'
import { formatNumber, nutrientInfo, type NutrientKey, NUTRIENTS } from '@shared/nutrition.ts'
import { suggestPointsBudget } from '@shared/points.ts'
import type { Access, Goals } from '@shared/types.ts'
import { errorText, get, put } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { todayIn, useActive, useDay, useMe, useRefresh, useSettings } from '../data.ts'
import { useHealth, withHealth } from './health.tsx'
import { ColorSheet, ringItems, Rings, RingTiles } from '../rings.tsx'
import { Alert, Button, Card, CheckPill, Choice, cx, Field, H2, IconButton, Input, LinkButton, Load, Loading, NumberInput, Page, Select, toast, Toggle } from '../ui.tsx'

interface Data {
  goals: Goals
  protected: boolean
  access: Access
  latestWeightKg: number | null
}
export function GoalsPage() {
  const p = useActive()
  const q = useQuery<Data>({ queryKey: ['goals', p.id], queryFn: () => get(`/api/people/${p.id}/goals`), refetchOnMount: 'always' })
  const nav = useNavigate()
  return (
    <Page wide title={p.managed ? `${p.name}'s goals` : 'Goals'} sub={MEDICAL_TEXT} back={() => nav(-1)} actions={<Chip scene="proud" size={76} />}>
      {/* The form keeps its own copy, so it waits for the newest goals. Saving from an old copy would wipe them. */}
      {q.isFetchedAfterMount ? <Load q={q}>{(d) => <Form key={p.id} d={d} />}</Load> : <Loading />}
    </Page>
  )
}

function Form({ d }: { d: Data }) {
  const p = useActive()
  const s = useSettings()
  const us = s.units === 'us'
  const today = todayIn(p.timeZone)
  const refresh = useRefresh()
  const [g, setG] = useState<Goals>(d.goals)
  const [weight, setWeight] = useState<number | null>(d.latestWeightKg === null ? null : us ? Math.round(kgToLb(d.latestWeightKg) * 10) / 10 : d.latestWeightKg)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [custom, setCustom] = useState('')
  // Today's progress for every goal, also for ones that are not saved yet.
  const { data: day } = useDay(p.id, today)
  const [paint, setPaint] = useState<RingKey | null>(null)
  const { googleReady } = useMe()
  const health = useHealth(p.id, googleReady).data
  const items = day ? ringItems(withHealth({ ...day, goals: isProtected(g, today) ? { ...g, dailyCalories: null, dailyPoints: null } : g }, health), s) : []
  const pickColor = async (key: RingKey, color: RingColor) => {
    const old = g.goalColors
    setPaint(null)
    set({ goalColors: { ...old, [key]: color } })
    try {
      await put(`/api/people/${p.id}/goal-colors`, { key, color })
      await refresh('day')
    } catch (e) {
      set({ goalColors: old })
      toast(errorText(e))
    }
  }
  const set = (x: Partial<Goals>) => setG((o) => ({ ...o, ...x }))
  const safe = isProtected(g, today)
  // Something typed under "Add a goal" counts when saving, even if Add was not tapped.
  const [draft, setDraft] = useState<Draft>(NO_DRAFT)
  const full = withDraft(g, draft)
  const cal = safe ? null : caloriesGoal(g)
  const kg = weight === null ? null : us ? lbToKg(weight) : weight
  const age = g.birthDate ? ageOn(g.birthDate, today) : null
  const sex = g.sex ?? (g.pregnant ? 'female' : null)
  const stage = g.pregnant ? g.stage : null
  // Five full days are enough to know what someone usually burns.
  const [useWatch, setUseWatch] = useState(true)
  const watch = health?.state === 'on' ? usual(health.days, 'burned', 5) : null
  const ready = !safe && kg && g.heightCm && age !== null && sex && (!g.pregnant || stage)
  const tip = ready ? suggestCalories({ weightKg: kg, heightCm: g.heightCm!, age, sex: sex!, activity: g.activity, goal: g.goal, paceLb: g.paceLb, stage, burned: useWatch ? watch : null }) : null
  const feet = g.heightCm === null ? null : Math.floor(Math.round(g.heightCm / 2.54) / 12)
  const inches = g.heightCm === null ? null : Math.round(g.heightCm / 2.54) % 12

  // A goal with no daily number shows nothing on the home page, so empty boxes take the suggestion.
  const wants = g.goal !== 'maintain' && tip?.ok ? tip.target : null
  const autoCalories = full.dailyCalories ?? (g.dailyPoints === null ? wants : null)
  const autoPoints = g.dailyPoints ?? (autoCalories ? suggestPointsBudget(autoCalories) : null)

  const save = async (use?: Partial<Goals>) => {
    if (draft.amount !== null && !draftReady(draft)) return setError('Finish the range under Add a goal, or empty it. The second number needs to be bigger.')
    setBusy(true)
    setError('')
    try {
      const body = { ...full, dailyCalories: autoCalories, dailyPoints: autoPoints, ...use }
      if (safe) Object.assign(body, { goal: g.goal === 'lose' ? 'maintain' : g.goal, targetWeightKg: null, targetDate: null, dailyCalories: null, dailyPoints: null, weeklyExtraPoints: 0 })
      const saved = await put<Data>(`/api/people/${p.id}/goals`, { ...body, nutrientGoals: full.nutrientGoals.filter((n) => n.amount !== null) })
      set({ nutrientGoals: saved.goals.nutrientGoals })
      setDraft(NO_DRAFT)
      if (!safe) set({ dailyCalories: body.dailyCalories, dailyPoints: body.dailyPoints })
      if (!safe && kg && Math.abs(kg - (d.latestWeightKg ?? 0)) > 0.05) await put(`/api/people/${p.id}/weight/${today}`, { kg })
      await refresh('goals', 'day', 'progress', 'family', 'food')
      toast('Goals saved.')
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  return (
    <form className="grid items-start gap-4 lg:grid-cols-2" onSubmit={(e) => (e.preventDefault(), void save())} noValidate>
      <div className="grid gap-4">
        {!safe && (
          <Card className="grid gap-4">
            <H2>Daily goals</H2>
            <p className="text-dim -mt-3 text-[15px] font-semibold">These show on the home page.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Daily calories">
                <NumberInput inputMode="numeric" placeholder={autoCalories ? String(autoCalories) : undefined} value={g.dailyCalories} onChange={(v) => set({ dailyCalories: v === null ? null : Math.round(v) })} className="num text-[18px]" />
              </Field>
              <Field label="Daily points">
                <NumberInput inputMode="numeric" placeholder={autoPoints ? String(autoPoints) : undefined} value={g.dailyPoints} onChange={(v) => set({ dailyPoints: v === null ? null : Math.round(v) })} className="num text-[18px]" />
              </Field>
            </div>
            {g.dailyCalories && suggestPointsBudget(g.dailyCalories) !== g.dailyPoints && (
              <Button look="soft" small onClick={() => set({ dailyPoints: suggestPointsBudget(g.dailyCalories!) })}>
                Suggest {suggestPointsBudget(g.dailyCalories)} points from my calories
              </Button>
            )}
            {g.pregnant && g.dailyCalories !== null && g.dailyCalories < STAGE_FLOOR && <Alert look="info">That is less than most people need while pregnant or breastfeeding. Please ask your doctor first.</Alert>}
            {tip?.ok ? (
              <div className="rounded-2xl bg-teal-soft p-4 text-teal-text" data-suggestion>
                <p className="num text-[20px]">About {tip.target} calories a day</p>
                <p className="font-semibold">
                  {tip.fromWatch && 'Based on what your watch says you usually burn. '}
                  {tip.extra > 0 ? `Your usual need plus ${tip.extra} extra is about ${tip.maintain}.` : `Staying the same takes about ${tip.maintain}.`}
                  {stage?.startsWith('tri') && g.goal !== 'maintain' && ' While pregnant this does not add or cut anything for weight.'}
                  {tip.floorUsed && ` We never suggest less than ${tip.target}.`} This is an estimate.
                </p>
                <Button look="plain" small className="mt-3" busy={busy} onClick={() => void save({ dailyCalories: tip.target, dailyPoints: suggestPointsBudget(tip.target) })}>
                  Use {tip.target} calories and {suggestPointsBudget(tip.target)} points
                </Button>
              </div>
            ) : (
              <p className="text-dim font-semibold">Type your own numbers, or fill in the parts below to get a suggestion.</p>
            )}
            {error && (
              <div className="lg:hidden">
                <Alert>{error}</Alert>
              </div>
            )}
            <Button type="submit" wide busy={busy}>
              Save goals
            </Button>
          </Card>
        )}
        {googleReady && (
          <Card className="grid gap-4">
            <H2>Moving and sleep goals</H2>
            {health?.state === 'on' ? (
              <MoveForm g={g.moveGoals} safe={safe} days={health.days} onChange={(moveGoals) => set({ moveGoals })} />
            ) : (
              <>
                <p className="text-dim -mt-3 text-[15px] font-semibold">Connect Google Health or Fitbit to set goals for steps, active calories, and sleep, and to get extra food calories when you exercise more.</p>
                <LinkButton to="/health" look="soft" icon="heart" small>
                  {health?.state === 'again' ? 'Connect again' : 'Connect'}
                </LinkButton>
              </>
            )}
          </Card>
        )}
        {items.length > 0 && (
          <Card className="grid gap-4">
            <H2>Today so far</H2>
            <p className="text-dim -mt-3 text-[15px] font-semibold">Tap a goal to change its color.</p>
            <div className="grid place-items-center">
              <Rings items={items} size={190}>
                <Chip scene="proud" size={74} />
              </Rings>
            </div>
            <RingTiles items={items} onPick={(i) => setPaint(i.key)} hint="Change the color" />
          </Card>
        )}
        <ColorSheet item={items.find((i) => i.key === paint) ?? null} onClose={() => setPaint(null)} onPick={(c) => void pickColor(paint!, c)} />
        <Card className="grid gap-4">
          <H2>About {p.managed ? p.name : 'you'}</H2>
          <p className="text-dim -mt-3 text-[15px] font-semibold">Only you can see this part. It is used for the suggestions.</p>
          <Field label="Birth date">
            <Input type="date" max={today} min="1900-01-01" value={g.birthDate ?? ''} onChange={(e) => set({ birthDate: e.target.value || null })} />
          </Field>
          <Toggle on={g.pregnant} onChange={(pregnant) => set({ pregnant })} label="Pregnant or breastfeeding" />
          {g.pregnant && !safe && (
            <Field label="Which one?" hint="This adds the extra calories you need. Change it as time goes on.">
              <Select value={g.stage ?? ''} onChange={(e) => set({ stage: (e.target.value || null) as StageKey | null })}>
                <option value="">Pick one</option>
                {STAGES.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {safe ? (
            <Alert look="info">{DOCTOR_TEXT}</Alert>
          ) : (
            <>
              <Field label="Sex" hint="The calorie formula needs this.">
                <Select value={g.sex ?? ''} onChange={(e) => set({ sex: (e.target.value || null) as Goals['sex'] })}>
                  <option value="">Rather not say</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                {us ? (
                  <fieldset>
                    <legend className="mb-1 font-bold">Height</legend>
                    <div className="flex items-center gap-1">
                      <NumberInput aria-label="Feet" value={feet} onChange={(v) => set({ heightCm: v === null ? null : (Math.min(8, v) * 12 + (inches ?? 0)) * 2.54 })} className="min-w-0 px-2 text-center" /> ft
                      <NumberInput aria-label="Inches" value={inches} onChange={(v) => set({ heightCm: ((feet ?? 5) * 12 + Math.min(11, v ?? 0)) * 2.54 })} className="min-w-0 px-2 text-center" /> in
                    </div>
                  </fieldset>
                ) : (
                  <Field label="Height in cm">
                    <NumberInput value={g.heightCm} onChange={(heightCm) => set({ heightCm })} />
                  </Field>
                )}
                <Field label={`Weight in ${us ? 'pounds' : 'kg'}`}>
                  <NumberInput value={weight} onChange={setWeight} />
                </Field>
              </div>
              <Field label="How active are you?">
                <Select value={g.activity} onChange={(e) => set({ activity: e.target.value as ActivityKey })}>
                  {ACTIVITY.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {watch !== null && <Toggle on={useWatch} onChange={setUseWatch} label="Use my watch for the suggestion" hint={`You usually burn about ${Math.round(watch).toLocaleString('en-US')} calories a day. This is used in place of the pick above.`} />}
            </>
          )}
        </Card>

        {!safe && (
          <Card className="grid gap-4">
            <H2>Goal</H2>
            <Choice label="Goal" value={g.goal} onChange={(goal) => set({ goal })} options={[{ key: 'lose', label: 'Lose' }, { key: 'maintain', label: 'Stay' }, { key: 'gain', label: 'Gain' }]} />
            {g.goal !== 'maintain' && (
              <>
                <Field label="How fast" hint="Slow and steady is easier to keep up.">
                  <Select value={String(g.paceLb)} onChange={(e) => set({ paceLb: Number(e.target.value) })}>
                    {[0.5, 1, 1.5, 2].map((v) => (
                      <option key={v} value={v}>
                        {us ? `${v} ${v === 1 ? 'pound' : 'pounds'} a week` : `${formatNumber(lbToKg(v), 2)} kg a week`}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={`Target in ${us ? 'pounds' : 'kg'}`}>
                    <NumberInput value={g.targetWeightKg === null ? null : us ? Math.round(kgToLb(g.targetWeightKg) * 10) / 10 : g.targetWeightKg} onChange={(v) => set({ targetWeightKg: v === null ? null : us ? lbToKg(v) : v })} />
                  </Field>
                  <Field label="By (optional)">
                    <Input type="date" min={today} value={g.targetDate ?? ''} onChange={(e) => set({ targetDate: e.target.value || null })} />
                  </Field>
                </div>
              </>
            )}
            <Field label="Weekly extra points" hint="Used when a day goes over. 0 turns this off.">
              <NumberInput inputMode="numeric" value={g.weeklyExtraPoints} onChange={(v) => set({ weeklyExtraPoints: Math.round(v ?? 0) })} />
            </Field>
            {error && (
              <div className="lg:hidden">
                <Alert>{error}</Alert>
              </div>
            )}
            {/* The other save button is far down on a phone and easy to miss. */}
            <Button type="submit" wide busy={busy} className="lg:hidden">
              Save goals
            </Button>
          </Card>
        )}
      </div>

      <div className="grid gap-4">
        <Card className="grid gap-4">
          <H2>Diet</H2>
          <Field label="Way of eating" hint="This sets starting limits below. Change any of them.">
            <Select value={g.diet} onChange={(e) => set({ diet: e.target.value, nutrientGoals: mergeDiet(g.nutrientGoals, g.diet as DietKey, e.target.value as DietKey) })}>
              {DIETS.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </Select>
          </Field>
          {g.diet === 'diabetic' && <Alert look="info">{DIABETIC_TEXT}</Alert>}
          <div>
            <p className="mb-2 font-bold">Allergies and things to avoid</p>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => (
                <CheckPill key={a.key} on={g.allergens.includes(a.key)} onChange={(on) => set({ allergens: on ? [...g.allergens, a.key] : g.allergens.filter((x) => x !== a.key) })}>
                  {a.label}
                </CheckPill>
              ))}
              {g.customIngredients.map((c) => (
                <CheckPill key={c} on onChange={() => set({ customIngredients: g.customIngredients.filter((x) => x !== c) })}>
                  {c}
                </CheckPill>
              ))}
            </div>
          </div>
          <div className="flex items-end gap-2">
            <Field label="Another ingredient" className="flex-1">
              <Input
                value={custom}
                maxLength={60}
                placeholder="Like cilantro"
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  addCustom()
                }}
              />
            </Field>
            <Button look="soft" disabled={!custom.trim()} onClick={addCustom}>
              Add
            </Button>
          </div>
        </Card>

        <Card className="grid gap-3">
          <H2>Daily nutrient goals</H2>
          <Field label={us ? 'Water in fluid ounces' : 'Water in ml'}>
            <NumberInput inputMode="numeric" value={us ? Math.round(g.waterMl / 29.5735) : g.waterMl} onChange={(v) => set({ waterMl: Math.round((v ?? 0) * (us ? 29.5735 : 1)) })} />
          </Field>
          {cal && <GoalRow goal={cal} onChange={(x) => setG(withCalories(g, x))} onRemove={() => setG(withCalories(g, null))} />}
          {g.nutrientGoals.map((n, i) => (cal && n.key === 'calories') || (
            <GoalRow key={`${n.key}${n.kind}`} goal={n} onChange={(x) => set({ nutrientGoals: g.nutrientGoals.map((o, k) => (k === i ? x : o)) })} onRemove={() => set({ nutrientGoals: g.nutrientGoals.filter((_, k) => k !== i) })} />
          ))}
          <AddGoal
            calories={!safe}
            draft={draft}
            onDraft={setDraft}
            used={cal ? [...g.nutrientGoals, cal] : g.nutrientGoals}
            onAdd={() => (setG(full), setDraft(NO_DRAFT))}
          />
        </Card>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" wide busy={busy} className="min-h-13 text-[18px]">
          Save goals
        </Button>
        <p className="text-dim text-[14px] font-semibold">{MEDICAL_TEXT} Points are estimated.</p>
      </div>
    </form>
  )
  function addCustom() {
    const t = custom.trim()
    if (t && !g.customIngredients.some((x) => x.toLowerCase() === t.toLowerCase())) set({ customIngredients: [...g.customIngredients, t] })
    setCustom('')
  }
}

/** Goals for what Google Health measures. Each hint shows what the person usually does. */
function MoveForm({ g = {}, safe, days, onChange }: { g?: MoveGoals; safe: boolean; days: HealthDay[]; onChange: (g: MoveGoals) => void }) {
  const set = (x: Partial<MoveGoals>) => onChange({ ...g, ...x })
  const often = (key: MoveKey, show: (v: number) => string) => {
    const v = usual(days, key)
    return v === null ? undefined : `Usually about ${show(v)}`
  }
  const whole = (v: number) => Math.round(v).toLocaleString('en-US')
  const round = (v: number | null) => (v === null ? null : Math.round(v))
  const on = !!g.extra && g.extra !== 'off'
  return (
    <>
      <p className="text-dim -mt-3 text-[15px] font-semibold">Leave a box empty to skip it. These show on the home page. Your family only sees them if you share your health numbers.</p>
      <div className="grid grid-cols-2 items-start gap-3">
        <Field label="Steps a day" hint={often('steps', whole)}>
          <NumberInput inputMode="numeric" value={g.steps ?? null} onChange={(v) => set({ steps: round(v) })} />
        </Field>
        {!safe && (
          <Field label="Active calories" hint={often('active', whole)}>
            <NumberInput inputMode="numeric" value={g.active ?? null} onChange={(v) => set({ active: round(v) })} />
          </Field>
        )}
        <Field label="Active minutes" hint={often('zoneMinutes', whole)}>
          <NumberInput inputMode="numeric" value={g.zoneMinutes ?? null} onChange={(v) => set({ zoneMinutes: round(v) })} />
        </Field>
        <Field label="Hours of sleep" hint={often('sleepMinutes', (v) => formatNumber(v / 60, 1))}>
          <NumberInput value={g.sleepMinutes ? g.sleepMinutes / 60 : null} onChange={(v) => set({ sleepMinutes: v === null ? null : Math.round(v * 60) })} />
        </Field>
      </div>
      {!safe && (
        <div className="grid gap-3">
          <Toggle on={on} onChange={(v) => set({ extra: v ? 'all' : 'off' })} label="Extra food for extra exercise" hint="When you burn more than your active calories goal, the rest is added to your calories and points for that day." />
          {on && (
            <>
              <Choice label="How much to add" value={g.extra === 'half' ? 'half' : 'all'} onChange={(extra) => set({ extra })} options={[{ key: 'all', label: 'All of it' }, { key: 'half', label: 'Half of it' }]} />
              <p className="text-dim text-[14px] font-semibold">{g.active ? `Like this: burn ${whole(g.active + 200)} active calories, and ${g.extra === 'half' ? 100 : 200} are added.` : 'Set an active calories goal above so this can work.'} A watch can only guess, so half leaves some room.</p>
            </>
          )}
        </div>
      )}
    </>
  )
}

/** Takes out the old diet's limits that were not changed, then adds the new ones. */
function mergeDiet(now: NutrientGoal[], from: DietKey, to: DietKey): NutrientGoal[] {
  const old = DIET_GOALS[from] ?? []
  const kept = now.filter((n) => !old.some((o) => o.key === n.key && o.kind === n.kind && o.amount === n.amount))
  return [...kept, ...DIET_GOALS[to].filter((n) => !kept.some((k) => k.key === n.key))]
}
type Draft = Omit<NutrientGoal, 'amount'> & { amount: number | null }
const NO_DRAFT: Draft = { key: 'protein', kind: 'target', amount: null, to: null }
const draftReady = (d: Draft): d is NutrientGoal => d.amount !== null && (d.kind !== 'range' || (d.to ?? 0) > d.amount)

/** Calories are the same number as "Daily calories". A range also keeps its low end in the list. */
function withCalories(g: Goals, n: NutrientGoal | null): Goals {
  const rest = g.nutrientGoals.filter((x) => x.key !== 'calories')
  if (!n) return { ...g, dailyCalories: null, nutrientGoals: rest }
  if (n.kind !== 'range') return { ...g, dailyCalories: Math.round(n.amount), nutrientGoals: rest }
  return { ...g, dailyCalories: Math.round(n.to ?? n.amount), nutrientGoals: [...rest, { key: 'calories', kind: 'min', amount: n.amount }] }
}
/** Adds what is typed under "Add a goal". */
function withDraft(g: Goals, d: Draft): Goals {
  if (!draftReady(d) || g.nutrientGoals.some((n) => n.key === d.key)) return g
  if (d.key === 'calories') return g.dailyCalories === null ? withCalories(g, d) : g
  return { ...g, nutrientGoals: [...g.nutrientGoals, d.kind === 'range' ? d : { ...d, to: null }] }
}
/** Calories only have a target or a range. */
const kindsFor = (key: NutrientKey) => GOAL_KINDS.filter((k) => key !== 'calories' || k.key === 'target' || k.key === 'range')

function GoalRow({ goal, onChange, onRemove }: { goal: NutrientGoal; onChange: (g: NutrientGoal) => void; onRemove: () => void }): ReactNode {
  const n = nutrientInfo(goal.key)
  const range = goal.kind === 'range'
  const word = range ? 'from' : GOAL_KINDS.find((k) => k.key === goal.kind)!.label.toLowerCase()
  const box = 'num min-w-0 flex-1 px-2 text-right'
  const change = (kind: NutrientGoal['kind']) => {
    // A range starts 10% around the number, and going back keeps the high end.
    if (kind === 'range') onChange({ ...goal, kind, amount: Math.round(goal.amount * 0.9), to: Math.round(goal.amount * 1.1) || 1 })
    else onChange({ ...goal, kind, amount: range ? (goal.to ?? goal.amount) : goal.amount, to: null })
  }
  return (
    <div className="border-line border-b-[1.5px] pb-3" data-goal={goal.key}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 font-bold">{n.label}</span>
        <IconButton icon="close" label={`Remove the ${n.label} goal`} onClick={onRemove} />
      </div>
      <div className="flex items-center gap-2">
        <Select aria-label={`Kind of ${n.label} goal`} value={goal.kind} onChange={(e) => change(e.target.value as NutrientGoal['kind'])} className="w-28 shrink-0 px-2">
          {kindsFor(goal.key).map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </Select>
        <NumberInput aria-label={`${n.label} ${word} in ${n.unit}`} value={goal.amount} onChange={(v) => onChange({ ...goal, amount: v ?? 0 })} className={box} />
        {range && (
          <>
            <span className="font-semibold">to</span>
            <NumberInput aria-label={`${n.label} to in ${n.unit}`} value={goal.to ?? null} onChange={(v) => onChange({ ...goal, to: v ?? 0 })} className={box} />
          </>
        )}
        <span className="w-8 shrink-0 font-bold">{goal.key === 'calories' ? 'cal' : n.unit}</span>
      </div>
    </div>
  )
}
function AddGoal({ used, calories, draft, onDraft, onAdd }: { used: NutrientGoal[]; calories: boolean; draft: Draft; onDraft: (d: Draft) => void; onAdd: () => void }) {
  const { key, kind } = draft
  const taken = used.some((u) => u.key === key)
  const unit = key === 'calories' ? 'cal' : nutrientInfo(key).unit
  return (
    <fieldset className="border-line rounded-2xl border-[1.5px] border-dashed p-3">
      <legend className="px-1 font-bold">Add a goal</legend>
      <div className="grid grid-cols-2 gap-2">
        <Select
          aria-label="Nutrient"
          value={key}
          onChange={(e) => {
            const next = e.target.value as NutrientKey
            onDraft({ ...draft, key: next, kind: kindsFor(next).some((k) => k.key === kind) ? kind : 'target' })
          }}
        >
          {NUTRIENTS.filter((n) => calories || n.key !== 'calories').map((n) => (
            <option key={n.key} value={n.key}>
              {n.label}
            </option>
          ))}
        </Select>
        <Select aria-label="Kind of goal" value={kind} onChange={(e) => onDraft({ ...draft, kind: e.target.value as NutrientGoal['kind'], to: null })}>
          {kindsFor(key).map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </Select>
        <NumberInput aria-label="Goal amount" placeholder={kind === 'range' ? `From (${unit})` : unit} value={draft.amount} onChange={(amount) => onDraft({ ...draft, amount })} />
        {kind === 'range' && <NumberInput aria-label="Goal high end" placeholder={`To (${unit})`} value={draft.to ?? null} onChange={(to) => onDraft({ ...draft, to })} />}
        <Button look="soft" disabled={taken || !draftReady(draft)} onClick={onAdd} className={cx(kind === 'range' && 'col-span-2')}>
          {taken ? 'Already there' : 'Add'}
        </Button>
      </div>
    </fieldset>
  )
}
