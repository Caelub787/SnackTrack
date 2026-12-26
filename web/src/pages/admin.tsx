import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { type FoodData, formatNumber } from '@shared/nutrition.ts'
import { del, errorText, get, post } from '../api.ts'
import { useMe, useMeQuery, useRefresh } from '../data.ts'
import { Loading, Alert, Bar, Button, Card, Confirm, Empty, Field, H2, Input, LinkButton, Load, Page, Sheet, toast } from '../ui.tsx'

interface Overview {
  databaseMb: number
  maxMb: number
  planMb: number
  users: number
  tables: { name: string; mb: number; rows: number }[]
  flags: { id: string; ref: string; name: string; reason: string; createdAt: string }[]
  errors: { id: string; at: string; route: string; message: string }[]
}
interface Edit {
  productId: string
  name: string
  locked: boolean
  hidden: boolean
  version: number
  current: boolean
  action: string
  at: string
  by: string | null
}
const when = (t: string) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function Admin() {
  const me = useMe()
  const nav = useNavigate()
  const checking = useMeQuery().isFetching
  const q = useQuery<Overview>({ queryKey: ['admin', 'overview'], enabled: me.user.isAdmin, queryFn: () => get('/api/admin/overview') })
  const edits = useQuery<Edit[]>({ queryKey: ['admin', 'edits'], enabled: me.user.isAdmin, queryFn: () => get('/api/admin/edits') })
  const refresh = useRefresh()
  const [open, setOpen] = useState<Edit | null>(null)
  const [clear, setClear] = useState(false)
  // The copy saved on this phone can be older than the confirmed email, so wait for the fresh answer.
  if (!me.user.isAdmin) return checking ? <Loading /> : <Navigate to="/" replace />
  return (
    <Page wide title="Admin" back={() => nav(-1)} actions={<Button small look="soft" icon="refresh" onClick={() => void refresh('admin')}>Refresh</Button>}>
      <Load q={q}>
        {(d) => (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card>
              <H2>Database size</H2>
              <p className="num mt-1 mb-2 text-[26px]">
                {formatNumber(d.databaseMb, 0)} MB <span className="font-sans text-[16px] font-bold">of {d.maxMb} MB</span>
              </p>
              <Bar value={d.databaseMb / d.maxMb} color={d.databaseMb > d.maxMb * 0.9 ? '#ff5d73' : '#19c5ae'} />
              <p className="text-dim mt-2 text-[14px] font-semibold">
                {d.databaseMb > d.maxMb * 0.9 ? 'Getting full. Run the food import again with less data.' : 'Plenty of room.'} The free plan holds {d.planMb} MB. {d.users} {d.users === 1 ? 'account' : 'accounts'}.
              </p>
              <table className="mt-3 w-full text-[15px]">
                <tbody>
                  {d.tables.map((t) => (
                    <tr key={t.name} className="border-line border-t">
                      <th scope="row" className="py-1 text-left font-semibold">
                        {t.name.replaceAll('_', ' ')}
                      </th>
                      <td className="text-right tabular-nums">about {t.rows.toLocaleString()} rows</td>
                      <td className="w-24 text-right font-bold tabular-nums">{formatNumber(t.mb, 1)} MB</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card>
              <H2>Reported products</H2>
              {d.flags.length ? (
                <ul className="mt-2 grid gap-3">
                  {d.flags.map((f) => (
                    <li key={f.id} className="rounded-2xl bg-soft p-3">
                      <b className="break-words">{f.name}</b>
                      <p className="break-words">{f.reason}</p>
                      <p className="text-dim text-[14px]">{when(f.createdAt)}</p>
                      <div className="mt-2 flex gap-2">
                        <LinkButton small look="plain" to={`/food/${f.ref}`}>
                          Open
                        </LinkButton>
                        <Button
                          small
                          look="soft"
                          icon="check"
                          onClick={() =>
                            void post(`/api/admin/flags/${f.id}/resolve`)
                              .then(() => refresh('admin'))
                              .catch((e) => toast(errorText(e)))
                          }
                        >
                          Done
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty scene="proud" size={120} title="No reports">
                  Nobody has reported a problem.
                </Empty>
              )}
            </Card>
            <Card>
              <H2>Product changes</H2>
              <Load q={edits} small>
                {(list) =>
                  list.length ? (
                    <ul className="mt-2">
                      {list.map((e) => (
                        <li key={`${e.productId}${e.version}`} className="border-line border-t-2 first:border-0">
                          <button type="button" className="min-h-14 w-full py-2 text-left" onClick={() => setOpen(e)}>
                            <b className="break-words">{e.name}</b>
                            <span className="text-dim block text-[14px] font-semibold">
                              {[{ create: 'Added', edit: 'Changed', undo: 'Put back' }[e.action], `by ${e.by ?? 'someone who left'}`, when(e.at), e.locked && 'locked', e.hidden && 'hidden'].filter(Boolean).join(', ')}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Empty scene="nap" size={120} title="No changes yet">
                      Products that people add or fix show up here.
                    </Empty>
                  )
                }
              </Load>
            </Card>
            <div className="grid gap-4">
              <ResetLink />
              <Card>
                <div className="flex items-center">
                  <H2 className="flex-1">Error log</H2>
                  {d.errors.length > 0 && (
                    <Button small look="plain" onClick={() => setClear(true)}>
                      Clear
                    </Button>
                  )}
                </div>
                {d.errors.length ? (
                  <ul className="mt-2 text-[14px]">
                    {d.errors.map((e) => (
                      <li key={e.id} className="border-line border-t py-2 break-words first:border-0">
                        <b>{e.route}</b> {e.message}
                        <span className="text-dim block">{when(e.at)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-dim mt-1 font-semibold">No errors. Nice.</p>
                )}
              </Card>
            </div>
          </div>
        )}
      </Load>
      {open && <ProductSheet e={open} onClose={() => setOpen(null)} />}
      <Confirm open={clear} onClose={() => setClear(false)} title="Clear the error log?" text="This removes the whole list." yes="Clear" onYes={async () => (await del('/api/admin/errors'), await refresh('admin'))} />
    </Page>
  )
}

function ProductSheet({ e, onClose }: { e: Edit; onClose: () => void }) {
  const q = useQuery<{ version: number; action: string; at: string; by: string | null; data: Partial<FoodData> }[]>({ queryKey: ['admin', 'history', e.productId], queryFn: () => get(`/api/admin/products/${e.productId}/history`) })
  const refresh = useRefresh()
  const [locked, setLocked] = useState(e.locked)
  const [busy, setBusy] = useState(false)
  const run = async (f: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await f()
      await refresh('admin', 'food', 'foods', 'search')
      toast(done)
    } catch (err) {
      toast(errorText(err))
    }
    setBusy(false)
  }
  return (
    <Sheet open onClose={onClose} title={e.name}>
      <div className="mb-4 grid grid-cols-2 gap-2">
        <Button small look="soft" busy={busy} onClick={() => void run(() => post(`/api/admin/products/${e.productId}/undo`), 'The last change was undone.')}>
          Undo last change
        </Button>
        <Button small look="plain" icon="lock" busy={busy} onClick={() => void run(async () => (await post(`/api/admin/products/${e.productId}/lock`, { locked: !locked }), setLocked(!locked)), locked ? 'Unlocked.' : 'Locked.')}>
          {locked ? 'Unlock' : 'Lock'}
        </Button>
        <LinkButton small look="plain" to={`/food/shared:${e.productId}`} className="col-span-2">
          Open product
        </LinkButton>
      </div>
      <Load q={q} small>
        {(list) => (
          <ol className="grid gap-2">
            {list.map((v, i) => (
              <li key={v.version} className="rounded-2xl bg-card p-3">
                <b>
                  Version {v.version}: {{ create: 'added', edit: 'changed', undo: 'put back' }[v.action]} by {v.by ?? 'someone who left'}
                </b>
                <p className="text-dim text-[14px]">{when(v.at)}</p>
                <p className="text-[14px]">
                  {[v.data.name, v.data.nutrients && `${v.data.nutrients.calories ?? 'no'} calories`, v.data.ingredients && 'ingredients'].filter(Boolean).join(', ')}
                </p>
                {i > 0 && (
                  <Button small look="plain" className="mt-2" busy={busy} onClick={() => void run(() => post(`/api/admin/products/${e.productId}/undo`, { version: v.version }), 'That version is back.')}>
                    Go back to this one
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </Load>
    </Sheet>
  )
}
function ResetLink() {
  const [email, setEmail] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Card>
      <H2>Password reset link</H2>
      <p className="text-dim mb-2 text-[14px] font-semibold">For someone who cannot get in. The link works once and lasts 1 hour. Send it only to them.</p>
      <form
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError('')
          setUrl('')
          try {
            setUrl((await post<{ url: string }>('/api/admin/reset-link', { email })).url)
          } catch (err) {
            setError(errorText(err))
          }
          setBusy(false)
        }}
      >
        <Field label="Their email" error={error}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <Button type="submit" look="soft" busy={busy} disabled={!email}>
          Make a link
        </Button>
        {url && (
          <Alert look="info">
            <span className="break-all select-all">{url}</span>
          </Alert>
        )}
      </form>
    </Card>
  )
}
