import { test, expect } from './isolated'
import { signed, shot, scan } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }

test('Add a laser from Machine in German with only two required fields and no port access', async ({
  page,
}) => {
  await signed(page, 'de')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/') && req.method() !== 'GET')
      writes.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/machine')
  await page.getByRole('button', { name: 'Laser hinzufügen' }).click()
  const modal = page.getByRole('dialog')
  const save = modal.getByRole('button', { name: 'Speichern und weiter' })
  await expect(modal.locator('input[required]')).toHaveCount(2)
  await expect(modal.getByLabel('Baudrate')).toBeHidden()
  await save.click()
  await expect(modal.getByLabel('Hersteller')).toBeFocused()
  await modal.getByLabel('Hersteller').fill('Laserwerk')
  await modal.getByLabel('Modell').fill('M5')
  await expect(modal.getByPlaceholder('Laserwerk M5')).toBeVisible()
  await shot(page, 'add-laser')
  await scan(page)
  await page.setViewportSize({ width: 360, height: 740 })
  await shot(page, 'add-laser-mobile')
  await scan(page)
  await modal.locator('.profile-details > summary').click()
  const width = modal.getByLabel('Breite (mm)', { exact: true })
  await width.fill('10..2')
  await modal.locator('.profile-details > summary').click()
  await save.click()
  await expect(width).toBeFocused()
  await expect(width).toHaveAttribute('aria-invalid', 'true')
  await width.fill('203,5')
  await save.click()
  await expect(modal).toHaveCount(0)
  await expect(page.locator('.top .state')).toHaveText('Getrennt')
  await expect(page.getByText('Laserwerk M5', { exact: true }).first()).toBeAttached()
  const m = (await (await page.request.get('/api/status')).json()).machine
  expect(m.profile).toMatchObject({
    name: 'Laserwerk M5',
    protocol: 'grbl',
    width: 203.5,
    height: null,
    port: '',
  })
  expect(m.connected).toBe(false)
  expect(writes).toEqual(['/api/profiles/select-new'])
  expect(await (await page.request.get('/api/profiles')).json()).toHaveLength(2)
})

test('A stale form may save a draft from Profiles but cannot switch the machine', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/profiles')
  await page.getByRole('button', { name: 'Add laser' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Manufacturer').fill('Example')
  await modal.getByLabel('Model').fill('Mk 3')
  expect((await page.request.post('/api/profiles/simulator/select', { headers })).ok()).toBeTruthy()
  await expect(modal.getByRole('button', { name: 'Save and continue' })).toBeDisabled()
  await expect(modal.getByText(/Machine state changed/)).toBeVisible()
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.profile-row').filter({ hasText: 'Example Mk 3' })).toBeVisible()
  expect((await (await page.request.get('/api/status')).json()).machine.simulation).toBe(true)
})

test('German Studio prepares the exact drawing once and waits for deliberate start', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/') && req.method() === 'POST')
      writes.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Schlüsselanhänger')
  await go('Schneiden')
  const power = page.getByLabel('Leistung (%)', { exact: true })
  await power.fill('17,5')
  await power.blur()
  await go('Rechteck')
  await go('G-Code erzeugen')
  await expect(modal.getByText(/17,5%/)).toBeVisible()
  await shot(page, 'quick-job')
  await scan(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'quick-job-mobile')
  await scan(page)
  await go('Auftrag vorbereiten')
  await expect(page).toHaveURL(/#\/jobs\/[a-f0-9]{32}$/)
  const start = page.getByRole('button', { name: 'Simulation starten' })
  await expect(start).toBeDisabled()
  await expect(page.getByText(/Vorprüfung bestanden/)).toBeVisible()
  expect(writes.filter((p) => p.endsWith('/preflight'))).toHaveLength(1)
  expect(writes.filter((p) => p.endsWith('/generate'))).toHaveLength(1)
  expect(writes.filter((p) => p === '/api/jobs')).toHaveLength(1)
  expect(writes.some((p) => /\/(frame|start|control)$/.test(p))).toBe(false)
  const history = async () => await (await page.request.get('/api/jobs')).json()
  const queue = await history()
  expect(queue.stats.queued).toBe(1)
  const record = queue.items[0]
  expect(await (await page.request.get('/api/jobs/' + record.id + '/download')).text()).toContain(
    'S175',
  )
  await page.getByRole('checkbox', { name: /Ich bin vor Ort/ }).check()
  await start.click()
  await expect(page.locator('.state.completed').first()).toBeVisible({ timeout: 30000 })
  expect((await history()).stats.completed).toBe(1)
})

test('Imported G-code stays byte-identical and a reload does not replay a preflight', async ({
  page,
}) => {
  await signed(page)
  const program = 'G21 G90\nM5\nG0 X2 Y2\nM4 S200\nG1 X12 F1200\nM5\n'
  const transfer = await page.request.post('/api/files', {
    headers,
    multipart: {
      file: { name: 'Example.nc', mimeType: 'text/plain', buffer: Buffer.from(program) },
    },
  })
  expect(transfer.ok()).toBe(true)
  const file = await transfer.json()
  let preflights = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/preflight')) preflights++
  })
  await page.goto('/#/files/' + file.id)
  const prepare = page.getByRole('button', { name: 'Prepare job' })
  await expect(prepare).toBeEnabled()
  await shot(page, 'file-prepare')
  await scan(page)
  await prepare.click()
  await expect(page.getByRole('button', { name: 'Start simulation' })).toBeDisabled()
  await page.getByRole('checkbox', { name: /I am present/ }).check()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Preflight' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Start simulation' })).toHaveCount(0)
  expect(preflights).toBe(1)
  const queue = (await (await page.request.get('/api/jobs')).json()).items
  expect(queue).toHaveLength(1)
  expect(queue[0]).toMatchObject({ hash: file.hash, state: 'queued' })
  expect(await (await page.request.get('/api/jobs/' + queue[0].id + '/download')).text()).toBe(
    program,
  )
})

