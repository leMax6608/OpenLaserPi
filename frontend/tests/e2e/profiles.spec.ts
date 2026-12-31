import { importExample } from './helpers'
import { test, expect } from './isolated'
import { readFile } from 'node:fs/promises'
import { shot, signed, scan } from './helpers'

test('USB setup uses enumeration only, and snapshots stay separate from live status', async ({
  page,
}) => {
  await signed(page)
  const example = await importExample(page)
  const headers = { 'X-OpenLaserPi': '1' }
  expect((await page.request.post('/api/profiles/' + example + '/select', { headers })).ok()).toBe(
    true,
  )
  const device = {
    path: '/dev/serial/by-id/fixture',
    device: '/dev/fake',
    serial: 'Fixture 01',
    description: 'Test USB fixture',
  }
  let probes = 0
  await page.route('**/api/machine/ports*', (route) =>
    route.fulfill({
      json: {
        enabled: true,
        ports: [device],
        ticket: 'fixture',
        queries: ['?', '$I', '$$', '$G'],
      },
    }),
  )
  await page.route('**/api/machine/inspect', (route) => {
    probes++
    expect(route.request().postDataJSON()).toEqual({ isolated: true, ticket: 'fixture' })
    return route.fulfill({
      json: {
        protocol: 'grbl',
        captured: 1720000000,
        identity: ['[VER:1.1h.fixture]'],
        units: 'mm',
        settings: { 30: 1000, 130: 400 },
        status: { machine: [5, 3, 0] },
      },
    })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/#/connections/profile')
  const setup = page.getByRole('group', { name: 'Connect a USB device to this profile' })
  await expect(setup).toHaveCount(1)
  await expect(button('Save USB settings')).toHaveCount(1)
  await expect(setup.getByLabel('Detected devices')).toHaveValue(device.path)
  await expect(button('Save USB settings')).toBeEnabled()
  await expect(button('Inspect controller')).toHaveCount(0)
  expect(probes).toBe(0)
  // Opening the complete editor remains possible without saving the port first.
  await button('Edit laser').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Detected devices').selectOption(device.path)
  await dialog.locator('summary').filter({ hasText: 'Controller' }).click()
  await dialog.getByLabel('Baud rate').selectOption('115200')
  await scan(page)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect((await (await page.request.get('/api/status')).json()).machine).toMatchObject({
    profileId: example,
    revision: 2,
  })
  expect(await (await page.request.get('/api/profiles')).json()).toHaveLength(2)
  await expect(page.getByText('Fixture 01')).toBeVisible()
  await expect(button('Inspect controller')).toBeDisabled()
  expect(probes).toBe(0)
  await page.getByLabel(/I have isolated/).check()
  await button('Inspect controller').click()
  await expect(page.getByText('Read-only snapshot')).toBeVisible()
  await expect(page.getByText('$30 · Maximum spindle value')).toBeVisible()
  await expect(button('Inspect controller')).toBeDisabled()
  await expect(page.locator('.top .state')).toHaveText('Disconnected')
  expect(probes).toBe(1)
  await page.setViewportSize({ width: 360, height: 800 })
  if (await page.locator('.toast button').count()) await page.locator('.toast button').click()
  await shot(page, 'diagnostics-mobile')
  await scan(page)
  expect((await page.request.post('/api/profiles/simulator/select', { headers })).ok()).toBe(true)
  await expect(page.locator('.top .state')).toHaveText('Idle')
  await expect(button('Inspect controller')).toHaveCount(0)
})

test('Saved reports compare GRBL settings offline and scope Marlin capabilities', async ({
  page,
}) => {
  await signed(page)
  const example = await importExample(page, 'grbl')
  const headers = { 'X-OpenLaserPi': '1' }
  const generic = (await (await page.request.get('/api/profiles')).json()).find(
    (p: { id: string }) => p.id === example,
  ).data
  const created = await page.request.post('/api/profiles', {
    headers,
    data: { ...generic, name: 'Review only', maxPower: 500, width: 200, height: 200 },
  })
  expect(created.ok()).toBe(true)
  await page.goto('/#/profiles')
  await page.getByRole('button', { name: 'Review firmware report' }).click()
  const modal = page.getByRole('dialog')
  const field = modal.getByLabel('Saved response')
  await modal.locator('input[accept=".txt"]').setInputFiles({
    name: 'saved.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('[VER:1.1h.20190825:]\n$30=1000\n$31=0\n$32=1\n$130=200.0\nok'),
  })
  const analyze = () => modal.getByRole('button', { name: 'Analyze report' }).click()
  await analyze()
  await modal.getByLabel('Compare with profile').selectOption({ label: 'Review only' })
  await expect(modal.getByText('Check difference')).toHaveCount(1)
  await expect(modal.getByText('1.1h.20190825', { exact: true })).toBeVisible()
  await shot(page, 'profiles-report')
  await page.setViewportSize({ width: 320, height: 680 })
  await modal.getByText('Check difference').scrollIntoViewIfNeeded()
  expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
  await shot(page, 'report-small')
  await scan(page)
  await field.fill('FIRMWARE_NAME:Marlin 2.1.2.5\nCap:ARCS:1\nCap:EMERGENCY_PARSER:0')
  await analyze()
  await expect(modal.getByText('Arc commands')).toBeVisible()
  await expect(modal.getByText(/Marlin reports build features/)).toBeVisible()
  await page.setViewportSize({ width: 360, height: 740 })
  await shot(page, 'profiles-mobile')
  await modal.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Review firmware report' }).click()
  await expect(field).toBeEmpty()
  expect((await (await page.request.get('/api/status')).json()).machine.profileId).toBe('simulator')
})

test('Jog units, speed guard and virtual rotary feedback', async ({ page }) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const source = (await (await page.request.get('/api/status')).json()).machine.profile
  const created = await page.request.post('/api/profiles', {
    headers,
    data: {
      ...source,
      name: 'Rotary simulation',
      axes: 'XYA',
      capabilities: { ...source.capabilities, rotary: true },
    },
  })
  expect(created.ok()).toBe(true)
  expect(
    (
      await page.request.post('/api/profiles/' + (await created.json()).id + '/select', { headers })
    ).ok(),
  ).toBe(true)
  await page.goto('/#/machine')
  const go = (name: string) => page.getByRole('button', { name, exact: true })
  const unit = page.getByLabel('Jog units')
  await unit.selectOption('mm/s')
  await expect(page.getByLabel('Speed (mm/s)')).toHaveValue('10')
  await unit.selectOption('in/min')
  await page.getByLabel('Step size (in)').selectOption({ label: '0.5' })
  await page.getByLabel('Speed (in/min)').fill('999')
  await expect(go('X+')).toBeDisabled()
  await page.getByLabel('Speed (in/min)').fill('60')
  await go('X+').click()
  const position = page.locator('tbody').first()
  await expect(position).toContainText('0.5000')
  await unit.selectOption('mm/min')
  await expect(page.getByLabel('Speed (mm/min)')).toHaveValue('1524')
  await expect(position).toContainText('12.70')
  await go('A +').click()
  await expect(position).toContainText('5.00 °')
  await shot(page, 'rotary')
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'rotary-mobile')
  await scan(page)
})

