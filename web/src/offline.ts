import { useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import type { Day, Entry } from '@shared/types.ts'
import { api, ApiError } from './api.ts'
import { kv } from './kv.ts'

/**
 * New entries and water always go through this queue. They show up right away, are kept on the
 * phone, and are sent when the server answers. Each has its own id, so a resend never adds a copy.
 */
export interface Job {
  id: string
  userId: string
  personId: string
  date: string
  kind: 'entries' | 'water'
  body: any
  /** What to show while it waits. */
  entries?: Entry[]
  ml?: number
}
let jobs: Job[] = []
let userId: string | null = null
let client: QueryClient | null = null
let onProblem: (msg: string) => void = () => {}
let sending = false
let retry: ReturnType<typeof setTimeout> | undefined
let wait = 2000
const subs = new Set<() => void>()
const changed = () => {
  jobs = [...jobs]
  void kv.set('queue', jobs)
  subs.forEach((f) => f())
}

export const usePending = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => jobs)

export async function startQueue(qc: QueryClient, user: string, problem: (msg: string) => void) {
  client = qc
  userId = user
  onProblem = problem
  const saved = (await kv.get<Job[]>('queue')) ?? []
  const have = new Set(jobs.map((j) => j.id))
  jobs = [...saved.filter((j) => !have.has(j.id)), ...jobs]
  subs.forEach((f) => f())
  void flush()
}
export const stopQueue = () => (userId = null)

export function enqueue(job: Omit<Job, 'userId'>) {
  jobs.push({ ...job, userId: userId! })
  changed()
  void flush()
}
/** Takes back something that was not sent yet. Returns false if it already went out. */
export function unqueue(entryId: string): boolean {
  if (sending && jobs[0]?.entries?.some((e) => e.id === entryId)) return false
  const job = jobs.find((j) => j.entries?.some((e) => e.id === entryId))
  if (!job) return false
  job.entries = job.entries!.filter((e) => e.id !== entryId)
  job.body = { entries: job.body.entries.filter((e: any) => e.id !== entryId) }
  if (!job.entries.length) jobs = jobs.filter((j) => j !== job)
  changed()
  return true
}

export async function flush() {
  if (sending || !userId) return
  sending = true
  clearTimeout(retry)
  try {
    for (;;) {
      const job = jobs.find((j) => j.userId === userId)
      if (!job) break
      // The one being sent sits first, so "undo" knows not to touch it.
      jobs = [job, ...jobs.filter((j) => j !== job)]
      try {
        const r = await api('POST', `/api/people/${job.personId}/${job.kind}`, job.body)
        put(job, r)
        jobs = jobs.filter((j) => j !== job)
        wait = 2000
        changed()
        void client?.invalidateQueries({ queryKey: ['day', job.personId] })
        void client?.invalidateQueries({ queryKey: ['family'] })
        void client?.invalidateQueries({ queryKey: ['progress', job.personId] })
        void client?.invalidateQueries({ queryKey: ['foods', 'recent'] })
        if (job.entries?.some((e) => e.planId)) {
          void client?.invalidateQueries({ queryKey: ['plan', job.personId] })
          void client?.invalidateQueries({ queryKey: ['groceries', job.personId] })
        }
      } catch (e) {
        const err = e as ApiError
        if (err.status === 401) break
        if (err.offline || err.status === 429 || err.status >= 500) {
          // Try again soon, a little slower each time. Coming back online also starts it.
          retry = setTimeout(flush, wait)
          wait = Math.min(wait * 2, 60_000)
          break
        }
        jobs = jobs.filter((j) => j !== job)
        changed()
        onProblem(`${job.entries?.[0]?.name ?? 'Water'} could not be saved. ${err.message}`)
      }
    }
  } finally {
    sending = false
  }
}
/** Moves a sent entry into the loaded day, so it does not blink while the day reloads. */
function put(job: Job, r: any) {
  client?.setQueryData<Day>(['day', job.personId, job.date], (d) => {
    if (!d) return d
    if (job.kind === 'water') return { ...d, waterMl: Math.max(0, d.waterMl + job.ml!) }
    const have = new Set(d.entries.map((e) => e.id))
    return { ...d, entries: [...d.entries, ...(r.entries as Entry[]).filter((e) => !have.has(e.id))] }
  })
}
if (typeof window !== 'undefined') {
  const go = () => {
    wait = 2000
    void flush()
  }
  window.addEventListener('online', go)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && jobs.length && go())
}

/** The day as the person should see it, with unsent things added on top. */
export function withPending(day: Day, all: Job[]): Day {
  const mine = all.filter((j) => j.personId === day.person.id && j.date === day.date)
  if (!mine.length) return day
  const have = new Set(day.entries.map((e) => e.id))
  return {
    ...day,
    entries: [...day.entries, ...mine.flatMap((j) => j.entries ?? []).filter((e) => !have.has(e.id)).map((e) => ({ ...e, pending: true }))],
    waterMl: Math.max(0, day.waterMl + mine.reduce((t, j) => t + (j.ml ?? 0), 0)),
  }
}
