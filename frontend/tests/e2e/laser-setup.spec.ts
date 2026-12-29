import { test, expect } from './isolated'
import { password, signed, scan, shot } from './helpers'

test('Create a laser without templates, edit the administrator and frame a design', async ({
  page,
}) => {
  await signed(page)
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await page.goto('/#/profiles')
  await expect(page.locator('.profile-row')).toHaveCount(1)
  await go('Add laser')
  for (const field of ['Name', 'Manufacturer', 'Model'])
    await dialog.getByLabel(field, { exact: true }).fill('My ' + field)
  await go('Save')
  await expect(page.locator('.profile-row')).toHaveCount(2)
  await page.goto('/#/settings')
  await go('Edit account · Operator')
  await dialog.getByLabel('Username').fill('Workshop')
  await dialog.getByLabel('Current password').fill(password)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Edit account · Workshop')).toBeVisible()
  await page.getByRole('slider').fill('18')
  await go('Hide menu labels')
  await page.reload()
  await expect(page.getByRole('slider')).toHaveValue('18')
  await go('Show menu labels')
  await shot(page, 'edited-account')
  await scan(page)
  await page.goto('/#/projects')
  await go('New project')
  await go('Ellipse')
  await page.getByLabel('Width', { exact: true }).fill('30')
  await page.getByLabel('Height', { exact: true }).fill('20')
  await go('Save project')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{10,}/)
  await go('Focus canvas')
  await expect(page.locator('.inspector')).toBeHidden()
  await go('Show properties')
  await go('Frame workpiece')
  await expect(dialog.getByText('Simulation · 18 %')).toBeVisible()
  await expect(dialog.getByText('30.0 × 20.0 mm')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Frame workpiece' })).toBeDisabled()
  await dialog.getByLabel(/I am present/).check()
  await shot(page, 'frame-preview')
  await dialog.getByRole('button', { name: 'Frame workpiece' }).click()
  await expect(page).toHaveURL(/jobs\/[0-9a-f]{10,}/)
  await expect(page.getByText(/Frame complete. Preflight passed again/)).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /I am present/ })).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Start simulation' })).toBeDisabled()
  await expect
    .poll(async () => (await (await page.request.get('/api/status')).json()).machine.state)
    .toBe('idle')
  expect(
    (await (await page.request.get('/api/' + new URL(page.url()).hash.slice(2))).json()).state,
  ).toBe('queued')
})

test('Overview goes directly to adding a first laser, then offers the saved laser instead of another copy', async ({
  page,
}) => {
  await signed(page)
  const open = () =>
    page.getByRole('button', { name: 'Set up or select laser', exact: true }).click()
  const modal = page.getByRole('dialog')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') writes.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/dashboard')
  await page.setViewportSize({ width: 360, height: 740 })
  await open()
  await modal.getByLabel('Manufacturer').fill('My maker')
  await modal.getByLabel('Model').fill('Mini')
  await modal.getByRole('button', { name: 'Save and continue' }).click()
  await expect(page).toHaveURL(/#\/machine$/)
  const status = async () => (await (await page.request.get('/api/status')).json()).machine
  expect((await status()).profile.name).toBe('My maker Mini')
  expect((await status()).connected).toBe(false)
  await page.getByRole('button', { name: /Switch machine/ }).click()
  await modal.getByRole('button', { name: /Virtual 400/ }).click()
  await expect(modal).toHaveCount(0)
  await page.goto('/#/dashboard')
  await open()
  await expect(modal.getByRole('heading', { name: 'Switch machine' })).toBeVisible()
  await expect(modal.getByRole('button', { name: /Select · My maker Mini/ })).toBeVisible()
  await page.keyboard.press('Escape')
  expect((await status()).simulation).toBe(true)
  expect(writes.filter((p) => p.includes('/usb') || p.includes('/control'))).toEqual([])
})

