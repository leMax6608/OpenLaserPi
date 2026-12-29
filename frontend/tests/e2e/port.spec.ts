import { test, expect } from './isolated'
import { scan, signed, shot } from './helpers'

test.use({ serialRig: true })

test('Select a diagnostic device directly, then read the profile once without a separate status test', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const status = async () => (await (await page.request.get('/api/status')).json()).machine
  const queries: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/machine/inspect'))
      queries.push(request.postDataJSON().statusOnly ? 'status' : 'report')
  })
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/#/machine')
  await go('Laser hinzufügen')
  await page.getByLabel('Hersteller', { exact: true }).fill('Muster')
  await page.getByLabel('Modell', { exact: true }).fill('XY')
  await go('Speichern und weiter')
  const first = await status()
  const picker = page.getByRole('group', { name: 'USB-Gerät im Profil hinterlegen' })
  await expect(picker).toContainText('Software test port')
  await expect(picker).toContainText('PTY specimen')
  await expect(page.getByRole('button', { name: 'USB-Einstellungen speichern' })).toBeInViewport()
  await shot(page, 'quick-port-de')
  await scan(page)
  await go('USB-Einstellungen speichern')
  const consent = page.getByLabel(/Laser und Motoren sind physisch getrennt/)
  await expect(consent).toBeEnabled()
  await expect(consent).not.toBeChecked()
  const revised = await status()
  expect(revised.profile.name).toBe('Muster XY')
  expect(revised.profileId).toBe(first.profileId)
  expect(revised.revision).toBe(first.revision + 1)
  expect(revised.profile.port).not.toBe('')
  expect(revised.connected).toBe(false)
  expect(revised.profile.baud).toBe(115200)
  await consent.check()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(consent).not.toBeChecked()
  await consent.check()
  await go('USB-Einstellungen ändern')
  await picker.getByLabel('Baudrate').selectOption('57600')
  await go('Abbrechen')
  await expect(consent).not.toBeChecked()
  expect((await status()).profile.baud).toBe(115200)
  expect(queries).toEqual([])
  await consent.check()
  await go('Controller auslesen')
  await expect(page.getByText(/1\.1h\.20190825/).first()).toBeVisible({ timeout: 15000 })
  await expect(consent).toBeEnabled()
  await expect(consent).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Controller auslesen' })).toBeDisabled()
  await expect(
    page.getByText('Aktualisiere die Anschlussliste für eine erneute Freigabe.'),
  ).toHaveCount(0)
  expect(queries).toEqual(['report'])
  expect((await status()).connected).toBe(false)
})
