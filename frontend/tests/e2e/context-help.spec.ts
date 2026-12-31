import { test, expect } from './isolated'
import { scan, signed, shot } from './helpers'

test('Open just the MQTT step and return from connection help with the draft intact', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/settings')
  const brightness = page.getByRole('slider')
  await brightness.fill('72')
  await expect(page.locator('.frame-example')).toContainText('72 %')
  await page.locator('.connection-shortcuts').getByText(/MQTT/).click()
  await expect(page).toHaveURL(/connections\/mqtt$/)
  await page.route('**/api/integrations/mqtt/check', (r) =>
    r.fulfill({ status: 400, json: { code: 'brokerAuth' } }),
  )
  const host = page.locator('input[placeholder="mqtt.local"]')
  await host.fill('sample.invalid')
  await page.getByRole('textbox', { name: 'Username' }).fill('tester')
  await page.locator('input[type=password]').fill('fixture')
  await page.getByRole('button', { name: 'Test connection' }).click()
  await page.getByRole('button', { name: 'Help with this issue' }).click()
  await expect(page.locator('.error-guide-text')).toContainText('MQTT')
  await page.getByRole('button', { name: 'Back to my entries' }).click()
  await expect(host).toHaveValue('sample.invalid')
  await expect(page.locator('input[type=password]')).toHaveValue('fixture')
})

test('Changing the role explains control scope without changing the saved account', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/settings')
  await page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Users' }) })
    .getByRole('button', { name: 'Create' })
    .click()
  const modal = page.getByRole('dialog')
  await expect(modal.locator('.role-info')).toContainText('Cannot edit')
  await modal.getByRole('combobox', { name: 'Role' }).selectOption('operator')
  await expect(modal.locator('.role-info')).toContainText('Direct browser control')
  await modal.getByLabel('No password', { exact: true }).check()
  await expect(modal.locator('.role-info')).toContainText('cannot control USB')
  await scan(page)
  await shot(page, 'role-review')
  await page.keyboard.press('Escape')
  expect((await (await page.request.get('/api/users')).json()).length).toBe(1)
})
