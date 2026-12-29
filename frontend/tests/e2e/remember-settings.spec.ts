import { test, expect } from './isolated'
import { signed, scan, importExample } from './helpers'

test('Keep the exact cut and engraving values for 4 mm wood, then apply a favorite to just one process', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const panel = page.getByRole('group', { name: 'Ebenenwerte der Auswahl' })
  const cut = modal.getByRole('group', { name: 'Schnitteinstellungen' })
  const line = modal.getByRole('group', { name: 'Gravureinstellungen' })
  const remember = panel.getByRole('button', { name: 'Als Vorlage speichern' })
  const speed = panel.getByLabel('Vorschub (mm/min)')
  const power = panel.getByLabel('Leistung (%)')
  const passes = panel.getByLabel('Durchgänge')
  const air = panel.getByRole('checkbox', { name: 'Druckluft' })
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Erstes Schild')
  await go('Rechteck')
  await speed.fill('1532')
  await power.fill('4,5')
  await go('Schneiden')
  await speed.fill('781')
  await power.fill('16,5')
  await passes.fill('22')
  await expect(remember).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Auftrag prüfen' })).toBeDisabled()
  await passes.fill('3')
  await air.check()
  await remember.click()
  await expect(cut.getByLabel('Geschwindigkeit')).toHaveValue('781')
  await expect(cut.getByLabel('Leistung (%)')).toHaveValue('16,5')
  await expect(cut.getByLabel('Durchgänge')).toHaveValue('3')
  await expect(cut.getByLabel('Druckluft')).toBeChecked()
  await modal.getByLabel('Material', { exact: true }).fill('Holz')
  await modal.getByLabel('Stärke (mm)').fill('4')
  await modal.getByRole('checkbox', { name: /Gravieren/ }).check()
  await expect(line.getByLabel('Geschwindigkeit')).toHaveValue('1532')
  await expect(line.getByLabel('Leistung (%)')).toHaveValue('4,5')
  await expect(line.getByLabel('Durchgänge')).toHaveValue('1')
  await expect(line.getByLabel('Druckluft')).not.toBeChecked()
  await modal.getByRole('checkbox', { name: 'Favorit' }).check()
  await scan(page)
  await go('Speichern und anwenden')
  await expect(panel).toContainText('Holz · 4 mm')
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  const close = page.locator('.toast button')
  if (await close.isVisible()) await close.click()
  await page.goto('/#/workspace/new')
  await go('Rechteck')
  const favorite = panel.getByRole('button', { name: /Favorit für dieses Verfahren übernehmen/ })
  await expect(favorite).toContainText('1532 mm/min')
  await expect(power).toHaveValue('0')
  await go('Schneiden')
  await expect(favorite).toContainText('781 mm/min')
  for (const width of [1440, 1024, 768, 375, 320]) {
    await page.setViewportSize({ width, height: width > 600 ? 880 : 760 })
    if (width <= 600) await go('Verfahren')
    await page.mouse.move(1, 1)
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: '../.tmp/screens/remember-' + width + '-de.png' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(
      await panel
        .locator('.quick-values input')
        .evaluateAll((fields) =>
          fields.every((field) => field.scrollWidth <= field.clientWidth + 1),
        ),
    ).toBe(true)
  }
  await scan(page)
  await favorite.click()
  await expect(passes).toHaveValue('3')
  await expect(power).toHaveValue('16,5')
  await expect(air).toBeChecked()
  await go('Gravieren')
  await expect(power).toHaveValue('0')
  await favorite.click()
  await expect(power).toHaveValue('4,5')
  await expect(air).not.toBeChecked()
  await power.fill('1,5')
  await go('Schneiden')
  await expect(speed).toHaveValue('781')
  await expect(power).toHaveValue('16,5')
  await go('Auftrag prüfen')
  await expect(page.getByText('Vorprüfung bestanden', { exact: true })).toBeVisible()
  const path = '/api/jobs/' + page.url().split('/').pop()
  const job = await (await page.request.get(path)).json()
  expect(job.metadata.material).toBe('Holz · 4 mm')
  expect(job.metadata.source.design.layers[0]).toMatchObject({
    cut: { speed: 781, power: 16.5, passes: 3, air: true },
    engrave: { speed: 1532, power: 1.5, passes: 1, air: false },
  })
  const code = await (await page.request.get(path + '/download')).text()
  expect(code).toContain('F781 S165')
  expect(code).toContain('M8')
  const recipes = (await (await page.request.get('/api/materials')).json()).filter(
    (r: { data: { favorite: boolean } }) => r.data.favorite,
  )
  expect(recipes).toHaveLength(2)
  expect(
    recipes
      .map((r: { data: { settings: { power: number } } }) => r.data.settings.power)
      .sort((a: number, b: number) => a - b),
  ).toEqual([4.5, 16.5])
})

test('Several favorites stay selectable by operation and never auto-apply on a new drawing', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const other = await importExample(page)
  const ids: string[] = []
  for (const [index, name] of [
    'Birch',
    'Maple',
    'Vector only',
    'Other machine',
    'Image only',
  ].entries()) {
    const response = await page.request.post('/api/materials', {
      headers,
      data: {
        version: 1,
        name,
        category: 'Wood',
        thickness: 4,
        favorite: true,
        personal: true,
        settings: {
          operation: index === 2 ? 'cut' : index === 4 ? 'raster' : 'line',
          speed: 20 + index,
          unit: 'mm/s',
          power: 5 + index,
          passes: 2,
          profileId: index === 3 ? other : 'simulator',
        },
      },
    })
    expect(response.ok()).toBe(true)
    ids.push((await response.json()).id)
  }
  await page.goto('/#/workspace/new')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await go('Rectangle')
  const current = page.locator('.quick-layer')
  const select = current.getByRole('combobox', { name: 'Apply favorite to this process' })
  await expect(select.getByRole('option')).toHaveCount(3)
  await expect(select).toContainText('Maple')
  await expect(select).not.toContainText('Image only')
  await expect(select).not.toContainText('Other machine')
  await expect(current.getByLabel('Power (%)')).toHaveValue('0')
  await select.selectOption(ids[1])
  await expect(current.getByLabel('Speed (mm/s)')).toHaveValue('21')
  await expect(current.getByLabel('Power (%)')).toHaveValue('6')
  await go('Cut')
  await expect(current.getByLabel('Power (%)')).toHaveValue('0')
  await expect(current.locator('.quick-favorite')).toContainText('Vector only')
  await go('Engrave')
  await expect(current.getByLabel('Power (%)')).toHaveValue('6')
  await go('Save preset from these settings')
  const modal = page.getByRole('dialog')
  await expect(modal.getByLabel('Material', { exact: true })).toHaveValue('Wood')
  await expect(modal.getByLabel('Thickness (mm)')).toHaveValue('4')
  await expect(modal.getByLabel('Units')).toHaveValue('mm/s')
  await go('Cancel')
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
})
