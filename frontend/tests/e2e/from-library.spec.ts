import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { importExample, scan, signed, shot } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function recipe(page: Page, name: string, operation: string, profileId = 'simulator') {
  const response = await page.request.post('/api/materials', {
    headers,
    data: {
      version: 1,
      name,
      category: 'Birke',
      variant: 'Sperrholz',
      thickness: 4,
      personal: true,
      favorite: true,
      settings: {
        profileId,
        operation,
        speed: 14,
        unit: 'mm/s',
        power: 12.5,
        passes: 2,
        interval: 0.35,
        mode: 'dither',
      },
    },
  })
  expect(response.ok()).toBe(true)
  return response.json()
}

test('A saved cut preset starts a separate drawing without replacing an unsaved project', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => button(page, name).click()
  await page.goto('/#/workspace/new')
  const title = page.getByLabel('Projektname')
  await title.fill('Bewahren')
  await go('Rechteck')
  const before = page.url()
  const cut = await recipe(page, 'Schlüsselanhänger', 'cut')
  await recipe(page, 'Linien', 'line')
  await recipe(page, 'Anderer Rahmen', 'cut', await importExample(page))
  await page.goto('/#/materials')
  const start = button(page, 'Neuer Entwurf · Schlüsselanhänger')
  await expect(start).toBeEnabled()
  await expect(page.getByRole('button', { name: /^Neuer Entwurf ·/ })).toHaveCount(2)
  await expect(button(page, 'Neuer Entwurf · Anderer Rahmen')).toHaveCount(0)
  for (const width of [1440, 1120, 920, 768, 375, 320]) {
    await page.setViewportSize({ width, height: width > 600 ? 940 : 800 })
    await shot(page, 'library-open-' + width + '-de')
    expect(
      await page
        .locator('.library-line')
        .evaluateAll((rows) => rows.every((r) => r.scrollWidth <= r.clientWidth + 1)),
    ).toBe(true)
  }
  await scan(page)
  await go('Favoriten')
  await expect(page.locator('.library-line')).toHaveCount(3)
  await expect(page.getByLabel('Alle Stärken')).toBeHidden()
  await go('Filter')
  await page.getByLabel('Alle Stärken').selectOption('4')
  await page.getByLabel('Nur kompatible').check()
  await go('Filter (2)')
  await expect(page.getByText('2 von 5 Vorlagen', { exact: true })).toBeVisible()
  await shot(page, 'library-filtered-320-de')
  await page.getByRole('searchbox').fill('Schlüssel')
  await expect(page.locator('.library-line')).toHaveCount(1)
  await go('Filter zurücksetzen')
  await expect(page.locator('.library-line')).toHaveCount(5)
  await expect(button(page, 'Favoriten')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('searchbox')).toHaveValue('')
  await start.click()
  await expect(page).toHaveURL(/workspace\/new\/[0-9a-f]{16}$/)
  await expect(title).toHaveValue('Schlüsselanhänger')
  expect(await (await page.request.get('/api/projects')).json()).toEqual([])
  await go('Rechteck')
  await go('Verfahren')
  await expect(button(page, 'Schneiden')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Leistung (%)')).toHaveValue('12,5')
  await expect(page.getByLabel('Vorschub (mm/s)')).toHaveValue('14')
  await expect(page.getByLabel('Durchgänge')).toHaveValue('2')
  await go('Gravieren')
  await expect(page.getByLabel('Leistung (%)')).toHaveValue('0')
  await go('Schneiden')
  const preview = page.waitForRequest(
    (r) => r.url().endsWith('/api/studio/preview') && r.method() === 'POST',
  )
  await go('Auftrag prüfen')
  const design = (await preview).postDataJSON()
  expect(design.layers[0].cut.stock).toMatchObject({ id: cut.id, revision: 1, thickness: 4 })
  await expect(page.getByText('Vorprüfung bestanden', { exact: true })).toBeVisible()
  await expect(button(page, 'Simulation starten')).toBeDisabled()
  await page.goto(before)
  await expect(title).toHaveValue('Bewahren')
  await go('Objekte (1)')
  await expect(page.getByRole('button', { name: /^Rechteck 1/ })).toBeVisible()
  const jobs = (await (await page.request.get('/api/jobs')).json()).items
  expect(jobs).toHaveLength(1)
  expect(jobs[0].state).toBe('queued')
})

test('Choosing a raster preset first keeps the interval and does not apply the power to further imports', async ({
  page,
}) => {
  await signed(page)
  const entry = await recipe(page, 'Stamp', 'raster')
  await page.goto('/#/materials')
  await button(page, 'New drawing · Stamp').click()
  await expect(page.getByLabel('Project name')).toHaveValue('Stamp')
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 24
    canvas.height = 14
    canvas.getContext('2d')!.fillRect(1, 1, 16, 6)
    return canvas.toDataURL()
  })
  const picture = async (name: string) =>
    page.locator('input[accept*=".png"]').setInputFiles({
      name,
      mimeType: 'image/png',
      buffer: Buffer.from(data.split(',')[1], 'base64'),
    })
  await picture('first.png')
  await expect(button(page, 'Cut')).toBeDisabled()
  await expect(page.getByLabel('Power (%)')).toHaveValue('12.5')
  await picture('second.png')
  await expect(page.getByLabel('Power (%)')).toHaveValue('0')
  await button(page, 'Save project').click()
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{32}$/)
  const { data: project } = await (
    await page.request.get('/api/projects/' + page.url().split('/').at(-1))
  ).json()
  expect(project.layers).toHaveLength(2)
  expect(project.layers[0].engrave).toMatchObject({
    operation: 'raster',
    power: 12.5,
    interval: 0.35,
    mode: 'dither',
    stock: { id: entry.id, revision: 1 },
  })
  expect(project.layers[1].engrave).toMatchObject({ operation: 'raster', power: 0 })
  expect(project.objects.map((item: { layer: string }) => item.layer)).toEqual(
    project.layers.map((item: { id: string }) => item.id),
  )
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
})
