import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.E2E_PORT ?? 4173)
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  expect: { timeout: 8000 },
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${port}`, trace: 'off', locale: 'en-US', timezoneId: 'America/New_York' },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    { name: 'computer', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: { command: 'npx tsx tests/e2e/server.ts', url: `http://localhost:${port}/api/health`, reuseExistingServer: !process.env.CI, timeout: 60_000 },
})
