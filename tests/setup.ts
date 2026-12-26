import pg from 'pg'
import { runMigrations } from '../server/db/migrate.ts'

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5544/snacktrack_test'
  if (!/test/.test(new URL(url).pathname)) throw new Error('TEST_DATABASE_URL must have "test" in the database name, because it gets wiped.')
  const c = new pg.Client(url)
  await c.connect()
  await c.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public')
  await c.end()
  await runMigrations(url)
}
