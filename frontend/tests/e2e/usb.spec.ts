import { importExample } from './helpers'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { password, signed, shot, scan } from './helpers'

test.use({ usbRig: true })
const headers = { 'X-OpenLaserPi': '1' }
async function station(page: Page, lang: 'en' | 'de' = 'en', port?: string, guarded = false) {
  await signed(page, lang)
  const data = JSON.parse(await readFile('../tests/fixtures/usb-xy.json', 'utf8'))
  if (port) data.port = port
  if (guarded)
    Object.assign(data.capabilities, { door: true, emergencyStop: true, localEnable: true })
  const created = await page.request.post('/api/profiles', { headers, data })
  expect(created.ok()).toBe(true)
  const record = await created.json()
  expect(
    (await page.request.post('/api/profiles/' + record.id + '/select', { headers })).ok(),
  ).toBe(true)
  await page.goto('/#/machine')
  return async () => (await (await page.request.get('/api/status')).json()).machine
}

test('Supervised USB via a private PTY, two enrollment stages and a confirmed job', async ({
  page,
  rig,
  browser,
}) => {
  const machine = await station(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const submit = (name: string) => modal.getByRole('button', { name, exact: true })
  const enroll = async (laser: boolean) => {
    await button('Set up USB control').click()
    if (laser) {
      await modal.getByRole('combobox', { name: /^Mode/ }).selectOption('laser')
      await expect(modal.getByText('From the completed motion test')).toBeVisible()
      await expect(modal.getByLabel('Lower left X (mm)')).toHaveCount(0)
      await expect(modal.getByText('-100.000 · -100.000 mm')).toBeVisible()
      await expect(modal.getByRole('combobox', { name: /^Control method/ })).toHaveCount(0)
    } else {
      await modal.getByLabel('Lower left X (mm)').fill('-100')
      await modal.getByLabel('Lower left Y (mm)').fill('-100')
      await modal.getByRole('combobox', { name: /^Control method/ }).selectOption({ index: 1 })
    }
    await expect(submit('Check setup')).toBeDisabled()
    for (const box of await modal.getByRole('checkbox').all()) await box.check()
    await submit('Check setup').click()
    await expect(modal.getByLabel('Local setup command')).toHaveValue(
      /^sudo .*usb_setup\.py [a-f0-9]{64}$/,
    )
    expect((await machine()).connected).toBe(false)
    const receipt = page.waitForResponse((r) => r.url().includes('/machine/usb/installation?'))
    await submit('Refresh configuration').click()
    expect((await receipt).ok()).toBe(true)
    await expect(modal.getByLabel('Local setup command')).toBeVisible()
    expect((await machine()).connected).toBe(false)
    rig.signal('approve')
    await expect
      .poll(
        async () => (await (await page.request.get('/api/machine/usb/configuration')).json()).stage,
      )
      .toBe(laser ? 'laser' : 'motion')
    await expect(page.getByText(/The Pi confirmed this setup/)).toBeVisible({ timeout: 15000 })
    await expect(modal).toHaveCount(0)
    expect((await machine()).connected).toBe(false)
    await expect(button('Connect')).toHaveAccessibleDescription(
      /physically isolated the motors and laser/,
    )
    await button('Connect').click()
    await expect.poll(async () => (await machine()).state).toBe('unreferenced')
    await button('Home axes').click()
    await confirm('Establish reference')
    await expect.poll(async () => (await machine()).state).toBe('idle')
    await expect(page.locator('.top .state')).toHaveText('USB connected · Idle')
    await expect(button('X+')).toBeEnabled()
  }
  const confirm = async (name: string) => {
    const send = submit(name)
    await expect(submit('Stop')).toBeVisible()
    if (name === 'Resume job') await expect(submit('Resume')).toHaveCount(0)
    await expect(modal.getByText('Press and release F8 on the Pi')).toBeVisible()
    await expect(send).toBeDisabled()
    const boxes = modal.getByRole('checkbox')
    if (['Move axis', 'Establish reference', 'Return to work zero'].includes(name)) {
      await expect(boxes).toHaveCount(1)
      await expect(boxes).toHaveAccessibleName(/physically isolated.*emergency stop/)
    }
    if (name === 'Start USB job' || name === 'Resume job') await expect(boxes).toHaveCount(2)
    await modal.getByLabel(/I am at the machine/).check()
    if ((await boxes.count()) === 2) await boxes.last().check()
    await expect(send).toBeDisabled()
    if (name === 'Start USB job') {
      await page.mouse.move(1, 1)
      await page.screenshot({ path: '../.tmp/screens/usb-approval.png' })
    }
    await expect(modal.getByText(/^Request expires in \d+ s$/)).toBeVisible()
    rig.signal('confirm')
    await expect(modal.getByText(/^Confirmation expires in \d+ s$/)).toBeVisible()
    await expect(send).toBeEnabled()
    await send.click()
    await expect(modal).toHaveCount(0)
  }
  await enroll(false)
  await button('Disconnect').click()
  const reconnect = button('Connect')
  await expect(reconnect).toHaveAccessibleDescription(/physically isolated the motors and laser/)
  await expect(reconnect).toBeEnabled()
  await page.goto('/#/dashboard')
  await expect(reconnect).toBeEnabled()
  expect((await machine()).connected).toBe(false)
  await shot(page, 'commissioned-dashboard')
  await scan(page)
  const opening = page.waitForResponse((r) => r.url().endsWith('/machine/usb/open'))
  await reconnect.click()
  expect((await opening).ok()).toBe(true)
  await expect.poll(async () => (await machine()).state).toBe('unreferenced')
  await expect(button('Disconnect')).toBeEnabled()
  await page.goto('/#/dashboard')
  await expect(page.getByText('USB connected · Reference required').first()).toBeVisible()
  await expect(button('Disconnect')).toBeEnabled()
  expect((await machine()).connected).toBe(true)
  await page.goto('/#/machine')
  await button('Home axes').click()
  await confirm('Establish reference')
  await expect.poll(async () => (await machine()).state).toBe('idle')
  await expect(button('X+')).toBeEnabled()
  await button('Controller readings').click()
  const filter = modal.getByRole('searchbox')
  await expect(modal.getByText('1.1h.20190825')).toBeVisible()
  await filter.fill('$30')
  await expect(modal.locator('tbody tr')).toHaveCount(1)
  await expect(modal.locator('tbody tr')).toContainText('Maximum spindle value')
  await expect(modal.locator('tbody td')).toHaveText('1000')
  await filter.fill('steps')
  await expect(modal.locator('tbody tr')).toHaveCount(2)
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'usb-readings-phone')
  await page.setViewportSize({ width: 1440, height: 940 })
  await shot(page, 'usb-readings')
  const download = page.waitForEvent('download')
  await submit('Download · JSON').click()
  const readings = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(readings.settings['30']).toBe(1000)
  expect(Object.keys(readings).sort()).toEqual([
    'captured',
    'feed',
    'firmware',
    'minX',
    'minY',
    'named',
    'origin',
    'settings',
  ])
  await page.keyboard.press('Escape')
  await button('Sign out').click()
  await expect(modal.getByText(/Signing out ends your USB session/)).toBeVisible()
  await submit('Cancel').click()
  const other = await browser.newContext({
    baseURL: rig.address,
    viewport: { width: 390, height: 834 },
  })
  const phone = await other.newPage()
  const login = await phone.request.post('/api/login', {
    headers,
    data: { name: 'Operator', password },
  })
  expect(login.ok()).toBe(true)
  await phone.goto('/#/machine')
  await expect(phone.getByText(/Another session controls/)).toBeVisible()
  await expect(phone.getByRole('button', { name: 'X+', exact: true })).toBeDisabled()
  await expect(phone.getByRole('button', { name: 'Disconnect', exact: true })).toBeEnabled()
  await phone.goto('/#/workspace/new')
  await expect(phone.locator('.design-bed')).toBeVisible()
  await expect(phone.getByRole('button', { name: 'Move head' })).toHaveCount(0)
  await phone.goto('/#/machine')
  // A browser history change must discard even a locally confirmed request.
  const before = (await machine()).position
  await page.goto('/#/jobs')
  await page.goto('/#/machine')
  await button('X+').click()
  await modal.getByLabel(/I am at the machine/).check()
  await expect(modal.getByRole('checkbox')).toHaveCount(1)
  rig.signal('confirm')
  await expect(submit('Move axis')).toBeEnabled()
  const ref = (await machine()).usb.requestId
  expect(ref).toBeTruthy()
  const discarded = page.waitForResponse(
    (r) => r.request().method() === 'DELETE' && r.url().endsWith('/usb/plan?reference=' + ref),
  )
  await page.goBack()
  await expect(page).toHaveURL(/#\/jobs$/)
  await expect(modal).toHaveCount(0)
  expect((await discarded).ok()).toBe(true)
  await expect.poll(async () => (await machine()).usb.requestId).toBeFalsy()
  await page.goForward()
  await expect(button('X+')).toBeEnabled()
  expect((await machine()).position).toEqual(before)
  // Returning before a slow plan response arrives must not revive it either.
  let deliver!: () => void
  const paused = new Promise<void>((resolve) => {
    deliver = resolve
  })
  await page.route(
    '**/api/machine/usb/plan',
    async (route) => {
      const response = await route.fetch()
      await paused
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await button('X+').click()
  await expect.poll(async () => (await machine()).usb.requestId).toBeTruthy()
  await page.goBack()
  await expect(page).toHaveURL(/#\/jobs$/)
  await page.goForward()
  await expect(page).toHaveURL(/#\/machine$/)
  deliver()
  await expect.poll(async () => (await machine()).usb.requestId).toBeFalsy()
  await expect(modal).toHaveCount(0)
  expect((await machine()).position).toEqual(before)
  // Closing a panel within Studio does not navigate. Even reopening the
  // same panel on the same connection must discard the first request.
  await page.goto('/#/workspace/new')
  await button('Move head').click()
  let releasePanel!: () => void
  const deferred = new Promise<void>((resolve) => {
    releasePanel = resolve
  })
  await page.route(
    '**/api/machine/usb/plan',
    async (route) => {
      const response = await route.fetch()
      await deferred
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await button('X+').click()
  await expect.poll(async () => (await machine()).usb.requestId).toBeTruthy()
  await button('Back to design').click()
  await button('Move head').click()
  releasePanel()
  await expect.poll(async () => (await machine()).usb.requestId).toBeFalsy()
  await expect(modal).toHaveCount(0)
  expect((await machine()).position).toEqual(before)
  await button('X+').click()
  await expect(modal.getByLabel(/I am at the machine/)).not.toBeChecked()
  await confirm('Move axis')
  await expect.poll(async () => (await machine()).position).toEqual([2, 1, 0])
  await page.goto('/#/machine')
  await button('Position & frame').click()
  await button('Rectangle').click()
  await modal.getByLabel('Lower left corner X (mm)').fill('4')
  await modal.getByLabel('Lower left corner Y (mm)').fill('3')
  await modal.getByLabel('Width (mm)').fill('112')
  await modal.getByLabel('Height (mm)').fill('8')
  await expect(submit('Review movement')).toBeDisabled()
  await modal.getByLabel('Width (mm)').fill('12')
  await submit('Review movement').click()
  await expect(modal.getByText('12.0000 × 8.0000 mm')).toBeVisible()
  expect((await machine()).position).toEqual([2, 1, 0])
  await confirm('Trace with output off')
  await expect.poll(async () => (await machine()).position).toEqual([4, 3, 0])
  await shot(page, 'usb-motion')
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'usb-motion-phone')
  await page.setViewportSize({ width: 1440, height: 940 })
  await scan(page)
  const source = (await readFile('../tests/fixtures/mixed.gcode', 'utf8'))
    .split('\n')
    .slice(1)
    .join('\n')
  const file = await page.request.post('/api/files', {
    headers,
    multipart: {
      file: { name: 'Virtual joint.nc', mimeType: 'text/plain', buffer: Buffer.from(source) },
    },
  })
  expect(file.ok()).toBe(true)
  const job = await page.request.post('/api/jobs', {
    headers,
    data: { file: (await file.json()).id },
  })
  expect(job.ok()).toBe(true)
  const id = (await job.json()).id
  const path = '/#/jobs/' + id
  await page.goto(path)
  await button('Preflight').click()
  await expect(page.getByText('Preflight passed', { exact: true })).toBeVisible()
  await expect(page.getByLabel(/I am present and have checked/)).toHaveCount(0)
  await expect(button('Review start')).toBeDisabled()
  await button('Review frame').click()
  await expect(modal.locator('.job-facts')).toContainText('0.0 %')
  await expect(modal.getByLabel(/I am at the machine/)).not.toBeChecked()
  await modal.getByLabel(/I am at the machine/).check()
  const clear = page.waitForResponse(
    (r) => r.request().method() === 'DELETE' && r.url().includes('/usb/plan?reference='),
  )
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  expect((await clear).ok()).toBe(true)
  await expect(modal).toHaveCount(0)
  await expect.poll(async () => (await machine()).state).toBe('idle')
  await button('Review frame').click()
  await expect(modal.getByLabel(/I am at the machine/)).not.toBeChecked()
  await confirm('Frame with output off')
  await expect.poll(async () => (await machine()).state).toBe('idle')
  await expect(page.getByText(/Frame complete. Preflight passed again/)).toBeVisible()
  await expect(page.getByLabel(/I am present and have checked/)).toHaveCount(0)
  await expect(button('Review start')).toBeDisabled()
  await expect(modal).toHaveCount(0)
  await page.goto('/#/machine')
  await button('Disconnect').click()
  await expect(button('Set up USB control')).toBeEnabled()
  await enroll(true)
  await page.goto(path)
  await button('Preflight').click()
  await expect(page.getByText('Preflight passed', { exact: true })).toBeVisible()
  await expect(page.getByLabel(/I am present and have checked/)).toHaveCount(0)
  await button('Review start').click()
  await expect(modal.locator('.job-facts')).toBeVisible()
  await confirm('Start USB job')
  await expect.poll(async () => (await machine()).usb.phase).toBe('running')
  await phone.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect.poll(async () => (await machine()).state).toBe('paused')
  await expect(phone.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0)
  await other.close()
  await button('Resume').click()
  await confirm('Resume job')
  await expect.poll(async () => (await machine()).usb.phase).toBe('running')
  rig.signal('release')
  await expect
    .poll(async () => (await (await page.request.get('/api/jobs/' + id)).json()).state)
    .toBe('completed')
  await page.goto('/#/machine')
  rig.signal('drop')
  await expect.poll(async () => (await machine()).usb.uncertain).toBeTruthy()
  await expect(page.getByText(/A stop is unconfirmed/).first()).toBeVisible()
  await button('Review USB fault').click()
  await modal.getByRole('checkbox').check()
  await submit('Acknowledge isolation').click()
  await expect.poll(async () => (await machine()).state).toBe('disconnected')
})

test('German USB review on a phone never treats the power switch as a guard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const machine = await station(page, 'de')
  await page.getByRole('button', { name: 'USB-Steuerung einrichten' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText(/Über die Tastatur erkennt der Pi/)).toBeVisible()
  await modal.getByLabel('Links unten X (mm)').fill('-100,0')
  await modal.getByLabel('Links unten Y (mm)').fill('-100')
  await page.screenshot({ path: '../.tmp/screens/usb-setup-phone-de.png' })
  await page.setViewportSize({ width: 320, height: 740 })
  expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await shot(page, 'usb-setup-narrow-de')
  await scan(page)
  expect((await machine()).connected).toBe(false)
})

async function surveyS30(page: Page) {
  await signed(page, 'de')
  const example = await importExample(page)
  const select = await page.request.post('/api/profiles/' + example + '/select', { headers })
  expect(select.ok()).toBe(true)
  await page.goto('/#/machine')
  const panel = page.getByRole('group', { name: 'USB-Profil auslesen', exact: true })
  const modal = page.getByRole('dialog')
  const testPort = (name: string) => panel.getByRole('button', { name, exact: true })
  const get = async () => (await (await page.request.get('/api/status')).json()).machine
  await expect(panel.getByRole('checkbox')).toHaveCount(0)
  const devices = panel.getByLabel('Erkannte Geräte')
  await testPort('Anschluss übernehmen').click()
  await expect(testPort('Controller auslesen')).toBeDisabled()
  await panel.getByRole('checkbox').check()
  await panel.locator('summary').filter({ hasText: 'Baudrate' }).click()
  await panel.getByLabel('Baudrate').selectOption('57600')
  await expect(panel.getByRole('checkbox')).not.toBeChecked()
  await panel.getByLabel('Baudrate').selectOption('115200')
  await panel.getByRole('checkbox').check()
  await testPort('USB-Status testen (?)').click()
  await expect(panel.getByText(/Status empfangen.*Idle/)).toBeVisible()
  const fields = panel.getByText('Empfangene Statusfelder')
  await fields.click()
  await expect(panel.locator('.usb-read-status')).toContainText('MPos')
  await fields.click()
  expect((await get()).connected).toBe(false)
  await expect(devices).not.toHaveValue('')
  await expect(panel.getByRole('checkbox')).not.toBeChecked()
  await expect(testPort('Controller auslesen')).toBeDisabled()
  await panel.getByRole('checkbox').check()
  await testPort('Controller auslesen').click()
  const button = (name: string) => modal.getByRole('button', { name, exact: true })
  await expect(modal.getByText('1.1h.20220925')).toBeVisible()
  await expect(modal.getByText('0 … 1000')).toBeVisible()
  await modal.getByText('Controller-Einstellungen').click()
  await expect(modal.getByText('Laser-Vollaussteuerung (S)')).toBeVisible()
  await expect(modal.getByText('1000', { exact: true })).toBeVisible()
  await expect(modal.getByText('6000 / 6000 mm/min')).toBeVisible()
  await modal.getByText('Controller-Einstellungen').click()
  await expect(modal.getByText('400 × 410 mm')).toBeVisible()
  await modal.getByLabel('Modell und Modul laut Typenschild').selectOption({ label: 'S30 · 5 W' })
  await expect(modal.getByText('380 × 385 mm')).toBeVisible()
  expect((await get()).profile.width).toBeNull()
  const save = button('Als Kopie speichern')
  const width = modal.getByLabel('Breite (mm)')
  await expect(width).toHaveValue('')
  await modal.getByLabel('Höhe (mm)').fill('384')
  await width.fill('400')
  await expect(modal.getByText(/Die Maße überschreiten/)).toBeVisible()
  await expect(save).toBeDisabled()
  await width.fill('378,5')
  await expect(save).toBeDisabled()
  await modal.getByLabel(/Ich habe die XY-Schalter/).check()
  await modal.getByLabel(/Ich habe XY-Verfahrweg/).check()
  await expect(save).toBeEnabled()
  await width.fill('379,5')
  await expect(save).toBeDisabled()
  await modal.locator('.survey-content').evaluate((el) => (el.scrollTop = 0))
  await page.mouse.move(1, 1)
  await page.screenshot({ path: '../.tmp/screens/usb-survey-de.png' })
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: '../.tmp/screens/usb-survey-phone-de.png' })
  await modal.getByLabel(/Ich habe XY-Verfahrweg/).check()
  await save.click()
  await expect(modal).toHaveCount(0)
  await expect.poll(async () => (await get()).profile.width).toBe(379.5)
  const selected = await get()
  expect(selected).toMatchObject({
    state: 'disconnected',
    connected: false,
    simulation: false,
    profile: {
      manufacturer: 'SCULPFUN',
      model: 'S30',
      variant: 'S30 5 W',
      module: 'S30 5 W',
      watts: 5,
      maxFeed: 6000,
      maxPower: 1000,
      port: '/dev/serial/by-id/integration',
      firmware: '1.1h.20220925',
      capabilities: {
        homing: true,
        limits: true,
        air: false,
        door: false,
        localEnable: false,
        emergencyStop: false,
      },
    },
  })
  await expect(page.getByRole('button', { name: 'USB-Steuerung einrichten' })).toBeEnabled()
  const check = await page.request.get('/api/machine/usb/configuration')
  expect((await check.json()).stage).toBeNull()
  expect(
    (await (await page.request.get('/api/profiles')).json()).find(
      (p: { id: string }) => p.id === example,
    ).data,
  ).toMatchObject({ width: null, height: null, watts: null })
}

test('S30 5 W survey, personal wood presets and Studio through the ESP32 protocol fixture', async ({
  page,
  rig,
}) => {
  await surveyS30(page)
  const machine = async () => (await (await page.request.get('/api/status')).json()).machine
  const modal = page.getByRole('dialog')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const submit = (name: string) => modal.getByRole('button', { name, exact: true })
  const done = async (name: string, state = 'idle') => {
    const button = submit(name)
    await expect(button).toBeDisabled()
    for (const box of await modal.getByRole('checkbox').all()) await box.check()
    await expect(modal.getByText('F8 am Pi drücken und loslassen')).toBeVisible()
    await expect(button).toBeDisabled()
    rig.signal('confirm')
    await button.click()
    await expect(modal).toHaveCount(0)
    await expect.poll(async () => (await machine()).state).toBe(state)
  }
  const install = async (laser: boolean) => {
    await go('USB-Steuerung einrichten')
    if (laser) {
      await modal.getByRole('combobox', { name: 'Modus', exact: true }).selectOption('laser')
      await expect(modal.getByText('Aus dem abgeschlossenen Bewegungstest')).toBeVisible()
      await expect(modal.getByText('0,000 · 0,000 mm')).toBeVisible()
      await expect(modal.getByLabel('Links unten X (mm)')).toHaveCount(0)
      await shot(page, 'motion-tested-de')
      await scan(page)
    } else {
      await modal.getByLabel('Links unten X (mm)').fill('0')
      await modal.getByLabel('Links unten Y (mm)').fill('0')
      await modal.getByRole('combobox', { name: /^Steuerungsart/ }).selectOption({ index: 1 })
    }
    await expect(submit('Einrichtung prüfen')).toBeDisabled()
    for (const box of await modal.getByRole('checkbox').all()) await box.check()
    await submit('Einrichtung prüfen').click()
    const command = modal.getByLabel('Lokaler Einrichtungsbefehl')
    await expect(command).toHaveValue(/^sudo .*usb_setup\.py --de [a-f0-9]{64}$/)
    if (!laser) {
      // Model a LAN browser without granting the tests any clipboard access.
      await page.evaluate(
        () =>
          Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }) &&
          true,
      )
      await submit('Befehl kopieren').click()
      await expect(modal.getByText(/Befehl markiert/)).toBeVisible()
      expect(
        await command.evaluate((node) => {
          const input = node as HTMLTextAreaElement
          return input.selectionStart === 0 && input.selectionEnd === input.value.length
        }),
      ).toBe(true)
      await scan(page)
    }
    rig.signal('approve')
    await expect
      .poll(
        async () => (await (await page.request.get('/api/machine/usb/configuration')).json()).stage,
      )
      .toBe(laser ? 'laser' : 'motion')
    await expect(page.getByText(/Der Pi hat diese Einrichtung bestätigt/)).toBeVisible({
      timeout: 15000,
    })
    await expect(modal).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Verbinden', exact: true })).toBeEnabled()
    expect((await machine()).connected).toBe(false)
    if (!laser) {
      await shot(page, 'usb-handoff-de')
      await scan(page)
    }
    await go('Verbinden')
    await expect.poll(async () => (await machine()).state).toBe('unreferenced')
    await go('Referenzfahrt')
    await done('Referenz herstellen')
  }
  await install(false)
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto('/#/materials')
  await go('Neues Material')
  await modal.getByLabel('Material', { exact: true }).fill('Holz')
  await modal.getByLabel('Stärke (mm)', { exact: true }).fill('4')
  await modal.getByRole('checkbox', { name: /Gravieren/ }).check()
  const cut = modal.getByRole('group', { name: 'Schnitteinstellungen' })
  const engrave = modal.getByRole('group', { name: 'Gravureinstellungen' })
  await expect(cut.getByLabel('Leistung (%)')).toHaveValue('')
  await cut.getByLabel('Geschwindigkeit').fill('1400')
  await cut.getByLabel('Leistung (%)').fill('12,5')
  await cut.getByLabel('Durchgänge').fill('2')
  await engrave.getByLabel('Geschwindigkeit').fill('1900')
  await engrave.getByLabel('Leistung (%)').fill('4')
  await go('Beide Vorlagen speichern')
  await expect(modal).toHaveCount(0)
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Virtueller USB-Test')
  await go('Material wählen')
  await modal.getByLabel('Material, Sorte oder Stärke suchen').fill('holz 4 mm')
  await modal.getByRole('button', { name: 'Schneiden anwenden' }).click()
  await expect(page.getByLabel('Leistung (%)', { exact: true })).toHaveValue('12,5')
  await go('Gravieren')
  await expect(page.getByLabel('Leistung (%)', { exact: true })).toHaveValue('4')
  await go('Schneiden')
  await go('Rechteck')
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{10,}/)
  await page.reload()
  await go('G-Code erzeugen')
  await expect(modal.getByLabel(/^Material/)).toHaveValue('Holz · 4 mm')
  await go('G-Code speichern')
  const request = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/jobs'),
  )
  await go('Zur Warteschlange')
  const job = await (await request).json()
  const id = job.id
  const snapshot = async () => await (await page.request.get('/api/jobs/' + id)).json()
  const bytes = async () => (await page.request.get('/api/jobs/' + id + '/download')).text()
  const initial = await bytes()
  expect(initial).toContain('supervised USB')
  expect(initial).toContain('F1400 S125')
  expect(initial).not.toContain('simulation')
  expect((await snapshot()).metadata.material).toBe('Holz · 4 mm')
  const review = async () => {
    await go('Vorprüfung')
    await expect(page.getByText('Vorprüfung bestanden', { exact: true })).toBeVisible()
  }
  await review()
  await expect(page.getByRole('button', { name: 'Start prüfen' })).toBeDisabled()
  await go('Rahmenfahrt prüfen')
  await expect(modal.getByText('Holz · 4 mm', { exact: true })).toBeVisible()
  await done('Rahmen ohne Laser abfahren')
  await page.goto('/#/machine')
  await go('Trennen')
  await expect.poll(async () => (await machine()).state).toBe('disconnected')
  await install(true)
  await page.goto('/#/jobs/' + id)
  await review()
  await go('Start prüfen')
  await expect(modal.locator('.job-facts')).toContainText('12,5 %')
  await done('USB-Auftrag starten')
  await expect.poll(async () => (await snapshot()).state).toBe('completed')
  expect(await bytes()).toBe(initial)
  expect((await snapshot()).metadata.commission.stage).toBe('laser')

  const repeated = page.waitForResponse((r) => r.url().endsWith('/api/jobs/' + id + '/repeat'))
  await go('Erneut vormerken')
  const copy = await (await repeated).json()
  await expect(page).toHaveURL(new RegExp('/jobs/' + copy.id + '$'))
  await review()
  rig.signal('spindle')
  await go('Start prüfen')
  await expect(modal.locator('.job-facts')).toContainText('12,5 %')
  await done('USB-Auftrag starten', 'alarm')
  const incident = page.getByRole('region', { name: 'USB-Fehlerdetails' })
  await expect(incident.getByText('ALARM:10')).toBeVisible()
  await expect(incident.getByText(/Spindelsteuerung/)).toBeVisible()
  await expect(incident.getByText('Zeile 3')).toBeVisible()
  await expect(incident.getByText('1 · 0 · 0')).toBeVisible()
  expect((await snapshot()).state).toBe('completed')
  expect((await snapshot()).metadata.incident).toBeUndefined()
  await page.goto('/#/machine')
  await expect(incident.getByText(/Spindelsteuerung/)).toBeVisible()
  await scan(page)
  await shot(page, 'usb-fault-de')
  await go('USB-Protokoll')
  await expect(modal.getByText('ALARM:10', { exact: true })).toBeVisible()
  await expect(modal.getByText('Keine Bestätigung', { exact: true })).toBeVisible()
  await expect(modal.getByText('Ctrl-X')).toBeVisible()
  await scan(page)
  await shot(page, 'usb-log-de')
  await modal.getByLabel('Befehle oder Antworten filtern').fill('alarm')
  await expect(modal.getByText('ALARM:10', { exact: true })).toBeVisible()
  await expect(modal.getByText('Ctrl-X')).toHaveCount(0)
  await modal.getByLabel('Befehle oder Antworten filtern').clear()
  await page.setViewportSize({ width: 360, height: 790 })
  await expect(modal.getByText('ALARM:10', { exact: true })).toBeVisible()
  await shot(page, 'usb-log-phone-de')
  await expect.poll(() => modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await page.goto('/#/jobs/' + copy.id)
  await page.reload()
  await expect(incident.getByText('ALARM:10')).toBeVisible()
  await expect(incident.getByText('Zeile 3')).toBeVisible()
  await go('Zeile 3 in der Datei anzeigen')
  await expect(modal.getByText(/Zeile 3 von/)).toBeVisible()
  await expect(modal.locator('[aria-current=true] code')).toHaveText('G21 G90 G17 G94 G54')
  await shot(page, 'usb-incident-line-de')
  await scan(page)
  await page.keyboard.press('Escape')
  await expect(incident.getByText('Zeile 3')).toBeVisible()
})

test('Transfer a virtual design to an experimental USB profile without inheriting power', async ({
  page,
}) => {
  const machine = await station(page, 'de')
  const target = await machine()
  const original = {
    version: 1,
    name: 'Namensschild',
    machineId: 'simulator',
    layers: [
      {
        id: 'a',
        name: 'Kontur',
        process: 'cut',
        cut: { operation: 'cut', speed: 610, power: 82, air: true, passes: 7 },
        engrave: { operation: 'line', speed: 3100, power: 27 },
      },
    ],
    objects: [
      {
        id: 'outline',
        layer: 'a',
        name: 'Umriss',
        kind: 'rect',
        x: 10,
        y: 15,
        width: 50,
        height: 25,
        rotation: 30,
      },
      {
        id: 'text',
        layer: 'a',
        name: 'Markierung',
        kind: 'ellipse',
        x: 20,
        y: 25,
        width: 20,
        height: 10,
        override: { operation: 'line', speed: 3300, power: 94, passes: 5 },
      },
    ],
  }
  const created = await page.request.post('/api/projects', { headers, data: original })
  expect(created.ok()).toBe(true)
  const source = await created.json()
  const stock = await page.request.post('/api/materials', {
    headers,
    data: {
      version: 1,
      name: 'Prüfmuster · 4 mm',
      category: 'Holz',
      thickness: 4,
      personal: true,
      settings: {
        operation: 'cut',
        profileId: target.profileId,
        profileRevision: target.revision,
        speed: 1400,
        power: 12.5,
        passes: 2,
      },
    },
  })
  expect(stock.ok()).toBe(true)
  const recipe = await stock.json()
  await page.goto('/#/workspace/' + source.id)
  const dialog = page.getByRole('dialog')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(btn('G-Code erzeugen')).toBeDisabled()
  await btn('Kopie anpassen').click()
  const save = btn('Projektkopie erstellen')
  await expect(save).toBeDisabled()
  const preset = dialog.getByRole('combobox', { name: /^Vektorschnitt/ })
  await expect(preset.getByRole('option')).toHaveCount(2)
  await expect(dialog.getByText(/^0 sichtbare/)).toBeVisible()
  await dialog.getByRole('checkbox').check()
  await preset.selectOption(recipe.id + ':' + recipe.revision)
  await expect(save).toBeDisabled()
  await expect(dialog.getByText(/1400 mm\/min · 12,5% · 2× · S125/)).toBeVisible()
  await expect(dialog.getByText(/^1 sichtbare/)).toBeVisible()
  await dialog.getByLabel('Name der Kopie').fill('Namensschild · USB-Probe')
  await page.getByRole('dialog').getByLabel('Name der Kopie').blur()
  await page.mouse.move(1, 1)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '../.tmp/screens/target-copy-de.png' })
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.screenshot({ path: '../.tmp/screens/target-copy-phone-de.png' })
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await scan(page)
  await dialog.getByRole('checkbox').check()
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/projects'),
  )
  await save.click()
  const copy = await (await saved).json()
  await expect(page).toHaveURL(new RegExp('workspace/' + copy.id + '$'))
  await expect(dialog).toHaveCount(0)
  expect(copy.id).not.toBe(source.id)
  expect(copy.data.machineBinding).toMatchObject({
    revision: target.revision,
    profileDigest: target.profileDigest,
  })
  expect(copy.data.layers[0].cut).toMatchObject({ power: 12.5, speed: 1400, passes: 2, air: false })
  expect(copy.data.layers[0].engrave).toMatchObject({ power: 0, passes: 1, air: false })
  expect(copy.data.objects[1].override).toMatchObject({ power: 0, passes: 1, air: false })
  expect(copy.data.objects[0]).toEqual(source.data.objects[0])
  expect((await (await page.request.get('/api/projects/' + source.id)).json()).data).toEqual(
    source.data,
  )
  expect((await machine()).connected).toBe(false)
})

