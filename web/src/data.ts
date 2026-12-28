import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useSyncExternalStore } from 'react'
import { MEALS, type Meal } from '@shared/config.ts'
import { addDays, todayIn } from '@shared/dates.ts'
import { type Amount, emptyNutrients, type Food, type FoodData, type Nutrients, nutrientsFor } from '@shared/nutrition.ts'
import { calcPoints } from '@shared/points.ts'
import { type Day, DEFAULT_SETTINGS, type Entry, type FamilyDetail, type FoodView, type Me, type Person, type PersonSettings, type Recipe } from '@shared/types.ts'
import type { Share } from '@shared/sharing.ts'
import { ApiError, errorText, get, newId, patch, setCsrf } from './api.ts'
import { setFun } from './fun.ts'
import { kv } from './kv.ts'
import { enqueue, usePending, withPending } from './offline.ts'
import { setSound } from './sound.ts'
import { toast } from './ui.tsx'

export const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      gcTime: 30 * 60_000,
      networkMode: 'always',
      refetchOnWindowFocus: true,
      // The server may be waking up, so trouble reaching it gets a few more tries.
      retry: (n, e) => e instanceof ApiError && e.offline && navigator.onLine !== false && n < 4,
      retryDelay: (n) => 1200 * 2 ** n,
    },
    mutations: { networkMode: 'always' },
  },
})

/* ---------- a copy on the phone, so the diary can be read offline ---------- */
const KEEP: Record<string, number> = { me: 1, day: 8, foods: 6, recipes: 1, family: 4, goals: 4, zero: 3, food: 30, plan: 2, groceries: 2 }
let saveTimer: ReturnType<typeof setTimeout> | undefined
export async function hydrate() {
  const saved = (await kv.get<{ key: unknown[]; data: unknown; at: number }[]>('cache')) ?? []
  for (const s of saved) if (!qc.getQueryData(s.key)) qc.setQueryData(s.key, s.data, { updatedAt: 1 })
  const me = qc.getQueryData<Me>(['me'])
  if (me) setCsrf(me.csrf)
  qc.getQueryCache().subscribe((e) => {
    if (e.type !== 'updated' || e.action.type !== 'success') return
    saveTimer ??= setTimeout(saveNow, 300)
  })
  // Closing the app right after a change must not lose it.
  window.addEventListener('pagehide', () => saveTimer && saveNow())
}
function saveNow() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  if (!qc.getQueryData(['me'])) return
  const count: Record<string, number> = {}
  const out = qc
    .getQueryCache()
    .getAll()
    .filter((q) => q.state.data !== undefined && q.state.data !== null && String(q.queryKey[0]) in KEEP)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .filter((q) => (count[String(q.queryKey[0])] = (count[String(q.queryKey[0])] ?? 0) + 1) <= KEEP[String(q.queryKey[0])]!)
    .map((q) => ({ key: q.queryKey, data: q.state.data, at: q.state.dataUpdatedAt }))
  void kv.set('cache', out)
}
/** Takes everything private off this phone. Entries that were not sent yet stay in the queue. */
export async function forget() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  // The "me" question may be waiting for its answer right now, so it is kept and only emptied.
  qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
  qc.setQueryData(['me'], null)
  target.set({})
  localStorage.removeItem('who')
  await kv.del('cache')
}

/* ---------- who is using it ---------- */
export const useMeQuery = () =>
  useQuery<Me | null>({
    queryKey: ['me'],
    staleTime: 60_000,
    queryFn: async () => {
      try {
        const me = await get<Me>('/api/me')
        setCsrf(me.csrf)
        return me
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
  })
export const useMe = () => useMeQuery().data!

function store<T>(value: T) {
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set: (v: T) => {
      value = v
      subs.forEach((f) => f())
    },
    use: () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => value),
  }
}
const who = store<string | null>(typeof localStorage === 'undefined' ? null : localStorage.getItem('who'))
export const setWho = (id: string) => {
  localStorage.setItem('who', id)
  target.set({})
  who.set(id)
}
/** The profile in use: the person's own, or one that they look after. */
export function useActive(): Person {
  const me = useMe()
  const id = who.use()
  return me.managed.find((p) => p.id === id) ?? me.person
}
type PersonChange = Partial<Omit<Person, 'settings' | 'share'>> & { settings?: Partial<PersonSettings>; share?: Partial<Share> }
/** Changes show right away. If the server says no, only that change goes back. */
export async function savePerson(p: Person, change: PersonChange) {
  const now = [qc.getQueryData<Me>(['me'])!].flatMap((m) => [m.person, ...m.managed]).find((x) => x.id === p.id) ?? p
  const pick = <T extends object>(from: T, keys: object | undefined) => Object.fromEntries(Object.keys(keys ?? {}).map((k) => [k, from[k as keyof T]]))
  const before = { ...pick(now, change), settings: pick(now.settings, change.settings), share: pick(now.share, change.share) } as PersonChange
  const show = (c: PersonChange) => {
    const edit = (x: Person): Person => (x.id === p.id ? { ...x, ...c, settings: { ...x.settings, ...c.settings }, share: { ...x.share, ...c.share } } : x)
    qc.setQueryData<Me>(['me'], (m) => m && { ...m, person: edit(m.person), managed: m.managed.map(edit) })
  }
  show(change)
  try {
    await patch(`/api/people/${p.id}`, change)
    void qc.invalidateQueries({ queryKey: ['family'] })
    void qc.invalidateQueries({ queryKey: ['preview'] })
  } catch (e) {
    show(before)
    toast(errorText(e))
  }
}