test('Edit saved lasers from the picker and dashboard without switching devices or opening USB', async ({
  page,
}) => {
  await signed(page, 'de')
  const headers = { 'X-OpenLaserPi': '1' }
  expect(
    (await page.request.put('/api/me', { headers, data: { language: 'de', theme: 'dark' } })).ok(),
  ).toBe(true)
  const data = {
    version: 1,
    protocol: 'grbl',
    manufacturer: 'Laserwerk',
    model: 'Mini',
    name: 'Werkbank',
    notes: 'Original',
    baud: 57600,
  }
  const { id } = await (await page.request.post('/api/profiles', { headers, data })).json()
  const status = async () => (await (await page.request.get('/api/status')).json()).machine
  const path = '/dev/serial/by-id/fixture'
  let ports = [{ path, description: 'USB Serial', device: '/dev/fake', serial: 'Fixture 01' }]
  await page.route('**/api/machine/ports*', (route) => route.fulfill({ json: { ports } }))
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') writes.push(new URL(req.url()).pathname)
  })
  const modal = page.getByRole('dialog')
  const picker = page.getByRole('button', { name: /^Maschine wechseln · / })
  const save = modal.getByRole('button', { name: 'Speichern', exact: true })
  const port = modal.getByLabel('Erkannte Geräte')
  await page.goto('/#/dashboard')
  await picker.click()
  await modal.getByRole('button', { name: 'Bearbeiten · Werkbank' }).click()
  await expect(port).toHaveValue('')
  await modal.getByRole('button', { name: 'Anschluss übernehmen' }).click()
  await expect(port).toHaveValue(path)
  await save.click()
  await expect(modal).toHaveCount(0)
  expect((await status()).simulation).toBe(true)
  expect(writes).toEqual(['/api/profiles/' + id])
  await picker.click()
  await modal.getByRole('button', { name: /Auswählen · Werkbank/ }).click()
  await expect(modal).toHaveCount(0)
  await page.getByRole('button', { name: 'Laser bearbeiten', exact: true }).click()
  await expect(save).toBeDisabled()
  await expect(modal.getByLabel('Baudrate')).toBeHidden()
  await expect(modal.getByLabel('Hersteller')).toBeHidden()
  await expect(modal.getByLabel('Breite (mm)')).toBeInViewport()
  await expect(save).toBeInViewport()
  await expect(port).toHaveValue(path)
  await shot(page, 'edit-laser-de')
  await scan(page)
  ports = [{ ...ports[0], path: path + '2' }]
  await modal.getByRole('button', { name: 'Geräte neu suchen' }).click()
  await expect(modal.getByText(/Anschluss fehlt/)).toBeVisible()
  await expect(port).toHaveValue(path)
  await expect(modal.getByRole('button', { name: 'Anschluss übernehmen' })).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 710 })
  await modal.getByLabel('Breite (mm)').fill('280,5')
  await modal.getByLabel('Höhe (mm)').fill('250')
  await shot(page, 'edit-laser-mobile')
  await scan(page)
  expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const controller = modal.locator('summary').filter({ hasText: 'Controller' })
  expect(
    await controller.locator('small').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await controller.click()
  const power = modal.getByLabel('PWM-Maximum')
  await power.fill('1.5')
  await controller.click()
  await save.click()
  await expect(power).toBeFocused()
  await power.fill('')
  await save.click()
  await expect(modal).toHaveCount(0)
  expect(await status()).toMatchObject({
    profileId: id,
    revision: 3,
    connected: false,
    profile: { ...data, width: 280.5, height: 250, port: path },
  })
  expect(writes).toEqual([
    '/api/profiles/' + id,
    '/api/profiles/' + id + '/select',
    '/api/profiles/' + id + '/selected',
  ])
  await page.goto('/#/profiles')
  await expect(page.getByRole('button', { name: 'Bearbeiten · Werkbank' })).toBeVisible()
  await shot(page, 'laser-list-mobile')
  await scan(page)
  await page.getByRole('button', { name: 'Ausgewählt · Zur Maschine' }).click()
  await expect(page).toHaveURL(/#\/machine$/)
  expect((await status()).connected).toBe(false)
  expect(writes).toHaveLength(3)
})