// Tiny local fixture. Every offset is computed from ASCII so the reader has a valid xref.

test.describe('USB observation', () => {
  test.skip(
    process.platform === 'win32',
    'The isolated serial peer requires POSIX pseudo-terminals',
  )
  test.use({ serialRig: true })
  test('GRBL stays read-only across explicit close and leaving the page', async ({ page }) => {
    await signed(page)
    const example = await importExample(page, 'grbl')
    const headers = { 'X-OpenLaserPi': '1' }
    const profiles = await (await page.request.get('/api/profiles')).json()
    const base = profiles.find((item: { id: string }) => item.id === example).data
    const { ports } = await (await page.request.get('/api/machine/ports')).json()
    expect(ports).toHaveLength(1)
    expect(ports[0].serial).toBe('PTY specimen')
    const copy = await page.request.post('/api/profiles', {
      headers,
      data: { ...base, port: ports[0].path, name: 'GRBL · test port' },
    })
    expect(copy.ok()).toBe(true)
    const key = (await copy.json()).id
    expect((await page.request.post('/api/profiles/' + key + '/select', { headers })).ok()).toBe(
      true,
    )
    const status = async () => (await (await page.request.get('/api/status')).json()).machine
    await page.goto('/#/machine')
    await expect(page.getByText('PTY specimen')).toBeVisible()
    await expect(page.getByText('? → $I → $$ → $G', { exact: true })).toBeVisible()
    const observe = page.getByLabel(/Observe GRBL status/)
    const isolated = page.getByLabel(/I have isolated/)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await isolated.check()
    await observe.check()
    await expect(page.getByText('During observation only the status query repeats.')).toBeVisible()
    await shot(page, 'observation-queries')
    await expect(isolated).not.toBeChecked()
    await expect(button('Start observation')).toBeDisabled()
    expect((await status()).inspection).toBe(false)
    await isolated.check()
    await button('Start observation').click()
    await expect(button('End observation')).toBeVisible()
    await expect(page.getByText('40 · 15 · 0')).toBeVisible()
    await expect.poll(async () => (await status()).observation?.samples ?? 0).toBeGreaterThan(1)
    const now = await status()
    expect(now.state).toBe('disconnected')
    expect(now.connected).toBe(false)
    expect(now.position).toBeNull()
    await shot(page, 'observation')
    await scan(page)
    await page.setViewportSize({ width: 360, height: 800 })
    await shot(page, 'observation-mobile')
    await scan(page)
    await button('End observation').click()
    await expect(page.getByText('Read-only snapshot')).toBeVisible()
    await expect(page.getByText(/Observation ended on request/)).toBeVisible()
    await expect(page.getByText(/hidden-test-identifier/)).toHaveCount(0)
    await expect((await status()).observation).toBeNull()
    await button('Search for USB ports').click()
    await observe.check()
    await isolated.check()
    await button('Start observation').click()
    await expect(page.getByText('40 · 15 · 0')).toBeVisible()
    await page.goto('/#/dashboard')
    await expect.poll(async () => (await status()).inspection).toBe(false)
    expect((await status()).observation).toBeNull()
    expect((await page.request.post('/api/profiles/simulator/select', { headers })).ok()).toBe(true)
  })
})

