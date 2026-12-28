import { execFileSync } from 'node:child_process'
import { CRACKERS, entries, expect, newCode, setFun, signUp, test } from './help.ts'
import { upcSvg } from './barcode.ts'

for (const fun of ['Full', 'Calm', 'Off'] as const)
  test.describe(`Fun level ${fun}`, () => {
    test('search, log, change, delete, and undo', async ({ page }) => {
      await signUp(page)
      await setFun(page, fun)
      await page.goto('/search')
      await page.getByPlaceholder(/./).first().fill('crackers')
      await page.locator('[data-food]').filter({ hasText: 'Test Cheese Crackers' }).getByRole('link').click()
      await expect(page.getByRole('heading', { name: 'Test Cheese Crackers' })).toBeVisible()
      await expect(page.getByText('140 calories').first()).toBeVisible()
      await expect(page.getByText('not listed').first()).toBeVisible()
      await page.locator('[data-log]').click()
      // Another tap right away has to work, even while Chip is catching the food.
      await page.getByRole('button', { name: 'Add 8 fl oz of water' }).click({ timeout: 1500 })
      await expect(entries(page)).toHaveCount(1)
      await expect(page.getByText('8 fl oz of')).toBeVisible()
      // Any other cup size can be typed, and it stays as a button.
      await page.getByRole('button', { name: 'Other' }).click()
      await page.getByLabel('Fluid ounces').fill('27')
      await page.getByRole('button', { name: 'Add it' }).click()
      await expect(page.getByText('35 fl oz of')).toBeVisible()
      await page.getByRole('button', { name: 'Add 27 fl oz of water' }).click()
      await expect(page.getByText('62 fl oz of')).toBeVisible()
      await page.getByRole('button', { name: 'Take away 27 fl oz of water' }).click()
      await expect(page.getByText('35 fl oz of')).toBeVisible()

      await entries(page).getByRole('button').first().click()
      await page.getByRole('dialog').getByRole('button', { name: '2', exact: true }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
      await expect(entries(page)).toContainText('280 calories')

      await entries(page).getByRole('button').first().click()
      await page.getByRole('dialog').getByRole('button', { name: /Remove/ }).click()
      await expect(entries(page)).toHaveCount(0)
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(entries(page)).toHaveCount(1)
      await page.reload()
      await expect(entries(page)).toHaveCount(1)
      await expect(entries(page)).toContainText('280 calories')
    })

    test('scan by number takes 3 taps or less to log', async ({ page }) => {
      await signUp(page)
      await setFun(page, fun)
      await page.goto('/scan')
      await page.getByLabel('Type the numbers under the barcode').fill(CRACKERS)
      await page.getByRole('button', { name: 'Find', exact: true }).click()
      await page.locator('[data-log]').click()
      await expect(entries(page)).toHaveCount(1)
    })

    test('an unknown barcode can be added, logged, and found again', async ({ page }) => {
      const code = newCode()
      await signUp(page)
      await setFun(page, fun)
      await page.goto('/scan')
      await page.getByLabel('Type the numbers under the barcode').fill(code)
      await page.getByRole('button', { name: 'Find', exact: true }).click()
      await page.getByRole('link', { name: 'Add this product' }).click()
      await expect(page.getByLabel('Barcode', { exact: true })).toHaveValue(code)
      await page.getByLabel('Name', { exact: true }).fill('Corner Store Cookies')
      await page.getByLabel('Calories', { exact: true }).fill('200')
      await page.getByLabel('Saturated Fat in grams').fill('3')
      await page.getByLabel('Total Sugars in grams').fill('14')
      await page.getByLabel('Protein in grams').fill('2')
      await page.getByRole('button', { name: /everyone/i }).click()
      await expect(page.getByRole('heading', { name: 'Corner Store Cookies' })).toBeVisible()
      await page.locator('[data-log]').click()
      await expect(entries(page)).toHaveCount(1)
      await page.goto('/scan')
      await page.getByLabel('Type the numbers under the barcode').fill(code)
      await page.getByRole('button', { name: 'Find', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Corner Store Cookies' })).toBeVisible()
    })

    test('quick add, recipe, and meal', async ({ page }) => {
      await signUp(page)
      await setFun(page, fun)
      await page.goto('/quick')
      await page.getByLabel('Points').first().fill('6')
      await page.getByRole('button', { name: /^Add to/ }).click()
      await expect(entries(page)).toHaveCount(1)

      for (const kind of ['Recipe', 'Meal']) {
        await page.goto('/recipes/new')
        await page.getByRole('radio', { name: kind }).click()
        await page.getByLabel('Name', { exact: true }).fill(`Test ${kind}`)
        for (const f of ['Crackers', 'Apples']) {
          await page.getByRole('button', { name: 'Add a food' }).click()
          await page.getByRole('dialog').getByPlaceholder(/./).fill(f)
          await page.getByRole('dialog').locator('[data-food]').filter({ hasText: f }).getByRole('button').first().click()
          await page.getByRole('button', { name: 'Done' }).click()
          await expect(page.getByRole('dialog')).toHaveCount(0)
        }
        await page.getByRole('button', { name: 'Save', exact: true }).click()
        await expect(page.getByRole('heading', { name: `Test ${kind}` })).toBeVisible()
        await page.getByRole('button', { name: /^Add to/ }).click()
        await expect(entries(page)).toHaveCount(kind === 'Recipe' ? 2 : 4)
      }
    })

    test('family, invite, and join', async ({ page, browser }) => {
      await signUp(page, 'Robin')
      await setFun(page, fun)
      await page.goto('/family')
      await page.getByLabel('Family name').fill('The Snackers')
      await page.getByRole('button', { name: 'Make it' }).click()
      await page.getByRole('button', { name: 'Invite people' }).click()
      await page.getByRole('button', { name: /Make an invite/ }).click()
      const code = (await page.locator('[data-code]').innerText()).trim()

      const two = await (await browser.newContext({ extraHTTPHeaders: { 'cf-connecting-ip': crypto.randomUUID() } })).newPage()
      await signUp(two, 'Alex')
      await two.goto(`/join/${code}`)
      await expect(two.getByText('Before you join')).toBeVisible()
      await two.getByRole('button', { name: /^Join/ }).click()
      await expect(two.getByText('Robin', { exact: true }).first()).toBeVisible()
      await two.getByText('Robin', { exact: true }).first().click()
      await expect(two.getByRole('heading', { name: /Robin/ })).toBeVisible()

      await page.reload()
      await expect(page.getByText('Alex', { exact: true }).first()).toBeVisible()

      // Robin picks what the family sees, and it changes for Alex right away.
      const card = two.getByRole('button', { name: /^R? ?Robin/ })
      await page.getByRole('button', { name: 'Pick what family can see' }).or(page.getByRole('link', { name: 'Pick what family can see' })).click()
      await page.getByRole('switch', { name: 'Water', exact: true }).click()
      await expect(page.getByRole('switch', { name: 'Water', exact: true })).toHaveAttribute('aria-checked', 'false')
      await two.reload()
      await expect(two.getByText('Robin keeps some things private.')).toBeVisible()
      await expect(two.locator('[data-water]')).toHaveCount(0)
      await page.getByRole('button', { name: 'Hide everything' }).click()
      await expect(page.getByText('Nothing is shared.')).toBeVisible()
      await expect(page.getByRole('switch', { name: 'Let my family log for me' })).toBeDisabled()
      await page.getByText('See what family sees').click()
      await expect(page.getByText('This is what family sees for you.')).toBeVisible()
      await expect(page.getByText('Robin keeps their day private.')).toBeVisible()
      await two.reload()
      await expect(two.getByText('Robin keeps their day private.')).toBeVisible()
      await two.goto('/family')
      await expect(card.getByText("Keeps today's numbers private")).toBeVisible()
      await two.context().close()
    })

    test('goals and an allergy warning', async ({ page }) => {
      await signUp(page)
      await setFun(page, fun)
      await page.goto('/goals')
      await page.getByLabel('Daily points').fill('30')
      await page.getByRole('button', { name: 'Milk' }).click()
      await page.getByRole('button', { name: 'Save goals' }).first().click()
      await expect(page.getByText('Goals saved.')).toBeVisible()
      await page.goto(`/food/usda:00${CRACKERS}`)
      await expect(page.getByText('Contains milk')).toBeVisible()
      await page.goto('/')
      await expect(page.getByText('of 30 points used')).toBeVisible()
    })
  })

test('a photo of a barcode is read', async ({ page }) => {
  await signUp(page)
  await page.goto('/about')
  const png = await page.evaluate(async (svg) => {
    const i = new Image()
    i.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
    await i.decode()
    const c = Object.assign(document.createElement('canvas'), { width: 600, height: 340 })
    c.getContext('2d')!.drawImage(i, 0, 0)
    return c.toDataURL('image/png').split(',')[1]!
  }, upcSvg(CRACKERS))
  await page.goto('/scan')
  await page.locator('input[type=file]').setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.getByRole('heading', { name: 'Test Cheese Crackers' })).toBeVisible()
})

test('a bad barcode is explained and an Open Food Facts product is credited', async ({ page }) => {
  await signUp(page)
  await page.goto('/scan')
  const box = page.getByLabel('Type the numbers under the barcode')
  await box.fill('012345678906')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await box.fill('4006381333931')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Test Cocoa Spread' })).toBeVisible()
  await expect(page.getByText(/Open Food Facts/).first()).toBeVisible()
})

test('a photo can be added, is shown in search, and can be removed', async ({ page }) => {
  await signUp(page)
  await page.goto('/food/usda:00049000006346')
  await expect(page.locator('[data-photo="none"]')).toBeVisible()
  // A big picture, the way a phone camera makes them. The app makes it small before sending.
  const big = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1600
    c.height = 2000
    const g = c.getContext('2d')!
    g.fillStyle = '#f2c14e'
    g.fillRect(0, 0, 1600, 2000)
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `hsl(${i * 37}, 70%, 50%)`
      g.fillRect((i * 97) % 1600, (i * 211) % 2000, 120, 90)
    }
    return c.toDataURL('image/png').split(',')[1]!
  })
  await page.locator('[data-photo="none"]').click()
  await page.locator('[data-pick-input="food"]').setInputFiles({ name: 'box.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') })
  await expect(page.getByText('Photo added')).toBeVisible()
  const img = page.locator('[data-photo="user"] img')
  await expect(img).toBeVisible()
  expect(await img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0 && i.naturalWidth <= 480)).toBe(true)
  await page.goto('/search?q=lemonade')
  await expect(page.locator('[data-food]').filter({ hasText: 'Test Lemonade' }).locator('img')).toBeVisible()
  // The diary shows it too.
  await page.goto('/food/usda:00049000006346')
  await Promise.all([page.waitForResponse((r) => r.url().endsWith('/entries') && r.ok()), page.getByRole('button', { name: /^Add to (Breakfast|Lunch|Dinner|Snacks)/ }).click()])
  await page.goto('/')
  await expect(page.locator('[data-entry]').filter({ hasText: 'Test Lemonade' }).locator('img')).toBeVisible()
  await page.goto('/food/usda:00049000006346')
  await page.locator('[data-photo="user"]').click()
  await page.getByRole('button', { name: 'Remove the photo' }).click()
  await expect(page.locator('[data-photo="none"]')).toBeVisible()
})

