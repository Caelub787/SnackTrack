import { mkdirSync } from 'node:fs'
import { CRACKERS, entries, expect, signUp, test } from './help.ts'
import { upcFilm } from './barcode.ts'

const film = `test-results-camera/upc-${process.pid}.y4m`
mkdirSync('test-results-camera', { recursive: true })
upcFilm(CRACKERS, film)
test.use({ permissions: ['camera'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${film}`] } })

test('the camera reads a barcode and it is logged with one tap', async ({ page }) => {
  await signUp(page)
  await page.goto('/scan')
  await expect(page.getByRole('heading', { name: 'Test Cheese Crackers' })).toBeVisible({ timeout: 20_000 })
  // The camera light has to go off after a scan.
  await expect(page.locator('video')).toHaveCount(0)
  await page.locator('[data-log]').click()
  await expect(entries(page)).toHaveCount(1)
})