test('A user-created S30 5 W profile can be completed in place without opening a session', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const actions: string[] = []
  page.on('request', (req) => {
    const route = new URL(req.url()).pathname
    if (route.startsWith('/api/machine/') && req.method() !== 'GET') actions.push(route)
  })
  await page.goto('/#/machine')
  await go('Laser hinzufügen')
  await modal.getByLabel('Hersteller').fill('SCULPFUN')
  await modal.getByLabel('Modell').fill('S30')
  await modal.getByLabel('Name', { exact: true }).fill('Werkbank')
  await modal.getByLabel('USB-Verbindung').selectOption('/dev/serial/by-id/integration')
  await go('Speichern und weiter')
  const panel = modal
  const setup = page.getByRole('button', { name: 'USB-Steuerung einrichten', exact: true })
  await expect(
    page.getByRole('button', { name: 'Nur lesend verbinden', exact: true }),
  ).toBeEnabled()
  await expect(setup).toHaveCount(0)
  await expect(page.getByText('Weitere Diagnose und Statusbeobachtung')).toBeHidden()
  await expect(page.getByRole('button', { name: 'USB-Schnittstellen suchen' })).toHaveCount(0)
  const machine = async () => (await (await page.request.get('/api/status')).json()).machine
  const created = await machine()
  expect(created.profile.name).toBe('Werkbank')
  await shot(page, 'usb-setup-first')
  await expect(modal).toHaveCount(0)
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'usb-setup-first-mobile')
  await go('USB-Profil auslesen')
  await expect(modal).toBeVisible()
  await expect(panel.getByLabel('Erkannte Geräte')).not.toHaveValue('')
  await expect(panel.getByRole('checkbox')).not.toBeChecked()
  await expect(panel.getByRole('button', { name: 'Controller auslesen' })).toBeDisabled()
  await scan(page)
  expect(actions).toEqual([])
  const consent = panel.getByRole('checkbox')
  await consent.check()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(consent).not.toBeChecked()
  await expect(panel.getByRole('button', { name: 'Controller auslesen' })).toBeDisabled()
  await consent.check()
  await go('Geräte neu suchen')
  await expect(panel.getByLabel('Erkannte Geräte')).not.toHaveValue('')
  await expect(consent).not.toBeChecked()
  expect(actions).toEqual([])
  await consent.check()
  await go('Controller auslesen')
  const model = modal.getByLabel('Modell und Modul laut Typenschild')
  const primary = modal.getByRole('button', { name: 'Dieses Profil ergänzen' })
  const limits = modal.getByLabel(/Ich habe die XY-Schalter/)
  const axes = modal.getByLabel(/Ich habe XY-Verfahrweg/)
  await go('Modell laut Typenschild wählen')
  await expect(model).toBeFocused()
  await model.selectOption({ label: 'S30 · 5 W' })
  await expect(modal.getByText('Max. 380 mm')).toBeVisible()
  await expect(modal.getByText('Max. 385 mm')).toBeVisible()
  await go('Breite eingeben')
  const width = modal.getByLabel('Breite (mm)')
  await expect(width).toBeFocused()
  await expect(width).toHaveValue('')
  await width.fill('450')
  await expect(width).toHaveAttribute('aria-invalid', 'true')
  await go('Breite prüfen')
  await expect(width).toBeFocused()
  await width.fill('370')
  await go('Höhe eingeben')
  const height = modal.getByLabel('Höhe (mm)')
  await expect(height).toBeFocused()
  await height.fill('375,5')
  await go('Schalter prüfen')
  await expect(limits).toBeFocused()
  await expect(limits).not.toBeChecked()
  await page.keyboard.press('Space')
  await expect(primary).toBeDisabled()
  await go('XY-Verfahrweg und Modul prüfen')
  await expect(axes).toBeFocused()
  await expect(axes).not.toBeChecked()
  await page.keyboard.press('Space')
  await expect(modal.getByText('Profil „Werkbank“')).toBeVisible()
  await expect(primary).toBeEnabled()
  await modal.getByText('Maschinenangaben prüfen').click()
  await expect(modal.getByLabel('Name', { exact: true })).toHaveValue('Werkbank')
  const moduleField = modal.getByLabel('Lasermodul', { exact: true })
  await moduleField.fill('')
  await modal.getByText('Maschinenangaben prüfen').click()
  await expect(primary).toBeDisabled()
  await go('Lasermodul eingeben')
  await expect(moduleField).toBeFocused()
  await moduleField.fill('S30 5 W')
  await expect(axes).not.toBeChecked()
  await modal.getByText('Maschinenangaben prüfen').click()
  await go('XY-Verfahrweg und Modul prüfen')
  await axes.check()
  for (const [w, h] of [
    [320, 568],
    [360, 800],
    [768, 1024],
    [844, 390],
    [1365, 768],
  ]) {
    await page.setViewportSize({ width: w, height: h })
    await modal.locator('.survey-content').evaluate((el) => (el.scrollTop = 0))
    await expect.soft(primary, 'complete at ' + w).toBeInViewport({ ratio: 0.99 })
    for (const element of [
      modal,
      modal.locator('.survey-content'),
      modal.locator('.survey-footer'),
    ]) {
      expect
        .soft(await element.evaluate((el) => el.scrollWidth - el.clientWidth), 'width at ' + w)
        .toBeLessThanOrEqual(1)
    }
    await page.screenshot({ path: '../.tmp/screens/usb-ready-' + w + '.png' })
  }
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await go('Dieses Profil ergänzen')
  await expect(modal).toHaveCount(0)
  await expect(setup).toBeEnabled()
  expect(await machine()).toMatchObject({
    profileId: created.profileId,
    revision: 2,
    state: 'disconnected',
    connected: false,
    profile: {
      name: 'Werkbank',
      height: 375.5,
      watts: 5,
      variant: 'S30 5 W',
      firmware: '1.1h.20220925',
    },
  })
  expect(await (await page.request.get('/api/profiles')).json()).toHaveLength(2)
  expect(actions).toEqual(['/api/machine/usb/survey'])
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(setup).toBeInViewport({ ratio: 1 })
  await setup.click({ trial: true, timeout: 2000 })
  await shot(page, 'usb-setup-complete-mobile')
  await scan(page)
})