test('editing shows one serving and leaves old days alone', async ({ page }) => {
  await signUp(page)
  await page.goto('/food/usda:00049000006346')
  await page.locator('[data-log]').click()
  await expect(entries(page)).toContainText('101 calories')
  await page.goto('/food/usda:00049000006346/edit')
  await expect(page.getByRole('radio', { name: '1 serving' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByLabel('Calories', { exact: true })).toHaveValue('100.8')
  await page.getByRole('radio', { name: '100 ml' }).click()
  await expect(page.getByLabel('Calories', { exact: true })).toHaveValue('42')
  await page.getByRole('radio', { name: '1 serving' }).click()
  await page.getByLabel('Calories', { exact: true }).fill('120')
  await page.getByRole('button', { name: /just|only/i }).click()
  await expect(page.getByText('120 calories').first()).toBeVisible()
  await page.goto('/')
  await expect(entries(page)).toContainText('101 calories')
})

test('food added offline is kept and sent once', async ({ page, context }) => {
  await signUp(page)
  await page.goto(`/food/usda:00${CRACKERS}`)
  await expect(page.locator('[data-log]')).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(page.locator('[data-log]')).toBeVisible()
  await page.waitForTimeout(500) // time for the copy on the phone to be written
  await context.setOffline(true)
  await page.locator('[data-log]').click()
  await expect(entries(page)).toHaveCount(1)
  // The app opens again with no connection, and the food is still there.
  await page.reload()
  await expect(entries(page)).toHaveCount(1)
  await context.setOffline(false)
  await expect(page.getByText(/to send|waiting to be sent/).filter({ visible: true })).toHaveCount(0, { timeout: 20_000 })
  await page.reload()
  await expect(entries(page)).toHaveCount(1)
})

test('sending twice after a lost answer makes one entry', async ({ page }) => {
  await signUp(page)
  let lost = 0
  await page.route('**/entries', async (r) => {
    if (r.request().method() !== 'POST' || lost) return r.continue()
    lost++
    await r.fetch() // the server saved it
    await r.abort('connectionreset') // but the phone never heard back
  })
  await page.goto(`/food/usda:00${CRACKERS}`)
  await page.locator('[data-log]').click()
  await expect(page.getByText(/to send|waiting to be sent/).filter({ visible: true })).toHaveCount(0, { timeout: 15_000 })
  await page.reload()
  await expect(entries(page)).toHaveCount(1)
  expect(lost).toBe(1)
})

test('signed out people are sent to sign in, then back', async ({ page }) => {
  const email = await signUp(page)
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Sign out', exact: true }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/login/)
  await page.goto('/goals')
  await expect(page).toHaveURL(/login/)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct horse')
  await page.getByRole('button', { name: /sign in|let/i }).click()
  await expect(page).toHaveURL(/goals/)
})

test('every page opens without going wider than the screen', async ({ page }) => {
  await signUp(page)
  for (const path of ['/', '/log', '/search', '/scan', '/quick', '/add', `/food/usda:00${CRACKERS}`, '/recipes', '/recipes/new', '/plan', '/groceries', '/plate', '/family', '/progress', '/goals', '/settings', '/sharing', '/about', '/chip', '/nope']) {
    await page.goto(path)
    await expect(page.locator('h1, h2').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0)
  }
})

test('the admin page opens for the admin and nobody else', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'computer', 'There is one admin, so this runs once.')
  await signUp(page)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/$/)
  const boss = await (await browser.newContext({ extraHTTPHeaders: { 'cf-connecting-ip': crypto.randomUUID() } })).newPage()
  await signUp(boss, 'Boss', 'admin@example.com')
  execFileSync('npx', ['tsx', 'scripts/admin-verify.ts', 'admin@example.com'], { env: { ...process.env, ADMIN_EMAIL: 'admin@example.com', DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5544/snacktrack_e2e' } })
  await boss.goto('/admin')
  await expect(boss.getByText(/MB/).first()).toBeVisible()
  await boss.screenshot({ path: info.outputPath('admin.png'), fullPage: true })
  await boss.context().close()
})

test('swiping never changes the day, only the arrows do', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'needs a touch screen')
  await signUp(page)
  await expect(page.getByRole('link', { name: 'Home' })).toBeVisible()
  const today = page.getByRole('button', { name: 'Today', exact: true })
  await expect(today).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  const swipe = async (dx: number, dy: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 330 }] })
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200 + (dx * i) / 8, y: 330 + (dy * i) / 8 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(400)
  }
  for (const [dx, dy] of [[160, 0], [-160, 0], [120, -90]] as const) {
    await swipe(dx, dy)
    await expect(today).toBeVisible()
  }
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.getByRole('button', { name: 'Day before', exact: true }).click()
  await expect(today).toBeHidden()
  await page.getByRole('button', { name: 'Day after', exact: true }).click()
  await expect(today).toBeVisible()
})

