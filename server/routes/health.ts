import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { isProtected } from '../../shared/goals.ts'
import { HEALTH_KEYS, type HealthDay, type HealthReport } from '../../shared/health.ts'
import { HEALTH_SHARE } from '../../shared/sharing.ts'
import type { Access } from '../../shared/types.ts'
import { todayIn } from '../../shared/dates.ts'
import { disconnect, finish, readHealth, readState, requireGoogle, startUrl } from '../health/google.ts'
import { getAccess, loadGoals, requireManage } from '../lib/access.ts'
import { requireUser } from '../lib/auth.ts'
import { forbidden } from '../lib/errors.ts'
import { limit } from '../lib/limits.ts'
import { parse, uuid } from '../lib/validate.ts'

const idParam = z.object({ id: uuid })

/** Only the person, or whoever looks after them, can use any of this. Family never can. */
function forFamily(r: HealthReport, access: Access, today: string): HealthReport {
  const see = HEALTH_KEYS.filter((k) => k !== 'weightKg' && access[HEALTH_SHARE[k]])
  const empty = Object.fromEntries(HEALTH_KEYS.map((k) => [k, null]))
  const days = r.days.filter((d) => access.past || d.date === today)
  return {
    // Connecting again is for the person to do, so family just sees nothing.
    state: r.state === 'on' ? 'on' : 'off',
    days: days.map((d) => ({ ...empty, date: d.date, ...Object.fromEntries(see.map((k) => [k, d[k]])) }) as HealthDay),
    failed: r.failed.filter((k) => see.includes(k)),
    notShared: r.notShared.filter((k) => see.includes(k)),
    hideWeight: true,
    workouts: access.move ? (r.workouts?.filter((w) => access.past || w.date === today) ?? null) : [],
  }
}

export async function healthRoutes(app: FastifyInstance) {
  app.get('/api/people/:id/health', async (req) => {
    const u = requireUser(req)
    requireGoogle()
    const { fresh, as } = parse(z.object({ fresh: z.literal('1').optional(), as: z.literal('family').optional() }), req.query)
    const { person, access } = await getAccess(u, parse(idParam, req.params).id, as === 'family')
    if (!access.manage) {
      // Family gets only the kinds that the person turned on, and can never start a fresh read.
      if (!access.move && !access.sleep && !access.heart) throw forbidden(`${person.name} keeps their health numbers private.`)
      const today = todayIn(person.timeZone)
      return forFamily(await readHealth(person.id, today, isProtected(await loadGoals(person.id), today), false), access, today)
    }
    if (fresh) limit(`health:${u.id}`, 20, 10 * 6e4)
    const today = todayIn(person.timeZone)
    return readHealth(person.id, today, isProtected(await loadGoals(person.id), today), !!fresh)
  })

  app.post('/api/people/:id/health/connect', async (req) => {
    const u = requireUser(req)
    requireGoogle()
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    limit(`healthlink:${u.id}`, 20, 10 * 6e4)
    return { url: startUrl(u.sessionId, person.id) }
  })

  app.delete('/api/people/:id/health', async (req) => {
    const u = requireUser(req)
    const { person } = await requireManage(u, parse(idParam, req.params).id)
    await disconnect([person.id])
    return { ok: true }
  })

  /** Google sends the person back here. */
  app.get('/api/google/callback', async (req, reply) => {
    const back = (problem: string | null) => reply.redirect(`/health?${problem ? `problem=${problem}` : 'connected=1'}`)
    const q = z.object({ code: z.string().max(2000).optional(), state: z.string().max(400).optional(), error: z.string().max(200).optional() }).safeParse(req.query).data
    if (!req.auth) return back('signed_out')
    limit(`healthlink:${req.auth.id}`, 20, 10 * 6e4)
    requireGoogle()
    const personId = q?.state ? readState(req.auth.sessionId, q.state) : null
    if (!personId) return back('expired')
    if (q!.error || !q!.code) return back('denied')
    const { person } = await requireManage(req.auth, personId)
    return back(await finish(person.id, q!.code))
  })
}