test('A failed check after queueing can be retried on the same entry without movement', async ({
  page,
}) => {
  await signed(page)
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const sent: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST') sent.push(new URL(req.url()).pathname)
  })
  await page.route(
    '**/api/jobs/*/preflight',
    async (r) => {
      await r.fulfill({ status: 409, json: { code: 'changedState' } })
    },
    { times: 1 },
  )
  await page.goto('/#/workspace/new')
  await go('Ellipse')
  await go('Frame workpiece')
  const modal = page.getByRole('dialog')
  await modal.getByLabel(/I am present/).check()
  await modal.getByRole('button', { name: 'Frame workpiece' }).click()
  await expect(page).toHaveURL(/#\/jobs\/[a-f0-9]{32}$/)
  await expect(page.getByRole('alert')).toContainText('Machine state changed')
  await go('Preflight')
  await expect(page.getByRole('button', { name: 'Start simulation' })).toBeDisabled()
  expect(sent.filter((p) => p === '/api/jobs')).toHaveLength(1)
  expect(sent.filter((p) => p.endsWith('/preflight'))).toHaveLength(2)
  expect(sent.some((p) => p.endsWith('/frame') || p.endsWith('/start'))).toBe(false)
  expect((await (await page.request.get('/api/jobs')).json()).stats.queued).toBe(1)
})

test('The machine switcher preserves unsaved geometry and an edit revises the disconnected laser', async ({
  page,
}) => {
  await signed(page)
  const base = {
    name: 'Bench',
    version: 1,
    protocol: 'grbl',
    manufacturer: 'Example',
    model: 'Workshop',
  }
  const response = await page.request.post('/api/profiles', { headers, data: base })
  expect(response.ok()).toBe(true)
  const saved = await response.json()
  const modal = page.getByRole('dialog')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const picker = page.getByRole('button', { name: /^Switch machine · / })
  const attempts: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/machine/') && req.method() !== 'GET')
      attempts.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/workspace/new')
  await go('Rectangle')
  const width = page.getByLabel('Width', { exact: true })
  await width.fill('28.4')
  await width.blur()
  await picker.click()
  await expect(modal.getByRole('button', { name: 'Select · Bench' })).toBeVisible()
  await shot(page, 'switch-machine')
  await scan(page)
  await modal.getByRole('button', { name: /Select · Bench/ }).click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByText(/This project belongs/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Generate G-code' })).toBeDisabled()
  await expect(width).toHaveValue('28.4')
  await page.setViewportSize({ width: 360, height: 800 })
  await picker.click()
  await shot(page, 'switch-machine-mobile')
  await scan(page)
  await modal.getByRole('button', { name: /Select · OpenLaserPi Virtual 400/ }).click()
  await expect(page.getByRole('button', { name: 'Generate G-code' })).toBeEnabled()
  await expect(width).toHaveValue('28.4')
  await picker.click()
  await modal.getByRole('button', { name: /Select · Bench/ }).click()
  await expect(page.locator('.top .state')).toHaveText('Disconnected')
  await page.goto('/#/machine')
  await go('Edit laser')
  await modal.getByLabel('Width (mm)', { exact: true }).fill('300.5')
  await modal.getByLabel('Detected devices').selectOption('manual')
  await modal.getByLabel('Serial port', { exact: true }).fill('/dev/serial/by-id/fixture')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(modal).toHaveCount(0)
  const record = await (await page.request.get('/api/status')).json()
  expect(record.machine).toMatchObject({
    profileId: saved.id,
    revision: 2,
    state: 'disconnected',
    profile: { width: 300.5, port: '/dev/serial/by-id/fixture' },
  })
  expect(await (await page.request.get('/api/profiles')).json()).toHaveLength(2)
  expect(attempts).toEqual([])
})

test('The profile editor detects a USB cable and suggests its stable path without selecting or opening it', async ({
  page,
}) => {
  await signed(page)
  const device = {
    path: '/dev/serial/by-id/atelier',
    device: '/dev/ttyUSB0',
    description: 'Atelier USB',
    serial: 'fixture',
  }
  let connected = false
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/machine/') && req.method() !== 'GET') writes.push(req.url())
  })
  await page.route('**/api/machine/ports', (route) =>
    route.fulfill({ json: { ports: connected ? [device] : [] } }),
  )
  await page.goto('/#/machine')
  await page.getByRole('button', { name: 'Add laser' }).click()
  const modal = page.getByRole('dialog')
  const port = modal.getByRole('combobox', { name: 'USB connection', exact: true })
  await expect(modal.getByText('Plug in the USB cable.', { exact: false })).toBeVisible()
  connected = true
  const offer = modal.getByRole('button', { name: 'Use this port' })
  await expect(offer).toBeVisible({ timeout: 11000 })
  await expect(port).toHaveValue('')
  await port.selectOption('manual')
  await modal.getByLabel('Serial port', { exact: true }).fill(device.device)
  await modal.getByRole('button', { name: 'Rescan devices' }).click()
  await port.selectOption(device.device)
  await expect(modal.getByText('The same device has', { exact: false })).toBeVisible()
  await offer.click()
  await expect(port).toHaveValue(device.path)
  connected = false
  await modal.getByRole('button', { name: 'Rescan devices' }).click()
  await expect(modal.getByText('Port unavailable.', { exact: false })).toBeVisible()
  await expect(port).toHaveValue(device.path)
  expect(writes).toEqual([])
})

