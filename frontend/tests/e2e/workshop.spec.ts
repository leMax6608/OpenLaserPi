import { test, expect } from './isolated'
import { randomBytes } from 'node:crypto'
import { shot, signed, scan } from './helpers'

test('Camera chart, correction, dashboard, Studio overlay, MQTT settings and observer permissions', async ({
  page,
}) => {
  await signed(page)
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = async (name: string) => button(name).click()
  const link = async (name: string) => page.getByRole('link', { name, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await page.goto('/#/cameras')
  await go('Add camera')
  await dialog.getByLabel('Name', { exact: true }).fill('Virtual chart')
  await dialog.getByRole('checkbox', { name: 'Enable', exact: true }).check()
  await dialog.getByRole('checkbox', { name: /Request a preview/ }).check()
  await go('Save')
  await expect(page.locator('.camera-view img')).toBeVisible()
  await go('Calibrate')
  await expect(dialog.getByRole('img')).toBeVisible()
  await shot(page, 'camera-calibration')
  await go('Save')
  await page.getByLabel('Aligned view').check()
  await expect(page.locator('.camera-view img')).toBeVisible()
  await go('Save snapshot')
  await expect(button('Open capture')).toBeVisible()
  await page.locator('.toast button').click()
  await shot(page, 'cameras')
  await scan(page)
  await link('Overview')
  await expect(page.locator('.camera-view img')).toBeVisible()
  await link('Studio')
  await page.getByRole('combobox', { name: 'Camera overlay' }).selectOption({ index: 1 })
  await expect(page.locator('svg.design-bed image')).toHaveCount(1)
  await link('Integrations')
  await expect(page.getByRole('textbox', { name: 'Broker host' })).toBeVisible()
  await shot(page, 'mqtt')
  await scan(page)
  await link('Settings')
  await page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Users' }) })
    .getByRole('button', { name: /Create/ })
    .click()
  await dialog.getByLabel('Username').fill('ObserverOne')
  await dialog.getByRole('combobox', { name: 'Role' }).selectOption('monitor')
  const observer = randomBytes(15).toString('hex')
  await dialog.locator('input[type=password]').fill(observer)
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByText('ObserverOne', { exact: true })).toBeVisible()
  await page.locator('.account button').click()
  await page.getByLabel('Username').fill('ObserverOne')
  await page.getByLabel('Password', { exact: true }).fill(observer)
  await go('Sign in')
  await link('Cameras')
  await expect(button('Add camera')).toHaveCount(0)
  await expect(button('Save snapshot')).toHaveCount(0)
  await expect(page.locator('.camera-view img')).toBeVisible()
  await link('Studio')
  await expect(page.getByText('Your account can monitor only.')).toBeVisible()
  await expect(button('Generate G-code')).toHaveCount(0)
  await link('Machine')
  await expect(page.getByRole('heading', { name: 'Machine', exact: true })).toBeVisible()
  await expect(button('X+')).toBeDisabled()
  const denied = await page.request.post('/api/machine/control', {
    headers: { 'X-OpenLaserPi': '1' },
    data: { action: 'jog', axis: 'X', delta: 1, speed: 300 },
  })
  expect(denied.status()).toBe(403)
  const forbidden = await page.request.get('/api/integrations/mqtt')
  expect(forbidden.status()).toBe(403)
  expect(errors).toEqual([])
})

test('Extension inspection, explicit enablement, CSV import and dashboard metric', async ({
  page,
}) => {
  await signed(page)
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = async (name: string) => button(name).click()
  await page.goto('/#/plugins')
  await expect(page.getByText('Coordinate drawing', { exact: true })).toBeVisible()
  for (const sample of ['Workshop monitor', 'Coordinate drawing']) {
    const row = page.locator('.list-item').filter({ hasText: sample })
    await row.getByRole('button', { name: 'Review extension' }).click()
    const dialog = page.getByRole('dialog')
    await expect(button('Install extension')).toBeDisabled()
    await dialog.getByRole('checkbox').check()
    await go('Install extension')
    await expect(dialog).toHaveCount(0)
    await go('Enable')
    await expect(button('Enable')).toHaveCount(0)
  }
  await page.locator('.toast button').click()
  await shot(page, 'extensions')
  await scan(page)
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByText(/Workshop monitor · CPU/)).toBeVisible()
  await page.getByRole('link', { name: 'Extensions' }).click()
  await page.locator('input[accept=".csv"]').setInputFiles('../examples/polyline.csv')
  await expect(page.getByLabel('Project name')).toHaveValue('polyline.csv')
  await expect(page.getByLabel('Power (%)', { exact: true })).toHaveValue('0')
  await expect(page.locator('.top .state')).toHaveText('Idle')
  expect(errors).toEqual([])
})