test('Profile versions show differences and reject stale restoration without activation', async ({
  page,
}) => {
  await signed(page, 'de')
  await importExample(page)
  const unexpected: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/machine/inspect') || req.url().includes('/select'))
      unexpected.push(req.url())
  })
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/profiles')
  await page.getByLabel('Weitere Aktionen · SCULPFUN S30').click()
  await go('Duplizieren · SCULPFUN S30')
  await modal.getByLabel('Name', { exact: true }).fill('Prüfprofil')
  await modal.locator('summary').filter({ hasText: 'Modell und Lasermodul' }).click()
  await modal.getByLabel('Variante', { exact: true }).fill('Muster A')
  await modal.getByLabel('Erkannte Geräte').selectOption('manual')
  await modal.getByLabel('Serieller Anschluss', { exact: true }).fill('/dev/serial/by-id/fixture')
  await modal.locator('summary').filter({ hasText: 'Notizen' }).click()
  await modal.getByLabel('Notizen', { exact: true }).fill('Nur ein Test')
  await go('Speichern')
  const start = page.locator('.profile-row').filter({ hasText: 'Prüfprofil' })
  await expect(start).toContainText('Version 1')
  await go('Bearbeiten · Prüfprofil')
  await expect(modal.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled()
  await modal.locator('summary').filter({ hasText: 'Modell und Lasermodul' }).click()
  await modal.getByLabel('Variante', { exact: true }).fill('Muster B')
  await modal.getByLabel('Breite (mm)', { exact: true }).fill('203.5')
  await modal.getByLabel('Firmware', { exact: true }).fill('Protokolltest')
  await go('Speichern')
  await expect(start).toContainText('Version 2')
  await page.getByLabel('Weitere Aktionen · Prüfprofil').click()
  await go('Profilverlauf · Prüfprofil')
  const comp = modal.getByRole('region', { name: 'Geänderte Werte vergleichen' })
  await expect(comp).toContainText('203,5 mm')
  await expect(comp).toContainText('Muster A')
  await expect(comp).toContainText('Muster B')
  const save = modal.getByRole('button', { name: 'Als neue Version wiederherstellen' })
  await expect(save).toBeDisabled()
  await shot(page, 'profile-history')
  await scan(page)
  await modal.getByRole('checkbox').check()
  await expect(save).toBeEnabled()
  const entries = async () =>
    (await (await page.request.get('/api/profiles')).json()).find(
      (e: { name: string }) => e.name === 'Prüfprofil',
    )
  const copy = await entries()
  expect(
    (
      await page.request.put('/api/profiles/' + copy.id + '?revision=2', {
        headers: { 'X-OpenLaserPi': '1' },
        data: { ...copy.data, variant: 'Weitere Eingabe' },
      })
    ).ok(),
  ).toBe(true)
  await expect(modal.getByText(/Eine andere Sitzung/)).toBeVisible()
  await expect(save).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 'profile-list-mobile')
  await go('Profilverlauf · Prüfprofil')
  await expect(comp).toContainText('Weitere Eingabe')
  await modal.getByRole('checkbox').check()
  await modal.getByRole('combobox', { name: 'Frühere Version', exact: true }).selectOption('1')
  await expect(save).toBeDisabled()
  await expect(comp).toContainText('Muster A')
  await shot(page, 'profile-history-mobile')
  await scan(page)
  await modal.getByRole('checkbox').check()
  await save.click()
  await expect(start).toContainText('Version 4')
  expect((await entries()).data.variant).toBe('Muster A')
  for (const full of [false, true]) {
    await go('Profil exportieren · Prüfprofil')
    const box = modal.getByRole('checkbox')
    await expect(box).not.toBeChecked()
    if (full) await box.check()
    const download = page.waitForEvent('download')
    await go('Herunterladen')
    const file = JSON.parse(await readFile(await (await download).path(), 'utf8'))
    expect(file).toMatchObject({
      name: 'Prüfprofil',
      variant: 'Muster A',
      port: full ? '/dev/serial/by-id/fixture' : '',
      notes: full ? 'Nur ein Test' : '',
    })
  }
  expect(unexpected).toEqual([])
  expect((await (await page.request.get('/api/status')).json()).machine.profileId).toBe('simulator')
})