test('a weight goal shows on the home page, even when the daily boxes were left empty', async ({ page }) => {
  await signUp(page)
  const fill = async () => {
    await page.goto('/goals')
    await page.getByLabel('Birth date').fill('1990-05-05')
    await page.getByLabel('Sex').selectOption('male')
    await page.getByLabel('Feet').fill('5')
    await page.getByLabel('Inches').fill('10')
    await page.getByLabel('Weight in pounds').fill('220')
    await page.getByText('Lose', { exact: true }).click()
    await page.getByLabel('Target in pounds').fill('200')
    await expect(page.locator('[data-suggestion]')).toBeVisible()
  }
  await fill()
  const points = (await page.locator('[data-suggestion] button').innerText()).match(/and (\d+) points/)![1]!
  await page.getByRole('button', { name: 'Save goals' }).first().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  await expect(page.getByLabel('Daily points')).toHaveValue(points)
  await page.goto('/')
  await expect(page.getByText(`of ${points} points used`)).toBeVisible()
  // The suggestion button saves too, with nothing else to tap.
  await page.goto('/goals')
  await page.getByLabel('Daily points').fill('12')
  await page.locator('[data-suggestion] button').click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  await page.goto('/')
  await expect(page.getByText(`of ${points} points used`)).toBeVisible()
})