test('GPIO entries validate line conflicts and changing an input cancels previous confirmations', async ({
  page,
}) => {
  await station(page)
  await page.getByRole('button', { name: 'Set up USB control' }).click()
  const modal = page.getByRole('dialog')
  const button = modal.getByRole('button', { name: 'Check setup' })
  await modal.getByLabel('Lower left X (mm)').fill('9000')
  await expect(modal.getByText(/Enter coordinates from/)).toBeVisible()
  await modal.getByLabel('Lower left X (mm)').fill('-100')
  await modal.getByLabel('Lower left Y (mm)').fill('-100')
  await modal.getByRole('combobox', { name: /Control method/ }).selectOption({ index: 1 })
  for (const check of await modal.getByRole('checkbox').all()) await check.check()
  await expect(button).toBeEnabled()
  await modal.getByRole('combobox', { name: 'Control method', exact: true }).selectOption('gpio')
  await expect(modal.getByRole('checkbox').first()).not.toBeChecked()
  await expect(button).toBeDisabled()
  await expect(modal.getByText(/Check the local emergency stop/)).toBeVisible()
  await modal.getByLabel('Safety circuit', { exact: true }).fill('3')
  await modal.getByLabel('Local enable', { exact: true }).fill('03')
  await expect(modal.getByText('Use a separate input for each signal.')).toHaveCount(2)
  await modal.getByLabel('Local enable', { exact: true }).fill('2')
  await expect(modal.getByText('Use a separate input for each signal.')).toHaveCount(0)
  await expect(modal.locator('textarea')).toHaveCount(0)
  await scan(page)
  await page.setViewportSize({ width: 340, height: 780 })
  await shot(page, 'gpio-entry-mobile')
  await scan(page)
})