test('Find a material and remove the reviewed job without losing its file or starting another job', async ({
  page,
}) => {
  await signed(page, 'de')
  const headers = { 'X-OpenLaserPi': '1' }
  const file = await page.request.post('/api/files', {
    headers,
    multipart: {
      file: {
        name: 'Anhänger.nc',
        mimeType: 'text/plain',
        buffer: Buffer.from('G21 G90\nM5\nG0 X2 Y2\nG1 X12 F1200\nM5\n'),
      },
    },
  })
  expect(file.ok()).toBe(true)
  const { id } = await file.json()
  for (const material of ['Birke 3 mm', 'Buche 4 mm']) {
    const response = await page.request.post('/api/jobs', {
      headers,
      data: { file: id, material, project: 'Prüfung' },
    })
    expect(response.ok()).toBe(true)
  }
  const motion: string[] = []
  page.on('request', (req) => {
    if (/\/(frame|control|start)$/.test(req.url())) motion.push(req.url())
  })
  await page.goto('/#/jobs')
  await expect(page.locator('.job-row')).toHaveCount(2)
  const search = page.getByRole('searchbox', { name: 'Aufträge suchen' })
  await page.getByRole('button', { name: 'Heute', exact: true }).click()
  await page.getByLabel('Maschinenprofil für Aufträge').selectOption({ index: 1 })
  await expect(page.getByText('Treffer · 2')).toBeVisible()
  await search.fill('BUCHE Prüfung')
  await expect(page.locator('.job-row')).toHaveCount(1)
  await expect(page.locator('.job-row')).toContainText('Buche 4 mm')
  await page.getByLabel('Auftragsstatus').selectOption('completed')
  await expect(page.getByText('Treffer · 0')).toBeVisible()
  await page.getByLabel('Auftragsstatus').selectOption('queued')
  await expect(page.locator('.job-row')).toHaveCount(1)
  await page.setViewportSize({ width: 360, height: 780 })
  await scan(page)
  await shot(page, 'find-job-mobile')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Vorprüfung starten').click()
  await expect(page.getByText('Vorprüfung bestanden')).toBeVisible()
  await expect(page.locator('.review-ok')).toContainText('Nur Fahrbewegungen')
  await expect(page.locator('.job-mini svg')).toBeVisible()
  await page.getByRole('button', { name: 'Aufträge', exact: true }).click()
  await expect(page.locator('.job-checked')).toContainText('Hier geprüft')
  await button('Details').click()
  await expect(button('Simulation starten')).toHaveCount(0)
  await button('Vorprüfung').click()
  await page.getByRole('checkbox', { name: /Ich bin vor Ort/ }).check()
  await button('Aus Warteschlange entfernen').click()
  await button('Abbrechen').click()
  await expect(button('Simulation starten')).toBeDisabled()
  await button('Aus Warteschlange entfernen').click()
  await button('Auftrag entfernen').click()
  await expect(page).toHaveURL(/#\/jobs$/)
  await expect(search).toHaveValue('BUCHE Prüfung')
  await expect(page.getByText('Treffer · 0')).toBeVisible()
  await button('Filter löschen').click()
  await expect(page.locator('.job-row')).toHaveCount(1)
  await expect(page.locator('.job-row')).toContainText('Birke 3 mm')
  const remaining = await (await page.request.get('/api/jobs?view=board')).json()
  expect(remaining.queue.map((job: { material: string }) => job.material)).toEqual(['Birke 3 mm'])
  expect((await page.request.get('/api/files/' + id + '/download')).ok()).toBe(true)
  expect(motion).toEqual([])
})
