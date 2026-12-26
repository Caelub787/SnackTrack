import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { APP_NAME } from '@shared/config.ts'
import { errorText, get, post } from '../api.ts'
import { Chip } from '../chip/Chip.tsx'
import type { SceneName } from '../chip/scenes.ts'
import { deviceZone, qc, useMeQuery } from '../data.ts'
import { Alert, Button, Card, Field, Input, LinkButton, Loading } from '../ui.tsx'

function Shell({ scene, sign, title, sub, children }: { scene: SceneName; sign?: string; title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <main id="main" className="safe-t mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-6 lg:max-w-4xl lg:flex-row lg:items-center lg:gap-12">
      <div className="grid place-items-center text-center lg:flex-1">
        <div className="lg:hidden">
          <Chip scene={scene} size={180} signText={sign} />
        </div>
        <div className="hidden lg:block">
          <Chip scene={scene} size={340} signText={sign} />
        </div>
        <p className="font-fun mt-1 text-[36px] text-brand-text lg:text-[52px]">{APP_NAME}</p>
        <p className="text-dim mb-4 font-bold">Food and points for the whole family</p>
      </div>
      <Card className="lg:flex-1 lg:p-7">
        <h1 className="text-[27px]">{title}</h1>
        {sub && <div className="text-dim mt-1 font-semibold">{sub}</div>}
        <div className="mt-4">{children}</div>
      </Card>
    </main>
  )
}
function useForm(run: () => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return {
    busy,
    error,
    onSubmit: async (e: { preventDefault: () => void }) => {
      e.preventDefault()
      if (busy) return
      setBusy(true)
      setError('')
      try {
        await run()
      } catch (err) {
        setError(errorText(err))
      }
      setBusy(false)
    },
  }
}
const next = (loc: { state: unknown }) => {
  const to = (loc.state as { to?: string } | null)?.to
  return to && to.startsWith('/') && !to.startsWith('//') ? to : '/'
}

export function Login() {
  const loc = useLocation()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const f = useForm(async () => {
    await post('/api/auth/login', { email, password })
    await qc.refetchQueries({ queryKey: ['me'] })
    nav(next(loc), { replace: true })
  })
  return (
    <Shell scene="wave" title="Welcome back">
      <form className="grid gap-4" onSubmit={f.onSubmit}>
        {f.error && <Alert>{f.error}</Alert>}
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" busy={f.busy} wide>
          Sign in
        </Button>
        <div className="flex flex-wrap justify-between gap-x-4 font-bold">
          <Link className="text-brand-text flex min-h-11 items-center underline" to="/signup" state={loc.state}>
            Make an account
          </Link>
          <Link className="text-brand-text flex min-h-11 items-center underline" to="/forgot">
            Forgot password
          </Link>
        </div>
      </form>
    </Shell>
  )
}
export function Signup() {
  const loc = useLocation()
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const f = useForm(async () => {
    await post('/api/auth/signup', { email, password, name, timeZone: deviceZone() })
    await qc.refetchQueries({ queryKey: ['me'] })
    nav(next(loc), { replace: true })
  })
  return (
    <Shell scene="sign" sign="Welcome!" title="Make your account" sub="It is free. You can use it alone or with family.">
      <form className="grid gap-4" onSubmit={f.onSubmit}>
        {f.error && <Alert>{f.error}</Alert>}
        <Field label="First name">
          <Input autoComplete="given-name" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          <Input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" busy={f.busy} wide>
          Start snacking
        </Button>
        <Link className="text-brand-text flex min-h-11 items-center font-bold underline" to="/login" state={loc.state}>
          I already have an account
        </Link>
      </form>
    </Shell>
  )
}
export function Forgot() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const config = useQuery<{ emailReady: boolean }>({ queryKey: ['config'], queryFn: () => get('/api/config') })
  const f = useForm(async () => {
    await post('/api/auth/forgot', { email })
    setSent(true)
  })
  return (
    <Shell scene="thinking" title="Forgot your password?">
      {config.data?.emailReady === false ? (
        <p className="font-semibold">Email is not set up on this app yet. Ask the person who runs it for a reset link. They can make one on the Admin page.</p>
      ) : sent ? (
        <p role="status" className="font-semibold">
          If that email has an account, a link is on its way. It works once and lasts 1 hour. Check your spam folder too.
        </p>
      ) : (
        <form className="grid gap-4" onSubmit={f.onSubmit}>
          {f.error && <Alert>{f.error}</Alert>}
          <Field label="Email">
            <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" busy={f.busy} wide>
            Send me a link
          </Button>
        </form>
      )}
      <Link className="text-brand-text mt-3 flex min-h-11 items-center font-bold underline" to="/login">
        Back to sign in
      </Link>
    </Shell>
  )
}
/** Reads the secret from after the #, then takes it out of the address bar. */
function useSecret() {
  const [secret] = useState(() => location.hash.slice(1))
  useEffect(() => history.replaceState(history.state, '', location.pathname), [])
  return secret
}
export function Reset() {
  const token = useSecret()
  const nav = useNavigate()
  const [password, setPassword] = useState('')
  const f = useForm(async () => {
    await post('/api/auth/reset', { token, password })
    await qc.refetchQueries({ queryKey: ['me'] })
    nav('/', { replace: true })
  })
  return (
    <Shell scene="proud" title="Pick a new password">
      {token ? (
        <form className="grid gap-4" onSubmit={f.onSubmit}>
          {f.error && <Alert>{f.error}</Alert>}
          <Field label="New password" hint="At least 8 characters.">
            <Input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" busy={f.busy} wide>
            Save and sign in
          </Button>
        </form>
      ) : (
        <Alert>That link is not complete. Open it from the email again.</Alert>
      )}
    </Shell>
  )
}
export function VerifyEmail() {
  const token = useSecret()
  const me = useMeQuery()
  const [state, setState] = useState<'wait' | 'done' | string>('wait')
  useEffect(() => {
    let live = true
    post('/api/auth/verify', { token }).then(
      () => {
        if (!live) return
        setState('done')
        void qc.refetchQueries({ queryKey: ['me'] })
      },
      (e) => live && setState(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [token])
  if (state === 'wait') return <Loading text="Checking your link..." />
  return (
    <Shell scene={state === 'done' ? 'cheer' : 'shrug'} title={state === 'done' ? 'Your email is confirmed' : 'That link did not work'}>
      {state !== 'done' && <Alert>{state}</Alert>}
      <LinkButton to={me.data ? '/' : '/login'} wide>
        {me.data ? 'Open the app' : 'Sign in'}
      </LinkButton>
    </Shell>
  )
}
