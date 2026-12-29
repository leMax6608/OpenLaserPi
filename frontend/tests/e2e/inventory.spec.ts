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
  const consent = panel.getByRole('checkbox')
  const read = panel.getByRole('button', { name: 'Read controller', exact: true })
  const refresh = panel.getByRole('button', { name: 'Rescan devices' })
  await expect(select).toHaveValue('')
  await select.selectOption({ index: 1 })
  await expect(read).toBeDisabled()
  await shot(page, 'usb-direct-phone')
  await scan(page)
  await consent.check()
  await expect(read).toBeEnabled()
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await expect(select).toHaveValue('')
  await expect(consent).toHaveCount(0)
  await select.selectOption({ index: 1 })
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
  await expect(select).toHaveValue('')
  await page.reload()
  await expect(select).toHaveValue('')
  await expect(consent).toHaveCount(0)
  const { machine } = await (await page.request.get('/api/status')).json()
  expect(machine.profile.port).toBe('')
  expect(machine.connected).toBe(false)
  expect(writes).toEqual([])
})
