import { and, eq, sql } from 'drizzle-orm'
import type { Access, Goals, Person } from '../../shared/types.ts'
import { DEFAULT_SETTINGS } from '../../shared/types.ts'
import { isProtected } from '../../shared/goals.ts'
import { todayIn } from '../../shared/dates.ts'
import { db, schema as s } from '../db/index.ts'
import type { AuthUser } from './auth.ts'
import { forbidden, notFound } from './errors.ts'

export type PersonRow = typeof s.people.$inferSelect
export type GoalsRow = typeof s.goals.$inferSelect

/**
 * The one place that decides who can see a person.
 * Strangers get "not found", so they cannot even learn that the person exists.
 */
export async function getAccess(auth: AuthUser, personId: string): Promise<{ person: PersonRow; access: Access }> {
  const [person] = await db.select().from(s.people).where(eq(s.people.id, personId))
  if (!person) throw notFound('That person')
  if (person.userId === auth.id || person.managedBy === auth.id)
    return { person, access: { manage: true, log: true, diary: true, weight: true, notes: true } }
  if (!(await inSameFamily(auth.personId, personId))) throw notFound('That person')
  return {
    person,
    access: {
      manage: false,
      log: person.familyCanLog && person.shareDiary,
      diary: person.shareDiary,
      weight: person.shareWeight,
      notes: person.shareNotes && person.shareDiary,
    },
  }
}

export async function inSameFamily(a: string, b: string): Promise<boolean> {
  const r = await db.execute(
    sql`select 1 from family_members x join family_members y on y.family_id = x.family_id where x.person_id = ${a} and y.person_id = ${b} limit 1`,
  )
  return r.rows.length > 0
}

export async function requireManage(auth: AuthUser, personId: string) {
  const a = await getAccess(auth, personId)
  if (!a.access.manage) throw forbidden()
  return a
}
export async function requireLog(auth: AuthUser, personId: string) {
  const a = await getAccess(auth, personId)
  if (!a.access.log) throw forbidden('This person has not let family log for them.')
  return a
}

export async function requireFamily(auth: AuthUser, familyId: string) {
  const [f] = await db
    .select({ id: s.families.id, name: s.families.name, ownerId: s.families.ownerId })
    .from(s.families)
    .innerJoin(s.familyMembers, and(eq(s.familyMembers.familyId, s.families.id), eq(s.familyMembers.personId, auth.personId)))
    .where(eq(s.families.id, familyId))
  if (!f) throw notFound('That family')
  return { ...f, isOwner: f.ownerId === auth.id }
}

/** The link changes with every new picture, so a phone can keep the one it has. */
export const personPhotoUrl = (p: Pick<PersonRow, 'id' | 'photoAt'>) => (p.photoAt ? `/api/people/${p.id}/photo?v=${p.photoAt.getTime().toString(36)}` : null)
export function toPerson(p: PersonRow, auth: AuthUser): Person {
  return {
    id: p.id,
    name: p.name,
    color: p.color,
    photo: personPhotoUrl(p),
    timeZone: p.timeZone,
    settings: { ...DEFAULT_SETTINGS, ...p.settings },
    shareWeight: p.shareWeight,
    shareNotes: p.shareNotes,
    shareDiary: p.shareDiary,
    familyCanLog: p.familyCanLog,
    managed: p.managedBy !== null,
    mine: p.userId === auth.id,
  }
}

export async function loadGoals(personId: string): Promise<GoalsRow> {
  const [g] = await db.select().from(s.goals).where(eq(s.goals.personId, personId))
  if (g) return g
  const [made] = await db.insert(s.goals).values({ personId }).onConflictDoNothing().returning()
  if (made) return made
  return (await db.select().from(s.goals).where(eq(s.goals.personId, personId)))[0]!
}

/** What a viewer may see of someone's goals. Body details never go to family. */
export function viewGoals(g: GoalsRow, person: PersonRow, access: Access): { goals: Goals; protected: boolean } {
  const prot = isProtected(g, todayIn(person.timeZone))
  const { personId: _p, ...rest } = g
  const goals = rest as Goals
  if (prot) {
    goals.goal = 'maintain'
    goals.targetWeightKg = null
    goals.targetDate = null
    goals.dailyCalories = null
    goals.dailyPoints = null
    goals.weeklyExtraPoints = 0
    // Steps and sleep are fine for everyone. Burning calories is not a goal for kids.
    goals.moveGoals = { ...goals.moveGoals, active: null, extra: 'off' }
  } else if (goals.dailyCalories === null) {
    // "Calories at least" used to be saved with the nutrients, where the home page did not see it.
    const cal = goals.nutrientGoals.find((n) => n.key === 'calories' && n.amount >= 500 && n.amount <= 10000)
    if (cal) {
      goals.dailyCalories = Math.round(cal.amount)
      goals.nutrientGoals = goals.nutrientGoals.filter((n) => n !== cal)
    }
  }
  if (!access.manage) {
    goals.moveGoals = {}
    goals.birthDate = null
    goals.heightCm = null
    goals.sex = null
    goals.pregnant = false
    goals.stage = null
    if (!access.weight) {
      goals.targetWeightKg = null
      goals.targetDate = null
      goals.goal = 'maintain'
    }
  }
  return { goals, protected: access.manage && prot }
}