test('Leaving during the USB ticket lookup cancels the later controller read', async ({ page }) => {
  const machine = await station(page)
  const modal = page.getByRole('dialog')
  const writes: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/machine/') && req.method() !== 'GET') writes.push(path)
  })
  await page.getByRole('button', { name: 'Set up USB control' }).click()
  await modal.getByLabel('Lower left X (mm)').fill('-100')
  await modal.getByLabel('Lower left Y (mm)').fill('-100')
  const device = modal.getByRole('combobox', { name: /^Control method/ })
  await device.selectOption({ index: 1 })
  const checkboxes = modal.getByRole('checkbox')
  for (const box of await checkboxes.all()) await box.check()
  const prepare = modal.getByRole('button', { name: 'Check setup' })
  await expect(prepare).toBeEnabled()
  await page.route(
    '**/api/machine/ports?epoch=*',
    async (route) => {
      const response = await route.fetch()
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await prepare.click()
  // Either a successful proposal or an error may replace the form. In both
  // cases we must catch any POST triggered by a stale ticket response.
  await expect(
    modal.getByRole('button', { name: 'Cancel' }).or(modal.getByLabel('Local setup command')),
  ).toBeEnabled()
  expect(writes).toEqual([])
  await expect(device).toBeEnabled()
  await expect(checkboxes.first()).not.toBeChecked()
  await expect(checkboxes.last()).not.toBeChecked()
  await expect(prepare).toBeDisabled()
  await expect(modal.getByLabel('Local setup command')).toHaveCount(0)
  expect((await machine()).connected).toBe(false)
})

