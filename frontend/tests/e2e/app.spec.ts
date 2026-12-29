import { test, expect } from './isolated'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { password, shot, signed, scan } from './helpers'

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
  await expect(button('Simulator starten')).toBeVisible()
  await page.getByLabel('Benutzername').fill('Operator')
  await go('Simulator starten')
  await expect(page.getByRole('alert')).toContainText('Kein Passwort')
  await page.getByLabel('Passwort', { exact: true }).fill(password)
  await expect(button('Simulation')).toHaveAttribute('aria-pressed', 'true')
  await shot(page, 'setup-machine')
  await page.getByRole('checkbox', { name: /Ich verstehe/ }).check()
  await page.locator('summary').filter({ hasText: 'Weitere Optionen' }).click()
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
  await expect(page.locator('.toast')).toHaveCount(0)
  await shot(page, 'dashboard-dark')
  await scan(page)
  await page.getByRole('link', { name: 'Settings' }).click()
  await go('Light')
  await go('Save')
  await page.getByRole('link', { name: 'Machine', exact: true }).click()
  await expect(button('X+')).toBeVisible()
  await expect(page.locator('.toast')).toHaveCount(0)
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
  await expect(page.getByRole('heading', { name: 'Files', exact: true })).toBeVisible()
  await page.locator('input[type=file]').setInputFiles('../examples/outline.gcode')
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
  await go('Navigation')
  await page.getByRole('link', { name: 'System', exact: true }).click()
  await expect(page.getByText(/Recovery point ·/)).toBeVisible()
  expect(errors).toEqual([])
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
  const replacement = 'X'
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
  await expect(button('Create practice project')).toBeVisible()
  await expect(heading('Recent jobs')).toHaveCount(0)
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
  await expect(heading('Recent files')).toBeVisible()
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

test('An older open UI offers a manual reload while the server build remains identifiable', async ({
  page,
}) => {
  await signed(page)
  const { host } = await (await page.request.get('/api/status')).json()
  expect(host.webBuild).toMatch(/^[a-zA-Z0-9_-]{8}$/)
  await page.goto('/#/system')
  await expect(page.getByText(host.webBuild, { exact: true })).toBeVisible()
  let connections = 0
  await page.routeWebSocket('**/api/events', (ws) => {
    const server = ws.connectToServer()
    const updated = ++connections === 1
    server.onMessage((raw) => {
      const packet = JSON.parse(raw.toString())
      if (updated && packet.host) packet.host.webBuild = 'nEw_v2-A'
      ws.send(JSON.stringify(packet))
    })
  })
  await page.reload()
  const reload = page.getByRole('button', { name: 'Reload page' })
  await expect(reload).toBeVisible()
  await expect(page.getByText('nEw_v2-A', { exact: true })).toBeVisible()
  await shot(page, 'build-notice')
  await Promise.all([page.waitForEvent('load'), reload.click()])
  await expect(page.getByText(host.webBuild, { exact: true })).toBeVisible()
  await expect(reload).toHaveCount(0)
  expect((await (await page.request.get('/api/jobs')).json()).stats.total).toBe(0)
})
