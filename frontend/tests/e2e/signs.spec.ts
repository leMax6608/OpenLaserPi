import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { shot, signed, scan, woodRecipe as recipe } from './helpers'
import type { Design } from '../../src/features/studio/model'

const headers = { 'X-OpenLaserPi': '1' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test('German name tags use a pair of 4 mm materials, group each part, undo together and engrave before inner and outer cuts', async ({
  page,
}) => {
  await signed(page, 'de')
  const cut = await recipe(page, 'Birke schneiden', 'cut', 12.5)
  const line = await recipe(page, 'Namen gravieren', 'line', 5)
  await recipe(page, 'Fotos', 'raster', 19)
  const go = (name: string) => button(page, name).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Schlüsselanhänger')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST') writes.push(new URL(req.url()).pathname)
  })
  await go('Schild mit Schnittkontur')
  await expect(button(page, 'Schild einfügen')).toBeDisabled()
  await modal.getByLabel(/Ein Name pro Zeile/).fill('Mara\nJörg\nÉva\nLina\n')
  const insert = button(page, '4 Schilder einfügen')
  await expect(insert).toBeEnabled()
  await expect(modal.locator('.sign-process.cut')).toContainText('0 %')
  await modal.getByLabel('Breite (mm)').fill('72,5')
  await modal.getByLabel('Höhe (mm)').fill('26')
  await modal.getByLabel('Befestigungslöcher').selectOption('2')
  await modal.getByLabel('Durchmesser (mm)').fill('3,5')
  await modal.getByLabel('Spalten').selectOption('2')
  const mat = modal.getByLabel('Gespeichertes Material')
  await expect(mat.locator('option')).toHaveCount(2)
  await mat.selectOption({ index: 1 })
  await expect(modal.locator('.sign-process.cut')).toContainText('860 mm/min · 12,5 % · 2×')
  await expect(modal.locator('.sign-process.engrave')).toContainText('1380 mm/min · 5 %')
  await expect(modal.locator('svg circle.sign-edge')).toHaveCount(8)
  await shot(page, 'signs-de')
  await scan(page)
  for (const [width, height] of [
    [768, 900],
    [375, 800],
    [320, 670],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(insert).toBeInViewport()
    expect(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
    expect(
      await modal.locator('.sign-studio').evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBe(true)
    await shot(page, 'signs-de-' + width)
  }
  await page.setViewportSize({ width: 1440, height: 940 })
  await insert.click()
  await expect(modal).toHaveCount(0)
  const shapes = page.locator('.design-shape')
  await expect(shapes).toHaveCount(16)
  await go('Rückgängig')
  await expect(shapes).toHaveCount(0)
  await go('Wiederholen')
  await expect(shapes).toHaveCount(16)
  expect(writes).toEqual(['/api/studio/labels'])
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  await page.reload()
  const preview = page.waitForResponse((r) => r.url().endsWith('/api/studio/preview'))
  await go('Auftrag prüfen')
  const report = await (await preview).json()
  expect(report.cutSequence.map((c: { depth: number }) => c.depth)).toEqual([
    ...Array(8).fill(1),
    0,
    0,
    0,
    0,
  ])
  await expect(page.getByText('Vorprüfung bestanden', { exact: true })).toBeVisible()
  const path = '/api/jobs/' + page.url().split('/').pop()
  const job = await (await page.request.get(path)).json()
  expect(job.state).toBe('queued')
  const { objects, layers }: Design = job.metadata.source.design
  expect(layers).toMatchObject([
    { process: 'engrave', engrave: { power: 5, stock: { id: line.id, revision: line.revision } } },
    {
      process: 'cut',
      insideFirst: true,
      cut: { power: 12.5, passes: 2, stock: { id: cut.id, revision: cut.revision } },
    },
  ])
  expect(objects.filter((o) => o.kind === 'text').map((o) => o.text)).toEqual([
    'Mara',
    'Jörg',
    'Éva',
    'Lina',
  ])
  expect(
    objects.filter((o) => o.kind === 'rect').every((o) => o.width === 72.5 && o.height === 26),
  ).toBe(true)
  const groups = new Set(objects.map((o) => o.group))
  expect(groups.size).toBe(4)
  for (const group of groups) expect(objects.filter((o) => o.group === group)).toHaveLength(4)
  const code = await (await page.request.get(path + '/download')).text()
  expect(code).toMatch(/OLP-LAYER 1 [\s\S]* S50[\s\S]*OLP-LAYER 2 [\s\S]* S125/)
  await expect(button(page, 'Simulation starten')).toBeDisabled()
})
test('Keep the entered text, reject stale lettering, report line errors and leave oversized signs out', async ({
  page,
}) => {
  await signed(page)
  const go = (name: string) => button(page, name).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  await go('Add text')
  await modal.getByRole('textbox').fill('Café')
  await modal.getByRole('button', { name: 'Sign with cut outline' }).click()
  const field = modal.getByLabel(/One name per line/)
  await expect(field).toHaveValue('Café')
  const insert = button(page, 'Insert sign')
  await expect(insert).toBeEnabled()
  await modal.getByLabel('Width (mm)').fill('401')
  await expect(insert).toBeDisabled()
  await expect(modal.getByRole('alert')).toContainText('No free area')
  await modal.getByLabel('Width (mm)').fill('50')
  await modal.getByRole('combobox', { name: 'Outline', exact: true }).selectOption('ellipse')
  await modal.getByLabel('Mounting holes').selectOption('1')
  await expect(modal.locator('svg ellipse.sign-edge')).toHaveCount(1)
  await go('Show work area')
  await expect(modal.locator('.sign-area')).toHaveCount(1)
  await field.fill('Ana\n🔩')
  await expect(modal.getByRole('alert')).toContainText(/2 .*local Latin/)
  await expect(button(page, 'Insert 2 signs')).toBeDisabled()
  await field.fill('A\n\nB')
  await expect(modal.getByRole('alert')).toContainText('without blank lines')
  await field.fill('Café')
  await expect(insert).toBeEnabled()
  await go('Cancel')
  await expect(modal.getByRole('textbox')).toHaveValue('Café')
  await go('Cancel')
  await expect(page.locator('.design-shape')).toHaveCount(0)
})
test('A changed work zero invalidates sign placement and a late server response cannot restore it', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  const modal = page.getByRole('dialog')
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/studio/labels', async (route) => {
    const response = await route.fetch()
    await pending
    await route.fulfill({ response }).catch(() => undefined)
  })
  await button(page, 'Sign with cut outline').click()
  const request = page.waitForRequest('**/api/studio/labels')
  await modal.getByLabel(/One name per line/).fill('Ada')
  await request
  const status = await (await page.request.get('/api/status')).json()
  expect(status.machine.simulation).toBe(true)
  try {
    expect(
      (
        await page.request.post('/api/machine/control', {
          headers,
          data: { instance: status.instance, epoch: status.machine.epoch, action: 'origin' },
        })
      ).ok(),
    ).toBe(true)
    await expect(modal.getByRole('alert')).toContainText('work zero changed')
  } finally {
    release()
  }
  await expect(button(page, 'Insert sign')).toHaveCount(0)
  await button(page, 'Recalculate layout').click()
  await expect(modal.getByLabel(/One name per line/)).toHaveValue('Ada')
  await expect(button(page, 'Insert sign')).toBeEnabled()
  await button(page, 'Cancel').click()
  await expect(page.locator('.design-shape')).toHaveCount(0)
})

