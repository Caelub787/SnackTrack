import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'
import { MEDICAL_TEXT } from '@shared/goals.ts'
import type { Food } from '@shared/nutrition.ts'
import type { Person, PersonSettings } from '@shared/types.ts'
import { del, errorText, patch, post, put } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { applyLook, deviceZone, forget, qc, useActive, useMe, useRefresh, useSettings, useZero } from '../data.ts'
import { Icon, type IconName } from '../icons.tsx'
import { stopQueue, usePending } from '../offline.ts'
import { crunch, setSound } from '../sound.ts'
import { Alert, Button, Card, Choice, Confirm, cx, Field, H2, IconButton, Input, LinkButton, Load, Page, PERSON_COLORS, Sheet, toast, Toggle } from '../ui.tsx'
import { ProfilePhoto } from '../profile-photo.tsx'
import { ProfileForm } from './family.tsx'
import { FoodSearch } from './search.tsx'
import type { Me } from '@shared/types.ts'

/** Changes show right away and go back if the server says no. */
async function savePerson(p: Person, change: Partial<Omit<Person, 'settings'>> & { settings?: Partial<PersonSettings> }) {
  const old = qc.getQueryData<Me>(['me'])!
  const edit = (x: Person): Person => (x.id === p.id ? { ...x, ...change, settings: { ...x.settings, ...change.settings } } : x)
  qc.setQueryData<Me>(['me'], { ...old, person: edit(old.person), managed: old.managed.map(edit) })
  try {
    await patch(`/api/people/${p.id}`, change)
    void qc.invalidateQueries({ queryKey: ['family'] })
  } catch (e) {
    qc.setQueryData(['me'], old)
    toast(errorText(e))
  }
}

