import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { Component, lazy, type ReactNode, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router'
import { APP_NAME } from '@shared/config.ts'
import { whenSignedOut } from './api.ts'
import { Boot } from './boot.tsx'
import logo from './chip/logo.svg'
import { Chip } from './chip/Chip.tsx'
import type { SceneName } from './chip/scenes.ts'
import { applyLook, forget, qc, useActive, useMeQuery, useSettings, warmToday } from './data.ts'
import { useFun } from './fun.ts'
import { Icon, type IconName } from './icons.tsx'
import { useKeys } from './keys.ts'
import { spring } from './motion.ts'
import { startQueue, usePending } from './offline.ts'
import { patch } from './api.ts'
import { About, NotFound } from './pages/about.tsx'
import { Forgot, Login, Reset, Signup, VerifyEmail } from './pages/account.tsx'
import { AddFood, EditFood } from './pages/edit.tsx'
import { Family, Join, PersonPage, PreviewPage } from './pages/family.tsx'
import { GoalsPage } from './pages/goals.tsx'
import { Groceries, PlanPage } from './pages/plan.tsx'
import { Product } from './pages/product.tsx'
import { HealthPage } from './pages/health.tsx'
import { Privacy } from './pages/privacy.tsx'
import { LogPage } from './pages/log.tsx'
import { PlatePage } from './pages/plate.tsx'
import { QuickAdd } from './pages/quick.tsx'
import { EditRecipe, NewRecipe, RecipePage, Recipes } from './pages/recipes.tsx'
import { Search } from './pages/search.tsx'
import { Settings } from './pages/settings.tsx'
import { SharingPage } from './pages/sharing.tsx'
import { Today } from './pages/today.tsx'
import type { Me } from '@shared/types.ts'
import { Avatar, Button, cx, ErrorState, Loading, Moments, Sheet, toast, Toasts } from './ui.tsx'

/** A new version was put online while this tab was open, so the old files are gone. Load the new ones once. */
const later = (load: () => Promise<{ default: () => ReactNode }>) =>
  lazy(() =>
    load().then(
      (m) => (sessionStorage.removeItem('reloaded'), m),
      (e) => {
        if (navigator.onLine !== false && !sessionStorage.getItem('reloaded')) {
          sessionStorage.setItem('reloaded', '1')
          location.reload()
        }
        throw e
      },
    ),
  )
const Scan = later(() => import('./pages/scan.tsx').then((m) => ({ default: m.Scan })))
const Progress = later(() => import('./pages/progress.tsx').then((m) => ({ default: m.Progress })))
const Admin = later(() => import('./pages/admin.tsx').then((m) => ({ default: m.Admin })))
const ChipPage = later(() => import('./pages/chip-page.tsx').then((m) => ({ default: m.ChipPage })))

class Catch extends Component<{ children: ReactNode; at: string }, { error: unknown }> {
  state = { error: null as unknown }
  static getDerivedStateFromError = (error: unknown) => ({ error })
  componentDidUpdate(p: { at: string }) {
    if (p.at !== this.props.at && this.state.error) this.setState({ error: null })
  }
  render() {
    return this.state.error ? <ErrorState error={this.state.error} retry={() => location.reload()} /> : this.props.children
  }
}

export function App() {
  const fun = useFun()
  const s = useSettings()
  const me = useMeQuery()
  useEffect(() => applyLook(s), [s])
  return (
    <MotionConfig reducedMotion={fun === 'full' ? 'never' : 'always'} transition={fun === 'off' ? { duration: 0 } : undefined}>
      <Routes>
        <Route path="/verify" element={<VerifyEmail />} />
        <Route path="/reset" element={<Reset />} />
        <Route element={<OnlyOut />}>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot" element={<Forgot />} />
        </Route>
        <Route path="/chip" element={<Suspense fallback={<Loading />}><ChipPage /></Suspense>} />
        <Route path="/privacy" element={<Privacy />} />
        <Route element={<Shell />}>
          <Route index element={<Today />} />
          <Route path="search" element={<Search />} />
          <Route path="health" element={<HealthPage />} />
          <Route path="log" element={<LogPage />} />
          <Route path="scan" element={<Scan />} />
          <Route path="quick" element={<QuickAdd />} />
          <Route path="/plate" element={<PlatePage />} />
          <Route path="add" element={<AddFood />} />
          <Route path="food/:ref" element={<Product />} />
          <Route path="food/:ref/edit" element={<EditFood />} />
          <Route path="recipes" element={<Recipes />} />
          <Route path="recipes/new" element={<NewRecipe />} />
          <Route path="recipes/:id" element={<RecipePage />} />
          <Route path="recipes/:id/edit" element={<EditRecipe />} />
          <Route path="plan" element={<PlanPage />} />
          <Route path="groceries" element={<Groceries />} />
          <Route path="family" element={<Family />} />
          <Route path="join/:code" element={<Join />} />
          <Route path="person/:id" element={<PersonPage />} />
          <Route path="person/:id/preview" element={<PreviewPage />} />
          <Route path="sharing" element={<SharingPage />} />
          <Route path="person/:id/progress" element={<Progress />} />
          <Route path="progress" element={<Progress />} />
          <Route path="goals" element={<GoalsPage />} />
          <Route path="settings" element={<Settings />} />
          <Route path="admin" element={<Admin />} />
          <Route path="about" element={<About />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
      <Moments />
      <Toasts />
      <AnimatePresence>{me.data === undefined && !me.error && <Boot key="boot" />}</AnimatePresence>
    </MotionConfig>
  )
}

function OnlyOut() {
  const { data: me } = useMeQuery()
  const loc = useLocation()
  if (me) return <Navigate to={(loc.state as { to?: string } | null)?.to ?? '/'} replace />
  return <Outlet />
}

const TABS: { to: string; icon: IconName; label: string }[] = [
  { to: '/', icon: 'today', label: 'Home' },
  { to: '/search', icon: 'search', label: 'Find' },
  { to: '/log', icon: 'plus', label: 'Add' },
  { to: '/family', icon: 'family', label: 'Family' },
  { to: '/progress', icon: 'chart', label: 'Progress' },
]
const SIDE: typeof TABS = [...TABS, { to: '/scan', icon: 'scan', label: 'Scan' }, { to: '/plan', icon: 'plan', label: 'Meal plan' }, { to: '/groceries', icon: 'cart', label: 'Groceries' }, { to: '/recipes', icon: 'recipe', label: 'Recipes' }, { to: '/goals', icon: 'goal', label: 'Goals' }, { to: '/settings', icon: 'settings', label: 'Settings' }]

/** Where each page was scrolled to, so going back lands in the same spot. */
const spots = new Map<string, number>()

function Shell() {
  const q = useMeQuery()
  const loc = useLocation()
  const nav = useNavigate()
  const kind = useNavigationType()
  const main = useRef<HTMLElement>(null)
  const path = useRef('')
  const me = q.data
  const settings = useSettings()
  const userId = me?.user.id

  useEffect(() => {
    whenSignedOut(() => void forget())
  }, [])
  useEffect(() => {
    if (userId) void startQueue(qc, userId, (m) => toast(m))
  }, [userId])
  useEffect(() => {
    if (userId) void warmToday(qc.getQueryData<Me>(['me'])!.person)
  }, [userId])
  useLayoutEffect(() => {
    const key = loc.key
    if (path.current !== loc.pathname) {
      window.scrollTo(0, kind === 'POP' ? (spots.get(key) ?? 0) : 0)
      // Tells a screen reader that the page changed.
      if (path.current) main.current?.querySelector<HTMLElement>('[data-page-title]')?.focus({ preventScroll: true })
      path.current = loc.pathname
    }
    const save = () => spots.set(key, window.scrollY)
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [loc.key, loc.pathname, kind])

  const [help, setHelp] = useState(false)
  const go = (to: string) => () => nav(to)
  useKeys({ h: go('/'), t: go('/'), '/': () => (loc.pathname === '/search' ? document.querySelector<HTMLInputElement>('[data-search]')?.focus() : nav('/search')), s: go('/scan'), a: go('/log'), q: go('/quick'), f: go('/family'), p: go('/progress'), m: go('/plan'), r: go('/recipes'), g: go('/goals'), '?': () => setHelp(true) })

  if (me === undefined) {
    if (q.error)
      return (
        <main className="grid min-h-dvh place-items-center">
          <ErrorState error={q.error} retry={() => void q.refetch()} />
        </main>
      )
    // The opening screen covers the page until we know who this is.
    return null
  }
  if (me === null) return <Navigate to="/login" replace state={{ to: loc.pathname + loc.search }} />
  const active = TABS.find((t) => (t.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(t.to))) ?? (loc.pathname.startsWith('/person') ? TABS[3] : /^\/(food|add)/.test(loc.pathname) ? TABS[1] : /^\/(scan|plate|quick)/.test(loc.pathname) ? TABS[2] : undefined)
  return (
    <div className="lg:pl-60">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-xl focus:bg-card focus:p-3 focus:font-bold">
        Skip to the page
      </a>
      <SideMenu me={me} onHelp={() => setHelp(true)} />
      <PhoneTop me={me} />
      <main ref={main} id="main" className={cx('min-h-[60dvh] pb-[calc(104px+env(safe-area-inset-bottom))] lg:pb-10', !settings.hideChip && 'min-[1440px]:pr-[165px]')}>
        <motion.div key={loc.pathname} initial={{ opacity: 0.2 }} animate={{ opacity: 1 }} transition={{ duration: 0.14 }}>
          <Catch at={loc.pathname}>
            <Suspense fallback={<Loading />}>
              <Outlet />
            </Suspense>
          </Catch>
        </motion.div>
      </main>
      <TabBar active={active?.to} />
      <CornerChip me={me} />
      <Sheet open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts">
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-[16px]">
          {[['H', 'Home'], ['/', 'Find food'], ['A', 'Add food'], ['S', 'Scan'], ['Q', 'Quick add'], ['F', 'Family'], ['P', 'Progress'], ['M', 'Meal plan'], ['R', 'Recipes'], ['G', 'Goals'], ['← →', 'Change the day'], ['Esc', 'Close a window']].map(([k, v]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="border-line num grid min-h-10 min-w-10 place-items-center rounded-xl border-[1.5px] border-b-[5px] bg-card px-2">{k}</kbd>
              </dt>
              <dd className="font-bold">{v}</dd>
            </div>
          ))}
        </dl>
      </Sheet>
    </div>
  )
}

function Logo({ size = 40 }: { size?: number }) {
  return <img src={logo} width={size} height={size} alt="" />
}
function PhoneTop({ me }: { me: Me }) {
  const p = useActive()
  const waiting = usePending().length
  return (
    <div className="safe-t lg:hidden">
      <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 pt-2">
        <Logo size={34} />
        <span className="font-fun flex-1 text-[20px] text-brand-text">{APP_NAME}</span>
        {waiting > 0 && <span className="rounded-full bg-chip-soft px-3 py-1 text-[13px] font-bold text-chip-text">{waiting} to send</span>}
        <NavLink to="/settings" aria-label="Settings" className="grid size-12 place-items-center rounded-2xl">
          <span className="relative">
            <Avatar name={p.name} color={p.color} photo={p.photo} size={38} />
            <span className="absolute -right-2 -bottom-1.5 grid size-5 place-items-center rounded-full bg-card text-ink">
              <Icon name="settings" size={15} />
            </span>
          </span>
        </NavLink>
      </div>
      <span className="sr-only">Signed in as {me.person.name}</span>
    </div>
  )
}

function TabBar({ active }: { active?: string }) {
  const i = TABS.findIndex((t) => t.to === active)
  return (
    <nav aria-label="Main" className="border-line fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
      <div className="relative mx-auto grid max-w-3xl grid-cols-5">
        {i >= 0 && <Marker at={i} />}
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.to === '/'} className={cx('relative flex min-h-[66px] flex-col items-center justify-center gap-0.5 text-[13px] font-bold select-none', active === t.to ? 'text-brand-text' : 'text-dim')}>
            {t.to === '/log' ? (
              <motion.span whileTap={{ scale: 0.92 }} transition={spring.pop} className="-mt-4 grid size-12 place-items-center rounded-2xl bg-brand text-white shadow-btn">
                <Icon name="plus" size={32} />
              </motion.span>
            ) : (
              <motion.span whileTap={{ scaleX: 1.12, scaleY: 0.8 }} transition={spring.pop} className="grid h-8 place-items-center">
                <Icon name={t.icon} size={27} />
              </motion.span>
            )}
            {t.label}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
/** Slides between tabs and stretches on the way, like a chewy candy. */
function Marker({ at }: { at: number }) {
  const from = useRef(at)
  const far = Math.abs(at - from.current)
  useEffect(() => {
    from.current = at
  }, [at])
  return (
    <motion.span aria-hidden="true" className="absolute inset-y-[5px] left-0 grid w-1/5 justify-items-center" initial={false} animate={{ x: `${at * 100}%`, scaleX: [1 + far * 0.35, 1], scaleY: [1 - Math.min(0.4, far * 0.16), 1] }} transition={{ ...spring.tab, scaleX: { duration: 0.32, ease: 'easeOut' }, scaleY: { duration: 0.32, ease: 'easeOut' } }}>
      <span data-marker className={cx('h-full rounded-[18px]', at === 2 ? 'w-0' : 'bg-brand-soft w-[88%]')} />
    </motion.span>
  )
}

function SideMenu({ me, onHelp }: { me: Me; onHelp: () => void }) {
  const loc = useLocation()
  const p = useActive()
  const waiting = usePending().length
  const items = me.user.isAdmin ? [...SIDE, { to: '/admin', icon: 'admin' as const, label: 'Admin' }] : SIDE
  return (
    <aside className="border-line fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-y-auto border-r-[2.5px] bg-card p-3 lg:flex">
      <NavLink to="/" className="mb-3 flex items-center gap-2 px-2 py-2">
        <Logo />
        <span className="font-fun text-[24px] text-brand-text">{APP_NAME}</span>
      </NavLink>
      <nav aria-label="Main" className="grid gap-1">
        {items.map((t) => {
          const on = t.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(t.to)
          return (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} className={cx('group relative flex min-h-12 items-center gap-3 rounded-2xl px-3 font-bold', on ? 'text-brand-text' : 'text-dim hover:text-ink')}>
              {on && <motion.span layoutId="side" transition={spring.tab} className="bg-brand-soft absolute inset-0 rounded-2xl" />}
              <span className="relative transition-transform group-hover:scale-115 group-hover:-rotate-6">
                <Icon name={t.icon} size={25} />
              </span>
              <span className="relative">{t.label}</span>
            </NavLink>
          )
        })}
      </nav>
      <div className="mt-auto grid gap-2 pt-4">
        {waiting > 0 && <p className="rounded-2xl bg-chip-soft px-3 py-2 text-[14px] font-bold text-chip-text">{waiting} waiting to be sent</p>}
        <button type="button" onClick={onHelp} className="text-dim hover:text-ink flex min-h-11 items-center gap-3 px-3 text-left text-[15px] font-bold">
          <kbd className="border-line num grid size-7 place-items-center rounded-lg border-2">?</kbd> Shortcuts
        </button>
        <NavLink to="/settings" className="hover:bg-soft flex items-center gap-3 rounded-2xl p-2">
          <Avatar name={p.name} color={p.color} photo={p.photo} size={40} />
          <span className="min-w-0 truncate font-bold">{p.name}</span>
        </NavLink>
      </div>
    </aside>
  )
}

/** Hangs out on big screens. He gets out of the way with one click. */
function CornerChip({ me }: { me: Me }) {
  const s = useSettings()
  const loc = useLocation()
  const wide = useWide()
  const [scene, setScene] = useState<SceneName>('idle')
  // Now and then he does something on his own.
  useEffect(() => {
    if (!wide || s.hideChip) return
    const t = setInterval(() => setScene((x) => (x === 'idle' && Math.random() < 0.5 ? (['wave', 'flex', 'spin', 'catch'] as const)[Math.floor(Math.random() * 4)]! : 'idle')), 9000)
    return () => clearInterval(t)
  }, [wide, s.hideChip])
  if (!wide || s.hideChip || loc.pathname === '/scan') return null
  const hide = () => {
    const set = (v: boolean) => {
      qc.setQueryData<Me>(['me'], (m) => m && { ...m, person: { ...m.person, settings: { ...m.person.settings, hideChip: v } } })
      void patch(`/api/people/${me.person.id}`, { settings: { hideChip: v } }).catch(() => {})
    }
    set(true)
    toast('Chip is hiding.', { label: 'Bring him back', run: () => set(false) })
  }
  return (
    <AnimatePresence>
      <motion.div initial={{ y: 220 }} animate={{ y: 0 }} transition={spring.soft} className="group pointer-events-none fixed right-3 bottom-0 z-20">
        <Button small look="plain" onClick={hide} className="pointer-events-auto absolute -top-6 right-6 min-h-9 text-[13px] opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
          Hide
        </Button>
        <Chip scene={scene} size={150} onDone={() => setScene('idle')} className="pointer-events-auto" />
      </motion.div>
    </AnimatePresence>
  )
}
function useWide() {
  const q = '(min-width: 1440px)'
  const [v, setV] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const on = () => setV(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return v
}