test('Personal and workshop settings stay separate and replacing a chosen recipe keeps the names for review', async ({
  page,
}) => {
  await signed(page)
  const put = await page.request.put('/api/me', {
    headers,
    data: { language: 'en', theme: 'dark' },
  })
  expect(put.ok()).toBe(true)
  const first = await recipe(page, 'Cut a', 'cut', 10)
  const second = await recipe(page, 'Cut b', 'cut', 11)
  await recipe(page, 'Shared', 'line', 14, false)
  await page.goto('/#/workspace/new')
  await button(page, 'Sign with cut outline').click()
  const modal = page.getByRole('dialog')
  const field = modal.getByLabel(/One name per line/)
  await field.fill('Otto')
  const stock = modal.getByRole('combobox', { name: 'Saved material' })
  await expect(stock.locator('option')).toHaveCount(3)
  await stock.selectOption({ label: '★ Holz · Birke · 4 mm · Personal' })
  const cut = modal.locator('.sign-process.cut')
  const engraving = modal.locator('.sign-process.engrave')
  await expect(engraving).not.toContainText('Shared')
  await expect(engraving).toContainText('0 %')
  const choice = cut.getByRole('combobox')
  await expect(choice).toHaveValue('')
  await choice.selectOption(first.id)
  await expect(cut).toContainText('10 %')
  const insert = button(page, 'Insert sign')
  await expect(insert).toBeEnabled()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await shot(page, 'signs-dark')
  await scan(page)
  const remove = await page.request.delete(
    '/api/studio/materials/' + first.id + '?revision=' + first.revision,
    { headers },
  )
  expect(remove.ok()).toBe(true)
  await expect(modal.getByRole('alert')).toContainText('selected preset changed')
  await expect(insert).toBeDisabled()
  await button(page, 'Continue at 0 %').click()
  await expect(field).toHaveValue('Otto')
  await expect(cut).toContainText('0 %')
  await stock.selectOption({ label: '★ Holz · Birke · 4 mm · Personal' })
  await expect(cut).toContainText('11 %')
  await insert.click()
  await button(page, 'Save project').click()
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  const project = await (
    await page.request.get('/api/projects/' + page.url().split('/').pop())
  ).json()
  expect(project.data.layers).toMatchObject([
    { engrave: { power: 0 } },
    { cut: { stock: { id: second.id }, power: 11 } },
  ])
})

