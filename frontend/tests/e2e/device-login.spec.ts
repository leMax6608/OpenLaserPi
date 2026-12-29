import { test, expect } from './isolated'
import { password, signed, scan, shot } from './helpers'

test('Switch to password-free sign-in, pair another browser once and revoke it', async ({
  page,
  browser,
  baseURL,
}) => {
  await signed(page)
  await page.goto('/#/settings')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  await go('Change password')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Current password').fill(password)
  await dialog.getByText('Use a recovery key instead').click()
  await dialog.getByLabel('Pair this browser with a recovery key').check()
  await expect(dialog.getByLabel('New password', { exact: true })).toHaveCount(0)
  await go('Trust this browser')
  await expect(dialog.locator('code')).toHaveText(/^olp-recover-/)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('checkbox', { name: 'I have saved the key securely' }).check()
  const current = await page.evaluateHandle(() => document)
  await go('Continue')
  await expect(page.getByRole('button', { name: 'Pair another browser' })).toBeVisible()
  expect(await page.evaluate((doc) => doc === document, current)).toBe(true)
  await current.dispose()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('code').filter({ hasText: /^olp-recover-/ })).toHaveCount(0)
  await go('Open on another device')
  await expect(dialog).toContainText('127.0.0.1')
  await dialog.getByRole('button', { name: 'Pair another browser' }).click()
  const code = await dialog.locator('code').innerText()
  expect(code).toMatch(/^\d{12}$/)
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  const phone = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 } })
  const other = await phone.newPage()
  try {
    await other.goto('/')
    await other.getByRole('combobox', { name: 'Language' }).selectOption('de')
    await other.getByLabel('Benutzername').fill('Operator')
    await other.getByRole('button', { name: 'Diesen Browser koppeln' }).click()
    await shot(other, 'pair-phone-de')
    await scan(other)
    await other.getByLabel('Einmalcode').fill(code)
    await other.getByRole('button', { name: 'Anmelden', exact: true }).click()
    await expect(other.locator('.top .state')).toBeVisible()
    await other.reload()
    await expect(other.locator('.top .state')).toBeVisible()
    await page.locator('summary').filter({ hasText: 'Signed-in sessions' }).click()
    await go('Sign out other sessions')
    await expect.poll(async () => (await other.request.get('/api/me')).status()).toBe(401)
  } finally {
    await phone.close()
  }
})

test('Choose no password and start the simulator on a phone without an extra step or secret', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de')
  await page.getByLabel('Benutzername').fill('Besitzer')
  await page.getByLabel('Kein Passwort', { exact: true }).check()
  await expect(page.locator('input[name=password]')).toHaveCount(0)
  await expect(page.getByText(/Jeder in deinem lokalen Netz/)).toBeVisible()
  await page.getByRole('checkbox', { name: /Ich verstehe/ }).check()
  await shot(page, 'password-free-setup')
  await scan(page)
  const reply = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/setup'),
  )
  await go('Simulator starten')
  expect(await (await reply).json()).not.toHaveProperty('recoveryKey')
  await expect(page.locator('.top .state')).toBeVisible()
  await page.context().clearCookies()
  await page.reload()
  await page.getByLabel('Benutzername').fill('Besitzer')
  await shot(page, 'password-free-login')
  await go('Anmelden')
  await expect(page.locator('.top .state')).toBeVisible()
})

test('Remove a password explicitly, switch accounts after logout and set an ordinary password again', async ({
  page,
}) => {
  await signed(page)
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/settings')
  await go('Change password')
  await modal.getByLabel('No password', { exact: true }).check()
  await modal.getByLabel('Current password').fill(password)
  await go('Remove password')
  await expect(modal).toHaveCount(0)
  await expect(page.getByText(/No password. Anyone/)).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByLabel('Username').fill('Operator')
  await go('Sign in')
  await expect(page.locator('.top .state')).toBeVisible()
  await page.goto('/#/settings')
  await go('Change password')
  await expect(modal.getByLabel('Current password')).toHaveCount(0)
  await modal.getByLabel('New password', { exact: true }).fill('a')
  await modal.getByLabel('Repeat new password').fill('a')
  await go('Change password and sign out')
  await page.getByLabel('Username').fill('Operator')
  await go('Sign in')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('Password', { exact: true }).fill('a')
  await go('Sign in')
  await expect(page.locator('.top .state')).toBeVisible()
})