test('An unexpected reply while connecting identifies the failed query and clears only on explicit isolation', async ({
  page,
  rig,
}) => {
  const machine = await station(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  await button('Set up USB control').click()
  await modal.getByLabel('Lower left X (mm)').fill('-100')
  await modal.getByLabel('Lower left Y (mm)').fill('-100')
  await modal.getByRole('combobox', { name: /^Control method/ }).selectOption({ index: 1 })
  for (const box of await modal.getByRole('checkbox').all()) await box.check()
  await button('Check setup').click()
  await expect(modal.getByLabel('Local setup command')).toBeVisible()
  rig.signal('approve-bad-query')
  await expect(page.getByText(/The Pi confirmed this setup/)).toBeVisible({ timeout: 15000 })
  await expect(modal).toHaveCount(0)
  await button('Connect').click()
  await expect.poll(async () => (await machine()).fault).toBe('badFrame')
  const offline = await machine()
  expect(offline.connected).toBe(false)
  expect(offline.usb.uncertain).toBe(true)
  expect(offline.usb.readback).toMatchObject({
    stage: 'status',
    kind: 'status',
    field: 'axes',
    baud: 115200,
  })
  await expect(page.getByText('USB connection failed', { exact: true })).toBeVisible()
  await expect(page.getByText(/job stays interrupted/)).toHaveCount(0)
  const notice = page.locator('.usb-read-error')
  await expect(notice).toContainText('Status (?) · 115200 baud')
  await expect(notice).toContainText('The number of position values')
  await expect(button('Move axis')).toHaveCount(0)
  await expect(button('Home axes')).toHaveCount(0)
  await notice.getByText('Diagnostic details').click()
  const file = page.waitForEvent('download')
  await button('Save USB report').click()
  const exported = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  expect(exported).toEqual({
    version: 1,
    stage: 'status',
    kind: 'status',
    field: 'axes',
    baud: 115200,
    bytes: '<Idle|MPos:12,45|FS:0,0>\r\n'.length,
    lines: 1,
  })
  await shot(page, 'usb-connection-report')
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.reload()
  await expect(notice).toContainText('The number of position values')
  await shot(page, 'usb-connection-report-mobile')
  await button('Review USB fault').click()
  await expect(button('Acknowledge isolation')).toBeDisabled()
  await modal.getByRole('checkbox').check()
  await button('Acknowledge isolation').click()
  await expect(notice).toHaveCount(0)
  await expect.poll(async () => (await machine()).state).toBe('disconnected')
  expect((await machine()).usb.readback).toBeNull()
})

test('Generic label data, missing fields and measurement errors lead to the right input without reconnecting', async ({
  page,
}) => {
  const machine = await station(page)
  const before = await machine()
  expect(before.profile.manufacturer).toBe('Test')
  const actions: string[] = []
  page.on('request', (req) => {
    const route = new URL(req.url()).pathname
    if (route.startsWith('/api/machine/') && req.method() !== 'GET') actions.push(route)
  })
  const modal = page.getByRole('dialog')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.getByText('USB diagnostics', { exact: true }).click()
  await go('Check controller')
  await go('Review a profile copy')
  await expect(modal.getByLabel('Model and module on the label')).toHaveCount(0)
  const width = modal.getByLabel('Width (mm)')
  await expect(width).toHaveValue('')
  await width.fill('70')
  await modal.getByLabel('Height (mm)').fill('67')
  const name = modal.getByLabel('Name', { exact: true })
  const watts = modal.getByLabel('Optical rating (W)')
  await name.fill('Wrong/name')
  await watts.fill('2e1')
  await expect(modal.getByText(/Omit slashes/)).toBeVisible()
  await modal.getByText('Review machine details').click()
  await expect(name).toBeHidden()
  const save = modal.getByRole('button', { name: 'Save as copy' })
  await expect(save).toBeDisabled()
  await go('Check “Name”')
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription(/Omit slashes/)
  await name.fill('Bench copy')
  await go('Check “Optical rating (W)”')
  await expect(watts).toBeFocused()
  await expect(modal.getByText(/Enter a value above 0/)).toBeVisible()
  await watts.clear()
  await go('Check the switches')
  await page.keyboard.press('Space')
  await go('Check the XY travel and module')
  await page.keyboard.press('Space')
  await expect(save).toBeEnabled()
  await expect(modal.getByRole('button', { name: 'Complete this profile' })).toHaveCount(0)
  await expect(modal.getByText('Copy “Bench copy”')).toBeVisible()
  await page.setViewportSize({ width: 375, height: 720 })
  await scan(page)
  await page.screenshot({ path: '../.tmp/screens/usb-generic-en.png' })
  await save.click()
  await expect(modal).toHaveCount(0)
  const after = await machine()
  expect(after.profileId).not.toBe(before.profileId)
  expect(after).toMatchObject({
    connected: false,
    state: 'disconnected',
    profile: {
      name: 'Bench copy',
      watts: null,
      width: 70,
      height: 67,
      capabilities: { localEnable: false, air: false },
    },
  })
  expect(actions).toEqual(['/api/machine/usb/survey'])
})

test('Discover a dedicated keyboard in place, keep coordinates and always review new hardware locally', async ({
  page,
}) => {
  const machine = await station(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const device = modal.getByRole('combobox', { name: 'Steuerungsart', exact: true })
  const checks = modal.getByRole('checkbox')
  const read = modal.getByRole('button', { name: 'Einrichtung prüfen' })
  const refresh = modal.getByRole('button', { name: 'USB-Tastaturen neu suchen', exact: true })
  const x = modal.getByLabel('Links unten X (mm)'),
    y = modal.getByLabel('Links unten Y (mm)')
  const writes: string[] = []
  page.on('request', (req) => {
    const route = new URL(req.url()).pathname
    if (route.startsWith('/api/machine/') && req.method() !== 'GET') writes.push(route)
  })
  await go('USB-Steuerung einrichten')
  await go('Linke untere Ecke X prüfen')
  await expect(x).toBeFocused()
  await x.fill('-100,0')
  await go('Linke untere Ecke Y prüfen')
  await expect(y).toBeFocused()
  await y.fill('-100')
  await expect(modal.getByText('X -100,000 … 0,000 mm')).toBeVisible()
  await expect(modal.getByText('Y -100,000 … 0,000 mm')).toBeVisible()
  await go('USB-Tastatur auswählen')
  await expect(device).toBeFocused()
  await device.selectOption({ index: 1 })
  await go('Schutz und Grenzen prüfen')
  await expect(checks.first()).not.toBeChecked()
  await expect(checks.first()).toBeFocused()
  await page.keyboard.press('Space')
  await go('Trennung vor Ort prüfen')
  await expect(checks.last()).not.toBeChecked()
  await expect(checks.last()).toBeFocused()
  await page.keyboard.press('Space')
  await expect(read).toBeEnabled()
  const api = '**/api/machine/usb/configuration'
  await page.route(
    api,
    async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), keys: [] } })
    },
    { times: 1 },
  )
  await refresh.click()
  await expect(modal.getByText('Keine Tastatur gefunden. Prüfe den Anschluss am Pi.')).toBeVisible()
  await expect(device).toHaveValue('')
  await expect(checks.first()).not.toBeChecked()
  await expect(checks.last()).not.toBeChecked()
  await expect(read).toBeDisabled()
  await expect(x).toHaveValue('-100,0')
  await expect(y).toHaveValue('-100')
  for (const [width, height] of [
    [320, 568],
    [375, 812],
    [768, 1024],
    [740, 375],
    [844, 390],
    [1380, 860],
  ]) {
    await page.setViewportSize({ width, height })
    await modal.locator('.survey-content').evaluate((el) => (el.scrollTop = 0))
    await expect.soft(read, 'read at ' + width).toBeInViewport({ ratio: 0.99 })
    for (const element of [
      modal,
      modal.locator('.survey-content'),
      modal.locator('.survey-footer'),
    ]) {
      expect
        .soft(await element.evaluate((el) => el.scrollWidth - el.clientWidth), 'width at ' + width)
        .toBeLessThanOrEqual(1)
    }
    await page.screenshot({ path: '../.tmp/screens/usb-key-none-' + width + '.png' })
  }
  await scan(page)
  await go('Angeschlossene Tastaturen suchen')
  await expect(device.getByRole('option', { name: /^F8 ·/ })).toHaveCount(1)
  await expect(device).toHaveValue('')
  await expect(
    modal.getByText('Liste aktualisiert. Prüfe die Tastatur und wähle sie neu aus.'),
  ).toBeVisible()
  await device.selectOption({ index: 1 })
  await expect(read).toBeDisabled()
  for (const check of await checks.all()) await check.check()
  await expect(read).toBeEnabled()
  await page.route(
    api,
    async (route) => {
      const response = await route.fetch()
      const old = await response.json()
      await route.fulfill({ response, json: { ...old, epoch: old.epoch + 1 } })
    },
    { times: 1 },
  )
  await refresh.click()
  await expect(modal.getByRole('alert')).toBeVisible()
  await expect(read).toHaveCount(0)
  expect(writes).toEqual([])
  expect((await machine()).connected).toBe(false)
})

test('Review several GRBL setting issues without saving or reconnecting on a phone', async ({
  page,
  rig,
}) => {
  rig.signal('settings-conflict')
  await signed(page, 'de')
  const example = await importExample(page)
  expect((await page.request.post('/api/profiles/' + example + '/select', { headers })).ok()).toBe(
    true,
  )
  await page.setViewportSize({ width: 360, height: 756 })
  await page.goto('/#/machine')
  const actions: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') actions.push(new URL(req.url()).pathname)
  })
  const panel = page.getByRole('group', { name: 'USB-Profil auslesen', exact: true })
  await panel.getByRole('button', { name: 'Anschluss übernehmen' }).click()
  await panel.getByRole('checkbox').check()
  await panel.getByRole('button', { name: 'Controller auslesen' }).click()
  const dialog = page.getByRole('dialog')
  const list = dialog.locator('.usb-setting-issues')
  await expect(list).toContainText('$32 = 0')
  await expect(list).toContainText('Lasermodus')
  await expect(list).toContainText('$31 = 1')
  await expect(list).toContainText('$23 = 9')
  await list.locator('summary').click()
  await expect(list.getByText('$121 = 0')).toBeVisible()
  await expect(dialog.getByLabel('Modell und Modul laut Typenschild')).toHaveCount(0)
  await shot(page, 'usb-conflicts-de')
  await scan(page)
  await dialog.getByRole('button', { name: 'Zurück', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(panel.getByLabel('Erkannte Geräte')).not.toHaveValue('')
  await expect(panel.getByRole('checkbox')).not.toBeChecked()
  const state = (await (await page.request.get('/api/status')).json()).machine
  expect(state.connected).toBe(false)
  expect(state.profileId).toBe(example)
  expect(actions).toEqual(['/api/machine/usb/survey'])
})

test('Recheck the device list before a survey save, keeping measurements on a transient failure', async ({
  page,
}) => {
  await signed(page, 'de')
  const example = await importExample(page)
  expect((await page.request.post('/api/profiles/' + example + '/select', { headers })).ok()).toBe(
    true,
  )
  await page.goto('/#/machine')
  const actions: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') actions.push(new URL(req.url()).pathname)
  })
  const panel = page.getByRole('group', { name: 'USB-Profil auslesen', exact: true })
  await panel.getByRole('button', { name: 'Anschluss übernehmen' }).click()
  await panel.getByRole('checkbox').check()
  await panel.getByRole('button', { name: 'Controller auslesen' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Modell und Modul laut Typenschild').selectOption({ label: 'S30 · 5 W' })
  const width = dialog.getByLabel('Breite (mm)')
  await width.fill('375,5')
  await dialog.getByLabel('Höhe (mm)').fill('375')
  await dialog.getByLabel(/Ich habe die XY-Schalter/).check()
  await dialog.getByLabel(/Ich habe XY-Verfahrweg/).check()
  const save = dialog.getByRole('button', { name: 'Als Kopie speichern' })
  await expect(save).toBeEnabled()
  let state = 'unreachable'
  await page.route('**/api/machine/ports', async (route) => {
    if (state === 'unreachable') return route.abort()
    if (state === 'changed')
      return route.fulfill({ json: { ports: [], generation: 'different-port' } })
    return route.continue()
  })
  await save.click()
  await expect(dialog.getByText(/USB-Geräteliste konnte/)).toBeVisible()
  await expect(width).toHaveValue('375,5')
  state = 'available'
  await dialog.locator('.survey-footer button').first().click()
  await expect(save).toBeEnabled()
  state = 'changed'
  await save.click()
  await expect(dialog.getByText(/Seit dem Auslesen/)).toBeVisible()
  await expect(save).toHaveCount(0)
  expect(actions).toEqual(['/api/machine/usb/survey'])
  expect((await (await page.request.get('/api/status')).json()).machine.profileId).toBe(example)
})

test('One-time status diagnostics are separate from an ongoing connection', async ({ page }) => {
  const machine = await station(page, 'de')
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().includes('/machine/'))
      requests.push(new URL(req.url()).pathname)
  })
  await expect(
    page.getByRole('button', { name: 'Nur lesend verbinden', exact: true }),
  ).toBeEnabled()
  await page.getByText('USB-Diagnose', { exact: true }).click()
  const connect = page.getByRole('button', { name: 'Status prüfen', exact: true })
  await expect(connect).toBeEnabled()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(requests).toEqual([])
  await expect(page.getByText('Nur Status · bis zu 30 Sekunden')).toBeVisible()
  await connect.click()
  await expect(page.getByText('40 · 15 · 0')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Beobachtung beenden' })).toBeVisible()
  expect((await machine()).connected).toBe(false)
  expect(requests).toEqual(['/api/machine/inspect'])
  await page.getByRole('button', { name: 'Beobachtung beenden' }).click()
  await expect(page.getByText('Statusabfrage beendet. USB getrennt.')).toBeVisible()
  await expect(connect).toBeEnabled()
})