test('Changing the PWM scale invalidates a copied preset until the new profile is reviewed', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const status = async () => (await (await page.request.get('/api/status')).json()).machine
  const p = { ...(await status()).profile, name: 'Virtual scale check' }
  const copy = await page.request.post('/api/profiles', { headers, data: p })
  expect(copy.ok()).toBe(true)
  const id = (await copy.json()).id
  const route = '/api/profiles/' + id
  const name = 'Wood 4 mm'
  const own = await page.request.post('/api/materials', {
    headers,
    data: {
      name,
      category: 'Wood',
      version: 1,
      thickness: 4,
      personal: true,
      status: 'tested',
      notes: 'Simulator fixture. No material evidence.',
      settings: {
        operation: 'cut',
        profileId: id,
        unit: 'mm/min',
        speed: 650,
        power: 5,
        passes: 2,
      },
    },
  })
  expect(own.ok()).toBe(true)
  const row = await own.json()
  expect(row.data.settings.profileRevision).toBe(1)
  await page.goto('/#/materials')
  await page.getByRole('button', { name: 'Edit · ' + name, exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Edit preset' })
  const save = modal.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeEnabled()
  const requestedPower = modal.getByLabel('Power (%)', { exact: true })
  await requestedPower.fill('16.15')
  await expect(modal.getByText('Commanded PWM · 162 / 1000')).toBeVisible()
  const slider = modal.getByRole('slider', { name: 'Commanded PWM' })
  await expect(slider).toHaveValue('16.15')
  await requestedPower.fill('101')
  await expect(slider).toBeDisabled()
  await expect(modal.getByText('Commanded PWM · —')).toBeVisible()
  await requestedPower.fill('5')
  await requestedPower.blur()
  await expect(slider).toHaveValue('5')
  expect(
    (
      await page.request.put(route + '?revision=1', { headers, data: { ...p, maxPower: 2000 } })
    ).ok(),
  ).toBe(true)
  const bind = modal.getByRole('button', { name: 'Apply settings to version 2' })
  await expect(bind).toBeVisible()
  await expect(modal.getByText(/PWM range 0–2000/)).toBeVisible()
  await expect(save).toBeDisabled()
  await page.keyboard.press('Escape')
  expect((await page.request.post(route + '/select?revision=2', { headers })).ok()).toBe(true)
  const entry = page.locator('.library-line').filter({ hasText: name })
  await expect(entry).toContainText('Profile changed · review settings')
  await expect(entry.getByRole('button', { name: 'Material test · ' + name })).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit · ' + name, exact: true }).click()
  await expect(bind).toBeVisible()
  await shot(page, 'material-recheck')
  await scan(page)
  await bind.click()
  await expect(modal.getByRole('combobox', { name: 'State' })).toHaveValue('untested')
  await expect(modal.getByText(/Changed material or process/)).toBeVisible()
  await save.click()
  await expect(modal).toHaveCount(0)
  await expect(entry.getByRole('button', { name: 'Material test · ' + name })).toBeVisible()
  const recipe = (await (await page.request.get('/api/materials')).json()).find(
    (v: { id: string }) => v.id === row.id,
  )
  expect(recipe).toMatchObject({
    revision: 2,
    data: {
      status: 'untested',
      settings: { profileId: id, profileRevision: 2, speed: 650, power: 5 },
    },
  })
  expect((await status()).state).toBe('idle')
})

test('Review an S30 frame and its personal 4 mm wood preset in a separate simulation', async ({
  page,
}) => {
  await signed(page, 'de')
  const example = await importExample(page)
  await page.setViewportSize({ width: 1366, height: 900 })
  const modal = page.getByRole('dialog')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const plan = 'Simulationsprofil erstellen · SCULPFUN S30'
  const original = page.locator('.profile-row').filter({ hasText: 'SCULPFUN S30' })
  const unexpected: string[] = []
  const selection: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/machine/') || req.url().includes('sculpfun.com'))
      unexpected.push(req.url())
    if (req.url().includes('/select')) selection.push(req.url())
  })
  await page.goto('/#/profiles')
  await original.getByRole('button', { name: 'Auswählen', exact: true }).click()
  await expect(original.getByRole('button', { name: 'Ausgewählt' })).toBeVisible()
  await page.goto('/#/materials')
  await go('Neues Material')
  await expect(modal).toContainText('SCULPFUN S30')
  await modal.getByLabel('Material', { exact: true }).fill('Holz')
  await modal.getByLabel('Stärke (mm)', { exact: true }).fill('4')
  await modal.getByLabel('Geschwindigkeit', { exact: true }).fill('420')
  await modal.getByLabel('Leistung (%)', { exact: true }).fill('0')
  await modal.getByLabel('Durchgänge', { exact: true }).fill('2')
  await go('Eine Vorlage speichern')
  await expect(modal).toHaveCount(0)
  await page.goto('/#/profiles')
  await page.getByLabel('Weitere Aktionen · SCULPFUN S30').click()
  await go(plan)
  const size = modal.getByRole('combobox', { name: 'Arbeitsfläche für die Simulation' })
  await expect(size).toHaveValue('custom')
  await expect(modal.getByLabel('Breite (mm)')).toHaveValue('')
  await expect(modal.getByRole('button', { name: 'Prüfen und Vorlagen wählen' })).toBeDisabled()
  await size.selectOption('frame:s30-pro-max-20')
  await expect(modal.getByText('370 × 360 mm', { exact: true })).toBeVisible()
  await size.selectOption('frame:s30-5')
  await expect(modal.getByText('380 × 385 mm', { exact: true })).toBeVisible()
  await expect(modal.getByRole('link')).toHaveAttribute('href', /https:\/\/www.sculpfun.com\//)
  await expect(page.locator('.toast')).toHaveCount(0)
  await shot(page, 's30-sim')
  await scan(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 's30-sim-small')
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await scan(page)
  await go('Prüfen und Vorlagen wählen')
  await modal.getByRole('checkbox', { name: /Holz/ }).check()
  await expect(modal).toContainText('Persönliche Vorlagenkopien · 1')
  await expect(modal.getByRole('button', { name: 'Simulationsprofil erstellen' })).toBeDisabled()
  await shot(page, 's30-sim-select')
  await scan(page)
  await modal.getByRole('checkbox', { name: /nur zur Simulation/ }).check()
  await go('Simulationsprofil erstellen')
  await expect(modal).toContainText('Simulationsprofil erstellt')
  expect(selection).toHaveLength(1)
  await go('Simulation auswählen')
  await expect(modal).toHaveCount(0)
  await page.setViewportSize({ width: 1366, height: 900 })
  const selected = page.locator('.profile-row').filter({ hasText: 'S30 · Simulation' })
  await expect(selected.getByRole('button', { name: 'Ausgewählt' })).toBeVisible()
  await expect(selected).toContainText('380 × 385 mm')
  const state = (await (await page.request.get('/api/status')).json()).machine
  expect(state).toMatchObject({
    simulation: true,
    state: 'idle',
    profile: { port: '', maxPower: 1000, width: 380, height: 385 },
  })
  const items = (await (await page.request.get('/api/materials')).json()).filter(
    (e: { name: string }) => e.name.startsWith('Holz'),
  )
  expect(items).toHaveLength(2)
  expect(
    items
      .map((e: { data: { settings: { profileId: string } } }) => e.data.settings.profileId)
      .sort(),
  ).toEqual([state.profileId, example].sort())
  expect(items[0].data).toMatchObject({
    status: 'untested',
    personal: true,
    thickness: 4,
    settings: { speed: 420, power: 0, passes: 2 },
  })
  await page.goto('/#/workspace/new')
  await go('Material wählen')
  await expect(modal).toContainText('Holz · 4 mm · Schneiden · Simulation')
  await go('Auf Ebene anwenden')
  await expect(page.getByLabel('Geschwindigkeit', { exact: true })).toHaveValue('420')
  await expect(page.getByLabel('Durchgänge', { exact: true })).toHaveValue('2')
  expect(selection).toHaveLength(2)
  expect(unexpected).toEqual([])
})