test('Edit grouped lettering directly on the bed or by keyboard without moving the cut paths', async ({
  page,
}) => {
  await signed(page)
  const go = (name: string) => button(page, name).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  await go('Sign with cut outline')
  await modal.getByLabel(/One name per line/).fill('Mara')
  await modal.getByLabel('Mounting holes').selectOption('2')
  await go('Insert sign')
  const shapes = page.locator('.design-shape')
  await expect(shapes).toHaveCount(4)
  const transforms = () =>
    shapes.evaluateAll((items) => items.slice(1).map((item) => item.getAttribute('transform')))
  const before = await transforms()
  const frame = (await shapes.last().boundingBox())!
  await page.mouse.dblclick(frame.x + frame.width * 0.55, frame.y + frame.height * 0.54)
  await expect(modal.getByRole('textbox')).toHaveValue('Mara')
  await expect(modal.locator('.text-settings')).toContainText('1500 mm/min')
  await modal.getByRole('textbox').fill('Marianna')
  await go('Apply')
  const selected = page.locator('.layer-list .layer-select[aria-pressed="true"]')
  await expect(selected).toHaveCount(4)
  expect(await transforms()).toEqual(before)
  await page.setViewportSize({ width: 375, height: 800 })
  const edit = button(page, 'Edit text “Marianna”')
  await edit.focus()
  await page.keyboard.press('Enter')
  await expect(modal.getByRole('textbox')).toHaveValue('Marianna')
  await modal.getByRole('textbox').fill('Mia')
  await go('Apply')
  await expect(button(page, 'Edit text “Mia”')).toBeVisible()
  await expect(selected).toHaveCount(4)
  expect(await transforms()).toEqual(before)
  await page.setViewportSize({ width: 1280, height: 840 })
  await go('Undo')
  await expect(button(page, 'Edit text “Marianna”')).toBeVisible()
  await go('Redo')
  await go('Save project')
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  const saved = await (
    await page.request.get('/api/projects/' + page.url().split('/').pop())
  ).json()
  const shapesInProject: Design['objects'] = saved.data.objects
  expect(new Set(shapesInProject.map((o) => o.group)).size).toBe(1)
  expect(shapesInProject[0].text).toBe('Mia')
})

