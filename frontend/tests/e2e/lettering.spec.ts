import { test, expect } from './isolated'
import { signed, scan } from './helpers'

test('Center a German label, reopen the sign and engrave before the cut', async ({ page }) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 1280, height: 850 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = (name: string) => button(name).click()
  const modal = page.getByRole('dialog')
  const layer = page.getByRole('group', { name: 'Ebenenwerte der Auswahl' })
  const power = layer.getByLabel('Leistung (%)')
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Namensschild')
  await go('Rechteck')
  await power.fill('4')
  await go('Schneiden')
  await power.fill('14')
  await page.getByLabel('Drehung (°)', { exact: true }).fill('12')
  await go('Text einfügen')
  await expect(modal.getByRole('checkbox', { name: /Rechteck 1/ })).toBeChecked()
  const label = modal.getByRole('textbox')
  await label.fill('Schön')
  await expect(modal.getByRole('img', { name: 'Vorschau der Textkontur' })).toBeVisible()
  await expect(modal.locator('.text-settings')).toContainText('4 %')
  await expect(modal.locator('.text-settings')).toContainText('Eigene Ebene vor Ebene 1')
  await expect(modal.locator('.text-sample')).toContainText('12°')
  await scan(page)
  await page.mouse.move(1, 1)
  await page.screenshot({ path: '../.tmp/screens/label-de.png' })
  await page.setViewportSize({ width: 320, height: 680 })
  await expect(button('Anwenden')).toBeInViewport()
  await page.screenshot({ path: '../.tmp/screens/label-phone-de.png' })
  await go('Anwenden')
  await expect(modal).toHaveCount(0)
  await expect(power).toHaveValue('4')
  await go('Rückgängig')
  await expect(power).toHaveValue('14')
  await go('Wiederholen')
  await expect(power).toHaveValue('4')
  await power.fill('5,5')
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  await page.reload()
  await page.setViewportSize({ width: 1440, height: 900 })
  await go('Auftrag prüfen')
  await expect(page.getByText('Vorprüfung bestanden', { exact: true })).toBeVisible()
  const path = '/api/jobs/' + page.url().split('/').pop()
  const job = await (await page.request.get(path)).json()
  const { objects, layers } = job.metadata.source.design
  expect(layers).toMatchObject([
    { process: 'engrave', engrave: { power: 5.5 } },
    { process: 'cut', cut: { power: 14 }, engrave: { power: 4 } },
  ])
  expect(objects[0]).toMatchObject({ kind: 'rect', layer: layers[1].id })
  expect(objects[1]).toMatchObject({
    kind: 'text',
    text: 'Schön',
    rotation: 12,
    layer: layers[0].id,
  })
  for (const [a, d] of [
    ['x', 'width'],
    ['y', 'height'],
  ]) {
    expect(objects[1][a] + objects[1][d] / 2).toBeCloseTo(objects[0][a] + objects[0][d] / 2, 3)
  }
  expect(job.state).toBe('queued')
  const code = await (await page.request.get(path + '/download')).text()
  expect(code).toMatch(/OLP-LAYER 1 [\s\S]* S55[\s\S]*OLP-LAYER 2 [\s\S]* S140/)
  await expect(button('Simulation starten')).toBeDisabled()
  await page.getByRole('checkbox', { name: /Ich bin vor Ort/ }).check()
  await go('Simulation starten')
  await expect
    .poll(async () => (await (await page.request.get(path)).json()).state, { timeout: 30000 })
    .toBe('completed')
})

test('Change just the selected motif without editing the outline or its original presets', async ({
  page,
}) => {
  await signed(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = (name: string) => button(name).click()
  const settings = page.locator('.quick-layer')
  await page.goto('/#/workspace/new')
  await page.getByLabel('Project name').fill('Makers')
  await go('Rectangle')
  await go('Cut')
  await settings.getByLabel('Power (%)').fill('16')
  await go('Ellipse')
  await expect(settings).toContainText('Applies to 2 objects')
  await go('Engrave selection only')
  await expect(settings).toContainText('Ellipse 1')
  await expect(settings.getByLabel('Power (%)')).toHaveValue('0')
  await settings.getByLabel('Power (%)').fill('3')
  await go('Review job')
  await expect(page.getByText('Preflight passed', { exact: true })).toBeVisible()
  const path = '/api/jobs/' + page.url().split('/').pop()
  const { layers, objects } = (await (await page.request.get(path)).json()).metadata.source.design
  expect(layers).toMatchObject([
    { name: 'Ellipse 1', process: 'engrave', engrave: { power: 3 } },
    { process: 'cut', cut: { power: 16 } },
  ])
  expect(objects[1].layer).toEqual(layers[0].id)
  expect(objects[0].layer).toEqual(layers[1].id)
})

test('An unsupported glyph can be corrected, early Enter uses the latest text and later edits preserve its identity', async ({
  page,
}) => {
  await signed(page)
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const field = modal.getByRole('textbox')
  await page.goto('/#/workspace/new')
  await go('Ellipse')
  await go('Add text')
  await field.fill('⛵')
  await expect(modal.getByRole('alert')).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await field.fill('One')
  await field.press('Enter')
  await expect(modal).toHaveCount(0)
  await go('Edit text')
  await expect(field).toHaveValue('One')
  await field.fill('Open')
  await expect(modal.getByRole('img', { name: 'Text outline preview' })).toBeVisible()
  await field.fill('Open Laser')
  await field.press('Enter')
  await expect(modal).toHaveCount(0)
  await go('Review job')
  await expect(page.getByText('Preflight passed', { exact: true })).toBeVisible()
  const job = await (await page.request.get('/api/jobs/' + page.url().split('/').pop())).json()
  expect(job.metadata.source.design.objects).toMatchObject([
    { kind: 'ellipse' },
    { kind: 'text', text: 'Open Laser' },
  ])
  expect(job.metadata.source.design.layers).toHaveLength(2)
})

test('Retry the same lettering after an interrupted preview without sending duplicate requests', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  let reads = 0
  await page.route('**/api/studio/text', (route) =>
    ++reads === 1 ? route.abort() : route.continue(),
  )
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await go('Add text')
  await modal.getByRole('textbox').fill('Wood')
  await modal.getByRole('button', { name: 'Try again' }).click()
  await expect(modal.getByRole('img', { name: 'Text outline preview' })).toBeVisible()
  await go('Apply')
  await expect(modal).toHaveCount(0)
  expect(reads).toBe(2)
  await go('Edit text')
  await expect(modal.getByRole('button', { name: 'Apply' })).toBeDisabled()
  await modal.getByRole('textbox').fill('Tools')
  await expect(modal.getByRole('button', { name: 'Apply' })).toBeEnabled()
  await go('Cancel')
  await expect(modal).toHaveCount(0)
})