export const usePeople = (): Person[] => {
  const me = useMe()
  return [me.person, ...me.managed]
}

/* ---------- where the next food goes ---------- */
export interface Target {
  personId?: string
  name?: string
  date?: string
  meal?: Meal
}
export const target = store<Target>({})
export const mealNow = (timeZone: string): Meal => {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(new Date()))
  return h >= 4 && h < 11 ? 'breakfast' : h >= 11 && h < 15 ? 'lunch' : h >= 17 && h < 21 ? 'dinner' : 'snacks'
}
export function useTarget() {
  const p = useActive()
  const t = target.use()
  const today = todayIn(p.timeZone)
  return {
    personId: t.personId ?? p.id,
    name: t.name ?? p.name,
    other: !!t.personId && t.personId !== p.id,
    today,
    date: t.date ?? today,
    meal: t.meal ?? mealNow(p.timeZone),
    chosen: !!t.meal,
  }
}
export const mealName = (m: Meal) => m[0]!.toUpperCase() + m.slice(1)
export { MEALS }

/* ---------- settings ---------- */
const LOCAL: PersonSettings = { ...DEFAULT_SETTINGS, ...(() => {
  try {
    return JSON.parse(localStorage.getItem('look') ?? '{}')
  } catch {
    return {}
  }
})() }
export function useSettings(): PersonSettings & { points: boolean; calories: boolean } {
  const { data: me } = useMeQuery()
  const mine = me?.person.settings
  return useMemo(() => {
    const s = mine ? { ...DEFAULT_SETTINGS, ...mine } : LOCAL
    return { ...s, points: s.show !== 'calories', calories: s.show !== 'points' }
  }, [mine])
}
const dark = matchMedia('(prefers-color-scheme: dark)')
let look: PersonSettings = LOCAL
export function applyLook(s: PersonSettings = look) {
  look = s
  localStorage.setItem('look', JSON.stringify({ theme: s.theme, fun: s.fun, sound: s.sound }))
  const theme = s.theme === 'system' ? (dark.matches ? 'dark' : 'light') : s.theme
  document.documentElement.dataset.theme = theme
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => m.setAttribute('content', theme === 'dark' ? '#191026' : '#fff8ec'))
  setFun(s.fun)
  document.documentElement.dataset.fun = s.fun
  setSound(s.sound)
}
dark.addEventListener('change', () => applyLook())

/* ---------- questions the screens ask ---------- */
export function useDay(personId: string, date: string, preview?: boolean) {
  const jobs = usePending()
  const q = useQuery<Day>({ queryKey: [preview ? 'preview' : 'day', personId, date], queryFn: () => get(`/api/people/${personId}/day/${date}${preview ? '?as=family' : ''}`) })
  const unreachable = q.error instanceof ApiError && q.error.offline
  const data = useMemo(() => {
    if (preview) return q.data
    const day = q.data ?? (unreachable ? blankDay(personId, date) : undefined)
    return day && withPending(day, jobs)
  }, [q.data, jobs, unreachable, personId, date, preview])
  return { ...q, data }
}
/** With no connection, a day this phone never loaded opens empty, using the goals from the newest saved day. */
function blankDay(personId: string, date: string): Day | undefined {
  const saved = qc.getQueriesData<Day>({ queryKey: ['day', personId] }).flatMap(([, d]) => d ?? [])
  const near = saved.sort((a, b) => b.date.localeCompare(a.date))[0]
  if (!near?.access.log) return undefined
  return { ...near, date, today: todayIn(deviceZone()), entries: [], plan: [], waterMl: 0, note: null, weightKg: null, weekExtraUsed: 0, unloaded: true }
}
/** Gets today ready in the background, so it opens at once and is there without a connection. */
export const warmToday = (p: Person) => {
  const date = todayIn(p.timeZone)
  return qc.prefetchQuery({ queryKey: ['day', p.id, date], queryFn: () => get(`/api/people/${p.id}/day/${date}`) })
}
export type ListKind = 'recent' | 'favorites' | 'mine' | 'shared'
export const useFoodList = (kind: ListKind, personId: string, enabled = true) =>
  useQuery<{ foods: Food[] }>({ queryKey: ['foods', kind, personId], enabled, queryFn: () => get(`/api/foods/list?kind=${kind}&personId=${personId}`) })