test('Dashboard detects a missing USB port and hotplug never starts a connection', async ({
  page,
  rig,
}) => {
  const writes: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/machine/') && req.method() !== 'GET') writes.push(path)
  })
  const machine = await station(page, 'de')
  await expect(page.getByText('USB-Adapter erkannt')).toBeVisible()
  rig.signal('hide-port')
  await page.goto('/#/dashboard')
  await expect(page.getByText('Gespeicherter USB-Anschluss fehlt')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Verbinden', exact: true })).toHaveCount(0)
  await shot(page, 'port-missing-dashboard')
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'port-missing-dashboard-mobile')
  await expect(page.getByText(/Der Pi erkennt keinen USB-Seriell-Adapter/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Anschluss speichern' })).toHaveCount(0)
  await page.getByRole('button', { name: 'USB-Schnittstellen suchen' }).click()
  await expect(page.getByText(/Der Pi erkennt keinen USB-Seriell-Adapter/)).toBeVisible()
  await page.goto('/#/machine')
  await expect(page.getByText('Gespeicherter USB-Anschluss fehlt')).toBeVisible()
  const enroll = page.getByRole('button', { name: 'USB-Steuerung einrichten' })
  await expect(enroll).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'USB-Profil auslesen' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Status prüfen', exact: true })).toHaveCount(0)
  await shot(page, 'port-missing-machine-mobile')
  rig.signal('show-port')
  await expect(page.getByText('USB-Adapter erkannt')).toBeVisible({ timeout: 11500 })
  await expect(enroll).toBeEnabled()
  await shot(page, 'port-found-machine-mobile')
  await page.setViewportSize({ width: 1300, height: 860 })
  await shot(page, 'port-found-machine')
  await scan(page)
  expect(writes).toEqual([])
  expect((await machine()).connected).toBe(false)
})

test('A missing saved port can be replaced without editing the laser or opening USB', async ({
  page,
}) => {
  const writes: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/machine/') && req.method() !== 'GET') writes.push(path)
  })
  const machine = await station(page, 'de', '/dev/serial/by-id/previous-adapter')
  const before = await machine()
  const selector = page.getByRole('combobox', { name: 'Anderen Anschluss auswählen' })
  const save = page.getByRole('button', { name: 'Anschluss speichern' })
  await expect(selector).toHaveValue('')
  await expect(save).toBeDisabled()
  await page.goto('/#/dashboard')
  await expect(selector).toHaveValue('')
  await page.setViewportSize({ width: 360, height: 800 })
  const [chosen] = await selector.selectOption({ index: 1 })
  await expect(save).toBeEnabled()
  await shot(page, 'port-change-mobile')
  await scan(page)
  expect((await machine()).profile).toEqual(before.profile)
  await save.click()
  await expect(page.getByText('USB-Adapter erkannt')).toBeVisible()
  await expect(selector).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Nur lesend verbinden', exact: true }),
  ).toHaveAccessibleDescription(/Nur lesen/)
  const after = await machine()
  expect(after.profile).toEqual({ ...before.profile, port: chosen })
  expect(after.revision).toBe(before.revision + 1)
  expect(after.state).toBe('disconnected')
  expect(writes).toEqual([])
})

test('A newly attached local keyboard is listed but never selected or approved', async ({
  page,
}) => {
  await page.route(
    '**/api/machine/usb/configuration',
    async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), keys: [] } })
    },
    { times: 1 },
  )
  const machine = await station(page, 'de')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/machine/')) writes.push(r.url())
  })
  await page.getByRole('button', { name: 'USB-Steuerung einrichten' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText('Nur ein Ein-/Ausschalter?')).toBeVisible()
  await expect(modal.getByRole('checkbox')).toHaveCount(0)
  await modal.getByRole('button', { name: 'Weitere Eingänge' }).click()
  const device = modal.getByRole('combobox', { name: 'Steuerungsart', exact: true })
  await expect(device.getByRole('option', { name: /^F8 ·/ })).toHaveCount(0)
  await expect(device.locator('option[value="panel"]')).toHaveCount(1)
  await expect(device.locator('option[value="gpio"]')).toHaveCount(1)
  await expect(modal.getByText(/Liste aktualisiert sich automatisch/)).toBeVisible()
  const x = modal.getByLabel('Links unten X (mm)')
  await x.fill('-90')
  await modal.getByRole('checkbox').first().check()
  await expect(device.getByRole('option', { name: /^F8 ·/ })).toHaveCount(1, { timeout: 11000 })
  await expect(x).toHaveValue('-90')
  await expect(device).toHaveValue('')
  await expect(modal.getByRole('checkbox').first()).not.toBeChecked()
  expect((await machine()).connected).toBe(false)
  expect(writes).toEqual([])
})

test('A replacement between reviewing the USB port and clicking cannot initiate a read', async ({
  page,
}) => {
  const machine = await station(page, 'de')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/machine/')) writes.push(r.url())
  })
  await page.route('**/api/machine/ports?epoch=*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), generation: 'changed' } })
  })
  await page.getByText('USB-Diagnose', { exact: true }).click()
  await page.getByRole('button', { name: 'Status prüfen', exact: true }).click()
  await expect(page.getByRole('alert').first()).toBeVisible()
  expect((await machine()).connected).toBe(false)
  expect(writes).toEqual([])
})

test('One blocked S30 review reports Bluetooth and both power conflicts without changing settings', async ({
  page,
  rig,
}) => {
  await surveyS30(page)
  rig.signal('radio-conflict')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/machine/'))
      writes.push(new URL(r.url()).pathname)
  })
  const modal = page.getByRole('dialog')
  await page.getByRole('button', { name: 'USB-Steuerung einrichten' }).click()
  await modal.getByLabel('Links unten X (mm)').fill('0')
  await modal.getByLabel('Links unten Y (mm)').fill('0')
  await modal.getByRole('combobox', { name: /^Steuerungsart/ }).selectOption({ index: 1 })
  for (const box of await modal.getByRole('checkbox').all()) await box.check()
  await modal.getByRole('button', { name: 'Einrichtung prüfen' }).click()
  const check = modal.locator('.controller-findings')
  await expect(check.getByText(/meldet aktiven Funk/)).toBeVisible()
  await expect(check.getByText('Spindle/PWM/Frequency = 5000.000')).toBeVisible()
  await expect(check.getByText(/1000 \/ 3000 Hz/)).toBeVisible()
  await expect(check.getByText('Laser/FullPower = 255')).toBeVisible()
  await expect(check.getByText('$30 = 1000')).toBeVisible()
  await expect(modal.getByLabel('Lokaler Einrichtungsbefehl')).toHaveCount(0)
  await shot(page, 'radio-check')
  await page.setViewportSize({ width: 375, height: 812 })
  const save = check.getByRole('button', { name: 'Controllerbericht speichern' })
  await save.scrollIntoViewIfNeeded()
  await shot(page, 'radio-check-mobile')
  await scan(page)
  const downloading = page.waitForEvent('download')
  await save.click()
  const file = await downloading
  expect(file.suggestedFilename()).toBe('openlaserpi-controller.json')
  const exported = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(exported).toMatchObject({
    version: 1,
    firmware: '1.1h.20220925',
    settings: { 30: 1000, 31: 0, 32: 1 },
    named: {
      'Radio/Mode': 'BT',
      'Radio/State': 'ON',
      'Laser/FullPower': '255',
      'Spindle/PWM/Frequency': '5000.000',
    },
  })
  expect(JSON.stringify(exported)).not.toMatch(
    /dev|ticket|installation|Home|serial|password|port|position/,
  )
  expect(writes).toEqual(['/api/machine/usb/enroll'])
  const m = (await (await page.request.get('/api/status')).json()).machine
  expect(m.connected).toBe(false)
})

test('Check the saved S30 directly without entering a GPIO or keyboard setup', async ({
  page,
  rig,
}) => {
  await surveyS30(page)
  rig.signal('radio-conflict')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/machine/'))
      writes.push(new URL(r.url()).pathname)
  })
  await page.getByText('USB-Diagnose', { exact: true }).click()
  const check = page.getByRole('button', { name: 'Controller prüfen', exact: true })
  const modal = page.getByRole('dialog')
  const state = async () => (await (await page.request.get('/api/status')).json()).machine
  const before = await state()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(check).toBeEnabled()
  await shot(page, 'quick-controller-de')
  await check.click()
  await expect(modal.getByText('1.1h.20220925')).toBeVisible()
  await expect(modal.getByText('Laser/FullPower = 255')).toBeVisible()
  await expect(modal.getByText(/meldet aktiven Funk/)).toBeVisible()
  await expect(modal.getByRole('checkbox')).toHaveCount(0)
  await shot(page, 'quick-findings-phone-de')
  await page.setViewportSize({ width: 1250, height: 910 })
  await shot(page, 'quick-findings-de')
  await scan(page)
  await modal.getByRole('button', { name: 'Profilkopie prüfen' }).click()
  await expect(modal.getByText('Laser/FullPower = 255')).toBeVisible()
  await expect(
    modal.getByRole('button', { name: 'Als Kopie speichern', exact: true }),
  ).toBeVisible()
  expect(writes).toEqual(['/api/machine/usb/survey'])
  await page.keyboard.press('Escape')
  const current = await state()
  expect(current.profile).toEqual(before.profile)
  expect(current.connected).toBe(false)
  expect(writes).toEqual(['/api/machine/usb/survey'])
  await page.route('**/api/machine/usb/inventory?*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), generation: 'changed' } })
  })
  await check.click()
  await expect(page.getByRole('alert').first()).toBeVisible()
  expect(writes).toEqual(['/api/machine/usb/survey'])
})

test('A commissioned S30 reports a changed radio and PWM on opening, then clears on explicit recovery', async ({
  page,
  rig,
}) => {
  await surveyS30(page)
  const modal = page.getByRole('dialog')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const state = async () => (await (await page.request.get('/api/status')).json()).machine
  await go('USB-Steuerung einrichten')
  await modal.getByLabel('Links unten X (mm)').fill('0')
  await modal.getByLabel('Links unten Y (mm)').fill('0')
  await modal.getByRole('combobox', { name: /^Steuerungsart/ }).selectOption({ index: 1 })
  for (const box of await modal.getByRole('checkbox').all()) await box.check()
  await go('Einrichtung prüfen')
  await expect(modal.getByLabel('Lokaler Einrichtungsbefehl')).toBeVisible()
  rig.signal('approve')
  await expect(page.getByText(/Der Pi hat diese Einrichtung bestätigt/)).toBeVisible({
    timeout: 15000,
  })
  rig.signal('radio-conflict')
  await expect(modal).toHaveCount(0)
  await go('Verbinden')
  await expect.poll(async () => (await state()).fault).toBe('commissionChanged')
  await expect(page.getByText(/meldet aktiven Funk/)).toBeVisible()
  await expect(page.getByText('Spindle/PWM/Frequency = 5000.000 Hz')).toBeVisible()
  expect((await state()).connected).toBe(false)
  const fresh = await state()
  expect(fresh.usb.controllerCheck.named['Radio/State']).toBe('ON')
  expect(fresh.usb.controllerCheck.named['X/Home/Mpos']).toBeUndefined()
  await shot(page, 'commission-changed-de')
  await go('USB-Störung prüfen')
  await modal.getByRole('checkbox').check()
  await go('Trennung bestätigen')
  await expect.poll(async () => (await state()).fault).toBeFalsy()
  expect((await state()).usb.controllerCheck).toBeNull()
  expect((await state()).connected).toBe(false)
})

