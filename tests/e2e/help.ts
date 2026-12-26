import { expect, type Page, test as base } from '@playwright/test'

export const CRACKERS = '012345678905'
export { expect }
/** Fails a test when the page logs an error or crashes. */
export const test = base.extend<{ noErrors: void }>({
  // Each test is its own visitor, so they do not share a request limit.
  // eslint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, use) => use({ 'cf-connecting-ip': crypto.randomUUID() }),
  noErrors: [
    async ({ page }, use) => {
      const bad: string[] = []
      page.on('pageerror', (e) => bad.push(e.message))
      page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && bad.push(m.text()))
      await use()
      expect(bad).toEqual([])
    },
    { auto: true },
  ],
})
export async function signUp(page: Page, name = 'Robin', email = `${crypto.randomUUID()}@example.com`) {
  await page.goto('/signup')
  await page.getByLabel('First name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct horse')
  await page.getByRole('button', { name: 'Start snacking' }).click()
  await expect(page.getByRole('heading', { name: `Hi ${name}!` })).toBeVisible()
  return email
}
export async function setFun(page: Page, fun: 'Full' | 'Calm' | 'Off') {
  await page.goto('/settings')
  const pick = page.getByRole('radio', { name: fun, exact: true })
  if ((await pick.getAttribute('aria-checked')) === 'true') return
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/api/people/'))
  await pick.click()
  expect((await saved).ok()).toBe(true)
}
export const entries = (page: Page) => page.locator('[data-entry]')
/** A new UPC that no other test uses, with a right check digit. */
export function newCode() {
  const d = `2${Array.from({ length: 10 }, () => Math.floor(Math.random() * 10)).join('')}`
  const sum = [...d].reduce((t, c, i) => t + Number(c) * (i % 2 ? 1 : 3), 0)
  return d + ((10 - (sum % 10)) % 10)
}
