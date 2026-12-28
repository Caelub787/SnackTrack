import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { allergenLabel } from '@shared/allergens.ts'
import { DIETS } from '@shared/goals.ts'
import { formatNumber } from '@shared/nutrition.ts'
import type { FamilyDetail, FamilyMemberCard } from '@shared/types.ts'
import { ApiError, del, errorText, get, patch, post } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import { deviceZone, qc, todayIn, useFamily, useMe, usePeople, useRefresh, useSettings, waterText } from '../data.ts'
import { Icon } from '../icons.tsx'
import { Alert, Avatar, Bar, Button, Card, Choice, Confirm, Empty, ErrorState, Field, H2, IconButton, Input, Item, LinkButton, Load, Loading, Page, Ring, Sheet, Stagger, toast } from '../ui.tsx'
import { ShareSwitches } from './sharing.tsx'
import { DayScreen } from './today.tsx'

export const SHARE_TEXT = 'You choose what this family can see. Food, goals, weight, and notes start out shared, and health numbers from Google or Fitbit start out hidden. Pick now, or change it any time in Settings.'

export function Family() {
  const me = useMe()
  const [id, setId] = useState(me.families[0]?.id)
  const cur = me.families.some((f) => f.id === id) ? id : me.families[0]?.id
  const [start, setStart] = useState(false)
  const nav = useNavigate()
  if (!cur)
    return (
      <Page title="Family" wide>
        <Empty scene="invite" size={210} title="Snacks are better together">
          <p>Make a family and invite people, or join one with a code. You can also use the app on your own.</p>
        </Empty>
        <div className="mx-auto grid max-w-3xl gap-4 md:grid-cols-2">
          <Card>
            <H2 className="mb-3">Make a family</H2>
            <NewFamily onDone={setId} />
          </Card>
          <Card>
            <H2 className="mb-3">Join with a code</H2>
            <JoinCode />
          </Card>
        </div>
      </Page>
    )
  return (
    <Page title="Family" wide actions={<Button small look="soft" icon="plus" onClick={() => setStart(true)}>Another</Button>}>
      {me.families.length > 1 && (
        <div className="mb-4">
          <Choice label="Which family" wrap value={cur} onChange={setId} options={me.families.map((f) => ({ key: f.id, label: f.name }))} />
        </div>
      )}
      <FamilyView key={cur} id={cur} />
      <Sheet open={start} onClose={() => setStart(false)} title="Another family">
        <H2 className="mb-2">Join with a code</H2>
        <JoinCode />
        <H2 className="mt-6 mb-2">Make a new one</H2>
        <NewFamily onDone={(x) => (setId(x), setStart(false), nav('/family'))} />
      </Sheet>
    </Page>
  )
}

function NewFamily({ onDone }: { onDone: (id: string) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!name.trim()) return
        setBusy(true)
        setError('')
        try {
          const r = await post<{ id: string }>('/api/families', { name })
          await qc.refetchQueries({ queryKey: ['me'] })
          onDone(r.id)
        } catch (err) {
          setError(errorText(err))
        }
        setBusy(false)
      }}
    >
      <Field label="Family name" error={error}>
        <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </Field>
      <Button type="submit" busy={busy} disabled={!name.trim()}>
        Make it
      </Button>
    </form>
  )
}
function JoinCode() {
  const [code, setCode] = useState('')
  const nav = useNavigate()
  const clean = code.replace(/[^a-z0-9]/gi, '').toUpperCase()
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (clean) nav(`/join/${clean}`)
      }}
    >
      <Field label="Invite code">
        <Input value={code} maxLength={20} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" className="num tracking-widest" />
      </Field>
      <Button type="submit" look="soft" disabled={clean.length < 4}>
        Next
      </Button>
    </form>
  )
}