test('a recipe can be planned, shopped for, changed, and added to the day', async ({ page }) => {
  await signUp(page)
  // A recipe with two foods that makes 4 servings.
  await page.goto('/recipes/new')
  await page.getByLabel('Name').fill('Party mix')
  for (const name of ['Test Cheese Crackers', 'Test Lemonade']) {
    await page.getByRole('button', { name: 'Add a food' }).click()
    await page.getByRole('dialog').getByRole('searchbox').fill(name)
    await page.getByRole('dialog').locator('[data-food]').filter({ hasText: name }).getByRole('button').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  }
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Party mix' })).toBeVisible()

  // Plan it for today and tomorrow, 2 servings each.
  await page.goto('/')
  await page.getByRole('link', { name: 'Plan', exact: true }).filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Plan food for Today' }).click()
  const box = page.getByRole('dialog')
  await box.getByText('Meals', { exact: true }).click()
  await box.locator('[data-food]').filter({ hasText: 'Party mix' }).getByRole('button').click()
  await box.getByRole('button', { name: '2', exact: true }).click()
  await box.getByText('Dinner', { exact: true }).click()
  await box.getByRole('button', { name: 'Tomorrow' }).click()
  await box.getByRole('button', { name: 'Add to plan' }).click()
  await expect(page.locator('[data-planned]')).toHaveCount(2)

  // The list has the ingredients once, since 4 servings is one batch.
  await page.getByRole('link', { name: 'Groceries' }).filter({ visible: true }).last().click()
  await expect(page.locator('[data-grocery]')).toHaveCount(2)
  await expect(page.locator('[data-grocery]').filter({ hasText: 'Test Cheese Crackers' })).toContainText('1 serving')
  await page.getByLabel('Something else to buy').fill('Paper towels')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.locator('[data-grocery]')).toHaveCount(3)
  await page.locator('[data-grocery]').filter({ hasText: 'Test Lemonade' }).click()
  await expect(page.getByRole('checkbox', { name: /Test Lemonade/ })).toBeChecked()
  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect(page.getByRole('checkbox', { name: /Test Lemonade/ })).toBeChecked()

  // On the home page it does not count until it is added, here with less than planned.
  await page.goto('/')
  await expect(page.locator('[data-planned]')).toHaveCount(1)
  await expect(entries(page)).toHaveCount(0)
  await page.locator('[data-planned]').getByRole('button').first().click()
  await page.getByRole('dialog').getByRole('button', { name: '1', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add to diary' }).click()
  await expect(entries(page)).toHaveCount(1)
  await expect(entries(page)).toContainText('1 serving')
  await expect(page.locator('[data-planned]')).toHaveCount(0)

  // Taking it out of the diary brings the plan back.
  await page.waitForLoadState('networkidle')
  await entries(page).getByRole('button').first().click()
  await page.getByRole('dialog').getByRole('button', { name: /Remove/ }).click()
  await expect(page.locator('[data-planned]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Add Party mix to the diary' }).click()
  await expect(entries(page)).toHaveCount(1)
  await expect(entries(page)).toContainText('2 servings')
  await page.waitForLoadState('networkidle')
  await page.goto('/plan')
  await expect(page.locator('[data-planned]').first()).toContainText('In diary')
})

test('a profile picture can be added, moved into place, and removed', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Add a profile picture' }).click()
  // Red on the left, blue on the right.
  const big = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 2400
    c.height = 1200
    const g = c.getContext('2d')!
    g.fillStyle = '#f00'
    g.fillRect(0, 0, 1200, 1200)
    g.fillStyle = '#00f'
    g.fillRect(1200, 0, 1200, 1200)
    return c.toDataURL('image/png').split(',')[1]!
  })
  await page.locator('[data-pick-input="profile"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') })
  const box = (await page.getByRole('img', { name: 'How the picture will look' }).boundingBox())!
  await page.waitForTimeout(500)
  // Dragging right brings the left side in.
  await page.mouse.move(box.x + 40, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x + 260, box.y + 100, { steps: 6 })
  await page.mouse.up()
  await page.getByRole('button', { name: 'Save picture' }).click()
  const img = page.getByRole('button', { name: 'Change the profile picture' }).locator('img')
  await expect(img).toBeVisible()
  const color = await img.evaluate(async (i: HTMLImageElement) => {
    await i.decode()
    const c = document.createElement('canvas')
    c.width = c.height = 10
    const g = c.getContext('2d')!
    g.drawImage(i, 0, 0, 10, 10)
    return { side: i.naturalWidth, right: [...g.getImageData(8, 5, 1, 1).data] }
  })
  expect(color.side).toBe(320)
  expect(color.right[0]).toBeGreaterThan(200)
  expect(color.right[2]).toBeLessThan(60)
  await page.goto('/')
  await expect(page.locator('img[src*="/photo?v="]').filter({ visible: true }).first()).toBeVisible()
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Change the profile picture' }).click()
  await page.getByRole('button', { name: 'Remove the picture' }).click()
  await expect(page.getByRole('button', { name: 'Add a profile picture' })).toBeVisible()
})

