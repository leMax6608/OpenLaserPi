import { test, expect } from './isolated'
import type { Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const password = randomBytes(16).toString('hex')
const shot = async (page: Page, name: string) => {
  await page.mouse.move(1, 1)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '../.tmp/screens/' + name + '.png', fullPage: true })
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width, name).toBeLessThanOrEqual(page.viewportSize()!.width)
}
const scan = async (page: Page) => {
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect
    .soft(axe.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]))
    .toEqual([])
}
test('first run, administrator, controls, faults and localized session', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = async (name: string) => button(name).click()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Set up OpenLaserPi' })).toBeVisible()
  await shot(page, 'welcome')
  await scan(page)
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'setup-mobile')
  await go('Weiter')
  await page.getByLabel('Benutzername').fill('Operator')
  await page.getByLabel('Passwort', { exact: true }).fill('short')
  await go('Weiter')
  await expect(page.getByRole('alert')).toContainText('12 Zeichen')
  await page.getByLabel('Passwort', { exact: true }).fill(password)
  await go('Weiter')
  await expect(button('Weiter')).toBeVisible()
  await shot(page, 'setup-machine')
  await go('Weiter')
  await page.getByRole('checkbox').check()
  await go('Weiter')
  await page.getByLabel('Eine Kamera einrichten').check()
  await page.getByLabel('MQTT und Home Assistant einrichten').check()
  await shot(page, 'setup-review')
  await go('Einrichtung abschließen')
  await expect(page.getByRole('heading', { name: 'Verbindungen einrichten' })).toBeVisible()
  await shot(page, 'onboarding-mobile')
  await scan(page)
  await go('Weiter')
  await expect(page.locator('input[placeholder="mqtt.local"]')).toBeVisible()
  await go('Weiter')
  await expect(page.getByRole('heading', { name: 'Verbindungen im Überblick' })).toBeVisible()
  await go('Zur Übersicht')
  await expect(page.getByRole('heading', { name: 'Übersicht', exact: true })).toBeVisible()
  await expect(page.locator('.top .state')).toHaveText('Bereit')
  await shot(page, 'dashboard-mobile')
  await scan(page)
  await go('Maschinensteuerung')
  await go('X+')
  await expect(page.locator('tbody').first()).toContainText('1,00 mm')
  await shot(page, 'machine-mobile')
  await go('Störung simulieren')
  await expect(page.locator('.top .state')).toHaveText('Alarm')
  await expect(button('X+')).toBeDisabled()
  await go('Quittieren und trennen')
  await go('Verbinden')
  await page.setViewportSize({ width: 820, height: 1100 })
  await expect(page.locator('.top .state')).toHaveText('Bereit')
  await shot(page, 'machine-tablet')
  await scan(page)
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.getByRole('link', { name: 'Einstellungen' }).click()
  await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en')
  await go('Dark')
  await go('Save')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
  await page.locator('.toast button').click()
  await shot(page, 'dashboard-dark')
  await scan(page)
  await page.getByRole('link', { name: 'Settings' }).click()
  await go('Light')
  await go('Save')
  await page.getByRole('link', { name: 'Machine', exact: true }).click()
  await expect(button('X+')).toBeVisible()
  await page.locator('.toast button').click()
  await expect(page.locator('tbody').first()).toContainText('0.00 mm')
  await shot(page, 'machine')
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
  await shot(page, 'dashboard')
  await scan(page)
  await go('Sign out')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await page.getByLabel('Username').fill('Operator')
  await page.getByLabel('Password').fill(password)
  await go('Sign in')
  await expect(page.locator('.top .state')).toHaveText('Idle')
  await page.getByRole('link', { name: 'Files', exact: true }).click()
  await page.locator('input[type=file]').setInputFiles('../examples/outline.gcode')
  await page.locator('.toast button').click()
  await go('Preview')
  await expect(page.getByRole('dialog').locator('canvas')).toBeVisible()
  await go('Add to queue')
  await go('Preflight')
  await expect(button('Start simulation')).toBeDisabled()
  await page.getByRole('checkbox', { name: /I am present/ }).check()
  await expect(page.getByText('0 / 10')).toBeVisible()
  await shot(page, 'preflight')
  await scan(page)
  await go('Start simulation')
  await go('Pause')
  await expect(page.locator('.top .state')).toHaveText('Paused')
  await page.reload()
  await expect(page.locator('.top .state')).toHaveText('Paused')
  await go('Resume')
  await go('Stop')
  await expect(page.locator('.state.aborted')).toBeVisible()
  await go('Queue again')
  await go('Preflight')
  await page.getByRole('checkbox', { name: /I am present/ }).check()
  await go('Start simulation')
  await expect(page.locator('.state.completed')).toBeVisible({ timeout: 15000 })
  await page.getByRole('link', { name: 'Jobs', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Job history' })).toBeVisible()
  await expect(page.locator('.state.completed')).toHaveCount(1)
  await expect(page.locator('.state.aborted')).toHaveCount(1)
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'jobs-mobile')
  expect(errors).toEqual([])
})
async function signed(page: Page, language: 'de' | 'en' = 'en') {
  const headers = { 'X-OpenLaserPi': '1' }
  const result = await page.request.post('/api/setup', {
    headers,
    data: {
      name: 'Operator',
      password,
      language,
      theme: 'light',
      mode: 'simulation',
      profile: 'simulator',
      safety: true,
    },
  })
  expect(result.ok()).toBe(true)
}
test('Studio, material copies, compiled artifacts, project revisions and completion', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await signed(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = async (name: string) => button(name).click()
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const number = async (name: string, v: number) => {
    await field(name).fill(String(v))
    await field(name).blur()
  }
  await page.goto('/#/materials')
  await expect(page.getByText('Virtual stock · Cut', { exact: true })).toBeVisible()
  await go('New preset')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Summit · contour')
  await field('Category').fill('Simulation')
  await field('Thickness (mm)').fill('3')
  await field('Thickness (mm)').blur()
  await dialog.getByRole('combobox', { name: 'Process', exact: true }).selectOption('cut')
  await number('Power (%)', 22)
  await number('Speed', 2400)
  await go('Save')
  await expect(dialog).toHaveCount(0)
  await go('Favorite · Summit · contour')
  await expect(button('Favorite · Summit · contour')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.toast button').click()
  await shot(page, 'materials')
  await scan(page)
  await page.getByRole('link', { name: 'Projects' }).click()
  await go('New project')
  await field('Project name').fill('Summit coaster')
  await field('Layer name').fill('Landscape')
  await page
    .getByRole('combobox', { name: /^Preset/ })
    .selectOption({ label: 'Virtual stock · Engrave' })
  await page.locator('input[type=file]').setInputFiles('../examples/summit.svg')
  await expect(button('Layer settings')).toBeVisible()
  await number('X', 165)
  await number('Y', 174)
  await go('Flip horizontally')
  await go('Undo')
  await go('Layers')
  await go('Add layer')
  await field('Layer name').fill('Contour')
  await go('Cut')
  await page
    .getByRole('combobox', { name: /^Preset/ })
    .selectOption({ label: '★ Summit · contour · Personal' })
  await number('Power (%)', 19)
  await go('Engrave')
  await expect(field('Power (%)')).toHaveValue('0')
  await number('Power (%)', 5)
  await go('Cut')
  await expect(field('Power (%)')).toHaveValue('19')
  await go('Ellipse')
  await number('Width', 100)
  await number('Height', 100)
  await number('X', 150)
  await number('Y', 150)
  await go('Layers')
  await go('Save project')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{10,}/)
  await page.locator('.toast button').click()
  await page.reload()
  await expect(field('Project name')).toHaveValue('Summit coaster')
  await page.getByRole('button', { name: /Contour.*Vector cut/ }).click()
  await expect(field('Power (%)')).toHaveValue('19')
  await go('Fit design')
  await shot(page, 'studio')
  await scan(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 'studio-mobile')
  await scan(page)
  await page.setViewportSize({ width: 1024, height: 768 })
  await shot(page, 'studio-tablet')
  await page.setViewportSize({ width: 1440, height: 940 })
  await go('Generate G-code')
  await expect(dialog.locator('canvas')).toBeVisible()
  await expect(dialog.getByText(/2400 mm\/min · 19%/)).toBeVisible()
  await shot(page, 'studio-review')
  await go('Save G-code')
  await expect(dialog.getByText(/Program saved/)).toBeVisible()
  await go('Add to queue')
  await go('Preflight')
  await page.getByRole('checkbox', { name: /I am present/ }).check()
  await go('Start simulation')
  await expect(page.locator('.state.completed').first()).toBeVisible({ timeout: 30000 })
  const archived = page.getByRole('link', { name: 'Original design' })
  await expect(archived).toBeVisible()
  const download = page.waitForEvent('download')
  await archived.click()
  const saved = await download
  const body = await readFile(await saved.path())
  expect(JSON.parse(body.toString()).name).toBe('Summit coaster')
  expect(saved.suggestedFilename()).toContain(
    createHash('sha256').update(body).digest('hex').slice(0, 12),
  )
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 'history-design')
  await scan(page)
  await go('Edit a copy')
  await expect(field('Project name')).toHaveValue('Summit coaster (2)')
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.getByRole('link', { name: 'Materials' }).click()
  await go('Edit · Summit · contour')
  await expect(field('Power (%)')).toHaveValue('22')
  await go('Cancel')
  await page.getByRole('button', { name: 'Material test', exact: true }).first().click()
  await number('Final power (%)', 10)
  await go('Review grid')
  await expect(page.locator('.pattern-cell')).toHaveCount(12)
  await go('Create test project')
  await expect(page.locator('.design-shape')).toHaveCount(12)
  await expect(page.locator('.top .state')).toHaveText('Idle')
  expect(errors).toEqual([])
})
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

