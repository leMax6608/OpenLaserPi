import { test, expect } from './isolated'
import { password, scan, shot } from './helpers'

test('A single default bed, one form and explicit approval for a personal laser', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') writes.push(new URL(request.url()).pathname)
  })
  await page.goto('/')
  await page.setViewportSize({ width: 320, height: 660 })
  await button('Start simulator').click()
  await expect(page.getByRole('alert')).toContainText('2–48')
  await expect(page.getByLabel('Username')).toBeFocused()
  await page.getByLabel('Username').fill('Sample')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByText('More options', { exact: true }).click()
  await button('Dark').click()
  await expect(button('Simulation')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('OpenLaserPi Virtual 400')).toBeVisible()
  await expect(page.getByRole('combobox')).toHaveCount(1)
  await shot(page, 'welcome-second-320')
  const safety = page.getByLabel(/I understand/)
  await button('Start simulator').click()
  await expect(safety).toBeFocused()
  await safety.check()
  await button('My laser').click()
  await expect(safety).not.toBeChecked()
  await button('Finish setup').click()
  await expect(page.getByLabel('Manufacturer')).toBeFocused()
  await page.getByLabel('Name', { exact: true }).fill('SCULPFUN S30')
  await button('Use these details').click()
  await expect(page.getByLabel('Manufacturer')).toHaveValue('SCULPFUN')
  await button('Undo').click()
  await page.getByLabel('Name', { exact: true }).fill('')
  await page.getByLabel('Manufacturer').fill('My maker')
  await page.getByLabel('Model').fill('Workshop')
  await expect(page.getByText('My maker Workshop')).toBeVisible()
  await shot(page, 'welcome-laser-320')
  await scan(page)
  await button('Simulation').click()
  await button('My laser').click()
  await expect(page.getByLabel('Model')).toHaveValue('Workshop')
  await page.getByText('More options', { exact: true }).click()
  await expect(page.getByLabel('Username')).toHaveValue('Sample')
  await expect(page.getByLabel('Manufacturer')).toHaveValue('My maker')
  await safety.check()
  await page.getByLabel('Model').fill('Desk')
  await expect(safety).not.toBeChecked()
  expect(writes).toEqual([])
  await safety.check()
  await button('Finish setup').click()
  await expect(page.getByRole('heading', { name: 'Machine', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/#\/machine$/)
  const { machine } = await (await page.request.get('/api/status')).json()
  expect(machine.profile.name).toBe('My maker Desk')
  expect(machine.state).toBe('disconnected')
  expect(machine.connected).toBe(false)
  expect(writes).toEqual(['/api/setup'])
})

test('LAN code correction preserves the profile and language but requires a fresh safety check', async ({
  page,
}) => {
  let rejected = false
  await page.route('**/api/setup', async (route) => {
    if (route.request().method() === 'GET') {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), codeRequired: true } })
    } else if (!rejected) {
      rejected = true
      await route.fulfill({ status: 403, json: { code: 'pairing' } })
    } else await route.continue()
  })
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.getByLabel('Benutzername').fill('Werkstatt')
  await page.getByLabel('Passwort', { exact: true }).fill(password)
  await go('Simulator starten')
  const code = page.getByLabel('Einmaliger Einrichtungscode')
  await expect(code).toBeFocused()
  await code.fill('test-only')
  await page.getByText('Weitere Optionen', { exact: true }).click()
  const safety = page.getByLabel(/Ich verstehe/)
  await safety.check()
  await page.locator('input[accept=".json"]').setInputFiles('../profiles/machines/simulator.json')
  await expect(page.getByRole('button', { name: 'Standardsimulator verwenden' })).toBeVisible()
  await expect(safety).not.toBeChecked()
  await safety.check()
  await go('Simulator starten')
  await expect(page.getByRole('alert')).toContainText('Einrichtungscode stimmt nicht')
  await expect(code).toHaveValue('')
  await expect(code).toBeFocused()
  await expect(page.getByLabel('Benutzername')).toHaveValue('Werkstatt')
  await page.keyboard.type('fixture')
  await expect(code).toHaveValue('fixture')
  await page.keyboard.press('Enter')
  await expect(safety).toBeFocused()
  await expect(page.getByRole('button', { name: 'Standardsimulator verwenden' })).toBeVisible()
  await expect(safety).not.toBeChecked()
  await go('Standardsimulator verwenden')
  await safety.check()
  await go('Simulator starten')
  await expect(page.getByRole('heading', { name: 'Übersicht', exact: true })).toBeVisible()
  expect(rejected).toBe(true)
  expect(await (await page.request.get('/api/profiles')).json()).toHaveLength(1)
})