function FamilyView({ id }: { id: string }) {
  const q = useFamily(id)
  const me = useMe()
  const nav = useNavigate()
  const refresh = useRefresh()
  const [sheet, setSheet] = useState<'invite' | 'profile' | 'manage' | 'leave' | null>(null)
  const close = () => setSheet(null)
  return (
    <Load q={q}>
      {(f) => (
        <>
          <Stagger className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {f.members.map((m) => (
              <Item key={m.personId}>
                <MemberCard m={m} onOpen={() => nav(m.isMe ? '/' : `/person/${m.personId}`, { state: { name: m.name, today: m.today } })} />
              </Item>
            ))}
          </Stagger>
          {f.members.length === 1 && (
            <Empty scene="wave" size={140} title="It is just you so far">
              Send an invite and this page fills up.
            </Empty>
          )}
          <LinkButton to="/sharing" look="soft" icon="lock" wide className="mt-6">
            Pick what family can see
          </LinkButton>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Button icon="share" onClick={() => setSheet('invite')}>
              Invite people
            </Button>
            <Button look="soft" icon="user" onClick={() => setSheet('profile')}>
              Add without a login
            </Button>
            <Button look="plain" icon="settings" onClick={() => setSheet('manage')}>
              Manage family
            </Button>
          </div>
          <Sheet open={sheet === 'invite'} onClose={close} title={`Invite to ${f.name}`}>
            <Invites f={f} />
          </Sheet>
          <Sheet open={sheet === 'profile'} onClose={close} title="Add without a login">
            <ProfileForm familyId={id} onDone={close} inFamily={f.members.map((m) => m.personId)} />
          </Sheet>
          <Sheet open={sheet === 'manage'} onClose={close} title={f.name}>
            <Manage f={f} onLeave={() => setSheet('leave')} />
          </Sheet>
          <Confirm
            open={sheet === 'leave'}
            onClose={close}
            danger
            title={`Leave ${f.name}?`}
            text={
              <>
                You and the profiles you look after will leave. You stop seeing their diaries right away, and they stop seeing yours.
                {f.isOwner && f.members.some((m) => !m.managed && !m.isMe) && ' The person who has been here the longest will become the owner.'}
                {f.isOwner && !f.members.some((m) => !m.managed && !m.isMe) && ' Nobody else has a login here, so the family will be deleted.'}
              </>
            }
            yes="Leave"
            onYes={async () => {
              await post(`/api/families/${id}/leave`)
              qc.removeQueries({ queryKey: ['family', id] })
              qc.removeQueries({ queryKey: ['day'], predicate: (x) => !me.managed.some((p) => p.id === x.queryKey[1]) && x.queryKey[1] !== me.person.id })
              await refresh('me', 'recipes')
            }}
          />
        </>
      )}
    </Load>
  )
}

export function MemberCard({ m, onOpen }: { m: FamilyMemberCard; onOpen: () => void }) {
  const s = useSettings()
  // Null means it is not shared. If only one of the two is shared, that one shows.
  const points = m.calories === null || (m.points !== null && s.points && !(s.calories && m.dailyPoints === null && m.dailyCalories !== null))
  const word = points ? 'points' : 'calories'
  const used = points ? m.points : m.calories
  const goal = points ? m.dailyPoints : m.dailyCalories
  const diet = DIETS.find((d) => d.key === m.diet && d.key !== 'none')?.label
  const avoid = [...m.allergens.map(allergenLabel), ...m.customIngredients]
  return (
    <Card tilt className="h-full p-0">
      <button type="button" onClick={onOpen} className="flex h-full w-full flex-col gap-3 rounded-[18px] p-4 text-left">
        <span className="flex w-full items-center gap-3">
          <Avatar name={m.name} color={m.color} photo={m.photo} size={52} />
          <span className="min-w-0 flex-1">
            <span className="num block truncate text-[18px]">
              {m.name}
              {m.isMe && ' (you)'}
            </span>
            <span className="text-dim text-[14px] font-semibold">{[m.isOwner && 'Owner', m.managed && 'No login'].filter(Boolean).join(', ') || 'Member'}</span>
          </span>
          {used !== null && (
            <Ring size={74} width={9} color="var(--brand)" value={goal ? used / goal : 0} label={goal ? `${formatNumber(used, 0)} of ${goal} ${word}` : `${formatNumber(used, 0)} ${word}`}>
              <span className="num text-[18px]">{formatNumber(used, 0)}</span>
            </Ring>
          )}
        </span>
        {used !== null && <span className="block font-bold">{used === 0 ? 'Nothing logged yet today' : goal ? `${formatNumber(used, 0)} of ${goal} ${word} today` : `${formatNumber(used, 0)} ${word} today`}</span>}
        {m.waterMl !== null && (
          <span className="block w-full">
            <span className="mb-1 flex justify-between text-[14px] font-semibold">
              <span>Water</span>
              <span>
                {waterText(m.waterMl, s.units)}
                {m.waterGoalMl !== null && ` of ${waterText(m.waterGoalMl, s.units)}`}
              </span>
            </span>
            {m.waterGoalMl !== null && <Bar value={m.waterMl / m.waterGoalMl} color="#5fb4f0" />}
          </span>
        )}
        {used === null && m.waterMl === null && (
          <span className="text-dim flex items-center gap-2 font-semibold">
            <Icon name="lock" /> Keeps today's numbers private
          </span>
        )}
        {(diet || avoid.length > 0) && <span className="text-[14px] font-bold">{[diet, avoid.length && `Avoids ${avoid.join(', ')}`].filter(Boolean).join('. ')}</span>}
      </button>
    </Card>
  )
}

