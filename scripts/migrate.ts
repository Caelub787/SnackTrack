import { runMigrations } from '../server/db/migrate.ts'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.')
  process.exit(1)
}
await runMigrations(url)
console.log('Database is up to date.')
