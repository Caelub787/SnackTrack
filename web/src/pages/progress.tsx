import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { prettyDate, weekStart } from '@shared/dates.ts'
import { DOCTOR_TEXT, kgToLb, lbToKg } from '@shared/goals.ts'
import { eatenAndBurned, type HealthReport } from '@shared/health.ts'
import { formatNumber } from '@shared/nutrition.ts'
import type { Progress as Data } from '@shared/types.ts'
import { ApiError, errorText, get, put } from '../api.ts'
import { TimeChart } from '../chart.tsx'
import { todayIn, useActive, useMe, useRefresh, useSettings } from '../data.ts'
import { useHealth } from './health.tsx'
import { useShown } from './sharing.tsx'
import { DatePicker } from '../food.tsx'
import { Alert, Button, Card, Choice, Empty, Field, H2, Item, LinkButton, Load, NumberInput, Page, party, Sheet, Stagger, toast } from '../ui.tsx'

export function Progress() {
  const id = useParams().id
  const me = useActive()
  const [days, setDays] = useState<'14' | '30' | '90' | '365'>('30')
  const personId = id ?? me.id
  const q = useQuery<Data>({ queryKey: ['progress', personId, days], placeholderData: (d) => (d?.person.id === personId ? d : undefined), queryFn: () => get(`/api/people/${personId}/progress?days=${days}`) })
  const nav = useNavigate()
  const { googleReady } = useMe()
  return (
    <Page wide title={q.data && q.data.person.id !== me.id ? `${q.data.person.name}'s progress` : 'Progress'} back={id ? () => nav(-1) : undefined}>
      {googleReady && !id && (
        <LinkButton to="/health" look="soft" icon="heart" small className="mb-4">
          Health from Google and Fitbit
        </LinkButton>
      )}
      <div className="mb-4 max-w-md">
        <Choice label="How far back" value={days} onChange={setDays} options={[{ key: '14', label: '2 weeks' }, { key: '30', label: '30 days' }, { key: '90', label: '90 days' }, { key: '365', label: 'Year' }]} />
      </div>
      {q.error instanceof ApiError && q.error.code === 'not_shared' ? (
        <Empty scene="sign" sign="Private" title="This is private">
          {errorText(q.error)}
        </Empty>
      ) : (
        <Load q={q}>{(d) => <Body d={d} mine={d.access.manage} />}</Load>
      )}
    </Page>
  )
}