function Invites({ f }: { f: FamilyDetail }) {
  const refresh = useRefresh()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const link = (code: string) => `${location.origin}/join/${code}`
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await refresh('family')
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  const send = async (code: string) => {
    const text = `Join ${f.name} on our food tracker. Your code is ${code}.`
    try {
      if (navigator.share) return await navigator.share({ title: 'Family invite', text, url: link(code) })
    } catch (e: any) {
      if (e?.name === 'AbortError') return
    }
    try {
      await navigator.clipboard.writeText(link(code))
      toast('Link copied. Paste it in a message.')
    } catch {
      toast(`Send them this code: ${code}`)
    }
  }
  return (
    <div className="grid gap-4">
      {error && <Alert>{error}</Alert>}
      <p className="font-semibold">Send the link, or read them the code. Codes stop working after 7 days.</p>
      {f.invites.length ? (
        f.invites.map((i) => (
          <div key={i.id} className="rounded-2xl bg-card p-4 shadow-card">
            <p className="num text-center text-[34px] tracking-[.12em]" data-code>
              {i.code}
            </p>
            <p className="text-dim mb-3 text-center text-[14px] font-semibold">Works until {new Date(i.expiresAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button small icon="share" onClick={() => void send(i.code)}>
                Send link
              </Button>
              <Button small look="danger" disabled={busy} onClick={() => void act(() => del(`/api/families/${f.id}/invites/${i.id}`))}>
                Turn off
              </Button>
            </div>
          </div>
        ))
      ) : (
        <Empty scene="invite" size={150} title="No open invites" />
      )}
      <Button look={f.invites.length ? 'soft' : 'main'} icon="plus" busy={busy} onClick={() => void act(() => post(`/api/families/${f.id}/invites`))}>
        Make {f.invites.length ? 'another' : 'an'} invite
      </Button>
    </div>
  )
}

export function ProfileForm({ familyId, inFamily = [], onDone }: { familyId?: string; inFamily?: string[]; onDone: () => void }) {
  const me = useMe()
  const refresh = useRefresh()
  const [name, setName] = useState('')
  const [birth, setBirth] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const others = familyId ? me.managed.filter((p) => !inFamily.includes(p.id)) : []
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await refresh('me', 'family')
      onDone()
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  return (
    <div className="grid gap-4">
      <p className="font-semibold">For young kids, grandparents, or anyone who does not want an account. You look after their diary.</p>
      {others.length > 0 && familyId && (
        <div className="grid gap-2">
          <p className="font-bold">Bring in someone you already look after</p>
          {others.map((p) => (
            <Button key={p.id} look="plain" disabled={busy} onClick={() => void act(() => post(`/api/families/${familyId}/members`, { personId: p.id }))}>
              <Avatar name={p.name} color={p.color} photo={p.photo} size={32} /> {p.name}
            </Button>
          ))}
        </div>
      )}
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) void act(() => post('/api/people', { name, timeZone: deviceZone(), color: (me.managed.length + me.person.color + 1) % 6, birthDate: birth || null, familyId: familyId ?? null }))
        }}
      >
        <Field label="Name">
          <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Birth date (optional)" hint="Under 18, the app shows nutrition only and no weight or calorie goals.">
          <Input type="date" min="1900-01-01" max={new Date().toISOString().slice(0, 10)} value={birth} onChange={(e) => setBirth(e.target.value)} />
        </Field>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" busy={busy} disabled={!name.trim()}>
          Add
        </Button>
      </form>
    </div>
  )
}