test('Delayed setup explains the pending request and cannot be submitted twice', async ({
  page,
}) => {
  let posts = 0
  let unblock!: () => void
  const delay = new Promise<void>((resolve) => {
    unblock = resolve
  })
  await page.route('**/api/setup', async (route) => {
    if (route.request().method() === 'POST') {
      posts++
      const response = await route.fetch()
      expect(response.headers()['server-timing']).toContain('setup-save')
      await delay
      await route.fulfill({ response })
    } else await route.continue()
  })
  await page.goto('/')
  await page.getByLabel('Username').fill('Sample')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel(/I understand/).check()
  await page.getByRole('button', { name: 'Start simulator' }).click()
  await expect(page.getByText(/processing the initial setup/)).toBeVisible()
  await expect(page.locator('.forward')).toBeDisabled()
  await page
    .locator('.setup-body')
    .evaluate((element) => (element as HTMLFormElement).requestSubmit())
  expect(posts).toBe(1)
  await shot(page, 'setup-delayed')
  unblock()
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible()
  expect(posts).toBe(1)
  expect(
    await page.evaluate(() => performance.getEntriesByName('openlaserpi.setup.roundtrip').length),
  ).toBe(1)
})

test('Dropped setup response queries current status without silently repeating a write', async ({
  page,
}) => {
  let reads = 0,
    posts = 0
  await page.route('**/api/setup', async (route) => {
    if (route.request().method() === 'POST') {
      posts++
      await route.fetch()
      await route.abort()
    } else if (++reads === 2) await route.abort()
    else await route.continue()
  })
  await page.goto('/')
  await page.getByLabel('Username').fill('Sample')
  await page.getByLabel('No password', { exact: true }).check()
  await expect(page.getByText(/cannot control USB directly/)).toBeVisible()
  await page.getByLabel(/I understand/).check()
  await page.getByRole('button', { name: 'Start simulator' }).click()
  await page.getByRole('button', { name: 'Check setup status' }).click()
  await expect(page.getByRole('heading', { name: /Overview|Sign in/ }).first()).toBeVisible()
  expect(posts).toBe(1)
  expect(reads).toBe(3)
})

test('Truncated setup and invalid recovery do not enable a second write', async ({ page }) => {
  let reads = 0,
    posts = 0
  await page.route('**/api/setup', async (route) => {
    if (route.request().method() === 'POST') {
      posts++
      const response = await route.fetch()
      await route.fulfill({ response, body: '{"id":' })
    } else if (++reads === 2) await route.fulfill({ json: {} })
    else await route.continue()
  })
  await page.goto('/')
  await page.getByLabel('Username').fill('Sample')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel(/I understand/).check()
  await page.getByRole('button', { name: 'Start simulator' }).click()
  const check = page.getByRole('button', { name: 'Check setup status' })
  await expect(check).toBeVisible()
  await expect(page.locator('.forward')).toHaveCount(0)
  await page.locator('.setup-body').evaluate((node) => (node as HTMLFormElement).requestSubmit())
  expect(posts).toBe(1)
  await check.click()
  await expect(page.getByRole('heading', { name: /Overview|Sign in/ }).first()).toBeVisible()
  expect(posts).toBe(1)
  expect(reads).toBe(3)
  expect(
    await page.evaluate(() => performance.getEntriesByName('openlaserpi.setup.status').length),
  ).toBe(1)
})
