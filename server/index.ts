import { buildApp } from './app.ts'
import { pool } from './db/index.ts'
import { env } from './env.ts'

const app = await buildApp()
await app.listen({ port: env.port, host: '0.0.0.0' })
console.log(`Ready on port ${env.port}`)

for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, async () => {
    await app.close()
    await pool.end()
    process.exit(0)
  })
