import { test, expect } from './isolated'
import { signed, shot, scan } from './helpers'

test.use({ usbRig: true })

test('Device discovery remains passive through reconnect, refresh, a missing port and a reload', async ({
  page,
}) => {
  await signed(page)
  const writes: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/machine/') && req.method() !== 'GET') writes.push(path)
  })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/#/machine')
  await page.getByRole('button', { name: 'Add laser' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Manufacturer').fill('Laser lab')
  await modal.getByLabel('Model', { exact: true }).fill('Prototype')
  await modal.getByRole('button', { name: 'Save and continue' }).click()
  const panel = page.getByRole('group', { name: 'Read USB profile' })
  const select = panel.getByLabel('Detected devices')
  const usePort = panel.getByRole('button', { name: 'Use this port' })
  const consent = panel.getByRole('checkbox')
  const read = panel.getByRole('button', { name: 'Read controller', exact: true })
  const refresh = panel.getByRole('button', { name: 'Rescan devices' })
  await expect(usePort).toBeVisible()
  await shot(page, 'one-device-phone')
  await usePort.click()
  await expect(select).toBeFocused()
  await expect(read).toBeDisabled()
  await shot(page, 'usb-direct-phone')
  await scan(page)
  await consent.check()
  await expect(read).toBeEnabled()
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await expect(usePort).toBeVisible()
  await expect(consent).toHaveCount(0)
  await usePort.click()
  await expect(consent).not.toBeChecked()
  await expect(read).toBeDisabled()
  await consent.check()
  await refresh.click()
  await expect(select).not.toHaveValue('')
  await expect(consent).not.toBeChecked()
  await consent.check()
  await page.route(
    '**/api/machine/usb/inventory?*',
    async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), ports: [] } })
    },
    { times: 1 },
  )
  await refresh.click()
  await expect(panel.getByText(/No unique USB serial port/)).toBeVisible()
  await expect(consent).toHaveCount(0)
  await expect(read).toHaveCount(0)
  await refresh.click()
  await expect(usePort).toBeVisible()
  await page.reload()
  await expect(usePort).toBeVisible()
  await expect(consent).toHaveCount(0)
  const { machine } = await (await page.request.get('/api/status')).json()
  expect(machine.profile.port).toBe('')
  expect(machine.connected).toBe(false)
  expect(writes).toEqual([])
})

test('Review controller values from a basic laser profile only after explicit consent', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const data = {
    version: 1,
    name: 'My device',
    variant: 'Nameplate 5 W',
    module: 'Diode',
    watts: 5,
    manufacturer: 'SCULPFUN',
    model: 'S30',
    protocol: 'grbl',
    port: '/dev/serial/by-id/integration',
  }
  const { id } = await (await page.request.post('/api/profiles', { headers, data })).json()
  expect((await page.request.post('/api/profiles/' + id + '/select', { headers })).ok()).toBe(true)
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') writes.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/dashboard')
  await page.getByRole('button', { name: 'Edit laser', exact: true }).click()
  const modal = page.getByRole('dialog')
  const start = modal.getByRole('button', { name: 'Read USB profile' })
  const name = modal.getByLabel('Name', { exact: true })
  await name.fill('Unsaved')
  await modal.getByLabel('Width (mm)').fill('381')
  await expect(start).toBeEnabled()
  await shot(page, 'edit-laser-usb')
  await start.click()
  await expect(modal.getByLabel('Detected devices')).not.toHaveValue('')
  await expect(modal.getByLabel('Baud rate')).toBeHidden()
  const read = modal.getByRole('button', { name: 'Read controller', exact: true })
  await expect(read).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(name).toHaveValue('Unsaved')
  await start.click()
  await expect(read).toBeDisabled()
  await modal.getByRole('checkbox').check()
  expect(writes).toEqual([])
  await read.click()
  await expect(modal.locator('.survey-result')).toBeVisible()
  await expect(modal).toContainText('1.1h')
  await expect(modal).toContainText('Unsaved')
  await expect(modal.locator('input[data-survey="name"]')).toHaveValue('Unsaved')
  await expect(modal.locator('input[data-survey="module"]')).toHaveValue(data.module)
  await shot(page, 'usb-label-candidate')
  await expect(modal.getByLabel('Width (mm)')).toHaveValue('381')
  await expect(modal.getByLabel('Width (mm)')).toHaveAttribute('aria-invalid', 'true')
  await expect(modal.getByRole('button', { name: 'Complete this profile' })).toBeDisabled()
  await expect(modal.getByText(/Check the measurements you entered/)).toBeVisible()
  await expect(modal.getByLabel('Height (mm)')).toHaveValue('')
  await expect(modal.getByText(/Check the model and power on the label/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(name).toHaveValue('Unsaved')
  expect(writes).toEqual(['/api/machine/usb/survey'])
  const m = (await (await page.request.get('/api/status')).json()).machine
  expect(m).toMatchObject({
    profileId: id,
    revision: 1,
    connected: false,
    profile: { firmware: '', width: null, name: data.name },
  })
})

test('Retry a failed USB settings request and revoke consent on a passive device change', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const response = await page.request.post('/api/profiles', {
    headers,
    data: {
      version: 1,
      name: 'Bench laser',
      manufacturer: 'Laser lab',
      model: 'Prototype',
      protocol: 'grbl',
    },
  })
  expect(response.ok()).toBe(true)
  const { id } = await response.json()
  expect((await page.request.post('/api/profiles/' + id + '/select', { headers })).ok()).toBe(true)
  await page.route(
    '**/api/machine/usb/configuration',
    (route) => route.fulfill({ status: 503, json: { code: 'offline' } }),
    { times: 1 },
  )
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.url().includes('/api/machine/')) writes.push(req.url())
  })
  await page.goto('/#/machine')
  await expect(page.getByText(/USB settings could not be loaded/)).toBeVisible()
  await page.locator('.usb-setup').getByRole('button', { name: 'Try again' }).click()
  const panel = page.getByRole('group', { name: 'Read USB profile' })
  const select = panel.getByLabel('Detected devices')
  await panel.getByRole('button', { name: 'Use this port' }).click()
  await panel.getByRole('checkbox').check()
  const read = panel.getByRole('button', { name: 'Read controller', exact: true })
  await expect(read).toBeEnabled()
  await page.route(
    '**/api/machine/ports',
    (route) => route.fulfill({ json: { ports: [], generation: 'device-removed' } }),
    { times: 1 },
  )
  await expect(panel.getByText(/USB devices changed/)).toBeVisible({ timeout: 12500 })
  await expect(select).toHaveValue('')
  await expect(read).toHaveCount(0)
  await select.selectOption({ index: 1 })
  await expect(panel.getByRole('checkbox')).not.toBeChecked()
  await expect(read).toBeDisabled()
  expect(writes).toEqual([])
})
