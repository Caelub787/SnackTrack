import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { env } from '../env.ts'
import * as schema from './schema.ts'

// Idle connections close after 10 seconds so Neon can go to sleep.
export const pool = new pg.Pool({ connectionString: env.databaseUrl, max: 6, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000 })
pool.on('error', () => {
  // Neon closes idle connections when it sleeps. The pool opens a new one next time.
})
export const db = drizzle(pool, { schema })
export type Db = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]
export { schema }