test('the highlight sits in the middle of the tab that is open', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The tab bar is only on phones')
  await signUp(page)
  const bar = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true })
  for (const name of ['Home', 'Find', 'Family', 'Progress']) {
    const tab = bar.getByRole('link', { name })
    await tab.click()
    // How far off the middle it is, and whether it stays inside the tab.
    await expect(async () => {
      const m = (await bar.locator('[data-marker]').boundingBox())!
      const t = (await tab.boundingBox())!
      expect(Math.abs(m.x + m.width / 2 - t.x - t.width / 2)).toBeLessThan(1)
      expect(Math.abs(m.y + m.height / 2 - t.y - t.height / 2)).toBeLessThan(1)
      expect(m.height).toBeLessThan(t.height - 6)
    }).toPass({ timeout: 5000 })
  }
})

test('a meal photo is read, fixed, and added to the day', async ({ page, isMobile }) => {
  await signUp(page)
  await page.getByRole('link', { name: /^(Meal photo|Photo)$/ }).filter({ visible: true }).click()
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 2000
    c.height = 1500
    c.getContext('2d')!.fillRect(0, 0, 900, 900)
    return c.toDataURL('image/png').split(',')[1]!
  })
  // On a phone the camera has its own button, because Android only offers saved photos otherwise.
  const camera = page.locator('[data-camera-input="plate"]')
  await expect(camera).toHaveCount(isMobile ? 1 : 0)
  if (isMobile) {
    await expect(camera).toHaveAttribute('capture', 'environment')
    const opens = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Take a photo' }).click()
    await opens
  }
  await page.locator('[data-pick-input="plate"]').setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  const lines = page.locator('[data-plate-line]')
  await expect(lines).toHaveCount(2)
  await expect(lines.nth(0)).toContainText('6 oz')
  await expect(lines.nth(1)).toContainText('No match found')
  // Pick a food for the one with no match, then take it off.
  await lines.nth(1).getByRole('button').click()
  const box = page.getByRole('dialog')
  await box.getByRole('searchbox').fill('crackers')
  await box.locator('[data-food] button').first().click()
  await box.getByRole('button', { name: 'Take off' }).click()
  await expect(lines).toHaveCount(1)
  // Change how much there is.
  await lines.first().getByRole('button').click()
  await box.getByRole('textbox', { name: 'Amount' }).fill('4')
  await box.getByRole('button', { name: 'Done' }).click()
  await expect(lines.first()).toContainText('4 oz')
  await page.getByRole('button', { name: /^Add 1 food to/ }).click()
  await expect(entries(page)).toContainText('4 oz')
})