test('CSV sign fields keep leading zeros, isolate raster settings and compile actual grouped QR artwork', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  const go = (name: string) => button(page, name).click()
  await go('Sign with cut outline')
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Use a CSV table').check()
  const input = modal.getByLabel('Table with header')
  await input.fill('Name,Number,QR\nAda,,part-1\nBob,002,')
  await expect(modal.locator('.csv-error')).toHaveCount(2)
  await expect(button(page, 'Insert sign')).toBeDisabled()
  const selection = page.waitForEvent('filechooser')
  await modal.getByRole('button', { name: 'Open CSV or TSV' }).click()
  await (
    await selection
  ).setFiles({
    name: 'parts.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Item;Person;Destination\n001;Ada;part-1\n002;Bob;part-2'),
  })
  await expect(modal.locator('.csv-source')).toContainText('parts.csv')
  await modal.getByLabel('Name column').selectOption({ label: 'Person' })
  await modal.getByLabel('Number column').selectOption({ label: 'Item' })
  await modal.getByLabel('QR content column').selectOption({ label: 'Destination' })
  await input.fill('Item;Person;Destination\n001;Ada;part-1\n002;;part-2')
  await expect(modal.locator('.csv-source')).not.toContainText('parts.csv')
  await expect(modal.locator('.csv-error')).toHaveCount(1)
  await input.fill('Item;Person;Destination\n001;Ada;part-1\n002;Bob;part-2')
  await expect(modal.getByLabel('Name column')).toHaveValue('1')
  await expect(modal.getByLabel('Number column')).toHaveValue('0')
  await expect(modal.getByLabel('QR content column')).toHaveValue('2')
  await expect(modal.locator('.sign-qr')).toHaveCount(2)
  await expect(modal.locator('.csv-preview')).toContainText('Ada · 001')
  await modal.getByLabel('Side including margin (mm)').fill('60')
  await expect(modal.locator('.csv-error')).toHaveCount(2)
  await expect(button(page, 'Insert 2 signs')).toBeDisabled()
  await modal.getByLabel('Side including margin (mm)').fill('16')
  await expect(button(page, 'Insert 2 signs')).toBeEnabled()
  await shot(page, 'csv-signs')
  await scan(page)
  await go('Insert 2 signs')
  await expect(page.locator('.design-shape')).toHaveCount(6)
  await go('Undo')
  await expect(page.locator('.design-shape')).toHaveCount(0)
  await go('Redo')
  await go('Save project')
  await expect(page.locator('.project-location')).toContainText('Saved on server · v1')
  const id = page.url().split('/').pop()
  const design: Design = (await (await page.request.get('/api/projects/' + id)).json()).data
  expect(design.objects.filter((o) => o.kind === 'text').map((o) => o.text)).toEqual([
    'Ada · 001',
    'Bob · 002',
  ])
  const qr = design.objects.filter((o) => o.kind === 'image')
  expect(qr.map((o) => o.text)).toEqual(['part-1', 'part-2'])
  expect(qr[0].image?.pixels).not.toEqual(qr[1].image?.pixels)
  expect(design.layers[1].engrave).toMatchObject({ operation: 'raster', power: 0 })
  for (const code of qr)
    expect(design.objects.filter((o) => o.group === code.group)).toHaveLength(3)
  const response = page.waitForResponse((r) => r.url().endsWith('/api/studio/preview'))
  await go('Generate G-code')
  expect((await response).ok()).toBe(true)
  await expect(modal.locator('canvas')).toBeVisible()
})
