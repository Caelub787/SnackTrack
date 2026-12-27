import { randomBytes } from 'node:crypto'

const isProd = process.env.NODE_ENV === 'production'
function need(name: string): string {
  const v = process.env[name]?.trim()
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`)
  return v
}
const opt = (name: string) => process.env[name]?.trim() || null
/** Takes off things that are easy to copy by mistake along with a key. */
export const cleanKey = (v: string | null) => v?.replace(/^(authorization:\s*)?(bearer\s+)?/i, '').replace(/["'`\s]/g, '') || null

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: need('DATABASE_URL'),
  sessionSecret: isProd ? need('SESSION_SECRET') : (opt('SESSION_SECRET') ?? randomBytes(32).toString('hex')),
  appUrl: (opt('APP_URL') ?? opt('RENDER_EXTERNAL_URL') ?? 'http://localhost:5173').replace(/\/+$/, ''),
  adminEmail: opt('ADMIN_EMAIL')?.toLowerCase() ?? null,
  contactEmail: opt('CONTACT_EMAIL'),
  usdaKey: opt('USDA_API_KEY'),
  brevoKey: opt('BREVO_API_KEY'),
  emailFrom: opt('EMAIL_FROM'),
  aiAccount: cleanKey(opt('CLOUDFLARE_ACCOUNT_ID')),
  aiToken: cleanKey(opt('CLOUDFLARE_API_TOKEN')),
  googleId: cleanKey(opt('GOOGLE_CLIENT_ID')),
  googleSecret: cleanKey(opt('GOOGLE_CLIENT_SECRET')),
  /** Only tests change these. */
  offUrl: opt('OFF_BASE_URL') ?? 'https://world.openfoodfacts.org',
  usdaUrl: opt('USDA_BASE_URL') ?? 'https://api.nal.usda.gov/fdc/v1',
  brevoUrl: opt('BREVO_BASE_URL') ?? 'https://api.brevo.com/v3',
  aiUrl: opt('AI_BASE_URL') ?? 'https://api.cloudflare.com/client/v4',
  googleAuthUrl: opt('GOOGLE_AUTH_URL') ?? 'https://accounts.google.com/o/oauth2/v2/auth',
  googleTokenUrl: opt('GOOGLE_TOKEN_URL') ?? 'https://oauth2.googleapis.com',
  googleHealthUrl: opt('GOOGLE_HEALTH_URL') ?? 'https://health.googleapis.com',
}
export const emailReady = () => !!(env.brevoKey && env.emailFrom)
export const aiReady = () => !!(env.aiAccount && env.aiToken)
export const googleReady = () => !!(env.googleId && env.googleSecret)