function Body({ d, mine }: { d: Data; mine: boolean }) {
  const s = useShown(d.access)
  const food = d.access.past && (d.access.points || d.access.calories)
  const [add, setAdd] = useState(false)
  const active = useActive()
  const { googleReady } = useMe()
  const health = useHealth(d.person.id, googleReady && mine && d.person.id === active.id).data
  const both = health?.state === 'on' && !d.protected ? eatenAndBurned(d.days, health.days) : null
  const us = s.units === 'us'
  const show = (kg: number) => (us ? kgToLb(kg) : kg)
  const unit = us ? 'lb' : 'kg'
  const logged = d.days.filter((x) => x.entries > 0)
  const weights = d.weights ?? []
  const target = d.goals.targetWeightKg
  const first = weights[0]
  const last = weights.at(-1)
  const change = first && last && first !== last ? show(last.kg) - show(first.kg) : null
  const weekNow = d.weeks.length ? weekStart(d.days.at(-1)!.date) : ''
  if (!logged.length && !weights.length && !mine)
    return (
      <Empty scene="nap" title="Nothing to show yet">
        Charts show up here after a few days of logging.
      </Empty>
    )
  return (
    <Stagger className="grid items-start gap-4 lg:grid-cols-2">
      {d.weights && !d.protected && (
        <Item className="lg:col-span-2">
          <Card>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <H2>Weight</H2>
                {last && (
                  <p className="text-dim font-semibold">
                    <b className="num text-ink text-[21px]">
                      {formatNumber(show(last.kg), 1)} {unit}
                    </b>
                    {change !== null && `, ${Math.abs(change) < 0.05 ? 'steady' : `${change < 0 ? 'down' : 'up'} ${formatNumber(Math.abs(change), 1)} ${unit}`} since ${prettyDate(first!.date)}`}
                  </p>
                )}
              </div>
              {mine && (
                <Button small icon="scale" onClick={() => setAdd(true)}>
                  Add weight
                </Button>
              )}
            </div>
            {health?.state === 'on' && <GoogleWeight d={d} health={health} />}
            {weights.length ? (
              <div className="mt-3">
                <TimeChart kind="line" title="Weight" unit={unit} digits={1} points={weights.map((w) => ({ date: w.date, value: show(w.kg) }))} goal={target ? { value: show(target), label: 'Target' } : null} />
              </div>
            ) : (
              <Empty scene="flex" size={130} title="No weights yet">
                {mine ? 'Add one when you feel like it. Once a week is plenty.' : 'Nothing has been added yet.'}
              </Empty>
            )}
          </Card>
        </Item>
      )}
      {d.protected && mine && (
        <Item className="lg:col-span-2">
          <Alert look="info">{DOCTOR_TEXT}</Alert>
        </Item>
      )}
      {!food ? (
        <Item>
          <Card>
            <p className="font-semibold">{d.person.name} keeps their food charts private.</p>
          </Card>
        </Item>
      ) : !logged.length ? (
        <Item className="lg:col-span-2">
          <Card>
            <Empty scene="rummage" size={150} title="No food logged in this time">
              Log a few days and the charts fill in by themselves.
            </Empty>
          </Card>
        </Item>
      ) : (
        <>
          {s.points && (
            <Item>
              <Card>
                <H2>Points by day</H2>
                <TimeChart kind="bar" title="Points by day" unit="points" points={d.days.map((x) => ({ date: x.date, value: x.entries ? x.points : null }))} goal={d.goals.dailyPoints ? { value: d.goals.dailyPoints, label: 'Daily goal' } : null} />
              </Card>
            </Item>
          )}
          {s.calories && (
            <Item>
              <Card>
                <H2>Calories by day</H2>
                <TimeChart kind="bar" title="Calories by day" unit="calories" points={d.days.map((x) => ({ date: x.date, value: x.entries ? x.calories : null }))} goal={d.goals.dailyCalories ? { value: d.goals.dailyCalories, label: 'Daily goal' } : null} />
              </Card>
            </Item>
          )}
          {both && s.calories && both.list.length > 0 && (
            <Item className="lg:col-span-2">
              <Card data-both>
                <H2>Eaten and burned</H2>
                <p className="text-dim mb-3 text-[14px] font-semibold">Full days from the last 2 weeks that have food logged. Both numbers are estimates.</p>
                <div className="mb-2 grid grid-cols-2 gap-2">
                  {[['Eaten a day', both.eaten!], ['Burned a day', both.burned!]].map(([label, v]) => (
                    <div key={label} className="bg-soft/60 rounded-2xl p-3">
                      <span className="text-dim block text-[14px] font-bold">{label}</span>
                      <b className="num text-[21px]">{Math.round(v as number).toLocaleString('en-US')}</b> <span className="text-dim text-[14px] font-semibold">cal</span>
                    </div>
                  ))}
                </div>
                <table className="w-full">
                  <thead>
                    <tr className="text-dim text-left text-[14px]">
                      <th className="py-1">Day</th>
                      <th className="text-right">Eaten</th>
                      <th className="text-right">Burned</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...both.list].reverse().slice(0, 7).map((x) => (
                      <tr key={x.date} className="border-line border-t-2 font-bold tabular-nums">
                        <th scope="row" className="py-2 text-left">
                          {prettyDate(x.date, d.days.at(-1)!.date)}
                        </th>
                        <td className="text-right">{Math.round(x.eaten).toLocaleString('en-US')}</td>
                        <td className="text-right">{Math.round(x.burned).toLocaleString('en-US')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </Item>
          )}
          <Item className="lg:col-span-2">
            <Card>
              <H2>Weekly averages</H2>
              <p className="text-dim mb-2 text-[14px] font-semibold">Only days with food count, so a missed day never changes the average.</p>
              <table className="w-full">
                <thead>
                  <tr className="text-dim text-left text-[14px]">
                    <th className="py-1">Week of</th>
                    {s.points && <th className="text-right">Points</th>}
                    {s.calories && <th className="text-right">Calories</th>}
                    <th className="text-right">Days</th>
                  </tr>
                </thead>
                <tbody>
                  {[...d.weeks].reverse().filter((w) => w.daysLogged > 0 || w.start === weekNow).slice(0, 14).map((w) => (
                    <tr key={w.start} className="border-line border-t-2 font-bold tabular-nums">
                      <th scope="row" className="py-2 text-left">
                        {w.start === weekNow ? 'This week' : prettyDate(w.start).replace(/^\w+, /, '')}
                      </th>
                      {s.points && <td className="text-right">{w.points === null ? 'none' : formatNumber(w.points, 0)}</td>}
                      {s.calories && <td className="text-right">{w.calories === null ? 'none' : formatNumber(w.calories, 0)}</td>}
                      <td className="text-right">{w.daysLogged}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </Item>
        </>
      )}
      <WeightSheet open={add} onClose={() => setAdd(false)} d={d} />
    </Stagger>
  )
}

/** Offers the newest weight from a smart scale. Nothing is saved until the person taps it. */
function GoogleWeight({ d, health }: { d: Data; health: HealthReport }) {
  const s = useSettings()
  const refresh = useRefresh()
  const [busy, setBusy] = useState(false)
  const last = [...health.days].reverse().find((x) => x.weightKg !== null)
  if (!last || d.weights?.some((w) => w.date >= last.date)) return null
  const us = s.units === 'us'
  return (
    <div className="bg-soft/60 mt-3 flex items-center gap-3 rounded-2xl p-3">
      <p className="min-w-0 flex-1 font-semibold">
        Google Health has {formatNumber(us ? kgToLb(last.weightKg!) : last.weightKg!, 1)} {us ? 'lb' : 'kg'} from {prettyDate(last.date, health.days.at(-1)!.date).toLowerCase() === 'today' ? 'today' : prettyDate(last.date)}.
      </p>
      <Button
        small
        busy={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await put(`/api/people/${d.person.id}/weight/${last.date}`, { kg: last.weightKg })
            await refresh('progress', 'day', 'goals')
            toast('Weight saved.')
          } catch (e) {
            toast(errorText(e))
          }
          setBusy(false)
        }}
      >
        Save it
      </Button>
    </div>
  )
}

function WeightSheet({ open, onClose, d }: { open: boolean; onClose: () => void; d: Data }) {
  const s = useSettings()
  const p = useActive()
  const refresh = useRefresh()
  const today = todayIn(p.timeZone)
  const us = s.units === 'us'
  const [date, setDate] = useState(today)
  const [v, setV] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const old = d.weights?.find((w) => w.date === date)
  const save = async (kg: number | null) => {
    setBusy(true)
    setError('')
    try {
      await put(`/api/people/${d.person.id}/weight/${date}`, { kg })
      await refresh('progress', 'day', 'goals')
      const t = d.goals.targetWeightKg
      const before = d.weights?.at(-1)?.kg
      if (kg && t && before && ((d.goals.goal === 'lose' && kg <= t && before > t) || (d.goals.goal === 'gain' && kg >= t && before < t))) party('You reached your target!')
      else toast(kg === null ? 'Taken out.' : 'Weight saved.')
      setV(null)
      onClose()
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  const kg = v === null ? null : us ? lbToKg(v) : v
  return (
    <Sheet open={open} onClose={onClose} title="Add weight">
      {error && <Alert>{error}</Alert>}
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (kg) void save(kg)
        }}
      >
        <DatePicker value={date} today={today} onChange={(x) => x <= today && setDate(x)} />
        <Field label={`Weight in ${us ? 'pounds' : 'kilograms'}`} hint="Weight goes up and down from day to day. That is normal.">
          <NumberInput value={v} onChange={setV} className="num text-center text-[24px]" placeholder={old ? formatNumber(us ? kgToLb(old.kg) : old.kg, 1) : ''} />
        </Field>
        <Button type="submit" wide busy={busy} disabled={!kg || kg < 1 || kg > 500}>
          Save
        </Button>
        {old && (
          <Button look="danger" onClick={() => void save(null)}>
            Take out this day's weight
          </Button>
        )}
      </form>
    </Sheet>
  )
}