test('Recovery archive, verification, reauthentication and forced sign-in', async ({ page }) => {
  await signed(page)
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = async (name: string) => button(name).click()
  await page.goto('/#/system')
  await go('Create backup')
  await expect(page.getByText('Backup created', { exact: true })).toBeVisible()
  await page.locator('.toast button').click()
  await shot(page, 'system')
  await scan(page)
  const transfer = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download', exact: true }).click()
  const file = await transfer
  expect(file.suggestedFilename()).toMatch(/\.olpb$/)
  await go('Verify & review')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Archive, database and files verified')
  await expect(button('Restore backup')).toBeDisabled()
  await scan(page)
  await go('Cancel')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'system-mobile')
  await page.locator('input[accept=".olpb"]').setInputFiles(await file.path())
  await expect(page.getByText(/Imported backup ·/)).toBeVisible()
  await page
    .locator('.list-item')
    .filter({ hasText: 'Imported backup' })
    .getByRole('button', { name: 'Verify & review' })
    .click()
  await dialog.getByLabel('Password').fill(password)
  await dialog.getByLabel('Type RESTORE').fill('RESTORE')
  await go('Restore backup')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await page.getByLabel('Username').fill('Operator')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await go('Sign in')
  await expect(page.locator('.top .state')).toHaveText('Idle')
  await page.goto('/#/system')
  await expect(page.getByText(/Recovery point ·/)).toBeVisible()
  expect(errors).toEqual([])
})

