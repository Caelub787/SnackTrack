import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { SHARE_KEYS, SHARE_NONE, type Share, type ShareKey } from '@shared/sharing.ts'
import type { Access, Person } from '@shared/types.ts'
import { savePerson, useActive, useMe, usePeople, useSettings, setWho } from '../data.ts'
import { Icon } from '../icons.tsx'
import { Avatar, Button, Card, cx, H2, LinkButton, Page, Toggle } from '../ui.tsx'

const GROUPS: { title: string; health?: boolean; items: [ShareKey, string, string?][] }[] = [
  {
    title: 'Food',
    items: [
      ['foods', 'Foods', 'What was eaten, how much, and at which meal'],
      ['points', 'Points'],
      ['calories', 'Calories'],
      ['nutrients', 'Other nutrition', 'Protein, carbs, sugar, and the rest'],
      ['water', 'Water'],
      ['plan', 'Meal plan', 'Food planned for later'],
      ['past', 'Past days and charts', 'When this is off, family only sees today'],
    ],
  },
  {
    title: 'About me',
    items: [
      ['goals', 'Goals', 'Only for the numbers that are on'],
      ['weight', 'Weight', 'The weight chart. The weight goal shows too if Goals is on'],
      ['notes', 'Notes'],
      ['diet', 'Diet and allergies', 'Also used to warn family when a food is not a fit'],
      ['photo', 'Profile picture', 'When this is off, family sees the first letter of the name'],
    ],
  },
  {
    title: 'Health from Google and Fitbit',
    health: true,
    items: [
      ['move', 'Moving', 'Steps, distance, active minutes, workouts, and calories burned'],
      ['sleep', 'Sleep'],
      ['heart', 'Resting heart rate'],
    ],
  },
]

/** Every switch for what family can see. Used on its own page and before joining a family. */
export function ShareSwitches({ p }: { p: Person }) {
  const me = useMe()
  const set = (share: Partial<Share>) => void savePerson(p, { share })
  const groups = GROUPS.filter((g) => !g.health || me.googleReady)
  const keys = groups.flatMap((g) => g.items.map(([k]) => k))
  const on = keys.filter((k) => p.share[k]).length
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 rounded-2xl bg-card p-4 shadow-card">
        <p className="font-semibold" role="status">
          {on === 0 ? 'Nothing is shared.' : on === keys.length ? 'Everything is shared.' : `${on} of ${keys.length} things are shared.`} Family can always see {p.managed ? 'the' : 'your'} name.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button small look="soft" disabled={on === keys.length} onClick={() => set(Object.fromEntries(keys.map((k) => [k, true])))}>
            Show everything
          </Button>
          <Button small look="plain" disabled={on === 0} onClick={() => set(SHARE_NONE)}>
            Hide everything
          </Button>
        </div>
      </div>
      {groups.map((g) => (
        <Card key={g.title}>
          <H2 className="mb-1">{g.title}</H2>
          {g.items.map(([k, label, hint]) => (
            <Toggle key={k} on={p.share[k]} onChange={(v) => set({ [k]: v })} label={label} hint={hint} />
          ))}
        </Card>
      ))}
      <Card>
        <H2 className="mb-1">Helping out</H2>
        <Toggle
          on={p.familyCanLog && p.share.foods}
          disabled={!p.share.foods}
          onChange={(v) => void savePerson(p, { familyCanLog: v })}
          label={p.managed ? `Let family log for ${p.name}` : 'Let my family log for me'}
          hint={p.share.foods ? 'They can add, change, and remove food in this diary' : 'Turn on Foods first'}
        />
      </Card>
    </div>
  )
}

export function SharingPage() {
  const p = useActive()
  const people = usePeople()
  const nav = useNavigate()
  return (
    <Page title="What family can see" back={() => nav(-1)}>
      <div className="mx-auto grid max-w-2xl gap-4">
        {people.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Whose sharing to change">
            {people.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === p.id} onClick={() => setWho(x.id)} className={cx('flex min-h-12 items-center gap-2 rounded-2xl border-2 bg-card py-1 pr-4 pl-1.5 font-bold', x.id === p.id ? 'border-brand' : 'border-transparent opacity-70')}>
                <Avatar name={x.name} color={x.color} photo={x.photo} size={36} /> {x.name}
              </button>
            ))}
          </div>
        )}
        <p className="font-semibold">Only {p.managed ? `you can change this for ${p.name}` : 'you can change this'}. It works right away and for every family {p.managed ? `${p.name} is` : 'you are'} in.</p>
        <LinkButton to={`/person/${p.id}/preview`} look="soft" icon="family">
          See what family sees
        </LinkButton>
        <ShareSwitches key={p.id} p={p} />
      </div>
    </Page>
  )
}

/** What to show on a screen. If only one of points and calories is shared, that one shows even when the viewer normally hides it. */
export function useShown(access: Access) {
  const s = useSettings()
  return useMemo(() => ({ ...s, points: access.points && (s.points || !access.calories), calories: access.calories && (s.calories || !access.points) }), [s, access.points, access.calories])
}
/** One line that says some things are hidden, without saying which. */
export function PrivateLine({ access, name }: { access: Access; name: string }) {
  if (access.manage || SHARE_KEYS.every((k) => access[k] || GROUPS[2]!.items.some(([x]) => x === k))) return null
  return (
    <p className="text-dim flex items-center gap-2 px-1 font-semibold">
      <Icon name="lock" /> {name} keeps some things private.
    </p>
  )
}