export function Settings() {
  const me = useMe()
  const p = useActive()
  const s = useSettings()
  const own = me.person
  const set = (x: Partial<PersonSettings>) => {
    applyLook({ ...me.person.settings, ...x })
    void savePerson(own, { settings: x })
  }
  const [sheet, setSheet] = useState<'zero' | 'password' | 'delete' | 'profile' | 'out' | 'gone' | null>(null)
  const close = () => setSheet(null)
  const refresh = useRefresh()
  const nav = useNavigate()
  const waiting = usePending().length
  const out = async () => {
    await post('/api/auth/logout')
    stopQueue()
    await forget()
    nav('/login')
  }
  return (
    <Page title="Settings" wide actions={<Chip scene="wave" size={76} />}>
      {!me.user.verified && <Verify />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <H2>{p.managed ? `${p.name}'s profile` : 'Profile'}</H2>
          <NameForm key={p.id} p={p} />
          <div className="mt-3 flex flex-wrap gap-1" role="radiogroup" aria-label="Color">
            {PERSON_COLORS.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={p.color === i} aria-label={['Mint', 'Gold', 'Pink', 'Purple', 'Blue', 'Orange'][i]} onClick={() => void savePerson(p, { color: i })} className={cx('grid size-12 place-items-center rounded-2xl border-2', p.color === i ? 'border-brand' : 'border-transparent')}>
                <span className="size-8 rounded-xl border-2 border-[#2b1b3d]" style={{ background: c }} />
              </button>
            ))}
          </div>
          <Field label="Time zone" className="mt-3" hint={p.timeZone === deviceZone() ? 'Used to know when a new day starts.' : undefined}>
            <Input readOnly value={p.timeZone.replaceAll('_', ' ')} className="bg-soft" />
          </Field>
          {p.timeZone !== deviceZone() && (
            <Button small look="soft" className="mt-2" onClick={() => void savePerson(p, { timeZone: deviceZone() })}>
              Use this phone's: {deviceZone().replaceAll('_', ' ')}
            </Button>
          )}
          {p.managed && (
            <Button small look="danger" icon="trash" className="mt-4" onClick={() => setSheet('gone')}>
              Delete this profile
            </Button>
          )}
        </Card>

        <Card>
          <Row to="/goals" icon="goal" title="Goals, diet, and allergies" sub="Points, calories, water, and things to avoid" />
          <Row onClick={() => setSheet('zero')} icon="star" title="Zero point list" sub="Foods that count as 0 for you" />
          {me.googleReady && <Row to="/health" icon="heart" title="Google Health and Fitbit" sub="Steps, sleep, and calories burned" />}
          <Row to="/plan" icon="plan" title="Meal plan and groceries" sub="Plan ahead and make a shopping list" />
          <Row to="/recipes" icon="recipe" title="Recipes and meals" sub="Saved foods to add in one tap" />
          <Row onClick={() => setSheet('profile')} icon="user" title="Add a profile without a login" sub="For kids or grandparents" />
          <Row to="/about" icon="info" title="About and credits" sub="Where the food data comes from" />
          {me.user.isAdmin && <Row to="/admin" icon="admin" title="Admin" sub="Products, storage, and errors" />}
        </Card>

        <Card>
          <H2>Sharing with family</H2>
          <p className="text-dim mb-1 text-[14px] font-semibold">For {p.managed ? p.name : 'you'}. Changes work right away.</p>
          <Toggle on={p.shareDiary} onChange={(v) => void savePerson(p, { shareDiary: v })} label="Food diary" hint="What was eaten, points, and totals" />
          <Toggle on={p.shareWeight} onChange={(v) => void savePerson(p, { shareWeight: v })} label="Weight" />
          <Toggle on={p.shareNotes} onChange={(v) => void savePerson(p, { shareNotes: v })} label="Notes" />
          <Toggle on={p.familyCanLog} onChange={(v) => void savePerson(p, { familyCanLog: v })} label="Let my family log for me" hint="They can add, change, and remove food in this diary" />
        </Card>

        <Card className="grid gap-4">
          <H2>Look and feel</H2>
          <Setting label="Fun level" hint="Calm and Off use still pictures and simple fades. Your phone's reduce motion setting always wins.">
            <Choice label="Fun level" value={s.fun} onChange={(fun) => set({ fun })} options={[{ key: 'full', label: 'Full' }, { key: 'calm', label: 'Calm' }, { key: 'off', label: 'Off' }]} />
          </Setting>
          <Setting label="Theme" hint="Auto follows your phone or computer.">
            <Choice label="Theme" value={s.theme} onChange={(theme) => set({ theme })} options={[{ key: 'system', label: 'Auto' }, { key: 'light', label: 'Light' }, { key: 'dark', label: 'Dark' }]} />
          </Setting>
          <Setting label="Units">
            <Choice label="Units" value={s.units} onChange={(units) => set({ units })} options={[{ key: 'us', label: 'US' }, { key: 'metric', label: 'Metric' }]} />
          </Setting>
          <Setting label="Show">
            <Choice label="Show" value={s.show} onChange={(show) => set({ show })} options={[{ key: 'both', label: 'Both' }, { key: 'points', label: 'Points' }, { key: 'calories', label: 'Calories' }]} />
          </Setting>
          <div>
            <Toggle
              on={s.sound}
              onChange={(v) => {
                set({ sound: v })
                setSound(v)
                if (v) crunch()
              }}
              label="Crunch sounds"
            />
            <Toggle on={!s.hideChip} onChange={(v) => set({ hideChip: !v })} label="Chip in the corner" hint="On computers" />
          </div>
        </Card>

        <Card className="grid gap-3 lg:col-span-2">
          <H2>Account</H2>
          <p className="font-semibold break-all">{me.user.email}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Button look="plain" icon="lock" onClick={() => setSheet('password')}>
              Password
            </Button>
            <a href="/api/export" download className="border-line inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] bg-card px-5 font-bold">
              <Icon name="down" /> My data
            </a>
            <Button look="plain" icon="out" onClick={() => setSheet('out')}>
              Sign out
            </Button>
            <Button look="danger" icon="trash" onClick={() => setSheet('delete')}>
              Delete account
            </Button>
          </div>
          <p className="text-dim text-[14px] font-semibold">{MEDICAL_TEXT} Points are estimated.</p>
        </Card>
      </div>

      <Sheet open={sheet === 'zero'} onClose={close} title="Zero point list">
        <ZeroList />
      </Sheet>
      <Sheet open={sheet === 'password'} onClose={close} title="Change password">
        <PasswordForm onDone={close} />
      </Sheet>
      <Sheet open={sheet === 'profile'} onClose={close} title="Add a profile">
        <ProfileForm onDone={close} />
      </Sheet>
      <Sheet open={sheet === 'delete'} onClose={close} title="Delete account">
        <DeleteForm />
      </Sheet>
      <Confirm open={sheet === 'out'} onClose={close} title="Sign out?" text={waiting ? 'Some food on this phone was not sent yet. It stays here and is sent the next time you sign in on this phone.' : 'You can sign back in any time.'} yes="Sign out" onYes={out} />
      <Confirm
        open={sheet === 'gone'}
        onClose={close}
        danger
        title={`Delete ${p.name}?`}
        text="This deletes the whole diary, goals, and weights for this profile. It cannot be undone."
        yes="Delete"
        onYes={async () => {
          await del(`/api/people/${p.id}`)
          await refresh('me', 'family')
        }}
      />
    </Page>
  )
}
const Setting = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div>
    <p className="mb-1 font-bold">{label}</p>
    {children}
    {hint && <p className="text-dim mt-1 text-[14px]">{hint}</p>}
  </div>
)
function Row({ to, onClick, icon, title, sub }: { to?: string; onClick?: () => void; icon: IconName; title: string; sub: string }) {
  const nav = useNavigate()
  return (
    <button type="button" onClick={onClick ?? (() => nav(to!))} className="border-line hover:bg-soft/60 flex min-h-13 w-full items-center gap-3 border-t-2 py-2 text-left first:border-0">
      <span className="bg-brand-soft text-brand-text grid size-11 shrink-0 place-items-center rounded-2xl">
        <Icon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <b>{title}</b>
        <span className="text-dim block text-[14px] font-semibold">{sub}</span>
      </span>
      <Icon name="next" />
    </button>
  )
}
function NameForm({ p }: { p: Person }) {
  const [name, setName] = useState(p.name)
  return (
    <form
      className="mt-2 flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) void savePerson(p, { name: name.trim() })
      }}
    >
      <ProfilePhoto p={p} name={name} />
      <Field label="Name" className="flex-1">
        <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </Field>
      <Button type="submit" look="soft" disabled={!name.trim() || name.trim() === p.name}>
        Save
      </Button>
    </form>
  )
}
function Verify() {
  const me = useMe()
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  if (!me.emailReady) return null
  return (
    <Alert look="info">
      Please confirm your email so you can get back in if you forget your password.
      <div className="mt-2">
        {sent ? (
          <p>{sent}</p>
        ) : (
          <Button
            small
            look="plain"
            busy={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const r = await post<{ sent: boolean }>('/api/auth/resend')
                setSent(r.sent ? 'Sent! Check your inbox and spam folder.' : 'The email could not be sent. Please try again later.')
              } catch (e) {
                setSent(errorText(e))
              }
              setBusy(false)
            }}
          >
            Send the link again
          </Button>
        )}
      </div>
    </Alert>
  )
}
function ZeroList() {
  const p = useActive()
  const q = useZero(p.id)
  const refresh = useRefresh()
  const [picking, setPicking] = useState(false)
  const set = async (ref: string, name: string, zero: boolean | null) => {
    try {
      await put(`/api/people/${p.id}/zero`, { ref, name, zero })
      await refresh('zero', 'food')
    } catch (e) {
      toast(errorText(e))
    }
  }
  if (picking)
    return (
      <FoodSearch
        onPick={(f: Food) => {
          void set(f.ref, f.name, true)
          setPicking(false)
        }}
      />
    )
  return (
    <div className="grid gap-3">
      <p className="font-semibold">Plain fruit and vegetables that are not starchy count as 0 points by default. Add your own here, or turn one off. Calories still count.</p>
      <Load q={q} small>
        {(all) => (
          <ul className="grid gap-2">
            {!all.length && <li className="text-dim font-semibold">You have not changed anything yet.</li>}
            {all.map((z) => (
              <li key={z.ref} className="flex items-center gap-2 rounded-2xl bg-card p-2 pl-4">
                <span className="min-w-0 flex-1 font-bold break-words">
                  {z.name}
                  <span className="text-dim block text-[14px]">{z.zero ? 'Counts as 0' : 'Counts points, even though it is a fruit or vegetable'}</span>
                </span>
                <IconButton icon="trash" label={`Take ${z.name} off the list`} onClick={() => void set(z.ref, z.name, null)} />
              </li>
            ))}
          </ul>
        )}
      </Load>
      <Button look="soft" icon="plus" onClick={() => setPicking(true)}>
        Add a food
      </Button>
    </div>
  )
}
function PasswordForm({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
          await post('/api/auth/password', { current, password })
          toast('Password changed. Other devices were signed out.')
          onDone()
        } catch (err) {
          setError(errorText(err))
        }
        setBusy(false)
      }}
    >
      {error && <Alert>{error}</Alert>}
      <Field label="Current password">
        <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </Field>
      <Field label="New password" hint="At least 8 characters.">
        <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" busy={busy} disabled={!current || password.length < 8}>
        Change it
      </Button>
    </form>
  )
}
function DeleteForm() {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const nav = useNavigate()
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
          await post('/api/account/delete', { password })
          stopQueue()
          await forget()
          nav('/login')
        } catch (err) {
          setError(errorText(err))
          setBusy(false)
        }
      }}
    >
      <p className="font-semibold">This deletes your diary, goals, weights, recipes, and the profiles you look after. It cannot be undone. Products you added for everyone stay, without your name.</p>
      <LinkButton to="/api/export" reloadDocument look="soft" icon="down">
        Download my data first
      </LinkButton>
      {error && <Alert>{error}</Alert>}
      <Field label="Type your password to go ahead">
        <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" look="danger" busy={busy} disabled={!password}>
        Delete everything
      </Button>
    </form>
  )
}