test('An expired session list from before rotation cannot log the new browser out', async ({
  page,
}) => {
  await signed(page)
  let release!: () => void
  const old = new Promise<void>((resolve) => {
    release = resolve
  })
  let requested!: () => void
  const seen = new Promise<void>((resolve) => {
    requested = resolve
  })
  await page.route(
    '**/api/me/sessions',
    async (route) => {
      requested()
      await old
      await route.fulfill({ status: 401, json: { code: 'unauthorized' } })
    },
    { times: 1 },
  )
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/#/settings')
  await seen
  await go('Change password')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Current password').fill(password)
  await dialog.getByText('Use a recovery key instead').click()
  await dialog.getByLabel('Pair this browser with a recovery key').check()
  await go('Trust this browser')
  await expect(dialog.locator('code')).toHaveText(/^olp-recover-/)
  await dialog.getByRole('checkbox', { name: 'I have saved the key securely' }).check()
  await go('Continue')
  const pair = page.getByRole('button', { name: 'Pair another browser', exact: true })
  await expect(pair).toBeVisible()
  const expired = page.waitForResponse(
    (r) => r.status() === 401 && r.url().endsWith('/api/me/sessions'),
  )
  release()
  await expired
  expect((await page.request.get('/api/me')).ok()).toBe(true)
  await pair.click({ timeout: 2500 })
  await expect(dialog.locator('code')).toHaveText(/^\d{12}$/, { timeout: 2500 })
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await page.context().clearCookies()
  await page.locator('summary').filter({ hasText: 'Signed-in sessions' }).click()
  await expect(page.getByLabel('Username')).toBeVisible()
})

test('An already paired administrator can opt in without the old key and add a local viewer', async ({
  page,
}) => {
  const headers = { 'X-OpenLaserPi': '1' }
  const response = await page.request.post('/api/setup', {
    headers,
    data: {
      name: 'Alice',
      passwordless: true,
      language: 'en',
      mode: 'simulation',
      profile: 'simulator',
      safety: true,
    },
  })
  expect(response.ok()).toBe(true)
  await page.goto('/#/settings')
  const go = async (name: string) =>
    page.getByRole('main').getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await go('Change password')
  await modal.getByLabel('No password', { exact: true }).check()
  await expect(modal.locator('input[type=password]')).toHaveCount(0)
  await modal.getByRole('button', { name: 'Remove password' }).click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByText(/No password. Anyone/)).toBeVisible()
  const users = page.getByRole('heading', { name: 'Users', exact: true }).locator('..')
  await users.getByRole('button', { name: 'Create' }).click()
  await modal.getByLabel('Username').fill('Bob')
  await modal.getByLabel('No password', { exact: true }).check()
  await modal.getByRole('button', { name: 'Create' }).click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByText('Bob', { exact: true })).toBeVisible()
  await go('Sign out')
  await page.getByLabel('Username').fill('Bob')
  await page.getByLabel('Username').press('Enter')
  await expect(page.locator('.top .state')).toBeVisible()
  expect((await (await page.request.get('/api/me')).json()).role).toBe('monitor')
  expect((await page.request.get('/api/users')).status()).toBe(403)
})

test('A failed logout leaves Studio open and the next request stays bound to its account', async ({
  page,
}) => {
  await signed(page)
  const owner = await (await page.request.get('/api/me')).json()
  await page.goto('/#/workspace/new')
  const title = page.getByLabel('Project name')
  await title.fill('All my work')
  const logout = page.getByRole('button', { name: 'Sign out', exact: true }).first()
  await page.route('**/api/logout', (route) => route.abort(), { times: 1 })
  await logout.click()
  await expect(page.getByText('Sign-out could not be confirmed.', { exact: false })).toBeVisible()
  await expect(title).toHaveValue('All my work')
  const saved = page.waitForRequest(
    (req) => req.url().endsWith('/api/projects') && req.method() === 'POST',
  )
  await page.getByRole('button', { name: 'Save project', exact: true }).click()
  expect((await saved).headers()['x-openlaserpi-account']).toBe(owner.id)
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{32}$/)
  await logout.click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
})
