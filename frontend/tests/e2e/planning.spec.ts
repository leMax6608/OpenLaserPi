import { test, expect } from './isolated'
import { signed, shot, scan } from './helpers'

test('Draft on measured stock with a disconnected profile, without inspection or controller authority', async ({
  page,
}) => {
  await signed(page, 'de')
  const headers = { 'X-OpenLaserPi': '1' }
  const created = await page.request.post('/api/profiles', {
    headers,
    data: {
      version: 1,
      manufacturer: 'Workshop',
      model: 'XY',
      name: 'Werkstatt XY',
      protocol: 'grbl',
      width: 380,
      height: 385,
      maxPower: 1000,
      maxFeed: 5000,
      capabilities: {},
    },
  })
  expect(created.ok()).toBe(true)
  const { id } = await created.json()
  expect((await page.request.post('/api/profiles/' + id + '/select', { headers })).ok()).toBe(true)
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/') && req.method() !== 'GET')
      requests.push(new URL(req.url()).pathname)
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  await expect(page.locator('.studio-planning')).toContainText('Nur Entwurf')
  await button('Materialmaße').click()
  const w = modal.getByLabel('Breite (mm)')
  await w.fill('381')
  await modal.getByLabel('Höhe (mm)').fill('120')
  await expect(button('Maße übernehmen')).toBeDisabled()
  await w.fill('240')
  await modal.getByLabel('Mindestrand (mm)').fill('6')
  await button('Maße übernehmen').click()
  await button('Rechteck').click()
  await button('Entwurf platzieren').click()
  await expect(modal).toContainText('Profilmaße')
  await button('Oben rechts').click()
  await button('Position übernehmen').click()
  await expect(page.getByLabel('X', { exact: true })).toHaveValue('154')
  await expect(page.getByLabel('Y', { exact: true })).toHaveValue('64')
  await button('Material einpassen').click()
  await expect(button('G-Code erzeugen')).toBeDisabled()
  await expect(button('Rahmenfahrt')).toBeDisabled()
  await shot(page, 'planning-de')
  await scan(page)
  expect(requests).toEqual([])
  await button('Projekt speichern').click()
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  const record = await (
    await page.request.get('/api/projects/' + page.url().split('/').at(-1))
  ).json()
  expect(record.data).toMatchObject({
    machineId: id,
    sheet: { width: 240, height: 120, margin: 6 },
  })
  await page.reload()
  await expect(page.locator('.material-area rect').first()).toHaveAttribute('width', '240')
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(button('G-Code erzeugen')).toBeDisabled()
  await expect(button('Rahmenfahrt')).toBeDisabled()
  await shot(page, 'planning-phone-de')
  await page.setViewportSize({ width: 320, height: 680 })
  await shot(page, 'planning-small-de')
  const link = page.locator('.studio-planning .link')
  expect(await link.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(45)
  await scan(page)
  expect(requests).toEqual(['/api/projects'])
  const preview = await page.request.post('/api/studio/preview', { headers, data: record.data })
  expect([403, 409]).toContain(preview.status())
  const machine = (await (await page.request.get('/api/status')).json()).machine
  expect(machine).toMatchObject({ state: 'disconnected', position: null, offset: null, job: null })
})