function Manage({ f, onLeave }: { f: FamilyDetail; onLeave: () => void }) {
  const refresh = useRefresh()
  const [name, setName] = useState(f.name)
  const [ask, setAsk] = useState<{ m: FamilyMemberCard; kind: 'remove' | 'owner' } | null>(null)
  const [error, setError] = useState('')
  return (
    <div className="grid gap-4">
      {f.isOwner && (
        <form
          className="flex items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault()
            setError('')
            try {
              await patch(`/api/families/${f.id}`, { name })
              await refresh('family', 'me')
              toast('Name saved.')
            } catch (err) {
              setError(errorText(err))
            }
          }}
        >
          <Field label="Family name" className="flex-1">
            <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button type="submit" look="soft" disabled={!name.trim() || name === f.name}>
            Save
          </Button>
        </form>
      )}
      {error && <Alert>{error}</Alert>}
      <ul className="grid gap-2">
        {f.members.map((m) => (
          <li key={m.personId} className="flex flex-wrap items-center gap-2 rounded-2xl bg-card p-2 pl-3">
            <Avatar name={m.name} color={m.color} photo={m.photo} size={38} />
            <span className="min-w-20 flex-1 font-bold">
              {m.name}
              <span className="text-dim block text-[13px]">{m.isOwner ? 'Owner' : m.managed ? 'No login' : 'Member'}</span>
            </span>
            {f.isOwner && !m.isMe && !m.managed && (
              <Button small look="plain" onClick={() => setAsk({ m, kind: 'owner' })}>
                Make owner
              </Button>
            )}
            {!m.isMe && (f.isOwner || m.mine) && <IconButton icon="trash" label={`Remove ${m.name}`} onClick={() => setAsk({ m, kind: 'remove' })} />}
          </li>
        ))}
      </ul>
      <Button look="danger" icon="out" onClick={onLeave}>
        Leave this family
      </Button>
      {ask && (
        <Confirm
          open
          onClose={() => setAsk(null)}
          danger={ask.kind === 'remove'}
          title={ask.kind === 'remove' ? `Remove ${ask.m.name}?` : `Make ${ask.m.name} the owner?`}
          text={ask.kind === 'remove' ? `${ask.m.name} will stop seeing this family right away. Their own diary stays with them. Open invites are turned off too.` : 'They can then remove people and rename the family. You stay as a member.'}
          yes={ask.kind === 'remove' ? 'Remove' : 'Make owner'}
          onYes={async () => {
            if (ask.kind === 'remove') await del(`/api/families/${f.id}/members/${ask.m.personId}`)
            else await post(`/api/families/${f.id}/transfer`, { personId: ask.m.personId })
            await refresh('family', 'me')
          }}
        />
      )}
    </div>
  )
}

/** Someone else's day. */
export function PersonPage() {
  const id = useParams().id!
  const me = useMe()
  const nav = useNavigate()
  const q = useQuery<{ name: string; today: string } | null>({
    queryKey: ['who', id],
    staleTime: 60_000,
    queryFn: async () => {
      for (const f of me.families) {
        const d = await qc.fetchQuery<FamilyDetail>({ queryKey: ['family', f.id], staleTime: 30_000, queryFn: () => get(`/api/families/${f.id}`) })
        const m = d.members.find((x) => x.personId === id)
        if (m) return { name: m.name, today: m.today }
      }
      const own = [me.person, ...me.managed].find((p) => p.id === id)
      return own ? { name: own.name, today: '' } : null
    },
  })
  if (q.isPending) return <Loading />
  if (!q.data)
    return (
      <Page title="Family" back={() => nav('/family')}>
        {q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Empty scene="lost" title="We could not find that person" />}
      </Page>
    )
  return (
    <>
      <DayScreen key={id} personId={id} name={q.data.name} startDate={q.data.today || new Date().toLocaleDateString('en-CA')} />
      <div className="mx-auto max-w-6xl px-4 pb-6 lg:px-8">
        <LinkButton to={`/person/${id}/progress`} look="soft" icon="chart" wide>
          See {q.data.name}'s progress
        </LinkButton>
      </div>
    </>
  )
}