test('USB setup uses enumeration only, and snapshots stay separate from live status', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  expect((await page.request.post('/api/profiles/sculpfun-s30/select', { headers })).ok()).toBe(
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
  await expect(page.getByText('Choose a serial device in a profile copy first.')).toBeVisible()
  await expect(button('Inspect controller')).toBeDisabled()
  await button('Configure a profile copy').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Detected devices').selectOption(device.path)
  await dialog.getByLabel('Baud rate').selectOption('115200')
  await scan(page)
  await button('Save and select copy').click()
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

test('Session list, administrator role change and password rotation', async ({ page }) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  expect(
    (
      await page.request.post('/api/users', {
        headers,
        data: { name: 'Viewer', password: randomBytes(18).toString('hex'), role: 'monitor' },
      })
    ).ok(),
  ).toBe(true)
  const token = (
    await (await page.request.post('/api/tokens', { headers, data: { name: 'Test' } })).json()
  ).token
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/#/settings')
  await page.locator('summary').filter({ hasText: 'Signed-in sessions' }).click()
  await expect(page.getByText('This session')).toBeVisible()
  await go('Change role for Viewer')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox', { name: 'Role', exact: true }).selectOption('operator')
  await dialog.getByLabel('Current password').fill(password)
  await go('Change role')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.list-item').filter({ hasText: 'Viewer' })).toContainText('Operator')
  await go('Change password')
  const replacement = randomBytes(16).toString('hex')
  await dialog.getByLabel('Current password').fill(password)
  await dialog.getByLabel('New password', { exact: true }).fill(replacement)
  await dialog.getByLabel('Repeat new password').fill('does not match')
  await go('Change password and sign out')
  await expect(dialog.getByRole('alert')).toContainText('do not match')
  await dialog.getByLabel('Repeat new password').fill(replacement)
  await go('Change password and sign out')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  expect(
    (await page.request.get('/api/me', { headers: { authorization: 'Bearer ' + token } })).status(),
  ).toBe(401)
  await page.getByLabel('Username').fill('Operator')
  await page.getByLabel('Password', { exact: true }).fill(replacement)
  await go('Sign in')
  await expect(page.locator('.top .state')).toHaveText('Idle')
  await page.goto('/#/settings')
  await scan(page)
})

test('Overview preferences, missing live frames, reconnect and independent job updates', async ({
  page,
}) => {
  await signed(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const heading = (name: string) => page.getByRole('heading', { name, exact: true })
  const headers = { 'X-OpenLaserPi': '1' }
  let passing = true
  let streams = 0
  await page.routeWebSocket('**/api/events', (ws) => {
    const server = ws.connectToServer()
    streams++
    server.onMessage((frame) => {
      if (passing) ws.send(frame)
    })
  })
  await page.goto('/')
  await expect(heading('Server health')).toBeVisible()
  await button('Customize overview').click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Server health').uncheck()
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toHaveCount(0)
  await page.reload()
  await expect(heading('Recent jobs')).toBeVisible()
  await expect(heading('Server health')).toHaveCount(0)
  await expect(heading('Position')).toBeVisible()
  const res = await page.request.post('/api/files', {
    headers,
    multipart: {
      file: {
        name: 'Concurrent.nc',
        mimeType: 'text/plain',
        buffer: Buffer.from('G21 G90\nM5\nG0 X2 Y2\n'),
      },
    },
  })
  expect(res.ok()).toBe(true)
  const file = await res.json()
  await expect(page.getByRole('button', { name: file.name })).toBeVisible()
  await button('Machine controls').click()
  await expect(button('X+')).toBeEnabled()
  const count = streams
  passing = false
  await expect(page.locator('.top .state')).toHaveText('Unknown', { timeout: 9500 })
  await expect(button('X+')).toBeDisabled()
  await expect(page.locator('tbody').first()).not.toContainText('0.00')
  await expect(page.getByRole('alert')).toContainText('Live data interrupted')
  await page.request.post('/api/machine/inject', { headers, data: { kind: 'alarm' } })
  passing = true
  await expect(page.locator('.top .state')).toHaveText('Alarm', { timeout: 9500 })
  expect(streams).toBeGreaterThan(count)
  await expect(button('X+')).toBeDisabled()
})

test('Project exchange, live toolpath, controls inside dialogs and keyboard navigation on phones', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = (name: string) => button(name).click()
  await page.goto('/#/projects')
  await page.locator('input[accept=".json"]').setInputFiles('../examples/compass.openlaserpi.json')
  await expect(button('Compass rose')).toBeVisible()
  await page.locator('.toast button').click()
  const records = await (await page.request.get('/api/projects')).json()
  const key = records.find((r: { name: string }) => r.name === 'Compass rose').id
  const project = (await (await page.request.get('/api/projects/' + key)).json()).data
  expect(project.layers[0].engrave.power).toBe(0)
  expect(project.layers[1].cut.power).toBe(0)
  project.layers[0].engrave.power = 24
  project.layers[1].cut.power = 39
  const compiled = await page.request.post('/api/studio/generate', {
    headers,
    data: { project, material: 'Virtual stock' },
  })
  expect(compiled.ok()).toBe(true)
  const { file } = await compiled.json()
  const queued = await page.request.post('/api/jobs', { headers, data: { file: file.id } })
  expect(queued.ok()).toBe(true)
  const job = await queued.json()
  await page.goto('/#/jobs/' + job.id)
  await go('Preflight')
  await page.getByRole('checkbox', { name: /I am present/ }).check()
  await go('Start simulation')
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.locator('.toolpath canvas')).toBeVisible()
  await expect
    .poll(async () => Number(await page.locator('progress').getAttribute('value')), {
      timeout: 15000,
    })
    .toBeGreaterThan(27)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await shot(page, 'live-job')
  await page.screenshot({ path: '../.tmp/screens/overview.png' })
  await go('Customize overview')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Pause' }).click()
  await expect(dialog.getByText('Paused', { exact: true })).toBeVisible()
  await go('Cancel')
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(page.locator('.top .state')).toHaveText('Paused')
  await shot(page, 'job-controls-mobile')
  await page.screenshot({ path: '../.tmp/screens/controls.png' })
  await scan(page)
  await button('Navigation').focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: 'Sign out' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button('Navigation')).toBeFocused()
  await go('Navigation')
  await dialog.getByRole('button', { name: 'Stop' }).click()
  await expect(dialog.getByRole('button', { name: 'Stop' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.top .state')).toHaveText('Idle')
  expect((await (await page.request.get('/api/jobs/' + job.id)).json()).state).toBe('aborted')
})

test('Saved reports compare GRBL settings offline and scope Marlin capabilities', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const generic = (await (await page.request.get('/api/profiles')).json()).find(
    (p: { id: string }) => p.id === 'grbl',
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
function twoPages(annotation = false) {
  const stream = '0 g 5 5 50 50 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 144 72] /Resources << >> /Contents 5 0 R ' +
      (annotation ? '/Annots [6 0 R]' : '') +
      ' >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 144] /Resources << >> /Contents 5 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
  ]
  if (annotation)
    objects.push(
      '<< /Type /Annot /Subtype /Link /Rect [0 0 20 20] /A << /S /URI /URI (https://example.invalid/) >> >>',
    )
  let pdf = '%PDF-1.4\n'
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  objects.forEach((value, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += String(i + 1) + ' 0 obj\n' + value + '\nendobj\n'
  })
  return Buffer.from(
    pdf +
      xref +
      'trailer\n<< /Size ' +
      (objects.length + 1) +
      ' /Root 1 0 R >>\nstartxref\n' +
      pdf.length +
      '\n%%EOF\n',
  )
}

test('PDF conversion stays local with a page preview and rejects annotations', async ({
  page,
  baseURL,
}) => {
  const violations: string[] = []
  await signed(page)
  page.on('pageerror', (error) => violations.push(error.message))
  page.on('request', (req) => {
    if (req.url().startsWith('http') && !req.url().startsWith(baseURL + '/'))
      violations.push(req.url())
    if (req.postDataBuffer()?.includes('%PDF-')) violations.push('uploaded PDF')
  })
  await page.goto('/#/workspace')
  const upload = (buffer: Buffer) =>
    page
      .locator('input[accept*=".pdf"]')
      .setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer })
  const dialog = page.getByRole('dialog')
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await upload(twoPages())
  await expect(dialog).toContainText('50.8 × 25.4 mm', { timeout: 18000 })
  const dark = await dialog.locator('canvas').evaluate((node) => {
    if (!(node instanceof HTMLCanvasElement)) throw new Error('Missing canvas')
    const canvas = node
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    return data.filter((n, i) => !(i % 4) && n === 0).length
  })
  expect(dark).toBeGreaterThan(50000)
  await shot(page, 'pdf')
  await scan(page)
  await dialog.getByRole('combobox', { name: 'Page', exact: true }).selectOption('2')
  await dialog.getByRole('combobox', { name: 'Long edge (px)' }).selectOption('256')
  await expect(dialog.getByText('25.4 × 50.8 mm')).toBeVisible({ timeout: 18000 })
  await expect(dialog.getByText('128 × 256 px')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'pdf-mobile')
  await scan(page)
  await press('Add raster layer')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await page.setViewportSize({ width: 1440, height: 940 })
  await press('Generate G-code')
  await expect(dialog.getByText(/sample.pdf · Page 2/)).toBeVisible()
  await press('Save G-code')
  await expect(dialog.getByText(/Program saved/)).toBeVisible()
  await page.keyboard.press('Escape')
  await upload(twoPages(true))
  await expect(dialog.getByRole('alert')).toContainText('unsupported content', { timeout: 18000 })
  await expect(dialog.getByRole('button', { name: 'Add raster layer' })).toBeDisabled()
  await press('Cancel')
  await upload(Buffer.alloc(4194305))
  await expect(dialog.getByRole('alert')).toContainText('4 MiB')
  await press('Cancel')
  await upload(Buffer.from('%PDF-1.4\ntruncated'))
  await expect(dialog.getByRole('alert')).toContainText('could not be converted', {
    timeout: 18000,
  })
  await press('Cancel')
  await page.route('**/assets/pdf.min-*.mjs', (route) => route.abort())
  await upload(twoPages())
  await expect(dialog.getByRole('alert')).toContainText('PDF reader could not load')
  await expect(dialog.getByRole('button', { name: 'Add raster layer' })).toBeDisabled()
  expect(violations).toEqual([])
})

test('File library pages, Unicode search, selected links and atomic folder rename', async ({
  page,
}) => {
  await signed(page)
  const program = Buffer.from('G21 G90\nG0 X20 Y30\nM5\n')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const folder = page.getByRole('combobox', { name: 'Folder', exact: true })
  const search = page.getByRole('searchbox')
  const requests: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname === '/api/files' && req.method() === 'GET')
      requests.push(url.searchParams.get('limit') ?? '')
  })
  await page.goto('/#/files')
  await go('New folder')
  await dialog.getByLabel('Name', { exact: true }).fill('Workshop')
  await go('Save')
  await expect(folder).toHaveValue('Workshop')
  const programs = Array.from({ length: 26 }, (_, i) => ({
    name: i ? 'Sheet ' + String(i).padStart(2, '0') + '.gc' : 'Straße%_.gc',
    mimeType: 'text/plain',
    buffer: program,
  }))
  await page.locator('input[type=file]').setInputFiles(programs)
  await expect(page.locator('.toast')).toHaveText('Saved', { timeout: 15000 })
  await expect(page.getByText('Page 1 of 2')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.list-item')).toHaveCount(25)
  await page.getByRole('button', { name: 'Next page', exact: true }).first().click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Straße%_.gc' })).toBeVisible()
  await expect(page.locator('.list-item')).toHaveCount(1)
  await go('Preview')
  await expect(dialog.locator('canvas')).toBeVisible()
  await page.keyboard.press('Escape')
  const item = (await (await page.request.get('/api/files?search=STRASSE')).json()).files[0]
  await go('Rename folder')
  await dialog.getByLabel('Name', { exact: true }).fill('Archive')
  await go('Save')
  await expect(folder).toHaveValue('Archive')
  await search.fill('STRASSE%')
  await expect(page.locator('.list-item')).toHaveCount(1)
  await expect(page.getByText('Page 1 of 2')).toHaveCount(0)
  await go('Duplicate')
  await go('Save')
  await expect(page.locator('.list-item')).toHaveCount(2)
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('name')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.mouse.move(1, 1)
  await search.blur()
  await expect(page.locator('.list-item').first()).toContainText('Straße%_ 2.gc')
  // Opening the preview and duplicate dialogs dismissed the earlier upload confirmation.
  await expect(page.locator('.toast')).toHaveCount(0)
  await shot(page, 'folders-mobile')
  await scan(page)
  await page.setViewportSize({ width: 1280, height: 840 })
  await search.clear()
  await page.getByRole('combobox', { name: 'File type' }).selectOption('design')
  await expect(page.getByText('Files found · 0')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles('../examples/summit.svg')
  await expect(page.locator('.list-item')).toHaveCount(1)
  await page.getByRole('combobox', { name: 'File type' }).selectOption('')
  await expect(page.getByText('Files found · 28')).toBeVisible()
  await page.locator('.toast button').click()
  await page.screenshot({ path: '../.tmp/screens/folders.png' })
  await scan(page)
  await page.goto('/#/files/' + item.id)
  await expect(dialog.getByRole('heading', { name: 'Straße%_.gc' })).toBeVisible()
  await expect(dialog.locator('canvas')).toBeVisible()
  const original = await page.request.get('/api/files/' + item.id + '/download')
  expect(await original.body()).toEqual(program)
  const headers = { 'X-OpenLaserPi': '1' }
  expect((await page.request.post('/api/profiles/grbl/select', { headers })).ok()).toBe(true)
  await expect(dialog.locator('canvas')).toHaveCount(0)
  await expect(dialog.getByText(/Physical operation is locked/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Add to queue' })).toBeDisabled()
  expect((await page.request.post('/api/profiles/simulator/select', { headers })).ok()).toBe(true)
  await expect(dialog.locator('canvas')).toBeVisible()
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every((item) => item === '25')).toBe(true)
})

test.describe('USB observation', () => {
  test.skip(
    process.platform === 'win32',
    'The isolated serial peer requires POSIX pseudo-terminals',
  )
  test.use({ serialRig: true })
  test('GRBL stays read-only across explicit close and leaving the page', async ({ page }) => {
    await signed(page)
    const headers = { 'X-OpenLaserPi': '1' }
    const profiles = await (await page.request.get('/api/profiles')).json()
    const base = profiles.find((item: { id: string }) => item.id === 'grbl').data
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

test('Studio rejects a stale review after origin changes in another client', async ({ page }) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const source = JSON.parse(await readFile('../examples/compass.openlaserpi.json', 'utf8'))
  const saved = await page.request.post('/api/projects', { headers, data: source })
  expect(saved.ok()).toBe(true)
  await page.goto('/#/workspace/' + (await saved.json()).id)
  const other = await page.context().newPage()
  await other.goto('/#/machine')
  const change = async () => {
    await other.getByRole('button', { name: 'Set work zero' }).click()
    await expect(page.getByText('Machine state changed. Recalculate before saving.')).toBeVisible()
  }
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const save = page.getByRole('button', { name: 'Save G-code' })
  const enqueue = page.getByRole('button', { name: 'Add to queue' })
  await go('Generate G-code')
  await expect(save).toBeEnabled()
  await change()
  await expect(save).toBeDisabled()
  expect((await (await page.request.get('/api/files')).json()).total).toBe(0)
  await page.keyboard.press('Escape')
  await go('Generate G-code')
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/studio/generate'))
  await save.click()
  const review = (await sent).postDataJSON().review
  expect(review.program).toMatch(/^[a-f0-9]{64}$/)
  await expect(enqueue).toBeEnabled()
  await change()
  await expect(enqueue).toBeDisabled()
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
  await other.close()
})

test('Custom 4 mm wood presets remain independent in the German library and Studio', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 1366, height: 900 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const go = async (name: string) => button(name).click()
  const cut = 'Holz · 4 mm · Schneiden',
    line = 'Holz · 4 mm · Gravieren'
  await page.goto('/#/materials')
  await go('Neues Material')
  await modal.getByLabel('Material', { exact: true }).fill('Holz')
  await modal.getByLabel('Stärke (mm)', { exact: true }).fill('4,0')
  await expect(button('Eine Vorlage speichern')).toBeDisabled()
  await modal.getByRole('checkbox', { name: /Gravieren/ }).check()
  const cutting = modal.getByRole('group', { name: 'Schnitteinstellungen' })
  const engraving = modal.getByRole('group', { name: 'Gravureinstellungen' })
  await expect(cutting.getByLabel('Leistung (%)')).toHaveValue('')
  await shot(page, 'holz-empty')
  await cutting.getByLabel('Geschwindigkeit').fill('1400')
  await cutting.getByLabel('Leistung (%)').fill('101')
  await expect(modal.getByRole('alert')).toContainText('100')
  await cutting.getByLabel('Leistung (%)').fill('13,5')
  await cutting.getByLabel('Durchgänge').fill('3')
  await cutting.getByLabel('Druckluft').check()
  await engraving.getByLabel('Einheiten').selectOption('mm/s')
  await engraving.getByLabel('Geschwindigkeit').fill('38')
  await engraving.getByLabel('Leistung (%)').fill('6')
  await expect(button('Beide Vorlagen speichern')).toBeEnabled()
  await shot(page, 'holz')
  await scan(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 'holz-mobile')
  await scan(page)
  await go('Beide Vorlagen speichern')
  await expect(modal).toHaveCount(0)
  await page.setViewportSize({ width: 1366, height: 900 })
  await expect(button('Bearbeiten · ' + cut)).toBeVisible()
  await expect(button('Bearbeiten · ' + line)).toBeVisible()
  await page.reload()
  await page.getByLabel('Suchen', { exact: true }).fill('Holz 4mm')
  await expect(page.locator('.library-line')).toHaveCount(2)
  await page.getByRole('combobox', { name: 'Alle Stärken' }).selectOption('3')
  await expect(page.locator('.library-line')).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Alle Stärken' }).selectOption('4')
  await expect(page.locator('.library-line')).toHaveCount(2)
  await shot(page, 'holz-library')
  await page.goto('/#/workspace/new')
  await page.getByRole('textbox', { name: 'Projektname' }).fill('Holz · Probeschnitt')
  await go('Material wählen')
  await modal.getByLabel('Material, Sorte oder Stärke suchen').fill('holz 4,0 mm')
  await expect(modal.getByText('Holz · 4 mm', { exact: true }).first()).toBeVisible()
  await modal.getByLabel('Aktives Verfahren').selectOption('cut')
  await shot(page, 'holz-pick')
  await scan(page)
  await go('Auf Ebene anwenden')
  const power = page.getByLabel('Leistung (%)', { exact: true })
  await expect(power).toHaveValue('13.5')
  await expect(page.getByLabel('Durchgänge', { exact: true })).toHaveValue('3')
  await power.fill('8')
  await power.blur()
  await expect(page.getByText('Werte in dieser Kopie geändert.')).toBeVisible()
  await go('Gravieren')
  await expect(power).toHaveValue('6')
  await expect(page.getByLabel('Geschwindigkeit', { exact: true })).toHaveValue('38')
  await go('Schneiden')
  await expect(power).toHaveValue('8')
  await go('Gespeicherte Werte übernehmen')
  await expect(power).toHaveValue('13.5')
  const catalog = await (await page.request.get('/api/materials')).json()
  const entry = catalog.find((r: { name: string }) => r.name === cut)
  expect(entry.data.settings.power).toBe(13.5)
  const updated = await page.request.put('/api/materials/' + entry.id + '?revision=1', {
    headers: { 'X-OpenLaserPi': '1' },
    data: { ...entry.data, settings: { ...entry.data.settings, power: 4 } },
  })
  expect(updated.ok()).toBe(true)
  await expect(page.getByText(/Die gespeicherte Vorlage hat sich geändert/)).toBeVisible()
  await expect(power).toHaveValue('13.5')
  await go('Gespeicherte Werte übernehmen')
  await expect(power).toHaveValue('4')
  await go('Rechteck')
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{10,}/)
  await page.reload()
  await go('G-Code erzeugen')
  await expect(modal.getByLabel(/^Material/)).toHaveValue('Holz · 4 mm')
  await expect(modal.getByText(/1400 mm\/min · 4% · 3/)).toBeVisible()
  await go('G-Code speichern')
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/jobs'))
  await go('Zur Warteschlange')
  const ticket = await (await (await request).response())!.json()
  const details = await (await page.request.get('/api/jobs/' + ticket.id)).json()
  expect(details.metadata.material).toBe('Holz · 4 mm')
  expect(details.state).toBe('queued')
  expect(details.metadata.source.design.layers[0].cut.stock).toMatchObject({
    thickness: 4,
    category: 'Holz',
    revision: 2,
  })
  await go('Vorprüfung')
  await expect(button('Simulation starten')).toBeDisabled()
  await page.getByRole('checkbox', { name: /Ich bin vor Ort/ }).check()
  const started = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/jobs/' + ticket.id + '/start'),
  )
  await go('Simulation starten')
  const snapshot = await (await started).json()
  expect(snapshot.machine.state).toBe('running')
  const context = page.context()
  await page.close()
  expect(context.pages()).toHaveLength(0)
  const record = async () => await (await context.request.get('/api/jobs/' + ticket.id)).json()
  await expect.poll(async () => (await record()).state, { timeout: 30000 }).toBe('completed')
  const finished = await record()
  expect(finished.total).toBeGreaterThan(1)
  expect(finished.sent).toBe(finished.total)
  expect(finished.accepted).toBe(finished.total)
  expect(finished.executed).toBe(finished.total)
  const history = await context.newPage()
  await history.goto('/#/jobs/' + ticket.id)
  await expect(history.locator('.state.completed').first()).toBeVisible()
  await expect(history.getByText('Holz · 4 mm', { exact: true }).first()).toBeVisible()
  const process = history.locator('.job-process')
  await expect(process).toHaveCount(1)
  for (const value of [
    '1400 mm/min',
    '4 %',
    '3 Durchgänge',
    'PWM-Sollwert 40 / 1000',
    'Druckluft',
    'Quellversion 2',
  ]) {
    await expect(process).toContainText(value)
  }
  await expect(history.getByText('Laufzeit · 8× Simulation')).toBeVisible()
  await expect(history.getByText('80,0 × 50,0 mm')).toBeVisible()
  await expect(history.getByText('4,0 %')).toBeVisible()
  await shot(history, 'holz-history')
  await scan(history)
  await history.setViewportSize({ width: 375, height: 812 })
  await process.scrollIntoViewIfNeeded()
  await shot(history, 'holz-history-mobile')
  await scan(history)
  await history.getByRole('button', { name: /Als neue Vorlage speichern/ }).click()
  const editor = history.getByRole('dialog', { name: 'Neue Vorlage' })
  await expect(editor.getByLabel('Stärke (mm)', { exact: true })).toHaveValue('4')
  await expect(editor.getByLabel('Geschwindigkeit', { exact: true })).toHaveValue('1400')
  await expect(editor.getByLabel('Leistung (%)', { exact: true })).toHaveValue('4')
  const newName = 'Holz 4 mm · aus Verlauf'
  await editor.getByLabel('Name', { exact: true }).fill(newName)
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(editor).toHaveCount(0)
  const library = await (await context.request.get('/api/materials')).json()
  const byName = (name: string) => library.find((r: { name: string }) => r.name === name)
  expect(byName(cut).revision).toBe(2)
  expect(byName(newName)).toMatchObject({
    revision: 1,
    data: {
      personal: true,
      category: 'Holz',
      thickness: 4,
      source: 'Auftrag ' + ticket.id.slice(0, 12),
      status: 'untested',
      settings: {
        stock: null,
        profileId: 'simulator',
        speed: 1400,
        power: 4,
        passes: 3,
        air: true,
        operation: 'cut',
      },
    },
  })
  expect((await record()).metadata).toEqual(finished.metadata)
})

test('Offline guide finds wood by thickness and creates an editable zero-output copy', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/help')
  const download = page.getByRole('button', { name: 'Projekt herunterladen' })
  await expect(download).toBeEnabled()
  await expect(page.locator('.guide-practice > svg path')).toHaveCount(8)
  await shot(page, 'guide-desktop')
  await scan(page)
  const search = page.getByRole('searchbox', { name: 'Lokale Hilfe durchsuchen' })
  await search.fill('Holz 4mm')
  const topic = page.locator('.guide-topics summary')
  await expect(topic).toHaveCount(1)
  await search.press('Tab')
  await expect(topic).toBeFocused()
  await topic.press('Enter')
  await expect(page.locator('.guide-topics details p')).toContainText('Durchgänge selbst')
  await page.setViewportSize({ width: 375, height: 790 })
  await shot(page, 'guide-mobile')
  await scan(page)
  await search.fill('qwer*?')
  await expect(page.locator('.guide-topics')).toContainText('Kein Treffer')
  await search.clear()
  const file = page.waitForEvent('download')
  await download.click()
  const result = await file
  expect(result.suggestedFilename()).toBe('Kompassrose.openlaserpi.json')
  const data = JSON.parse(await readFile(await result.path(), 'utf-8'))
  expect(
    data.layers.map((l: { cut: { power: number }; engrave: { power: number } }) => [
      l.cut.power,
      l.engrave.power,
    ]),
  ).toEqual([
    [0, 0],
    [0, 0],
  ])
  expect(data.objects[0].name).toBe('Nabe')
  expect(await (await page.request.get('/api/projects')).json()).toEqual([])
  await page.getByRole('button', { name: 'Übungsprojekt anlegen' }).click()
  await expect(page.getByRole('textbox', { name: 'Projektname' })).toHaveValue('Kompassrose')
  await expect(page.locator('g[data-object]')).toHaveCount(8)
  expect((await (await page.request.get('/api/jobs')).json()).items).toEqual([])
  expect(await (await page.request.get('/api/projects')).json()).toHaveLength(1)
})

