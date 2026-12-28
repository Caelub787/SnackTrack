import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { type ReactNode, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { prettyDate } from '@shared/dates.ts'
import { kgToLb } from '@shared/goals.ts'
import { extraCalories, type HealthDay, type HealthKey, type HealthReport, type MoveKey, usual, weekOver } from '@shared/health.ts'
import { suggestPointsBudget } from '@shared/points.ts'
import { HEALTH_SHARE } from '@shared/sharing.ts'
import type { Access, Day, Goals } from '@shared/types.ts'
import { del, errorText, get, post } from '../api.ts'
import { TimeChart } from '../chart.tsx'
import { qc, useActive, useMe, useSettings } from '../data.ts'
import type { DayWithHealth } from '../rings.tsx'
import { Icon, type IconName } from '../icons.tsx'
import { squish } from '../motion.ts'
import { Alert, Bar, Button, Card, Confirm, cx, Empty, H2, IconButton, Item, LinkButton, Load, Page, Stagger, toast } from '../ui.tsx'

export const useHealth = (personId: string, on: boolean, preview?: boolean) => useQuery<HealthReport>({ queryKey: ['health', personId, ...(preview ? ['family'] : [])], queryFn: () => get(`/api/people/${personId}/health${preview ? '?as=family' : ''}`), enabled: on, staleTime: 5 * 6e4, retry: false })

/** Puts the health numbers with a day, and adds what was earned by moving to its food goals. */
export function withHealth(day: Day, r: HealthReport | undefined): DayWithHealth {
  const health = r?.state === 'on' ? r.days.find((d) => d.date === day.date) : undefined
  if (!health) return day
  const g = day.goals
  const extra = (date: string) => extraCalories(g.moveGoals ?? {}, r!.days.find((d) => d.date === date)?.active ?? null)
  const calories = extra(day.date)
  const points = suggestPointsBudget(calories)
  return {
    ...day,
    health,
    earned: calories && (g.dailyCalories || g.dailyPoints) ? { calories, points } : undefined,
    goals: { ...g, dailyCalories: g.dailyCalories && g.dailyCalories + calories, dailyPoints: g.dailyPoints && g.dailyPoints + points },
    weekExtraUsed: g.dailyPoints && day.weekPoints ? weekOver(day.weekPoints, g.dailyPoints, (date) => suggestPointsBudget(extra(date))) : day.weekExtraUsed,
  }
}

interface Kind {
  key: HealthKey
  label: string
  icon: IconName
  unit: string
  digits: number
  chart: 'bar' | 'line'
  /** From what Google sends to what is shown. */
  show: (v: number) => number
}
const same = (v: number) => v
const text = (v: number, digits: number) => v.toLocaleString('en-US', { maximumFractionDigits: digits })
/** A value with its unit, like "6,001 steps" or "7 h 5 min". */
const words = (k: Kind, raw: number) => (k.key === 'sleepMinutes' ? `${Math.floor(Math.round(raw) / 60)} h ${Math.round(raw) % 60} min` : `${text(k.show(raw), k.digits)} ${k.unit}`)
const kinds = (units: 'us' | 'metric'): Kind[] => [
  { key: 'steps', label: 'Steps', icon: 'steps', unit: 'steps', digits: 0, chart: 'bar', show: same },
  { key: 'burned', label: 'Calories burned', icon: 'flame', unit: 'cal', digits: 0, chart: 'bar', show: same },
  { key: 'active', label: 'Active calories', icon: 'bolt', unit: 'cal', digits: 0, chart: 'bar', show: same },
  { key: 'zoneMinutes', label: 'Active minutes', icon: 'clock', unit: 'min', digits: 0, chart: 'bar', show: same },
  { key: 'km', label: 'Distance', icon: 'pin', unit: units === 'us' ? 'mi' : 'km', digits: 1, chart: 'bar', show: (v) => (units === 'us' ? v / 1.609344 : v) },
  { key: 'sleepMinutes', label: 'Sleep', icon: 'moon', unit: 'hours', digits: 1, chart: 'bar', show: (v) => v / 60 },
  { key: 'restingHeart', label: 'Resting heart rate', icon: 'heart', unit: 'bpm', digits: 0, chart: 'line', show: same },
  { key: 'weightKg', label: 'Weight', icon: 'scale', unit: units === 'us' ? 'lb' : 'kg', digits: 1, chart: 'line', show: (v) => (units === 'us' ? kgToLb(v) : v) },
]

const PROBLEMS: Record<string, string> = {
  denied: 'Nothing was connected. On the Google page, tick the boxes and press Continue.',
  expired: 'That took a little too long. Please try again.',
  signed_out: 'You were signed out along the way. Open the app in your normal browser, sign in, and connect from there.',
  busy: 'Google did not answer. Please try again in a minute.',
  setup: 'Google did not accept our key. Tell whoever runs this app to check the Google settings.',
}

async function connect(personId: string) {
  try {
    const { url } = await post<{ url: string }>(`/api/people/${personId}/health/connect`)
    location.assign(url)
  } catch (e) {
    toast(errorText(e))
  }
}

function Value({ d, k, r }: { d: HealthDay; k: Kind; r: HealthReport }) {
  const v = d[k.key]
  if (v !== null)
    return (
      <>
        <b className="num text-[21px]">{k.key === 'sleepMinutes' ? words(k, v) : text(k.show(v), k.digits)}</b>{' '}
        {k.key !== 'steps' && k.key !== 'sleepMinutes' && <span className="text-dim text-[14px] font-semibold">{k.unit}</span>}
      </>
    )
  return <b className="text-dim text-[15px]">{r.failed.includes(k.key) ? 'could not load' : r.notShared.includes(k.key) ? 'not shared' : 'not listed'}</b>
}

export function HealthPage() {
  const p = useActive()
  const me = useMe()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [problem] = useState(params.get('problem'))
  const q = useHealth(p.id, me.googleReady)
  const [busy, setBusy] = useState(false)
  const connected = params.has('connected')
  useEffect(() => {
    // The spot for messages is drawn after this page, so this waits a moment.
    if (connected) setTimeout(() => toast('Google Health is connected.'), 300)
    if (params.size) setParams({}, { replace: true })
    // Once, when coming back from Google.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const refresh = async () => {
    setBusy(true)
    try {
      qc.setQueryData(['health', p.id], await get(`/api/people/${p.id}/health?fresh=1`))
    } catch (e) {
      toast(errorText(e))
    }
    setBusy(false)
  }
  return (
    <Page
      wide
      title={p.managed ? `${p.name}'s health` : 'Health'}
      sub="From Google Health and Fitbit"
      back={() => nav('/')}
      actions={q.data?.state === 'on' && <IconButton icon="refresh" label="Get the newest numbers" disabled={busy} onClick={() => void refresh()} className={cx(busy && 'animate-spin')} />}
    >
      {problem && q.data?.state !== 'on' && (
        <div className="mb-4">
          <Alert>{PROBLEMS[problem] ?? PROBLEMS.busy}</Alert>
        </div>
      )}
      {!me.googleReady ? (
        <Empty scene="sign" sign="Soon" title="Not set up yet">
          Whoever runs this app can turn on Google Health. The steps are in the README.
        </Empty>
      ) : (
        <Load q={q}>{(r) => (r.state === 'on' ? <Numbers r={r} personId={p.id} /> : <Start again={r.state === 'again'} personId={p.id} />)}</Load>
      )}
    </Page>
  )
}

function Start({ again, personId }: { again: boolean; personId: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <Card className="mx-auto grid max-w-xl gap-4">
      <H2>{again ? 'Please connect again' : 'See your steps, sleep, and calories burned here'}</H2>
      {again && <p className="font-semibold">Google ended the connection. This happens now and then. Connecting again brings everything back.</p>}
      <ul className="grid list-disc gap-1 pl-5 font-semibold">
        <li>Works with Fitbit, Pixel Watch, and anything else in your Google Health app</li>
        <li>This app can only read. It can never change your health data</li>
        <li>Only you can see it, unless you pick to show it to your family</li>
        <li>Set goals for steps, moving, and sleep, and get extra food calories for extra exercise</li>
        <li>Your health numbers are not saved, unless you save a weight yourself</li>
      </ul>
      <Alert look="info">Google may say that it has not checked this app. That is normal for a small family app. Press Advanced, then Go to the app.</Alert>
      <Button
        busy={busy}
        icon="heart"
        onClick={async () => {
          setBusy(true)
          await connect(personId)
          setBusy(false)
        }}
      >
        {again ? 'Connect again' : 'Connect Google Health'}
      </Button>
      {again && <Disconnect personId={personId} />}
    </Card>
  )
}

function Disconnect({ personId }: { personId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button small look="soft" onClick={() => setOpen(true)}>
        Disconnect
      </Button>
      <Confirm
        open={open}
        onClose={() => setOpen(false)}
        title="Disconnect Google Health?"
        text="The app stops reading your health data. Nothing changes in Google Health, and you can connect again any time."
        yes="Disconnect"
        onYes={async () => {
          try {
            await del(`/api/people/${personId}/health`)
            await qc.invalidateQueries({ queryKey: ['health', personId] })
            toast('Google Health is disconnected.')
          } catch (e) {
            toast(errorText(e))
          }
        }}
      />
    </>
  )
}

function Numbers({ r, personId }: { r: HealthReport; personId: string }) {
  const s = useSettings()
  const list = kinds(s.units).filter((k) => k.key !== 'weightKg' || !r.hideWeight)
  const [on, setOn] = useState<HealthKey>('steps')
  const k = list.find((x) => x.key === on) ?? list[0]!
  const today = r.days.at(-1)!
  const vals = r.days.flatMap((d) => d[k.key] ?? [])
  const most = usual(r.days, k.key) ?? null
  const { data: goalData } = useQuery<{ goals: Goals }>({ queryKey: ['goals', personId], queryFn: () => get(`/api/people/${personId}/goals`) })
  const moves = goalData?.goals.moveGoals ?? {}
  const goalOf = (key: HealthKey) => moves[key as MoveKey] ?? null
  const extra = goalData?.goals.dailyCalories || goalData?.goals.dailyPoints ? extraCalories(moves, today.active) : 0
  const goal = goalOf(k.key)
  return (
    <Stagger className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
      <Item className="grid gap-3">
        <H2 className="px-1">Today so far</H2>
        <ul className="grid grid-cols-2 gap-2">
          {list.map((x) => (
            <li key={x.key} className="last:odd:col-span-2">
              <motion.button {...squish} type="button" data-health={x.key} aria-pressed={on === x.key} onClick={() => setOn(x.key)} className={cx('bg-card shadow-card flex h-full w-full flex-col items-start rounded-[18px] border-2 p-3 text-left', on === x.key ? 'border-brand' : 'border-transparent')}>
                <span className="text-brand-text flex items-center gap-2 text-[14px] leading-tight font-bold">
                  <Icon name={x.icon} size={20} className="shrink-0" />
                  <span className="min-w-0">{x.label}</span>
                </span>
                <span className="mt-1 block">
                  <Value d={today} k={x} r={r} />
                  {goalOf(x.key) !== null && <span className="text-dim text-[14px] font-semibold"> of {text(x.show(goalOf(x.key)!), x.digits)}{x.key === 'sleepMinutes' && ' h'}</span>}
                </span>
                {goalOf(x.key) !== null && (
                  <span className="mt-auto block w-full pt-2">
                    <Bar value={(today[x.key] ?? 0) / goalOf(x.key)!} />
                  </span>
                )}
              </motion.button>
            </li>
          ))}
        </ul>
        {extra > 0 && <p className="bg-teal-soft text-teal-text rounded-2xl px-4 py-3 font-bold">You passed your active calories goal, so {text(extra, 0)} calories were added to your food for today.</p>}
        <LinkButton to="/goals" look="soft" icon="goal" small>
          {Object.values(moves).some((v) => typeof v === 'number') ? 'Change my moving and sleep goals' : 'Set goals for steps, moving, and sleep'}
        </LinkButton>
      </Item>
      <Item className="grid gap-4">
        <Card>
          <H2>{k.label}, last 2 weeks</H2>
          {vals.length ? (
            <>
              <p className="text-dim mb-3 font-semibold">{most === null ? 'Your first day' : `Usually about ${words(k, most)}${k.chart === 'bar' ? ' a day' : ''}`}</p>
              <TimeChart key={k.key} kind={k.chart} title={k.label} unit={k.unit} digits={k.digits} points={r.days.map((d) => ({ date: d.date, value: d[k.key] === null ? null : k.show(d[k.key]!) }))} goal={goal === null ? null : { value: k.show(goal), label: 'Goal' }} />
            </>
          ) : (
            <p className="text-dim mt-1 font-semibold">
              {r.failed.includes(k.key) ? 'Google did not send this right now. Try again in a minute.' : r.notShared.includes(k.key) ? 'You did not share this with the app. Connect again and tick its box to see it.' : 'Google Health has nothing for this in the last 2 weeks.'}
            </p>
          )}
        </Card>
        {(r.failed.length > 0 || r.notShared.length > 0) && (
          <Alert look="info">
            {r.failed.length > 0 ? 'Google did not send everything this time. ' : ''}
            {r.notShared.length > 0 ? 'Some things were not shared with the app. Connect again and tick every box to see them.' : ''}
          </Alert>
        )}
        {(r.workouts === null || r.workouts?.length > 0) && (
          <Card>
            <H2>Workouts</H2>
            {r.workouts === null ? (
              <p className="text-dim mt-1 font-semibold">Google did not send these right now. Try again in a minute.</p>
            ) : (
              <ul className="mt-1">
                {r.workouts.slice(0, 8).map((w, i) => (
                  <li key={i} className="border-line flex items-baseline gap-3 border-t-[1.5px] py-2 first:border-0" data-workout>
                    <span className="min-w-0 flex-1">
                      <b className="block">{w.name}</b>
                      <span className="text-dim text-[14px] font-semibold">{prettyDate(w.date, today.date)}</span>
                    </span>
                    <span className="text-right text-[14px] font-semibold">
                      {w.minutes === null ? 'no time listed' : `${w.minutes} min`}
                      <span className="text-dim block">{w.calories === null ? 'calories not listed' : `${text(w.calories, 0)} cal`}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        <Card className="grid gap-3">
          <p className="text-dim text-[14px] font-semibold">Calories burned is an estimate from your watch or phone, and counts what your body uses while resting too. Active calories are only from exercise and moving around. Only you can see this page.</p>
          <div className="flex flex-wrap gap-2">
            {r.notShared.length > 0 && (
              <Button small onClick={() => void connect(personId)}>
                Connect again
              </Button>
            )}
            <Disconnect personId={personId} />
          </div>
        </Card>
      </Item>
    </Stagger>
  )
}

/** The short version for the home page. It only shows once connected, and only on your own day. */
/** With `access`, it is someone else's card and only has what they share. */
export function HealthCard({ personId, date, access, preview }: { personId: string; date: string; access?: Access; preview?: boolean }): ReactNode {
  const me = useMe()
  const nav = useNavigate()
  const s = useSettings()
  const q = useHealth(personId, me.googleReady, preview)
  const r = q.data
  if (r?.state === 'again')
    return (
      <Card className="flex items-center gap-3">
        <p className="flex-1 font-semibold">Google Health needs you to connect again.</p>
        <Button small onClick={() => nav('/health')}>
          Connect
        </Button>
      </Card>
    )
  const d = r?.days.find((x) => x.date === date)
  if (!r || !d) return null
  const list = kinds(s.units)
  const inside = (
    <>
        <span className="mb-2 flex items-center justify-between">
          <span className="num text-[18px]">Health</span>
          {!access && <Icon name="next" />}
        </span>
        <span className="grid grid-cols-2 gap-x-3 gap-y-3">
          {(['steps', 'burned', 'sleepMinutes', 'restingHeart'] as const).filter((key) => !access || access[HEALTH_SHARE[key]]).map((key) => {
            const k = list.find((x) => x.key === key)!
            return (
              <span key={key} className="flex min-w-0 items-center gap-2">
                <span className="bg-brand-soft text-brand-text grid size-10 shrink-0 place-items-center rounded-2xl">
                  <Icon name={k.icon} />
                </span>
                <span className="min-w-0">
                  <span className="block leading-tight">
                    <Value d={d} k={k} r={r} />
                  </span>
                  <span className="text-dim block text-[13px] leading-tight font-semibold">{k.label}</span>
                </span>
              </span>
            )
          })}
        </span>
    </>
  )
  return (
    <Card data-health-card>
      {access ? (
        inside
      ) : (
        <button type="button" onClick={() => nav('/health')} className="w-full text-left" aria-label="Open Health">
          {inside}
        </button>
      )}
    </Card>
  )
}
