import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'
import { ALLERGENS } from '@shared/allergens.ts'
import { ACTIVITY, type ActivityKey, ageOn, calorieFloor, DIABETIC_TEXT, DIET_GOALS, type DietKey, DIETS, DOCTOR_TEXT, isProtected, kgToLb, lbToKg, MEDICAL_TEXT, type NutrientGoal, PREGNANT_FLOOR, PREGNANT_TEXT, suggestCalories } from '@shared/goals.ts'
import { formatNumber, nutrientInfo, type NutrientKey, NUTRIENTS } from '@shared/nutrition.ts'
import { suggestPointsBudget } from '@shared/points.ts'
import type { Access, Goals } from '@shared/types.ts'
import { errorText, get, put } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { todayIn, useActive, useRefresh, useSettings } from '../data.ts'
import { Alert, Button, Card, CheckPill, Choice, Field, H2, IconButton, Input, Load, Loading, NumberInput, Page, Select, toast, Toggle } from '../ui.tsx'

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
  const set = (x: Partial<Goals>) => setG((o) => ({ ...o, ...x }))
  const safe = isProtected(g, today)
  const canSetCalories = calorieFloor(g, today) !== null
  const kg = weight === null ? null : us ? lbToKg(weight) : weight
  const age = g.birthDate ? ageOn(g.birthDate, today) : null
  const ready = !safe && kg && g.heightCm && age !== null && g.sex
  const tip = ready ? suggestCalories({ weightKg: kg, heightCm: g.heightCm!, age, sex: g.sex!, activity: g.activity, goal: g.goal, paceLb: g.paceLb }) : null
  const feet = g.heightCm === null ? null : Math.floor(Math.round(g.heightCm / 2.54) / 12)
  const inches = g.heightCm === null ? null : Math.round(g.heightCm / 2.54) % 12

  // A goal with no daily number shows nothing on the home page, so empty boxes take the suggestion.
  const wants = g.goal !== 'maintain' && tip?.ok ? tip.target : null
  const autoCalories = g.dailyCalories ?? (g.dailyPoints === null ? wants : null)
  const autoPoints = g.dailyPoints ?? (autoCalories ? suggestPointsBudget(autoCalories) : null)

  const save = async (use?: Partial<Goals>) => {
    setBusy(true)
    setError('')
    try {
      const body = { ...g, dailyCalories: autoCalories, dailyPoints: autoPoints, ...use }
      if (safe) Object.assign(body, { goal: g.goal === 'lose' ? 'maintain' : g.goal, targetWeightKg: null, targetDate: null, dailyCalories: canSetCalories ? g.dailyCalories : null, dailyPoints: null, weeklyExtraPoints: 0 })
      await put(`/api/people/${p.id}/goals`, { ...body, nutrientGoals: g.nutrientGoals.filter((n) => n.amount !== null) })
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
        <Card className="grid gap-4">
          <H2>About {p.managed ? p.name : 'you'}</H2>
          <p className="text-dim -mt-3 text-[15px] font-semibold">Only you can see this part. It is used for the suggestions.</p>
          <Field label="Birth date">
            <Input type="date" max={today} min="1900-01-01" value={g.birthDate ?? ''} onChange={(e) => set({ birthDate: e.target.value || null })} />
          </Field>
          <Toggle on={g.pregnant} onChange={(pregnant) => set({ pregnant, ...(pregnant && (g.dailyCalories ?? 0) < PREGNANT_FLOOR && { dailyCalories: null }) })} label="Pregnant or breastfeeding" />
          {safe ? (
            <>
              <Alert look="info">{canSetCalories ? PREGNANT_TEXT : DOCTOR_TEXT}</Alert>
              {canSetCalories && (
                <>
                  <Field label="Daily calories">
                    <NumberInput inputMode="numeric" value={g.dailyCalories} onChange={(v) => set({ dailyCalories: v === null ? null : Math.round(v) })} className="num text-[18px]" />
                  </Field>
                  {error && (
                    <div className="lg:hidden">
                      <Alert>{error}</Alert>
                    </div>
                  )}
                  <Button type="submit" wide busy={busy} className="lg:hidden">
                    Save goals
                  </Button>
                </>
              )}
            </>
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
            {tip?.ok ? (
              <div className="rounded-2xl bg-teal-soft p-4 text-teal-text" data-suggestion>
                <p className="num text-[20px]">About {tip.target} calories a day</p>
                <p className="font-semibold">
                  Staying the same takes about {tip.maintain}.{tip.floorUsed && ` We never suggest less than ${tip.target}.`} This is an estimate.
                </p>
                <Button look="plain" small className="mt-3" busy={busy} onClick={() => void save({ dailyCalories: tip.target, dailyPoints: suggestPointsBudget(tip.target) })}>
                  Use {tip.target} calories and {suggestPointsBudget(tip.target)} points
                </Button>
              </div>
            ) : (
              <p className="text-dim font-semibold">Fill in birth date, sex, height, and weight to get a suggestion. You can also just type your own numbers.</p>
            )}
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
          {canSetCalories && g.dailyCalories !== null && <GoalRow word={safe ? 'a day' : undefined} goal={{ key: 'calories', kind: 'max', amount: g.dailyCalories }} onChange={(x) => set({ dailyCalories: Math.round(x.amount) })} onRemove={() => set({ dailyCalories: null })} />}
          {g.nutrientGoals.map((n, i) => (
            <GoalRow key={`${n.key}${n.kind}`} goal={n} onChange={(x) => set({ nutrientGoals: g.nutrientGoals.map((o, k) => (k === i ? x : o)) })} onRemove={() => set({ nutrientGoals: g.nutrientGoals.filter((_, k) => k !== i) })} />
          ))}
          <AddGoal
            calories={canSetCalories}
            used={g.dailyCalories === null ? g.nutrientGoals : [...g.nutrientGoals, { key: 'calories', kind: 'max', amount: g.dailyCalories }]}
            // At most this many calories is the same number as "Daily calories", so it lives there.
            onAdd={(n) => set(n.key === 'calories' && n.kind === 'max' ? { dailyCalories: Math.round(n.amount) } : { nutrientGoals: [...g.nutrientGoals, n] })}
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

/** Takes out the old diet's limits that were not changed, then adds the new ones. */
function mergeDiet(now: NutrientGoal[], from: DietKey, to: DietKey): NutrientGoal[] {
  const old = DIET_GOALS[from] ?? []
  const kept = now.filter((n) => !old.some((o) => o.key === n.key && o.kind === n.kind && o.amount === n.amount))
  return [...kept, ...DIET_GOALS[to].filter((n) => !kept.some((k) => k.key === n.key && k.kind === n.kind))]
}
function GoalRow({ goal, word = goal.kind === 'min' ? 'at least' : 'at most', onChange, onRemove }: { goal: NutrientGoal; word?: string; onChange: (g: NutrientGoal) => void; onRemove: () => void }): ReactNode {
  const n = nutrientInfo(goal.key)
  return (
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 font-bold">
        {n.label} <span className="text-dim font-semibold">{word}</span>
      </span>
      <NumberInput aria-label={`${n.label} ${word} in ${n.unit}`} value={goal.amount} onChange={(v) => onChange({ ...goal, amount: v ?? 0 })} className="num w-24 min-w-0 text-right" />
      <span className="w-9 font-bold">{n.unit}</span>
      <IconButton icon="close" label={`Remove the ${n.label} goal`} onClick={onRemove} />
    </div>
  )
}
function AddGoal({ used, calories, onAdd }: { used: NutrientGoal[]; calories: boolean; onAdd: (g: NutrientGoal) => void }) {
  const [key, setKey] = useState<NutrientKey>('protein')
  const [kind, setKind] = useState<'min' | 'max'>('min')
  const [amount, setAmount] = useState<number | null>(null)
  const taken = used.some((u) => u.key === key && u.kind === kind)
  return (
    <fieldset className="border-line rounded-2xl border-[1.5px] border-dashed p-3">
      <legend className="px-1 font-bold">Add a goal</legend>
      <div className="grid grid-cols-2 gap-2">
        <Select aria-label="Nutrient" value={key} onChange={(e) => (setKey(e.target.value as NutrientKey), e.target.value === 'calories' && setKind('max'))}>
          {NUTRIENTS.filter((n) => calories || n.key !== 'calories').map((n) => (
            <option key={n.key} value={n.key}>
              {n.label}
            </option>
          ))}
        </Select>
        <Select aria-label="At least or at most" value={kind} onChange={(e) => setKind(e.target.value as 'min' | 'max')}>
          <option value="min">At least</option>
          <option value="max">At most</option>
        </Select>
        <NumberInput aria-label="Goal amount" placeholder={nutrientInfo(key).unit} value={amount} onChange={setAmount} />
        <Button look="soft" disabled={amount === null || taken} onClick={() => (onAdd({ key, kind, amount: amount! }), setAmount(null))}>
          {taken ? 'Already there' : 'Add'}
        </Button>
      </div>
    </fieldset>
  )
}