test('Check four independent camera points, manual correction and German phone report', async ({
  page,
}) => {
  await signed(page, 'de')
  const headers = { 'X-OpenLaserPi': '1' }
  const row = await page.request.post('/api/cameras', {
    headers,
    data: { name: 'Prüfraster', provider: 'chart', enabled: true },
  })
  expect(row.ok()).toBe(true)
  const id = (await row.json()).id
  const controls: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/machine/control')) controls.push(req.url())
  })
  await page.goto('/#/cameras')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  await btn('Kalibrieren').click()
  await expect(modal.getByRole('img')).toBeVisible()
  await expect(btn('Speichern')).toBeEnabled()
  await btn('Speichern').click()
  await btn('Ausrichtung prüfen').click()
  const image = modal.locator('.calibration img')
  await expect(image).toBeVisible()
  await expect(btn('Abweichungen berechnen')).toBeDisabled()
  const box = (await image.boundingBox())!
  for (const [x, y] of [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.75, 0.75],
    [0.25, 0.75],
  ]) {
    await image.click({ position: { x: box.width * x, y: box.height * y } })
  }
  await expect(btn('Abweichungen berechnen')).toBeEnabled()
  const px = modal.getByLabel('Bild X (%)', { exact: true })
  const getX = async () => Number((await px.inputValue()).replace(',', '.'))
  const startX = await getX()
  await btn('Ein Pixel nach rechts').click()
  expect(await getX()).toBeCloseTo(startX + 100 / 640, 5)
  await btn('Ein Pixel nach rechts').press('ArrowLeft')
  expect(await getX()).toBeCloseTo(startX, 5)
  await btn('Ein Pixel nach rechts').blur()
  await shot(page, 'alignment')
  await modal.screenshot({ path: '../.tmp/screens/alignment-dialog.png' })
  await scan(page)
  await btn('Punkt hinzufügen').click()
  await expect(btn('Abweichungen berechnen')).toBeDisabled()
  await btn('Gewählten Punkt entfernen').click()
  const picker = modal.getByRole('combobox', { name: 'Referenzpunkt' })
  for (const [i, [u, v]] of [
    ['25,75', '26'],
    ['75', '25'],
    ['75', '75'],
    ['25', '75'],
  ].entries()) {
    await picker.selectOption(String(i))
    await modal.getByLabel('Bild X (%)', { exact: true }).fill(u)
    await modal.getByLabel('Bild Y (%)', { exact: true }).fill(v)
  }
  await page.setViewportSize({ width: 375, height: 844 })
  await modal.locator('summary').click()
  const ref = modal.getByLabel('Fläche X (mm)', { exact: true })
  await ref.fill('401')
  await expect(ref).toHaveAttribute('aria-invalid', 'true')
  await expect(btn('Abweichungen berechnen')).toBeDisabled()
  await ref.fill('100')
  await ref.blur()
  await modal.evaluate((d) => (d.scrollTop = 0))
  await shot(page, 'alignment-mobile')
  await scan(page)
  await btn('Abweichungen berechnen').click()
  await expect(modal.getByText('5,000 mm', { exact: true })).toBeVisible()
  await expect(modal.getByText('2,500 mm', { exact: true })).toBeVisible()
  await modal.evaluate((d) => (d.scrollTop = 0))
  await shot(page, 'alignment-report-mobile')
  await scan(page)
  const downloaded = page.waitForEvent('download')
  await btn('Messwerte herunterladen').click()
  const stream = await (await downloaded).createReadStream()
  const parts: Buffer[] = []
  for await (const chunk of stream) parts.push(chunk)
  const data = JSON.parse(Buffer.concat(parts).toString('utf8'))
  expect(data.marks).toHaveLength(4)
  expect(data.maximum).toBeCloseTo(5)
  expect(data.frameTime).toBeGreaterThan(0)
  expect(data.cameraId).toBe(id)
  expect(data.checkedAt).toBeGreaterThanOrEqual(data.frameTime)
  await expect(modal.locator('.offsets-map circle')).toHaveCount(9)
  await expect(modal.locator('.offset-max')).toHaveCount(1)
  expect(data).not.toHaveProperty('ticket')
  expect(data).not.toHaveProperty('source')
  await btn('Punkte bearbeiten').click()
  await expect(image).toBeVisible()
  const camera = (await (await page.request.get('/api/cameras')).json())[0]
  const edit = await page.request.put('/api/cameras/' + id + '?revision=2', {
    headers,
    data: { ...camera.config, name: 'Neue Ansicht' },
  })
  expect(edit.ok()).toBe(true)
  await expect(modal.getByText(/Das Standbild ist abgelaufen/)).toBeVisible()
  await expect(image).toHaveCount(0)
  await expect(btn('Abweichungen berechnen')).toHaveCount(0)
  expect(controls).toEqual([])
})