export const useRecipes = () => useQuery<Recipe[]>({ queryKey: ['recipes'], queryFn: () => get('/api/recipes') })
export const useFamily = (id: string | undefined) =>
  useQuery<FamilyDetail>({ queryKey: ['family', id], enabled: !!id, queryFn: () => get(`/api/families/${id}`) })
export const useZero = (personId: string) =>
  useQuery<{ ref: string; name: string; zero: boolean }[]>({ queryKey: ['zero', personId], staleTime: 300_000, queryFn: () => get(`/api/people/${personId}/zero`) })
export function useZeroMap() {
  const { data } = useZero(useActive().id)
  return useMemo(() => {
    const m = new Map((data ?? []).map((z) => [z.ref, z.zero]))
    return (f: Pick<Food, 'ref' | 'zeroDefault'>) => m.get(f.ref) ?? f.zeroDefault
  }, [data])
}

/** Foods already on screen, so a product page can open without waiting. */
const seen = new Map<string, Food>()
export const remember = (f: Food) => void seen.set(f.ref, f)
export const recall = (ref: string) => seen.get(ref)
/** Forms pass `newest`, then wait for `isFetchedAfterMount`, so they never save over newer data with the phone's old copy. */
export const useFood = (ref: string, personId: string, newest = false) =>
  useQuery<FoodView>({ queryKey: ['food', ref, personId], queryFn: () => get(`/api/foods/${encodeURIComponent(ref)}?personId=${personId}`), refetchOnMount: newest ? 'always' : true })
/** Looks through what is saved on the phone. Used when there is no connection. */
export function findSavedByBarcode(gtin: string): Food | undefined {
  for (const [, d] of qc.getQueriesData<{ foods: Food[] }>({ queryKey: ['foods'] })) {
    const f = d?.foods.find((x) => x.gtin === gtin)
    if (f) return f
  }
  return qc.getQueriesData<FoodView>({ queryKey: ['food'] }).find(([, v]) => v?.food.gtin === gtin)?.[1]?.food
}

/* ---------- logging ---------- */
export interface NewEntry {
  name: string
  brand?: string | null
  ref?: string | null
  food?: FoodData | Food | null
  amount?: Amount | null
  nutrients?: Nutrients
  pointsMode?: Entry['pointsMode']
  points?: number | null
  planId?: string | null
}
export function pointsOf(n: Nutrients | null, zero: boolean): number | null {
  if (zero) return 0
  if (!n) return null
  const r = calcPoints(n)
  return r.ok ? r.points : null
}
/** Saves to the queue. It shows right away and is sent as soon as the server answers. */
export function logEntries(to: { personId: string; date: string; meal: Meal }, items: NewEntry[]): string[] {
  const made = items.map((i) => {
    const food = i.food
      ? { name: i.food.name, brand: i.food.brand, basis: i.food.basis, servingSize: i.food.servingSize, servingUnit: i.food.servingUnit, household: i.food.household, nutrients: i.food.nutrients }
      : null
    const nutrients = (food && i.amount ? nutrientsFor(food as FoodData, i.amount) : i.nutrients) ?? emptyNutrients()
    const pointsMode = i.pointsMode ?? 'auto'
    const entry: Entry = {
      id: newId(),
      date: to.date,
      meal: to.meal,
      name: i.name,
      brand: i.brand ?? null,
      ref: i.ref ?? null,
      amount: i.amount ?? null,
      food,
      nutrients,
      pointsMode,
      points: pointsMode === 'manual' ? (i.points ?? null) : pointsOf(nutrients, pointsMode === 'zero'),
      createdAt: new Date().toISOString(),
      planId: i.planId ?? null,
    }
    return entry
  })
  queueEntries(to.personId, made)
  return made.map((e) => e.id)
}
export function queueEntries(personId: string, entries: Entry[]) {
  enqueue({
    id: newId(),
    personId,
    date: entries[0]!.date,
    kind: 'entries',
    entries,
    body: { entries: entries.map(({ createdAt: _c, pending: _p, ...e }) => e) },
  })
}
export function addWater(personId: string, date: string, ml: number) {
  const id = newId()
  enqueue({ id, personId, date, kind: 'water', ml, body: { id, date, ml } })
}
export function useRefresh() {
  const c = useQueryClient()
  return (...keys: string[]) => Promise.all(keys.map((k) => c.invalidateQueries({ queryKey: [k] })))
}

/* ---------- units ---------- */
export const waterText = (ml: number, units: 'us' | 'metric') => (units === 'us' ? `${Math.round(ml / 29.5735)} fl oz` : ml >= 1000 ? `${Math.round(ml / 10) / 100} L` : `${ml} ml`)
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export { addDays, todayIn }