test('Material grid respects mm/s, copies a chosen cell and rejects invalid settings', async ({
  page,
}) => {
  await signed(page, 'de')
  const headers = { 'X-OpenLaserPi': '1' }
  const source = await page.request.post('/api/materials', {
    headers,
    data: {
      version: 1,
      name: 'Holz 4 mm',
      category: 'Holz',
      variant: 'Birke',
      thickness: 4,
      supplier: 'Werkstatt',
      settings: {
        operation: 'cut',
        speed: 14,
        unit: 'mm/s',
        power: 0,
        passes: 1,
        profileId: 'simulator',
      },
    },
  })
  expect(source.ok()).toBe(true)
  const original = await source.json()
  await page.goto('/#/materials')
  const modal = page.getByRole('dialog')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const number = async (name: string, value: string) => {
    const field = modal.getByRole('spinbutton', { name, exact: true })
    await field.fill(value)
    await field.blur()
  }
  await go('Materialtest · Holz 4 mm')
  await expect(modal.getByLabel('Endgeschwindigkeit (mm/s)')).toHaveValue('14')
  await go('Schnittdurchgänge')
  await expect(modal.getByText('Endleistung (%)')).toHaveCount(0)
  await number('Durchgänge', '19')
  await expect(modal.getByRole('button', { name: 'Raster prüfen' })).toBeDisabled()
  await number('Durchgänge', '2')
  await number('Endgeschwindigkeit (mm/s)', '24')
  await number('Leistung (%)', '110')
  await go('Raster prüfen')
  await expect(
    modal.getByRole('spinbutton', { name: 'Leistung (%)', exact: true }),
  ).toHaveAttribute('aria-invalid', 'true')
  await number('Leistung (%)', '0')
  await go('Raster prüfen')
  const grid = modal.getByRole('table')
  await expect(grid.getByRole('button')).toHaveCount(12)
  await grid.getByRole('button', { name: /Feld A1/ }).focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowRight')
  const cell = grid.getByRole('button', { name: /Feld B2/ })
  await expect(cell).toBeFocused()
  await expect(cell).toHaveAttribute('aria-pressed', 'true')
  await expect(modal.locator('.pattern-values')).toContainText('19 mm/s · 0 % · 3 Durchgänge')
  await shot(page, 'material-grid')
  await scan(page)
  const file = page.waitForEvent('download')
  await go('Feldwerte herunterladen')
  const csv = await readFile(await (await file).path(), 'utf8')
  expect(csv).toContain('B2,22,22,10,10,cut,19,mm/s,0,3,0,forward,')
  expect(csv.trim().split('\n')).toHaveLength(13)
  await page.setViewportSize({ width: 375, height: 790 })
  await shot(page, 'material-grid-mobile')
  await scan(page)
  await go('Feld als neue Vorlage speichern')
  await expect(modal.getByLabel('Kategorie', { exact: true })).toHaveValue('Holz')
  await expect(modal.getByRole('spinbutton', { name: 'Durchgänge' })).toHaveValue('3')
  await modal.getByLabel('Name', { exact: true }).fill('Holz 4 mm B2')
  await go('Speichern')
  await expect(modal.getByText(/Feld B2 wurde/)).toBeVisible()
  const records = await (await page.request.get('/api/materials')).json()
  const kept = records.find((r: { id: string }) => r.id === original.id)
  const copy = records.find((r: { name: string }) => r.name === 'Holz 4 mm B2')
  expect(kept.data).toEqual(original.data)
  expect(copy.data).toMatchObject({
    thickness: 4,
    variant: 'Birke',
    supplier: 'Werkstatt',
    status: 'untested',
    settings: { speed: 19, unit: 'mm/s', passes: 3, power: 0 },
  })
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
  await go('Testprojekt erstellen')
  await expect(page.locator('.design-shape')).toHaveCount(12)
  const design = await (
    await page.request.get('/api/projects/' + page.url().split('/').at(-1))
  ).json()
  expect(design.data.objects[5].name).toContain('B2')
  expect(design.data.objects[5].override.stock).toMatchObject({
    id: original.id,
    category: 'Holz',
    thickness: 4,
  })
  expect(design.data.objects[5].override.passes).toBe(3)
})