test('calories can be a daily nutrient goal', async ({ page }) => {
  await signUp(page)
  await page.goto('/goals')
  await page.getByLabel('Nutrient', { exact: true }).selectOption('calories')
  await page.getByLabel('Goal amount').fill('1900')
  await page.getByRole('button', { name: 'Add', exact: true }).last().click()
  await expect(page.getByLabel('Calories target in kcal')).toHaveValue('1900')
  await expect(page.getByLabel('Daily calories')).toHaveValue('1900')
  await page.getByRole('button', { name: 'Save goals' }).last().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  await page.goto('/')
  await expect(page.locator('[data-nutrient="calories"]')).toContainText('of 1900')
})

test('the diabetic friendly diet shows carbs at each meal and points out added sugar', async ({ page }) => {
  await signUp(page)
  await page.goto('/goals')
  await page.getByLabel('Way of eating').selectOption('diabetic')
  await expect(page.getByText('this does not set a carb limit')).toBeVisible()
  await expect(page.getByLabel('Added Sugars at most in g')).toHaveValue('50')
  await page.getByRole('button', { name: 'Save goals' }).last().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  // One cup of the test lemonade has 24 g of added sugar.
  await page.goto('/food/usda:00049000006346')
  await expect(page.getByText('High in added sugar')).toBeVisible()
  await page.locator('[data-log]').click()
  await expect(page.locator('[data-meal]').filter({ hasText: '26 g carbs' })).toHaveCount(1)
})

test('goals can be set while pregnant, with the extra calories added', async ({ page }) => {
  await signUp(page)
  await page.goto('/goals')
  await page.getByRole('switch', { name: 'Pregnant or breastfeeding' }).click()
  await page.getByLabel('Which one?').selectOption('tri2')
  await page.getByLabel('Birth date').fill('1995-01-01')
  await page.getByLabel('Feet').fill('5')
  await page.getByLabel('Inches').fill('5')
  await page.getByLabel('Weight in pounds').fill('150')
  await expect(page.locator('[data-suggestion]')).toContainText('340 extra')
  await page.getByRole('button', { name: /^Use \d+ calories and \d+ points/ }).click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  const calories = await page.getByLabel('Daily calories').inputValue()
  const points = await page.getByLabel('Daily points').inputValue()
  expect(Number(calories)).toBeGreaterThan(2000)
  await page.goto('/')
  await expect(page.getByText(`0 of ${points} points used`)).toBeVisible()
  await expect(page.locator('[data-ring="calories"]')).toContainText(`of ${calories} cal`)
  // Her own lower number is saved too, with a note.
  await page.goto('/goals')
  await page.getByLabel('Daily calories').fill('1600')
  await expect(page.getByText('Please ask your doctor first')).toBeVisible()
  await page.getByRole('button', { name: 'Save goals' }).first().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
})

