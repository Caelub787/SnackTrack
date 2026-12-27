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

test.describe('on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' })
  test('the camera is asked for once, not on every scan', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as any
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      w.streams = []
      navigator.mediaDevices.getUserMedia = async (c) => {
        const s = await real(c)
        w.streams.push(s)
        return s
      }
    })
    const state = () => page.evaluate(() => (window as any).streams.map((s: MediaStream) => [s.getVideoTracks()[0]!.readyState, s.getVideoTracks()[0]!.enabled]))
    await signUp(page)
    const nav = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true })
    for (let i = 0; i < 2; i++) {
      await nav.getByRole('link', { name: 'Add' }).click()
      await page.locator('main').getByRole('link', { name: /^Scan/ }).click()
      await expect(page).toHaveURL(/\/food\//, { timeout: 20_000 })
      // Paused between scans, and still the same one.
      await expect.poll(state).toEqual([['live', false]])
    }
  })
})