test('Material grid refuses a stale origin and lets an operator recheck it', async ({ page }) => {
  await signed(page)
  await page.goto('/#/materials')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  await go('Material test')
  await go('Review grid')
  await expect(page.getByRole('button', { name: 'Create test project' })).toBeEnabled()
  const other = await page.context().newPage()
  await other.goto('/#/machine')
  await other.getByRole('button', { name: 'Set work zero' }).click()
  await expect(page.getByText('The machine or origin changed.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create test project' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save cell as new preset' })).toBeDisabled()
  await other.close()
  await go('Back')
  await go('Review grid')
  await expect(page.getByRole('button', { name: 'Create test project' })).toBeEnabled()
  expect(await (await page.request.get('/api/projects')).json()).toEqual([])
})

test('PDF reader initiates one private channel from an opaque document', async ({ page }) => {
  await signed(page)
  // Some engines report that frame-ancestors supersedes X-Frame-Options.
  // Collect actual policy violations in both the parent and the child.
  const policy: string[] = []
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.debug('olp-test-csp:' + event.effectiveDirective)
    })
  })
  page.on('console', (m) => {
    if (m.text().startsWith('olp-test-csp:')) policy.push(m.text())
  })
  await page.goto('/#/workspace')
  const observed = await page.evaluate(async () => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts')
    const report: string[] = []
    const controller = new AbortController()
    try {
      return await new Promise<string[]>((resolve) => {
        const deadline = window.setTimeout(() => resolve([...report, 'timeout']), 6000)
        window.addEventListener(
          'message',
          (e) => {
            if (e.source !== frame.contentWindow) return
            if (e.data?.type !== 'olp-pdf-ready') return
            report.push('ready', e.origin, String(e.ports.length))
            const channel = e.ports[0]
            if (!channel) return
            channel.onmessage = ({ data }) => {
              if (data.stage === 'reader') report.push('reader')
              if (data.error) {
                report.push(data.error === 'pdfEngine' ? 'invalid' : 'unexpected')
                clearTimeout(deadline)
                channel.close()
                resolve(report)
              }
            }
            channel.postMessage({ type: 'olp-document', documentBytes: 'invalid' })
          },
          { signal: controller.signal },
        )
        frame.src = '/pdf-frame.html'
        document.body.append(frame)
      })
    } finally {
      controller.abort()
      frame.remove()
    }
  })
  expect({ observed, policy }).toEqual({
    observed: ['ready', 'null', '1', 'reader', 'invalid'],
    policy: [],
  })
})

