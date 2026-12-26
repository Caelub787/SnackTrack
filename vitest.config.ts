import { defineConfig } from 'vitest/config'

const url = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5544/snacktrack_test'
export default defineConfig({
  test: {
    include: ['tests/{unit,api}/**/*.test.ts'],
    globalSetup: './tests/setup.ts',
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      DATABASE_URL: url,
      SESSION_SECRET: 'test-secret-test-secret',
      APP_URL: 'http://localhost:3000',
      ADMIN_EMAIL: 'admin@example.com',
      CONTACT_EMAIL: 'contact@example.com',
      USDA_API_KEY: 'test-key',
      BREVO_API_KEY: 'test-key',
      EMAIL_FROM: 'app@example.com',
      // Port 9 refuses connections, so a test that forgets its stand in server cannot reach the real one.
      OFF_BASE_URL: 'http://127.0.0.1:9',
      USDA_BASE_URL: 'http://127.0.0.1:9',
      BREVO_BASE_URL: 'http://127.0.0.1:9',
    },
  },
})