test('a calorie goal typed at the bottom shows on the home page without tapping Add', async ({ page }) => {
  await signUp(page)
  await page.goto('/goals')
  await page.getByLabel('Nutrient', { exact: true }).selectOption('calories')
  await page.getByLabel('Goal amount').fill('2000')
  await page.getByRole('button', { name: 'Save goals' }).last().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  await expect(page.getByLabel('Daily calories')).toHaveValue('2000')
  await page.goto('/')
  await expect(page.locator('[data-ring="calories"]')).toContainText('0 of 2000 cal')
  await expect(page.getByText('No daily goal set')).toHaveCount(0)
})

test('a nutrient goal can be a target or a range, and going over is shown', async ({ page }) => {
  await signUp(page)
  await page.goto('/goals')
  const add = async (key: string, kind: string, from: string, to?: string) => {
    await page.getByLabel('Nutrient', { exact: true }).selectOption(key)
    await page.getByLabel('Kind of goal').selectOption(kind)
    await page.getByLabel('Goal amount').fill(from)
    if (to) await page.getByLabel('Goal high end').fill(to)
    await page.getByRole('button', { name: 'Add', exact: true }).last().click()
  }
  // One test lemonade has 101 calories and 26 g of carbs.
  await add('carbs', 'range', '20', '30')
  await add('calories', 'range', '500', '600')
  await add('sugar', 'target', '10')
  await page.getByRole('button', { name: 'Save goals' }).last().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  await expect(page.getByLabel('Daily calories')).toHaveValue('600')
  await page.goto('/food/usda:00049000006346')
  await page.locator('[data-log]').click()
  await page.goto('/')
  const row = (k: string) => page.locator(`[data-nutrient="${k}"]`)
  await expect(row('carbs')).toContainText('of 20 to 30')
  await expect(row('carbs')).toContainText('In your range')
  await expect(row('calories')).toContainText('of 500 to 600')
  await expect(row('sugar')).toContainText(/\d+(\.\d)? g over/)
  await expect(row('sugar').locator('[data-mark]')).toHaveCount(1)
  // The kind can be changed later.
  await page.goto('/goals')
  await page.getByLabel('Kind of Calories goal').selectOption('target')
  await expect(page.getByLabel('Calories target in kcal')).toHaveValue('600')
})

test('typing in a box never zooms the page', async ({ page }) => {
  await signUp(page)
  await page.goto('/goals')
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).toContain('maximum-scale=1,')
  const box = page.getByLabel('Daily calories')
  await box.click()
  await box.fill('2000')
  expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1)
  // iPhones zoom in on text under 16 pixels.
  expect(await page.evaluate(() => Math.min(...[...document.querySelectorAll('input, select, textarea')].map((e) => parseFloat(getComputedStyle(e).fontSize))))).toBeGreaterThanOrEqual(16)
})

test('every goal has a ring, and its color can be changed', async ({ page }) => {
  await signUp(page)
  await page.goto('/goals')
  await page.getByLabel('Daily calories').fill('2000')
  await page.getByLabel('Daily points').fill('40')
  await page.getByRole('button', { name: 'Save goals' }).first().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  const tile = page.locator('[data-ring="calories"]')
  await expect(tile).toHaveAttribute('data-color', 'orange')
  await tile.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Purple' }).click()
  await expect(tile).toHaveAttribute('data-color', 'purple')
  await page.goto('/food/usda:00049000006346')
  await page.locator('[data-log]').click()
  await page.goto('/')
  await expect(page.locator('[data-arc]')).toHaveCount(3)
  await expect(tile).toHaveAttribute('data-color', 'purple')
  await expect(tile).toContainText('101 of 2000 cal')
  await expect(page.getByText('of 40 points used')).toBeVisible()
  // A tap puts that goal in the middle.
  await tile.click()
  await expect(page.getByText('101 of 2000 calories used')).toBeVisible()
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
})