test('A saved USB link stays open across pages and reload beyond the short diagnostic window', async ({
  page,
}) => {
  const machine = await station(page, 'de')
  const writes: string[] = []
  page.on('request', (req) => {
    const route = new URL(req.url()).pathname
    if (route.startsWith('/api/machine/') && req.method() !== 'GET')
      writes.push(req.method() + ' ' + route)
  })
  const connect = page.getByRole('button', { name: 'Nur lesend verbinden', exact: true })
  const close = page.getByRole('button', { name: 'Trennen', exact: true })
  await expect(connect).toHaveAccessibleDescription(/Nur lesen.*stromlos/)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await shot(page, 'one-click-machine-de')
  await page.goto('/#/dashboard')
  await expect(connect).toBeEnabled()
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'one-click-dashboard-phone-de')
  await scan(page)
  expect(writes).toEqual([])
  await connect.click()
  await expect(page.locator('.top .state')).toHaveText('Verbunden · Nur lesen', { timeout: 10000 })
  const current = await machine()
  expect(current.connected).toBe(true)
  expect(current.usb.active).toBe(false)
  expect(current.monitor.machine).toEqual([-99, -99, 0])
  await shot(page, 'usb-monitor-phone-de')
  await scan(page)
  await page.goto('/#/machine')
  await expect(close).toBeEnabled()
  await page.getByRole('button', { name: 'Controllerdetails' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText('1.1h.20190825')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/#/materials')
  await expect(page.locator('.top .state')).toHaveText('Verbunden · Nur lesen')
  await page.reload()
  await expect(page.locator('.top .state')).toHaveText('Verbunden · Nur lesen')
  await page.goto('/#/machine')
  await expect(close).toBeEnabled()
  await page.setViewportSize({ width: 1300, height: 860 })
  await shot(page, 'usb-monitor-desktop-de')
  await scan(page)
  await expect
    .poll(async () => (await machine()).monitor?.samples, {
      timeout: 42000,
      intervals: [600, 1500, 3000],
    })
    .toBeGreaterThan(31)
  expect((await machine()).monitor.id).toBe(current.monitor.id)
  await close.click()
  await expect(connect).toBeEnabled()
  await expect(page.locator('.top .state')).toHaveText('Getrennt')
  expect((await machine()).connected).toBe(false)
  expect(writes).toEqual([
    'POST /api/machine/usb/monitor',
    'DELETE /api/machine/usb/monitor/' + current.monitor.id,
  ])
})

test('A read-only S30 reports Bluetooth and PWM at connect and drops stale values on hangup', async ({
  page,
  rig,
}) => {
  await surveyS30(page)
  rig.signal('radio-conflict')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/machine/') && req.method() !== 'GET')
      writes.push(new URL(req.url()).pathname)
  })
  const connect = page.getByRole('button', { name: 'Nur lesend verbinden', exact: true })
  await connect.click()
  await expect(page.locator('.top .state')).toHaveText('Verbunden · Nur lesen', { timeout: 10000 })
  await expect(page.locator('.usb-checks')).toContainText('Bluetooth / PWM')
  await page.getByRole('button', { name: 'Controllerdetails' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText('Laser/FullPower = 255')).toBeVisible()
  await expect(modal.getByText(/meldet aktiven Funk/)).toBeVisible()
  await expect(modal.getByText(/Spindle\/PWM\/Frequency = 5000/)).toBeVisible()
  await shot(page, 'usb-monitor-controller-de')
  rig.signal('drop')
  await expect(modal).toHaveCount(0)
  await expect(page.locator('.top .state')).toHaveText('Getrennt')
  await expect(page.getByText('Leseverbindung beendet.', { exact: false })).toBeVisible()
  await expect(page.locator('.usb-live-coordinates')).toHaveCount(0)
  await expect(connect).toBeEnabled()
  expect(writes).toEqual(['/api/machine/usb/monitor'])
})

test('One connection completes a minimal profile without a second controller probe', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/machine')
  await go('Laser hinzufügen')
  await modal.getByLabel('Hersteller').fill('SCULPFUN')
  await modal.getByLabel('Modell').fill('S30')
  await modal.getByLabel('Name', { exact: true }).fill('Werkbank')
  await modal.getByLabel('USB-Verbindung').selectOption('/dev/serial/by-id/integration')
  await go('Speichern und weiter')
  const machine = async () => (await (await page.request.get('/api/status')).json()).machine
  const created = await machine()
  expect(created.profile.firmware).toBeFalsy()
  const writes: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/machine/') && req.method() !== 'GET') writes.push(path)
  })
  await go('Nur lesend verbinden')
  await expect(page.locator('.top .state')).toHaveText('Verbunden · Nur lesen', { timeout: 10000 })
  const link = (await machine()).monitor
  await page.goto('/#/dashboard')
  await go('Controllerdetails')
  await go('Trennen und Profil ergänzen')
  await expect(modal.getByText('400 × 410 mm')).toBeVisible()
  expect((await machine()).connected).toBe(false)
  expect((await machine()).revision).toBe(created.revision)
  const save = modal.getByRole('button', { name: 'Dieses Profil ergänzen' })
  await expect(save).toHaveCount(0)
  await modal.getByLabel('Modell und Modul laut Typenschild').selectOption({ label: 'S30 · 5 W' })
  await expect(save).toBeDisabled()
  await modal.getByLabel('Breite (mm)').fill('370')
  await modal.getByLabel('Höhe (mm)').fill('375')
  await modal.getByLabel(/Ich habe die XY-Schalter/).check()
  await modal.getByLabel(/Ich habe XY-Verfahrweg/).check()
  await save.click()
  await expect(modal).toHaveCount(0)
  const saved = await machine()
  expect(saved.profileId).toBe(created.profileId)
  expect(saved.profile.firmware).toBe(link.firmware)
  expect(saved.revision).toBe(created.revision + 1)
  expect(saved.usb.active).toBe(false)
  expect(saved.connected).toBe(false)
  expect(writes).toEqual([
    '/api/machine/usb/monitor',
    '/api/machine/usb/monitor/' + link.id + '/review',
  ])
})

test('A pre-existing GRBL alarm stays prominent across views and does not unlock on connect', async ({
  page,
  rig,
}) => {
  const machine = await station(page)
  rig.signal('locked-controller')
  await page.getByRole('button', { name: 'Connect read-only', exact: true }).click()
  const badge = page.locator('.top .state')
  await expect(badge).toHaveText('Alarm · Read only', { timeout: 10000 })
  const active = await machine()
  expect(active.monitor.state).toBe('Alarm')
  expect(active.usb.active).toBe(false)
  expect(active.position).toBeNull()
  await expect(page.getByRole('button', { name: 'Home axes' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'X+' })).toHaveCount(0)
  await page.goto('/#/dashboard')
  await expect(badge).toHaveText('Alarm · Read only')
  await expect(page.locator('.usb-monitor [role="alert"]')).toBeVisible()
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'usb-monitor-alarm')
  await scan(page)
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connect read-only', exact: true })).toBeEnabled()
  expect((await machine()).connected).toBe(false)
})

test('S30 setup starts with one connection, then needs a verified installation and local edge', async ({
  page,
  rig,
}) => {
  await surveyS30(page)
  const modal = page.getByRole('dialog')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const machine = async () => (await (await page.request.get('/api/status')).json()).machine
  const paths: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/machine/') && request.method() === 'POST') paths.push(path)
  })
  await go('Nur lesend verbinden')
  await expect(page.locator('.top .state')).toHaveText('Verbunden · Nur lesen', { timeout: 10000 })
  const link = (await machine()).monitor
  await page.setViewportSize({ width: 1330, height: 840 })
  await shot(page, 'usb-prepare-connected')
  await go('Steuerung einrichten')
  await expect(modal.getByText(/USB getrennt. Messwerte/)).toBeVisible()
  expect((await machine()).connected).toBe(false)
  const minX = modal.getByLabel('Links unten X (mm)')
  await expect(minX).toHaveValue('')
  await minX.fill('1')
  await modal.getByLabel('Links unten Y (mm)').fill('0')
  await expect(minX).toHaveAttribute('aria-invalid', 'true')
  await expect(modal.getByText(/Die gemessene Ecke passt/)).toBeVisible()
  await minX.fill('0')
  await expect(minX).toHaveAttribute('aria-invalid', 'false')
  await modal.getByRole('combobox', { name: /^Steuerungsart/ }).selectOption({ index: 1 })
  const submit = modal.getByRole('button', { name: 'Prüfung am Pi vorbereiten' })
  await expect(submit).toBeDisabled()
  await page.setViewportSize({ width: 375, height: 790 })
  await shot(page, 'usb-prepare-phone')
  expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await scan(page)
  await page.setViewportSize({ width: 1330, height: 900 })
  await shot(page, 'usb-prepare-desktop')
  for (const box of await modal.getByRole('checkbox').all()) await box.check()
  const proposal = page.waitForRequest((req) => req.url().endsWith('/machine/usb/enroll'))
  await submit.click()
  expect((await proposal).postDataJSON()).toMatchObject({ measured: true, stage: 'motion' })
  await expect(modal.getByLabel('Lokaler Einrichtungsbefehl')).toBeVisible()
  expect(paths).toEqual([
    '/api/machine/usb/monitor',
    '/api/machine/usb/monitor/' + link.id + '/prepare',
    '/api/machine/usb/enroll',
  ])
  expect((await machine()).usb.active).toBe(false)
  rig.signal('approve')
  await expect(page.getByText(/Der Pi hat diese Einrichtung bestätigt/)).toBeVisible({
    timeout: 15000,
  })
  expect((await machine()).connected).toBe(false)
  await go('Verbinden')
  await expect.poll(async () => (await machine()).state).toBe('unreferenced')
  await go('Referenzfahrt')
  await modal.getByRole('checkbox').check()
  await expect(modal.getByText('F8 am Pi drücken und loslassen')).toBeVisible()
  const motion = modal.getByRole('button', { name: 'Referenz herstellen' })
  await expect(motion).toBeDisabled()
  rig.signal('confirm')
  await motion.click()
  await expect.poll(async () => (await machine()).state).toBe('idle')
  await go('Trennen')
  await expect.poll(async () => (await machine()).state).toBe('disconnected')
})

test('A commissioned keyboard recovers after a restart without another enrollment or connection', async ({
  page,
  rig,
}) => {
  const machine = await station(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await go('USB-Steuerung einrichten')
  await modal.getByLabel('Links unten X (mm)').fill('-100')
  await modal.getByLabel('Links unten Y (mm)').fill('-100')
  await modal.getByRole('combobox', { name: /^Steuerungsart/ }).selectOption({ index: 1 })
  for (const box of await modal.getByRole('checkbox').all()) await box.check()
  await go('Einrichtung prüfen')
  await expect(modal.getByLabel('Lokaler Einrichtungsbefehl')).toBeVisible()
  rig.signal('approve')
  await expect(page.getByText(/Der Pi hat diese Einrichtung bestätigt/)).toBeVisible({
    timeout: 15000,
  })
  const history: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/machine/') && req.method() !== 'GET') history.push(path)
  })
  rig.signal('key-lost')
  await page.goto('/#/dashboard')
  await expect(page.getByText('Freigabetastatur fehlt')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Verbinden', exact: true })).toHaveCount(0)
  await go('Nur lesend verbinden')
  await expect(page.getByText(/Bereits eingerichtet/)).toBeVisible({ timeout: 10000 })
  expect((await machine()).state).toBe('monitoring')
  expect((await machine()).usb.active).toBe(false)
  await expect(page.getByRole('button', { name: 'Steuerung einrichten' })).toHaveCount(0)
  await go('Studio öffnen')
  await expect(page).toHaveURL(/workspace/)
  await page.goto('/#/machine')
  await expect(page.getByText(/Bereits eingerichtet/)).toBeVisible()
  await go('Trennen')
  await expect.poll(async () => (await machine()).state).toBe('disconnected')
  expect(history.some((path) => path.endsWith('/open'))).toBe(false)
  history.length = 0
  await page.goto('/#/dashboard')
  rig.signal('key-denied')
  await expect(page.getByText('Zugriff auf Freigabetastatur erneuern')).toBeVisible({
    timeout: 12500,
  })
  await expect(page.getByLabel('Lokaler Einrichtungsbefehl')).toHaveValue(
    /^sudo .*usb_setup\.py --de key$/,
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'usb-restore-dashboard')
  await page.goto('/#/machine')
  await expect(page.getByText('Zugriff auf Freigabetastatur erneuern')).toBeVisible()
  await scan(page)
  rig.signal('key-ready')
  await expect(page.getByRole('button', { name: 'Verbinden', exact: true })).toBeEnabled({
    timeout: 12500,
  })
  expect((await machine()).connected).toBe(false)
  expect(history).toEqual([])
})