/** Your own day, exactly as the server sends it to your family. */
export function PreviewPage() {
  const id = useParams().id!
  const nav = useNavigate()
  const p = usePeople().find((x) => x.id === id)
  if (!p) return <PersonPage />
  return (
    <>
      <div className="mx-auto max-w-6xl px-4 pt-3 lg:px-8">
        <div className="flex items-center gap-3 rounded-2xl bg-chip-soft px-4 py-2 font-bold text-chip-text">
          <Icon name="family" />
          <span className="flex-1">This is what family sees for {p.managed ? p.name : 'you'}.</span>
          <Button small look="plain" onClick={() => nav('/sharing')}>
            Change
          </Button>
        </div>
      </div>
      <DayScreen key={id} personId={id} name={p.name} startDate={todayIn(p.timeZone)} preview />
    </>
  )
}

export function Join() {
  const code = useParams().code!
  const nav = useNavigate()
  const me = useMe()
  const refresh = useRefresh()
  const [pick, setPick] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const q = useQuery<{ familyId: string; name: string; members: number }>({ queryKey: ['invite', code], queryFn: () => get(`/api/invites/${encodeURIComponent(code)}`) })
  if (q.isPending) return <Loading />
  if (q.error || !q.data)
    return (
      <Page title="Join a family" back={() => nav('/family')}>
        {q.error instanceof ApiError && !q.error.offline ? (
          <Empty scene="shrug" title="That code did not work">
            <p className="mb-4">{q.error.message}</p>
            <div className="text-ink mx-auto max-w-xs text-left">
              <JoinCode />
            </div>
          </Empty>
        ) : (
          <ErrorState error={q.error} retry={() => void q.refetch()} />
        )}
      </Page>
    )
  const already = me.families.some((f) => f.id === q.data.familyId)
  return (
    <Page title={`Join ${q.data.name}`} back={() => nav('/family')}>
      <Card className="grid gap-4 text-center">
        <div className="grid place-items-center">
          <Chip scene="invite" size={200} />
        </div>
        <p className="font-bold">
          {q.data.members} {q.data.members === 1 ? 'person is' : 'people are'} already here.
        </p>
        <div className="rounded-2xl bg-chip-soft p-4 text-left font-semibold text-chip-text">
          <p className="num mb-1 text-[17px]">Before you join</p>
          {SHARE_TEXT}
        </div>
        {!already && (
          <Button look="soft" icon="lock" onClick={() => setPick(true)}>
            Choose what they see
          </Button>
        )}
        <Sheet open={pick} onClose={() => setPick(false)} title="What family can see">
          <div className="grid gap-4 text-left">
            {me.managed.length > 0 && <p className="font-semibold">This is for you. Profiles you look after have their own switches in Settings.</p>}
            <ShareSwitches p={me.person} />
            <Button onClick={() => setPick(false)}>Done</Button>
          </div>
        </Sheet>
        {error && <Alert>{error}</Alert>}
        {already ? (
          <LinkButton to="/family">You are in this family. Open it</LinkButton>
        ) : (
          <Button
            busy={busy}
            className="min-h-13 text-[18px]"
            onClick={async () => {
              setBusy(true)
              setError('')
              try {
                await post(`/api/invites/${encodeURIComponent(code)}/join`)
                await qc.refetchQueries({ queryKey: ['me'] })
                await refresh('family', 'recipes')
                toast(`Welcome to ${q.data.name}!`)
                nav('/family', { replace: true })
              } catch (e) {
                setError(errorText(e))
                setBusy(false)
              }
            }}
          >
            Join and share
          </Button>
        )}
        <Button look="plain" onClick={() => nav('/')}>
          Not now
        </Button>
      </Card>
    </Page>
  )
}
