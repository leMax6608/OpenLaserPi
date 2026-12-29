import { test, expect } from './isolated'
import { signed, shot, scan, importExample } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }

test('A selection gets two independent 4 mm presets without leaving Studio; only the edited copy reaches the job', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 1366, height: 850 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = (name: string) => button(name).click()
  const modal = page.getByRole('dialog')
  const panel = page.getByRole('group', { name: 'Ebenenwerte der Auswahl' })
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Schild aus Holz')
  await go('Rechteck')
  await go('Schneiden')
  await go('Material wählen')
  await go('Neues Material')
  await expect(modal.getByRole('checkbox', { name: /Schneiden/ })).toBeChecked()
  await modal.getByLabel('Material', { exact: true }).fill('Holz')
  await modal.getByLabel('Stärke (mm)').fill('4')
  const cutting = modal.getByRole('group', { name: 'Schnitteinstellungen' })
  await expect(cutting.getByLabel('Leistung (%)')).toHaveValue('')
  await expect(button('Speichern und anwenden')).toBeDisabled()
  await cutting.getByLabel('Geschwindigkeit').fill('980')
  await cutting.getByLabel('Leistung (%)').fill('13,5')
  await modal.getByRole('checkbox', { name: /Gravieren/ }).check()
  const line = modal.getByRole('group', { name: 'Gravureinstellungen' })
  await line.getByLabel('Einheiten').selectOption('mm/s')
  await line.getByLabel('Geschwindigkeit').fill('23')
  await line.getByLabel('Leistung (%)').fill('5')
  await expect(modal.getByLabel('Aktives Verfahren')).toHaveValue('cut')
  await shot(page, 'inline-stock')
  await scan(page)
  await go('Speichern und anwenden')
  await expect(modal).toHaveCount(0)
  await expect(page).toHaveURL(/workspace\/new$/)
  await expect(panel).toContainText('Holz · 4 mm')
  const power = panel.getByLabel('Leistung (%)')
  await expect(power).toHaveValue('13,5')
  await power.fill('105')
  await expect(button('G-Code erzeugen')).toBeDisabled()
  await expect(panel.getByRole('alert')).toBeVisible()
  await power.fill('12,5')
  await power.blur()
  await expect(panel).toContainText('Geändert')
  await go('Gravieren')
  await expect(power).toHaveValue('5')
  await expect(panel.getByLabel('Vorschub (mm/s)')).toHaveValue('23')
  await go('Schneiden')
  await expect(power).toHaveValue('12,5')
  await panel.getByLabel('Vorschub (mm/min)').fill('970')
  await panel.getByLabel('Vorschub (mm/min)').press('Enter')
  await shot(page, 'inline-process')
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'inline-process-mobile')
  await scan(page)
  await panel.getByRole('button', { name: /Material wählen/ }).click()
  await expect(modal.getByRole('button', { name: /Holz · 4 mm/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await go('Abbrechen')
  await go('G-Code erzeugen')
  await expect(modal.getByText(/970 mm\/min · 12,5%/)).toBeVisible()
  await go('Auftrag vorbereiten')
  await expect(page.getByText(/Vorprüfung bestanden/)).toBeVisible()
  const jobs = await (await page.request.get('/api/jobs')).json()
  const path = '/api/jobs/' + jobs.items[0].id
  const job = await (await page.request.get(path)).json()
  expect(job.state).toBe('queued')
  expect(job.metadata.source.design.layers[0]).toMatchObject({
    process: 'cut',
    cut: { speed: 970, power: 12.5 },
    engrave: { speed: 23, unit: 'mm/s', power: 5 },
  })
  const code = await (await page.request.get(path + '/download')).text()
  expect(code).toContain('S125')
  expect(code).toContain('F970')
  const catalog = await (await page.request.get('/api/materials')).json()
  expect(
    catalog.find((r: { name: string }) => r.name === 'Holz · 4 mm · Schneiden').data.settings,
  ).toMatchObject({ power: 13.5, speed: 980 })
})

test('Layer scope is visible, a mixed selection excludes overrides, and a profile switch blocks assignment', async ({
  page,
}) => {
  await signed(page)
  const id = await importExample(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = (name: string) => button(name).click()
  const modal = page.getByRole('dialog')
  const panel = page.getByRole('group', { name: 'Layer settings for the selection' })
  await page.goto('/#/workspace/new')
  await go('Rectangle')
  await go('Ellipse')
  await expect(panel).toContainText('Applies to 2 objects')
  await go('Object settings')
  await expect(panel).toHaveCount(0)
  await go('Rectangle')
  await expect(panel).toContainText('Applies to 2 objects')
  await go('Choose material')
  await go('New material')
  await go('Cancel')
  await expect(modal.getByRole('searchbox')).toBeVisible()
  await go('New material')
  await expect(modal.getByRole('checkbox', { name: /Engrave/ })).toBeChecked()
  await modal.getByLabel('Material', { exact: true }).fill('Panel')
  await modal.getByLabel('Thickness (mm)').fill('3')
  await modal.getByLabel('Speed', { exact: true }).fill('230')
  await modal.getByLabel('Power (%)').fill('2')
  await expect(button('Save and apply')).toBeEnabled()
  expect((await page.request.post('/api/profiles/' + id + '/select', { headers })).ok()).toBe(true)
  await expect(modal.getByText(/active machine changed/)).toBeVisible()
  await expect(button('Save and apply')).toBeDisabled()
  await go('Cancel')
  await expect(modal.getByText(/active machine changed/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button('Choose material')).toBeDisabled()
})

test('Image imports offer only a raster preset in Studio and keep the interval and orientation', async ({
  page,
}) => {
  await signed(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 24
    canvas.height = 14
    canvas.getContext('2d')!.fillRect(1, 1, 16, 6)
    return canvas.toDataURL()
  })
  await page.locator('input[accept*=".png"]').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data.split(',')[1], 'base64'),
  })
  await expect(button('Cut')).toBeDisabled()
  await button('Choose material').click()
  await expect(modal.getByRole('searchbox')).toHaveCount(0)
  await button('New material').click()
  await expect(modal.getByRole('group', { name: 'Cut settings' })).toHaveCount(0)
  await modal.getByLabel('Material', { exact: true }).fill('Panel')
  await modal.getByLabel('Thickness (mm)').fill('3')
  await modal.getByLabel('Speed', { exact: true }).fill('800')
  await modal.getByLabel('Power (%)').fill('9')
  await shot(page, 'inline-raster')
  await button('Save and apply').click()
  await expect(modal).toHaveCount(0)
  const catalog = await (await page.request.get('/api/materials')).json()
  expect(
    catalog.find((r: { name: string }) => r.name.startsWith('Panel')).data.settings,
  ).toMatchObject({ operation: 'raster', speed: 800, power: 9, interval: 0.25 })
  await button('Generate G-code').click()
  await expect(modal.getByRole('button', { name: 'Prepare job' })).toBeEnabled()
})

