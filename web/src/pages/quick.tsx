import { useState } from 'react'
import { useNavigate } from 'react-router'
import { emptyNutrients } from '@shared/nutrition.ts'
import { Chip } from '../chip/Chip.tsx'
import { logEntries, mealName, target, useSettings, useTarget } from '../data.ts'
import { DatePicker, MealPicker, TargetNote } from '../food.tsx'
import { Button, Card, caught, Field, Input, NumberInput, Page, toast } from '../ui.tsx'

/** For food without a label. */
export function QuickAdd() {
  const s = useSettings()
  const t = useTarget()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [cal, setCal] = useState<number | null>(null)
  const [pts, setPts] = useState<number | null>(null)
  const [meal, setMeal] = useState(t.meal)
  const [date, setDate] = useState(t.date)
  const ok = cal !== null || pts !== null
  const save = () => {
    if (!ok) return
    logEntries({ personId: t.personId, date, meal }, [{ name: name.trim() || 'Quick add', nutrients: { ...emptyNutrients(), calories: cal }, pointsMode: pts === null ? 'auto' : 'manual', points: pts }])
    caught(name.trim() || 'Quick add')
    toast(`Added to ${t.other ? `${t.name}'s ` : ''}${mealName(meal).toLowerCase()}`)
    if (t.other) nav(`/person/${t.personId}`)
    else {
      target.set(date === t.today ? {} : { date })
      nav('/')
    }
  }
  return (
    <Page title="Quick add" sub="For when there is no label." back={() => nav(-1)} actions={<Chip scene="wave" size={80} />}>
      <TargetNote />
      <Card>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <Field label="What was it?" hint="You can leave this empty.">
            <Input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            {s.points && (
              <Field label="Points">
                <NumberInput inputMode="numeric" value={pts} onChange={(v) => setPts(v === null ? null : Math.round(v))} className="num text-center text-[24px]" />
              </Field>
            )}
            {s.calories && (
              <Field label="Calories">
                <NumberInput inputMode="numeric" value={cal} onChange={setCal} className="num text-center text-[24px]" />
              </Field>
            )}
          </div>
          {s.points && s.calories && <p className="text-dim text-[15px] font-semibold">Fill in one or both. With only calories, the points stay unknown until you add them.</p>}
          <MealPicker value={meal} onChange={setMeal} />
          <DatePicker value={date} today={t.today} onChange={setDate} />
          <Button type="submit" wide icon="plus" disabled={!ok} className="min-h-16 text-[20px]">
            Add to {mealName(meal)}
          </Button>
        </form>
      </Card>
    </Page>
  )
}