test('Use a nameplate only on request, undo or change it and keep USB disconnected', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/profiles')
  await page.getByRole('button', { name: 'Laser hinzufügen' }).click()
  const modal = page.getByRole('dialog')
  const name = modal.getByLabel('Name', { exact: true })
  const maker = modal.getByLabel('Hersteller')
  const model = modal.getByLabel('Modell', { exact: true })
  const apply = modal.getByRole('button', { name: 'Angaben übernehmen' })
  await expect(apply).toHaveCount(0)
  await name.fill('Sculpfun S30')
  await expect(apply).toBeVisible()
  await expect(maker).toHaveValue('')
  await shot(page, 'label-hint-de')
  await apply.click()
  await expect(maker).toHaveValue('SCULPFUN')
  await expect(model).toHaveValue('S30')
  await name.fill('Werkbank')
  await model.fill('S30 Pro')
  await expect(modal.getByText('SCULPFUN S30 Pro · 10 W')).toBeVisible()
  await model.fill('S30')
  await apply.click()
  await page.setViewportSize({ width: 360, height: 740 })
  await shot(page, 'label-selection-de')
  await scan(page)
  await modal.getByRole('button', { name: 'Speichern und weiter' }).click()
  await expect(modal).toHaveCount(0)
  const { machine } = await (await page.request.get('/api/status')).json()
  expect(machine).toMatchObject({
    connected: false,
    simulation: false,
    profile: {
      name: 'Werkbank',
      model: 'S30',
      watts: 5,
      variant: 'S30 5 W',
      module: 'S30 5 W',
      width: null,
      height: null,
      maxPower: null,
      firmware: '',
      port: '',
    },
  })
})

test('Retry the profile library and find a machine by port or model in either menu', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  for (const [index, model] of ['Mini', 'XL', 'Lite'].entries()) {
    const response = await page.request.post('/api/profiles', {
      headers,
      data: {
        version: 1,
        name: 'Bench ' + (index + 1),
        manufacturer: 'Werkstraße',
        model,
        watts: 5,
        protocol: 'grbl',
        port: '/dev/serial/by-id/virtual-port-' + index,
      },
    })
    expect(response.ok()).toBe(true)
  }
  await page.route(
    '**/api/profiles',
    (route) => route.fulfill({ status: 503, json: { code: 'offline' } }),
    { times: 1 },
  )
  await page.goto('/#/profiles')
  await expect(page.getByText(/Could not load machine profiles/)).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  const search = page.getByRole('searchbox')
  await search.fill('werkstrasse port-2')
  await expect(page.locator('.profile-row')).toHaveCount(1)
  await expect(page.locator('.profile-row')).toContainText('Bench 3')
  await search.clear()
  await page.setViewportSize({ width: 360, height: 740 })
  await page.getByRole('button', { name: /Switch machine/ }).click()
  const menu = page.getByRole('dialog')
  await menu.getByRole('searchbox').fill('XL 5W')
  await expect(menu.locator('.machine-option')).toHaveCount(1)
  await expect(menu.locator('.machine-option')).toContainText('Bench 2')
  expect(
    await menu.getByRole('searchbox').evaluate((input) => {
      const lens = input.parentElement!.querySelector('svg')!.getBoundingClientRect()
      return (
        input.getBoundingClientRect().left +
          parseFloat(getComputedStyle(input).paddingInlineStart) >
        lens.right
      )
    }),
  ).toBe(true)
  await shot(page, 'pick-by-model')
  await scan(page)
  expect((await (await page.request.get('/api/status')).json()).machine.simulation).toBe(true)
})