test('A missing local input leaves the controller readable while waiting for the keyboard', async ({
  page,
  rig,
}) => {
  rig.signal('hide-key')
  const machine = await station(page, 'de')
  await page.setViewportSize({ width: 390, height: 844 })
  const go = (name: string) => page.getByRole('button', { name, exact: true })
  await go('USB-Steuerung einrichten').click()
  const choice = page.getByRole('dialog')
  await expect(choice.getByText('Nur ein Ein-/Ausschalter?')).toBeVisible()
  await shot(page, 'usb-switch-de')
  await choice.getByRole('button', { name: 'Nur lesend verbinden', exact: true }).click()
  await expect(choice).toHaveCount(0)
  await page.goto('/#/dashboard')
  await expect(page.locator('.top .state')).toHaveText('Verbunden · Nur lesen', { timeout: 10000 })
  const link = (await machine()).monitor
  const setup = go('Steuerung einrichten')
  await expect(go('Direkt im Browser steuern')).toBeEnabled()
  await setup.click()
  await expect(page.getByText(/Ein Ein-.*Ausschalter meldet/)).toBeVisible()
  await expect(go('Direkt im Browser steuern')).toBeEnabled()
  await expect(setup).toBeDisabled()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await shot(page, 'usb-missing-input-de')
  await scan(page)
  rig.signal('show-key')
  await expect(setup).toBeEnabled({ timeout: 11000 })
  expect((await machine()).monitor.id).toBe(link.id)
  expect((await machine()).usb.active).toBe(false)
  await setup.click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('combobox', { name: /^Steuerungsart/ })).toHaveValue('')
  await expect(modal.getByRole('checkbox').first()).not.toBeChecked()
  await go('Abbrechen').click()
  expect((await machine()).state).toBe('disconnected')
})

test('Independent feedback permits supervised PTY motion and browser stop without a keyboard', async ({
  page,
  rig,
}) => {
  rig.signal('hide-key')
  const machine = await station(page, 'de', undefined, true)
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await go('USB-Steuerung einrichten')
  await expect(modal.getByText(/weder GPIO-Angaben/)).toBeVisible()
  await expect(modal.locator('[data-survey="chip"]')).toHaveCount(0)
  await go('Weitere Eingänge')
  const method = modal.getByRole('combobox', { name: /^Steuerungsart/ })
  await expect(method).toHaveValue('')
  await method.selectOption('gpio')
  await expect(method).toHaveValue('gpio')
  await modal.getByLabel('Links unten X (mm)').fill('-100')
  await modal.getByLabel('Links unten Y (mm)').fill('-100')
  for (const [field, value] of Object.entries({
    chip: 'gpiochip0',
    label: 'virtual',
    protection: '1',
    enable: '2',
    isolated: '3',
    armed: '4',
    confirm: '5',
  })) {
    await modal.locator('[data-survey="' + field + '"]').fill(value)
  }
  for (const box of await modal.getByRole('checkbox').all()) await box.check()
  await go('Einrichtung prüfen')
  await expect(modal.getByLabel('Lokaler Einrichtungsbefehl')).toBeVisible()
  rig.signal('approve')
  await expect(page.getByText(/Der Pi hat diese Einrichtung bestätigt/)).toBeVisible({
    timeout: 15000,
  })
  await go('Verbinden')
  await expect.poll(async () => (await machine()).state).toBe('unreferenced')
  rig.signal('gpio-enable')
  await expect.poll(async () => (await machine()).usb.levels?.enable).toBe(true)
  // The live frame and its state revision must reach the operator's screen as well.
  await expect(page.locator('.usb-signal').filter({ hasText: 'Freigabe · Ein' })).toBeVisible()
  await go('Referenzfahrt')
  await modal.getByRole('checkbox').check()
  await expect(modal.getByText('Lokalen Taster drücken und loslassen')).toBeVisible()
  const submit = modal.getByRole('button', { name: 'Referenz herstellen', exact: true })
  await expect(modal.getByText(/F8/)).toHaveCount(0)
  await expect(submit).toBeDisabled()
  rig.signal('gpio-press')
  await submit.click()
  await expect.poll(async () => (await machine()).state).toBe('idle')
  await page.locator('.top').getByRole('button', { name: 'Stopp', exact: true }).click()
  await expect.poll(async () => (await machine()).fault).toBe('abortRequested')
  expect((await machine()).usb.active).toBe(false)
})

test('Different operators control USB from fresh browsers without pairing or hardware prompts', async ({
  page,
  rig,
  browser,
}) => {
  rig.signal('hide-key')
  await page.setViewportSize({ width: 820, height: 1180 })
  const machine = await station(page, 'de')
  let control = page
  const go = (name: string) => control.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const send = async (name: string) => {
    const modal = control.getByRole('dialog')
    const button = modal.getByRole('button', { name, exact: true })
    await expect(button).toBeEnabled()
    await expect(modal.getByRole('checkbox')).toHaveCount(0)
    await expect(modal.getByText(/F8|Lokalen Taster/)).toHaveCount(0)
    const m = (await (await control.request.get('/api/status')).json()).machine
    if (control !== page) {
      expect((await machine()).usb).toMatchObject({ owned: false, panelReady: false })
    }
    expect(m.usb).toMatchObject({
      owned: true,
      method: 'panel',
      levels: null,
      confirmed: false,
      panelReady: true,
    })
    expect(m.job).toBeNull()
    await button.click()
    await expect(modal).toHaveCount(0)
  }
  async function enroll(laser: boolean) {
    await go('USB-Steuerung einrichten')
    if (laser) {
      await modal.getByRole('combobox', { name: /^Modus/ }).selectOption('laser')
    } else {
      await go('Direkt im Browser steuern')
      await modal.getByLabel('Links unten X (mm)').fill('-100')
      await modal.getByLabel('Links unten Y (mm)').fill('-100')
    }
    await expect(modal.getByText(/Angemeldete Bediener und Administratoren/)).toBeVisible()
    for (const box of await modal.getByRole('checkbox').all()) await box.check()
    await go('Einrichtung prüfen')
    await expect(modal.getByLabel('Lokaler Einrichtungsbefehl')).toBeVisible()
    rig.signal('approve')
    await expect(page.getByText(/Der Pi hat diese Einrichtung bestätigt/)).toBeVisible({
      timeout: 15000,
    })
    await go('Verbinden')
    await expect.poll(async () => (await machine()).state).toBe('unreferenced')
    await go('Referenzfahrt')
    await send('Referenz herstellen')
    await expect.poll(async () => (await machine()).state).toBe('idle')
  }
  await enroll(false)
  await expect(page.getByText(/Laserleistung gesperrt/)).toBeVisible()
  await expect(page.getByText(/Diese Sitzung steuert Bewegungen und Laseraufträge/)).toHaveCount(0)
  const nextOperator = { name: 'ShiftTwo', password }
  const created = await page.request.post('/api/users', {
    headers,
    data: { ...nextOperator, role: 'operator', language: 'de' },
  })
  expect(created.ok()).toBe(true)
  const other = await browser.newContext({ baseURL: rig.address })
  try {
    expect((await other.request.post('/api/login', { headers, data: nextOperator })).ok()).toBe(
      true,
    )
    const info = await other.request.get('/api/machine/usb/configuration')
    const config = await info.json()
    expect(config).toMatchObject({ stage: 'motion', method: 'panel', issue: null })
    const status = await (await other.request.get('/api/status')).json()
    expect(status.machine.usb.owned).toBe(false)
    const blocked = await other.request.post('/api/machine/usb/plan', {
      headers,
      data: { instance: config.instance, epoch: config.epoch, action: 'home' },
    })
    expect(blocked.status()).toBe(403)
    expect((await blocked.json()).code).toBe('usbOwner')
  } finally {
    await other.close()
  }
  const source = (await readFile('../tests/fixtures/mixed.gcode', 'utf8'))
    .split('\n')
    .slice(1)
    .join('\n')
  const file = await page.request.post('/api/files', {
    headers,
    multipart: { file: { name: 'Tablet.nc', mimeType: 'text/plain', buffer: Buffer.from(source) } },
  })
  const job = await page.request.post('/api/jobs', {
    headers,
    data: { file: (await file.json()).id },
  })
  const id = (await job.json()).id
  const path = '/#/jobs/' + id
  await page.goto(path)
  await go('Vorprüfung')
  await go('Rahmenfahrt prüfen')
  await send('Rahmen ohne Laser abfahren')
  await expect.poll(async () => (await machine()).state).toBe('idle')
  await page.goto('/#/machine')
  await go('Trennen')
  await expect.poll(async () => (await machine()).state).toBe('disconnected')
  await enroll(true)
  await expect(page.getByText(/Diese Sitzung steuert Bewegungen und Laseraufträge/)).toBeVisible()
  await go('Trennen')
  await expect.poll(async () => (await machine()).state).toBe('disconnected')
  const replacement = await browser.newContext({
    baseURL: rig.address,
    viewport: { width: 820, height: 1180 },
  })
  try {
    control = await replacement.newPage()
    const login = await control.request.post('/api/login', {
      headers,
      data: nextOperator,
    })
    expect(login.ok()).toBe(true)
    await control.goto('/#/machine')
    await go('Verbinden')
    await expect.poll(async () => (await machine()).state).toBe('unreferenced')
    await go('Referenzfahrt')
    await send('Referenz herstellen')
    await expect.poll(async () => (await machine()).state).toBe('idle')
    await control.goto(path)
    await go('Vorprüfung')
    await go('Start prüfen')
    await send('USB-Auftrag starten')
    await expect.poll(async () => (await machine()).usb.phase).toBe('running')
    rig.signal('release')
    await expect
      .poll(async () => (await (await control.request.get('/api/jobs/' + id)).json()).state)
      .toBe('completed')
    await control.goto('/#/machine')
    await go('Trennen')
    await expect.poll(async () => (await machine()).state).toBe('disconnected')
  } finally {
    await replacement.close()
  }
})

test('Name-only USB setup directs the administrator to account settings without assuming GPIO', async ({
  page,
  rig,
}) => {
  rig.signal('hide-key')
  await station(page, 'de', undefined, true)
  const change = await page.request.post('/api/me/password', {
    headers,
    data: { password, nameOnly: true },
  })
  expect(change.ok()).toBe(true)
  await page.reload()
  await page.getByRole('button', { name: 'USB-Steuerung einrichten' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText(/nur mit Namen angemeldet/)).toBeVisible()
  await expect(modal.getByLabel('Linux-Chipname')).toHaveCount(0)
  await expect(modal.getByRole('button', { name: 'Direkt im Browser steuern' })).toHaveCount(0)
  await expect(modal.getByRole('checkbox')).toHaveCount(0)
  await modal.getByRole('button', { name: 'Einstellungen → Konto' }).click()
  await expect(page.getByRole('button', { name: 'Passwort ändern', exact: true })).toBeVisible()
})
