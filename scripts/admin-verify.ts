/** Confirms an email from your own computer. Use this when Brevo is not set up. */
import { eq } from 'drizzle-orm'

const email = process.argv[2]?.trim().toLowerCase()
if (!email || !process.env.DATABASE_URL) {
  console.error('Use it like this: npm run admin:verify -- you@example.com   (DATABASE_URL must be set)')
  process.exit(1)
}
const { db, pool, schema: s } = await import('../server/db/index.ts')
const { markVerified } = await import('../server/lib/auth.ts')
const [u] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email))
if (!u) console.error('No account uses that email. Sign up in the app first.')
else {
  await markVerified(u.id)
  const [now] = await db.select({ admin: s.users.isAdmin }).from(s.users).where(eq(s.users.id, u.id))
  console.log(`Email confirmed.${now!.admin ? ' This account is the admin.' : ' This is not the admin account. ADMIN_EMAIL in .env decides who the admin is.'}`)
}
await pool.end()