test('An already visible Studio overlay never substitutes a reconfigured source', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const result = await page.request.post('/api/cameras', {
    headers,
    data: {
      name: 'Camera One',
      provider: 'chart',
      enabled: true,
      calibration: {
        corners: [
          [0.1, 0.1],
          [0.9, 0.1],
          [0.9, 0.9],
          [0.1, 0.9],
        ],
      },
    },
  })
  const row = await result.json()
  await page.goto('/#/workspace/new')
  const picker = page.getByRole('combobox', { name: 'Camera overlay' })
  await picker.selectOption({ index: 1 })
  const overlay = page.locator('svg.design-bed image')
  await expect(overlay).toHaveCount(1)
  const other = await page.context().newPage()
  await other.goto('/#/cameras')
  await other.getByRole('button', { name: 'Edit camera' }).click()
  await other.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Camera Two')
  await other.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(other.getByRole('dialog')).toHaveCount(0)
  await page.bringToFront()
  await expect(picker.locator('option').last()).toContainText('Camera Two')
  await expect(picker).toHaveValue('')
  await expect(overlay).toHaveCount(0)
  await picker.selectOption({ index: 1 })
  await expect(overlay).toHaveCount(1)
  const removed = await page.request.delete('/api/cameras/' + row.id + '?revision=2', { headers })
  expect(removed.ok()).toBe(true)
  await expect(picker).toHaveCount(0)
  await expect(overlay).toHaveCount(0)
  await other.close()
})

test('View a test chart without saving and explicitly opt in to a simulated source', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/cameras')
  await page.getByRole('button', { name: 'Try a test image' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('img')).toBeVisible()
  await expect
    .poll(() => modal.getByRole('img').evaluate((node) => (node as HTMLImageElement).naturalWidth))
    .toBe(640)
  expect(await (await page.request.get('/api/cameras')).json()).toEqual([])
  await modal.getByRole('button', { name: 'Set up simulated camera' }).click()
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.camera-view img')).toBeVisible()
  await expect(page.getByText(/Test image · /)).toBeVisible()
  await scan(page)
})

test('Broker topics copy independently and a connection check does not save settings', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 820, height: 920 })
  // Isolate both reads and writes from the system clipboard in every engine.
  await page.addInitScript(() => {
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          copied = value
        },
        readText: async () => copied,
      },
    })
  })
  const requests: string[] = []
  await page.route('**/api/integrations/mqtt/check', async (r) => {
    requests.push(r.request().method())
    await r.fulfill({ json: { network: 'ok', tls: 'ok', login: 'rejected' } })
  })
  await page.goto('/#/integrations')
  const topics = page.locator('.broker-topic')
  await expect(topics).toHaveCount(5)
  const row = topics.filter({ hasText: 'Statusthema' })
  await row.getByRole('button').click()
  await expect(row.getByText('Kopiert · Statusthema')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    await row.locator('code').textContent(),
  )
  await page.locator('input[placeholder="mqtt.local"]').fill('fixture.invalid')
  await page.getByRole('textbox', { name: 'Benutzername' }).fill('tester')
  await page.locator('input[type=password]').fill(randomBytes(15).toString('hex'))
  await page.getByRole('button', { name: 'Verbindung prüfen' }).click()
  await expect(page.locator('.broker-results')).toContainText('Vom Broker abgelehnt')
  expect(requests).toEqual(['POST'])
  expect((await (await page.request.get('/api/integrations/mqtt')).json()).config.host).toBe('')
  await scan(page)
  await shot(page, 'mqtt-check')
  await page.locator('input[placeholder="mqtt.local"]').fill('replacement.invalid')
  await expect(page.locator('.broker-results')).toHaveCount(0)
})

test('LightBurn entry explains native projects before accepting a program', async ({ page }) => {
  await signed(page)
  await page.goto('/#/files')
  await page.getByRole('button', { name: 'Exchange with LightBurn' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal).toContainText('.lbrn2')
  const selection = page.waitForEvent('filechooser')
  await modal.getByRole('button', { name: 'Choose exported G-code' }).click()
  await (await selection).setFiles('../examples/outline.gcode')
  await expect(modal.getByRole('heading', { name: 'outline.gcode' })).toBeVisible()
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
})
