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
  await dialog.getByLabel('Without a password').check()
  await expect(dialog.getByLabel('New password', { exact: true })).toHaveCount(0)
  await go('Trust this browser')
  await expect(dialog.locator('code')).toHaveText(/^olp-recover-/)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('checkbox').check()
  const current = await page.evaluateHandle(() => document)
  await go('Continue')
  await expect(page.getByRole('button', { name: 'Pair another browser' })).toBeVisible()
  expect(await page.evaluate((doc) => doc === document, current)).toBe(true)
  await current.dispose()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('code').filter({ hasText: /^olp-recover-/ })).toHaveCount(0)
  await go('Pair another browser')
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

test('First-run administrator without a password can sign in using the saved key', async ({
  page,
}) => {
  await page.goto('/')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de')
  await page.getByLabel('Benutzername').fill('Besitzer')
  await page.getByLabel('Ohne Passwort').check()
  await shot(page, 'password-free-setup')
  await go('Weiter')
  await page.getByRole('checkbox', { name: /Ich verstehe/ }).check()
  await go('Einrichtung abschließen')
  const recovery = await page.locator('code').innerText()
  expect(recovery).toMatch(/^olp-recover-/)
  await page.getByRole('checkbox').check()
  await go('Weiter')
  await expect(page.locator('.top .state')).toBeVisible()
  await page.context().clearCookies()
  await page.reload()
  await page.getByLabel('Benutzername').fill('Besitzer')
  await page.getByLabel('Passwort', { exact: true }).fill(recovery)
  await go('Anmelden')
  await expect(page.locator('.top .state')).toBeVisible()
})