test('Repair a mixed layer in one edit and keep its existing vector settings and geometry', async ({
  page,
}) => {
  await signed(page)
  const data = await (await page.request.get('/api/studio/example')).json()
  const layer = data.layers[0]
  data.layers = [layer]
  layer.process = 'engrave'
  layer.engrave.power = 11
  data.objects = [
    {
      id: 'path',
      layer: layer.id,
      name: 'Border',
      kind: 'rect',
      x: 10,
      y: 15,
      width: 12,
      height: 10,
    },
    {
      id: 'photo',
      layer: layer.id,
      name: 'Photo',
      kind: 'image',
      x: 11,
      y: 16,
      width: 10,
      height: 8,
      image: { cols: 2, rows: 2, pixels: 'AP8A/w==' },
    },
  ]
  const created = await page.request.post('/api/projects', {
    headers: { 'X-OpenLaserPi': '1' },
    data,
  })
  expect(created.ok()).toBe(true)
  const original = await created.json()
  await page.goto('/#/workspace/' + original.id)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const repair = button('Separate images and paths')
  await repair.click()
  await expect(page.getByLabel('Power (%)', { exact: true })).toHaveValue('0')
  await expect(button('Cut')).toBeDisabled()
  await button('Undo').click()
  await expect(repair).toBeVisible()
  await button('Redo').click()
  await expect(repair).toHaveCount(0)
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === 'PUT' &&
      new URL(r.url()).pathname === '/api/projects/' + original.id,
  )
  await button('Save project').click()
  const project = (await (await saved).json()).data
  expect(project.layers[0]).toEqual(original.data.layers[0])
  expect(project.layers[1].engrave).toMatchObject({
    operation: 'raster',
    power: 0,
    passes: 1,
    air: false,
  })
  expect(project.objects[0]).toEqual(original.data.objects[0])
  expect(project.objects[1]).toEqual({ ...original.data.objects[1], layer: project.layers[1].id })
})