test('Simulation review checks manual limits and live changes before copying settings', async ({
  page,
}) => {
  await signed(page)
  const example = await importExample(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const original = await (
    await page.request.post('/api/materials', {
      headers,
      data: {
        name: 'Wood test',
        version: 1,
        category: 'Wood',
        personal: true,
        thickness: 4,
        settings: {
          operation: 'line',
          speed: 25,
          unit: 'mm/s',
          power: 0,
          profileId: example,
        },
      },
    })
  ).json()
  const modal = page.getByRole('dialog')
  const go = (name: string) => modal.getByRole('button', { name, exact: true }).click()
  await page.goto('/#/profiles')
  await page.getByLabel('More actions · SCULPFUN S30').click()
  await page.getByRole('button', { name: 'Create simulation profile · SCULPFUN S30' }).click()
  await modal.getByLabel('Width (mm)').fill('301.5')
  await modal.getByLabel('Height (mm)').fill('270')
  await modal.getByRole('combobox', { name: 'Feed and controller scale' }).selectOption('custom')
  const feed = modal.getByLabel('Maximum feed (mm/min)')
  await feed.fill('900')
  await modal.getByLabel('PWM maximum').fill('255.5')
  await expect(modal.getByRole('alert')).toContainText('65535')
  await modal.getByLabel('PWM maximum').fill('255')
  await go('Review and choose presets')
  const wood = modal.getByRole('checkbox', { name: /Wood test/ })
  await expect(wood).toBeDisabled()
  await expect(modal.getByText('Exceeds the selected feed limit')).toBeVisible()
  await go('Back')
  await feed.fill('1500')
  await go('Review and choose presets')
  await wood.check()
  const confirm = modal.getByRole('checkbox', { name: /for simulation only/ })
  await confirm.check()
  const save = modal.getByRole('button', { name: 'Create simulation profile' })
  await expect(save).toBeEnabled()
  const changed = await page.request.put('/api/materials/' + original.id + '?revision=1', {
    headers,
    data: {
      ...original.data,
      settings: { ...original.data.settings, passes: 2 },
    },
  })
  expect(changed.ok()).toBe(true)
  await expect(modal.getByRole('alert')).toContainText('A selected preset changed')
  await expect(save).toBeDisabled()
  await go('Clear selection')
  await wood.check()
  await expect(save).toBeDisabled()
  await confirm.check()
  await save.click()
  await go('Select later')
  await expect(modal).toHaveCount(0)
  const status = await (await page.request.get('/api/status')).json()
  expect(status.machine.profileId).toBe('simulator')
  const list = await (await page.request.get('/api/profiles')).json()
  const sim = list.find((r: { name: string }) => r.name === 'SCULPFUN S30 · Simulation')
  expect(sim.data).toMatchObject({ width: 301.5, height: 270, maxPower: 255, maxFeed: 1500 })
})

test('Private hardware log in German stores measurements and exports only reviewed fields', async ({
  page,
}) => {
  await signed(page, 'de')
  const example = await importExample(page)
  const hardware = '/api/profiles/' + example + '/validation'
  const operations: string[] = []
  page.on('request', (req) => {
    if (/\/api\/machine\/(ports|inspect|control)/.test(req.url())) operations.push(req.url())
  })
  await page.goto('/#/profiles')
  await page.getByLabel('Weitere Aktionen · SCULPFUN S30').click()
  const start = page.getByRole('button', { name: 'Prüfprotokoll · SCULPFUN S30' })
  await start.click()
  const modal = page.getByRole('dialog')
  const click = (name: string) => modal.getByRole('button', { name, exact: true }).click()
  const save = modal.getByRole('button', { name: 'Notizen speichern' })
  await expect(modal.getByLabel('Nutzbare Breite X (mm)')).toHaveValue('')
  await modal.getByText('Standardrahmen laut Hersteller').click()
  await expect(modal.getByRole('link')).toHaveCount(3)
  await expect(modal).toContainText('370 × 360 mm')
  await shot(page, 'hardware-de')
  await scan(page)
  await modal.getByLabel('Variante', { exact: true }).fill('Privater Test')
  const width = modal.getByLabel('Nutzbare Breite X (mm)')
  await width.fill('1e3')
  await expect(save).toBeDisabled()
  await width.fill('377,4')
  await modal.getByLabel('Nutzbare Höhe Y (mm)').fill('370')
  await modal.getByLabel('Private Beobachtungen').fill('Niemals weitergeben')
  page.once('dialog', (d) => d.dismiss())
  await page.keyboard.press('Escape')
  await expect(modal).toBeVisible()
  await click('Prüfliste')
  await expect(modal).toContainText('16 offen')
  await modal.getByLabel('Handbücher und Einschaltverhalten').selectOption('recorded')
  await modal.getByLabel('Unabhängige Energietrennung').selectOption('attention')
  await expect(modal).toContainText('14 offen · 1 zu prüfen')
  await click('Notizen speichern')
  await expect(modal.getByLabel('Profilversion für diese Notizen')).toBeEnabled()
  await expect(modal.getByText('Ungespeicherte Änderungen')).toHaveCount(0)
  await click('Messwerte')
  await modal
    .getByLabel('Gespeicherte Antwort')
    .fill('[VER:1.1h.20190825:private-device]\n$30=1000\n$32=1\nok')
  await click('Antwortwerte speichern')
  await expect(modal).toContainText('1.1h.20190825')
  await expect(modal.getByLabel('Gespeicherte Antwort')).toHaveValue('')
  await click('10 Sekunden messen')
  await expect(modal).toContainText('Servermessung läuft')
  await expect(modal).toContainText('10 Messungen in', { timeout: 30000 })
  const log = await (await page.request.get(hardware)).json()
  expect(log.revision).toBe(3)
  expect(log.data.samples.idle.cpuPeak).toBeGreaterThanOrEqual(0)
  expect(log.data.notes.width).toBe(377.4)
  expect(log.data.notes.checks.isolation).toBe('attention')
  await click('Teilen')
  await click('JSON-Bericht prüfen')
  const preview = modal.getByRole('region', { name: 'Bericht zur Prüfung bereit' })
  await expect(preview).toContainText('physicalControl')
  const result = page.waitForEvent('download')
  await click('Bericht herunterladen')
  const file = await result
  const report = await readFile(await file.path(), 'utf8')
  expect(JSON.parse(report)).toEqual(JSON.parse(await preview.innerText()))
  expect(report).not.toMatch(/Privater|private-device|weitergeben|timestamp|diskFree/)
  expect(JSON.parse(report).physicalControl).toBe(false)
  await click('Schließen')
  await page.setViewportSize({ width: 360, height: 800 })
  await start.click()
  await expect(modal.getByLabel('Nutzbare Breite X (mm)')).toHaveValue('377,4')
  await click('Prüfliste')
  await expect(modal.getByLabel('Unabhängige Energietrennung')).toHaveValue('attention')
  await shot(page, 'hardware-mobile')
  await scan(page)
  expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await click('Teilen')
  page.once('dialog', (d) => d.accept())
  await click('Dieses Protokoll löschen')
  await expect(modal).toContainText('Noch keine Beobachtungen gespeichert')
  expect(operations).toEqual([])
  expect((await (await page.request.get('/api/status')).json()).machine.profileId).toBe('simulator')
})

test('Hardware log prevents stale edits and shows old notes read-only', async ({ page }) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const profile = {
    version: 1,
    name: 'Example',
    manufacturer: 'Lab',
    model: 'Basic',
    protocol: 'grbl',
  }
  const { id } = await (await page.request.post('/api/profiles', { headers, data: profile })).json()
  const url = '/api/profiles/' + id
  await page.goto('/#/profiles')
  const modal = page.getByRole('dialog')
  await page.getByLabel('More actions · Example').click()
  const open = () => page.getByRole('button', { name: 'Hardware log · Example' }).click()
  await open()
  const notes = modal.getByLabel('Private observations')
  await notes.fill('Original frame')
  await modal.getByRole('button', { name: 'Save notes' }).click()
  await expect(modal.getByText('Unsaved changes')).toHaveCount(0)
  await notes.fill('Unsaved changes in this window')
  expect(
    (
      await page.request.put(url + '?revision=1', {
        headers,
        data: { ...profile, variant: 'new version' },
      })
    ).ok(),
  ).toBe(true)
  await expect(modal).toContainText('The profile changed')
  await expect(modal.getByRole('button', { name: 'Save notes' })).toBeDisabled()
  page.once('dialog', (d) => d.accept())
  await page.keyboard.press('Escape')
  await open()
  await expect(notes).toHaveValue('')
  await modal.getByLabel('Profile version for these notes').selectOption('1')
  await expect(notes).toHaveValue('Original frame')
  await expect(notes).not.toBeEditable()
  await expect(modal.getByRole('button', { name: 'Save notes' })).toHaveCount(0)
  await expect(modal).toContainText('Earlier profile version')
  await modal.getByRole('button', { name: 'Measurements' }).click()
  await expect(modal.getByRole('button', { name: 'Measure for 10 seconds' })).toHaveCount(0)
})