test('PDF sandbox enforces its storage and connection boundary', async ({ page }) => {
  await signed(page)
  await page.goto('/#/workspace')
  const seen: string[] = []
  await page.route('**/api/health?probe=pdf', async (route) => {
    seen.push('unexpected request')
    await route.abort()
  })
  const attached = page.waitForEvent('framenavigated', {
    predicate: (f) => f.url().endsWith('/pdf-frame.html'),
  })
  await page.evaluate(() => {
    const f = document.createElement('iframe')
    f.src = '/pdf-frame.html'
    document.body.append(f)
  })
  const frame = await attached
  const result = await frame.evaluate(async () => {
    let storage = false
    try {
      storage = !!localStorage
    } catch {
      /* An opaque origin must not have local storage. */
    }
    const blocked = new Promise<string>((resolve) => {
      document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective), {
        once: true,
      })
      setTimeout(() => resolve('missing'), 3000)
    })
    const connected = await fetch('/api/health?probe=pdf').then(
      () => true,
      () => false,
    )
    return { origin: window.origin, storage, connected, directive: await blocked }
  })
  expect({ result, seen }).toEqual({
    result: { origin: 'null', storage: false, connected: false, directive: 'connect-src' },
    seen: [],
  })
})

test('Personal wood presets and workshop favorites are independent across signed-in accounts', async ({
  page,
  browser,
  baseURL,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const guest = { name: 'Sawyer', password: randomBytes(18).toString('hex') }
  expect(
    (await page.request.post('/api/users', { headers, data: { ...guest, role: 'operator' } })).ok(),
  ).toBe(true)
  const second = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 } })
  try {
    expect((await second.request.post('/api/login', { headers, data: guest })).ok()).toBe(true)
    const visitor = await second.newPage()
    await Promise.all([page.goto('/#/materials'), visitor.goto('/#/materials')])
    const dialog = page.getByRole('dialog')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const name = 'Testing · wood 4 mm'
    const library = (p: Page) => p.getByRole('combobox', { name: 'Preset library', exact: true })
    await button('New preset').click()
    await expect(dialog.getByLabel('Preset library')).toHaveValue('personal')
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByLabel('Category', { exact: true }).fill('Wood')
    await dialog.getByLabel('Thickness (mm)', { exact: true }).fill('4')
    await dialog.getByLabel('Thickness (mm)', { exact: true }).blur()
    await dialog.getByRole('textbox', { name: 'Notes', exact: true }).fill('Check supplier batch')
    await dialog.getByLabel('Favorite', { exact: true }).check()
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await library(page).selectOption('personal')
    await library(visitor).selectOption('personal')
    const local = page.locator('.library-line')
    const shared = visitor.locator('.library-line')
    await expect(local).toHaveCount(1)
    await expect(local).toContainText('Personal')
    await expect(shared).toHaveCount(0)
    await local.getByRole('button', { name: 'Duplicate' }).click()
    await dialog.getByLabel('Preset library').selectOption('workshop')
    await expect(dialog).toContainText('Operators can edit or delete it.')
    await dialog.getByRole('textbox', { name: 'Notes', exact: true }).fill('Shared sample')
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await library(page).selectOption('workshop')
    await library(visitor).selectOption('workshop')
    await visitor.getByLabel('Search', { exact: true }).fill('Wood 4mm')
    await expect(shared).toHaveCount(1)
    await expect(shared).toContainText('Shared sample')
    await expect(visitor.getByText('Check supplier batch')).toHaveCount(0)
    const theirs = visitor.getByRole('button', { name: 'Favorite · ' + name, exact: true })
    await expect(theirs).toHaveAttribute('aria-pressed', 'false')
    await expect(button('Favorite · ' + name)).toHaveAttribute('aria-pressed', 'true')
    await button('Favorite · ' + name).click()
    await expect(button('Favorite · ' + name)).toHaveAttribute('aria-pressed', 'false')
    await theirs.click()
    await expect(theirs).toHaveAttribute('aria-pressed', 'true')
    await shot(visitor, 'workshop-wood')
    await scan(visitor)
    await page.reload()
    await library(page).selectOption('workshop')
    await expect(button('Favorite · ' + name)).toHaveAttribute('aria-pressed', 'false')
    await library(page).selectOption('personal')
    await expect(button('Favorite · ' + name)).toHaveAttribute('aria-pressed', 'true')
    await page.goto('/#/workspace/new')
    await button('Choose material').click()
    await dialog.locator('input[type="search"]').fill('Wood 4 mm')
    await expect(dialog.locator('.stock-list button')).toHaveCount(2)
    await expect(dialog.locator('.stock-list')).toContainText('Workshop')
    await expect(dialog.locator('.stock-list')).toContainText('Personal')
  } finally {
    await second.close()
  }
})