test('the Add page puts food in the meal that was picked', async ({ page }) => {
  await signUp(page)
  await page.getByRole('navigation', { name: 'Main' }).filter({ visible: true }).getByRole('link', { name: 'Add' }).click()
  await expect(page.getByRole('heading', { name: 'Add food' })).toBeVisible()
  for (const meal of ['Dinner', 'Lunch']) {
    await page.locator('main').getByText(meal, { exact: true }).click()
    await page.locator('main').getByRole('link', { name: /^Search/ }).click()
    await expect(page.getByText(`Adding to ${meal}`)).toBeVisible()
    await page.goBack()
  }
  await page.locator('main').getByRole('link', { name: /^Quick add/ }).click()
  await expect(page.getByRole('button', { name: 'Add to Lunch' })).toBeVisible()
  // With recent foods the page still fits the screen, and one tap adds one again.
  await page.goto('/food/usda:00049000006346')
  await page.locator('[data-log]').click()
  await page.goto('/log')
  await expect(page.locator('[data-food]').filter({ hasText: 'Test Lemonade' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await expect.poll(() => page.locator('main').evaluate((m) => Math.max(...[...m.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right)) - innerWidth)).toBeLessThanOrEqual(0)
})

test('Google Health connects, shows on the home page, and disconnects', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings')
  await page.getByRole('button', { name: /Google Health and Fitbit/ }).click()
  await page.getByRole('button', { name: 'Connect Google Health' }).click()
  await expect(page.getByText('Google Health is connected.')).toBeVisible()
  await expect(page.locator('[data-health="steps"]')).toContainText('6,001')
  await expect(page.locator('[data-health="weightKg"]')).toContainText('not listed')
  await page.locator('[data-health="sleepMinutes"]').click()
  await expect(page.getByText('Sleep, last 2 weeks')).toBeVisible()
  await expect.poll(() => page.locator('main').evaluate((m) => Math.max(...[...m.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right)) - innerWidth)).toBeLessThanOrEqual(0)
  await page.goto('/')
  await expect(page.locator('[data-health-card]')).toContainText('1,850')
  await page.getByRole('button', { name: 'Open Health' }).click()
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByRole('button', { name: 'Connect Google Health' })).toBeVisible()
})
test('the privacy page opens without a login', async ({ page }) => {
  await page.goto('/privacy')
  await expect(page.getByRole('heading', { name: /your privacy/ })).toBeVisible()
})

test('moving goals show as rings, and extra exercise adds food', async ({ page }) => {
  await signUp(page)
  await page.goto('/goals')
  await page.getByRole('link', { name: 'Connect' }).click()
  await page.getByRole('button', { name: 'Connect Google Health' }).click()
  await expect(page.locator('[data-workout]')).toContainText('Walk')
  await page.getByRole('link', { name: /Set goals for steps/ }).click()
  await page.getByLabel('Daily calories').fill('2000')
  await page.getByLabel('Steps a day').fill('8000')
  await page.getByLabel('Active calories').fill('300')
  await page.getByLabel('Hours of sleep').fill('7.5')
  await page.getByRole('switch', { name: /Extra food for extra exercise/ }).click()
  await page.getByRole('button', { name: 'Save goals' }).last().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  await page.goto('/')
  // 420 burned with a goal of 300 adds 120.
  await expect(page.locator('[data-ring="calories"]')).toContainText('of 2120 cal')
  await expect(page.locator('[data-earned]')).toContainText('3 points added for moving')
  await expect(page.locator('[data-ring="steps"]')).toContainText('6001 of 8000 steps')
  await expect(page.locator('[data-ring="sleepMinutes"]')).toContainText('7 of 7.5 hours')
  await expect(page.getByText('Active calories goal reached!')).toBeVisible()
  // Yesterday used the same numbers, and a day with no health data keeps the plain goal.
  await page.goto('/goals')
  await page.getByRole('radio', { name: 'Half of it' }).click()
  await page.getByRole('button', { name: 'Save goals' }).last().click()
  await expect(page.getByText('Goals saved.')).toBeVisible()
  await page.goto('/')
  await expect(page.locator('[data-ring="calories"]')).toContainText('of 2060 cal')
  await page.getByRole('button', { name: 'Day after' }).click()
  await expect(page.locator('[data-ring="calories"]')).toContainText('of 2000 cal')
  await expect(page.locator('[data-ring="steps"]')).toHaveCount(0)
  // Food from yesterday can be compared, and the weight from the scale is saved with one tap.
  await page.goto('/')
  await page.getByRole('button', { name: 'Day before', exact: true }).click()
  await page.getByRole('link', { name: 'Quick add' }).filter({ visible: true }).click()
  await page.getByRole('textbox', { name: 'Points' }).fill('6')
  await page.getByRole('textbox', { name: 'Calories' }).fill('250')
  await page.getByRole('button', { name: /^Add to (Breakfast|Lunch|Dinner|Snacks)/ }).click()
  await expect(entries(page)).toHaveCount(1)
  await page.goto('/progress')
  await expect(page.locator('[data-both]')).toContainText('Eaten a day250 cal')
  await expect(page.locator('[data-both]')).toContainText('Burned a day1,850 cal')
  await expect(page.getByText(/Google Health has 154.3 lb/)).toBeVisible()
  await page.getByRole('button', { name: 'Save it' }).click()
  await expect(page.getByText('Weight saved.')).toBeVisible()
  await expect(page.getByText(/Google Health has/)).toHaveCount(0)
  await expect.poll(() => page.locator('main').evaluate((m) => Math.max(...[...m.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right)) - innerWidth)).toBeLessThanOrEqual(0)
})