test('Review a legacy material collection before importing a private subset', async ({ page }) => {
  await signed(page)
  const collection = {
    version: 1,
    presets: ['cut', 'line'].map((operation) => ({
      version: 1,
      name: 'Ash ' + operation,
      category: 'Ash',
      thickness: 4,
      settings: { operation, power: 0, speed: 370, profileId: 'simulator' },
      status: 'tested',
      notes: 'Old session',
      favorite: true,
    })),
  }
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/#/materials')
  const file = page.locator('input[accept=".json"]')
  const load = () =>
    file.setInputFiles({
      name: 'wood.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(collection)),
    })
  const modal = page.getByRole('dialog')
  const count = async () => (await (await page.request.get('/api/materials')).json()).length
  await load()
  await expect(modal.getByLabel('Preset library')).toHaveValue('personal')
  await expect(modal.getByText(/Old session/)).toHaveCount(2)
  await expect(modal.getByText(/Untested/)).toHaveCount(2)
  await modal.getByRole('button', { name: 'Cancel' }).click()
  expect(await count()).toBe(2)
  await load()
  await modal.getByLabel('Select all presets').uncheck()
  await expect(modal.getByRole('button', { name: 'Import selection (0)' })).toBeDisabled()
  await modal.getByLabel('Keep favorites from file').uncheck()
  await modal.getByLabel('Ash cut').check()
  await shot(page, 'personal-import')
  await scan(page)
  await modal.getByRole('button', { name: 'Import selection (1)' }).click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Preset library' })).toHaveValue('personal')
  await expect(page.locator('.library-line')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Favorite · Ash cut' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  expect(await count()).toBe(3)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const result = JSON.parse((await readFile(await (await pending).path())).toString())
  expect(result.presets).toHaveLength(1)
  expect(result.presets[0]).toMatchObject({
    name: 'Ash cut',
    personal: true,
    status: 'untested',
    notes: 'Old session',
    favorite: false,
  })
})

test('Profile versions show differences and reject stale restoration without activation', async ({
  page,
}) => {
  await signed(page, 'de')
  const unexpected: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/machine/inspect') || req.url().includes('/select'))
      unexpected.push(req.url())
  })
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/profiles')
  await go('Duplizieren · SCULPFUN S30')
  await modal.getByLabel('Name', { exact: true }).fill('Prüfprofil')
  await modal.getByLabel('Variante', { exact: true }).fill('Muster A')
  await modal.getByLabel('Serieller Anschluss', { exact: true }).fill('/dev/serial/by-id/fixture')
  await modal.getByLabel('Notizen', { exact: true }).fill('Nur ein Test')
  await go('Speichern')
  const start = page.locator('.profile-row').filter({ hasText: 'Prüfprofil' })
  await expect(start).toContainText('Version 1')
  await go('Bearbeiten · Prüfprofil')
  await modal.getByLabel('Variante', { exact: true }).fill('Muster B')
  await modal.getByLabel('Breite (mm)', { exact: true }).fill('203.5')
  await modal.getByLabel('Firmware', { exact: true }).fill('Protokolltest')
  await go('Speichern')
  await expect(start).toContainText('Version 2')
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
  ).toEqual([state.profileId, 'sculpfun-s30'].sort())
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
          profileId: 'sculpfun-s30',
        },
      },
    })
  ).json()
  const modal = page.getByRole('dialog')
  const go = (name: string) => modal.getByRole('button', { name, exact: true }).click()
  await page.goto('/#/profiles')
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
