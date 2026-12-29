import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, scan, shot } from './helpers'

const header = { 'X-OpenLaserPi': '1' }
const source = [
  '; OLP-LAYER 1 Outline',
  'G21 G90',
  'G0 X20 Y30',
  'M4 S215 M8',
  'G1 X90 F600',
  'Y80',
  'X20',
  'Y30',
  'M5 M9',
  '; OLP-LAYER 2 Pocket',
  'G0 X40 Y45',
  'G1 X65 F1250 M4 S180',
  'M5',
  'M2',
  '',
].join('\r\n')

async function upload(page: Page, content = source, filename = 'Pocket.nc') {
  const response = await page.request.post('/api/files', {
    headers: header,
    multipart: { file: { name: filename, mimeType: 'text/plain', buffer: Buffer.from(content) } },
  })
  expect(response.ok()).toBe(true)
  const asset = await response.json()
  await page.goto('/#/files/' + asset.id)
  return asset
}

test('Inspect moves in source order without scheduling a machine action', async ({ page }) => {
  await signed(page)
  const asset = await upload(page)
  const modal = page.getByRole('dialog')
  const go = (name: string) => modal.getByRole('button', { name, exact: true }).click()
  const details = modal.getByRole('region', { name: 'Inspect moves' })
  const commands: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') commands.push(req.url())
  })
  await go('Inspect moves')
  await expect(details).toContainText('Preview · 1 of 7')
  await expect(details).toContainText('Line 3 · Block 2')
  await expect(details).toContainText('Assumed rapid speed')
  await expect(details).toContainText('Output off')
  await go('Next segment')
  await expect(details).toContainText('Line 5 · Block 4')
  await expect(details).toContainText('X20 Y30 → X90 Y30')
  await expect(details).toContainText('S215 · 21.5 %')
  await expect(details).toContainText('600 mm/min')
  await expect(details).toContainText('G1 · M4')
  await go('Center selected move')
  await go('Fit job')
  const slider = modal.getByRole('slider', { name: 'Displayed path segment' })
  await slider.press('End')
  await expect(details).toContainText('Line 12 · Block 10')
  await expect(details).toContainText('S180 · 18 %')
  await expect(details).toContainText('1250 mm/min')
  await slider.press('ArrowLeft')
  await expect(details).toContainText('Line 11')
  await modal.getByLabel('Travel', { exact: true }).uncheck()
  await expect(details).toContainText('Preview · 1 of 5')
  await modal.getByLabel('Layer', { exact: true }).selectOption('1')
  await expect(details).toContainText('Preview · 1 of 1')
  await expect(slider).toBeDisabled()
  await expect(details).toContainText('Line 12')
  await modal.getByLabel('Processing', { exact: true }).uncheck()
  await expect(details).toContainText('No segment')
  await modal.getByLabel('Processing', { exact: true }).check()
  await modal.getByLabel('Layer', { exact: true }).selectOption('-1')
  await modal.getByLabel('Travel', { exact: true }).check()
  await go('Next segment')
  await shot(page, 'path-steps')
  await scan(page)
  await go('Close move inspection')
  await expect(slider).toHaveCount(0)
  expect(commands).toEqual([])
  expect(await (await page.request.get('/api/files/' + asset.id + '/download')).text()).toBe(source)
})

test.describe('Narrow toolpath', () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true })
  test('German step inspection handles a sampled path and the last move', async ({ page }) => {
    await signed(page, 'de')
    const content =
      'G21 G90\nG0 X20 Y20\nM4\nG1 X21 F300 S145\n' +
      'X20\nX21\n'.repeat(6001) +
      'G1 X100 Y100 S321\nM5\nM2\n'
    await upload(page, content)
    const modal = page.getByRole('dialog')
    await modal.getByRole('button', { name: 'Bahn prüfen', exact: true }).tap()
    await expect(modal.getByText(/von 12005 Teilstrecken sichtbar/)).toBeVisible()
    const slider = modal.getByRole('slider', { name: 'Sichtbare Teilstrecke' })
    await slider.press('End')
    await expect(modal.getByText('Zeile 12007 · Block 12007')).toBeVisible()
    await expect(modal.getByText('S321 · 32,1 %')).toBeVisible()
    await expect(modal.getByText('X21 Y20 → X100 Y100')).toBeVisible()
    await modal.getByRole('button', { name: 'Fahrt zentrieren' }).tap()
    await shot(page, 'path-steps-de')
    await scan(page)
    await modal.getByRole('button', { name: 'Zeile 12007 in der Datei anzeigen' }).tap()
    const source = page.getByRole('dialog', { name: 'G-Code · Pocket.nc' })
    await expect(source.locator('[aria-current=true] code')).toHaveText('G1 X100 Y100 S321')
    await source.getByRole('button', { name: 'Schließen', exact: true }).tap()
    await modal.getByRole('button', { name: 'Vorherige Teilstrecke' }).tap()
    await expect(modal.getByText('S145 · 14,5 %')).toBeVisible()
  })
})

test('Source viewer follows the selected move, wraps literal search and preserves the preview on Escape', async ({
  page,
}) => {
  await signed(page)
  const asset = await upload(page)
  const file = page.getByRole('dialog', { name: 'Pocket.nc', exact: true })
  const code = page.getByRole('dialog', { name: 'G-code · Pocket.nc', exact: true })
  const go = (name: string) => code.getByRole('button', { name, exact: true }).click()
  await file.getByRole('button', { name: 'Inspect moves' }).click()
  await file.getByRole('button', { name: 'Next segment' }).click()
  await file.getByRole('button', { name: 'Show line 5 in the file' }).click()
  const current = code.locator('[aria-current=true] code')
  await expect(current).toHaveText('G1 X90 F600')
  const search = code.getByRole('searchbox')
  await search.fill('m4')
  await search.press('Enter')
  await expect(current).toHaveText('M4 S215 M8')
  await expect(code.getByText('Matching line 1 of 2')).toBeVisible()
  await go('Previous matching line')
  await expect(current).toHaveText('G1 X65 F1250 M4 S180')
  await expect(code.getByText(/Search wrapped/)).toBeVisible()
  await go('Next matching line')
  await expect(current).toHaveText('M4 S215 M8')
  await go('Next matching line')
  await expect(code.getByText('Matching line 2 of 2')).toBeVisible()
  await scan(page)
  await shot(page, 'source-browser')
  await code.getByLabel('Line number').fill('15')
  await expect(code.getByText(/outside this file/)).toBeVisible()
  await code.getByLabel('Line number').fill('3')
  await go('Go to line')
  await expect(current).toHaveText('G0 X20 Y30')
  await page.keyboard.press('Escape')
  await expect(code).toHaveCount(0)
  await expect(file).toBeVisible()
  await expect(file.getByRole('slider')).toHaveValue('2')
  expect(await (await page.request.get('/api/files/' + asset.id + '/download')).text()).toBe(source)
})

test('Source line with failed preflight is plain text in a narrow browser', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await signed(page, 'de')
  const notes =
    '; <img src="/missing.png"> & <button>test</button>\n' +
    ('; ' + 'long '.repeat(24) + '\n').repeat(30)
  const item = await upload(page, notes + 'G21 G90\n\nG0 X900 Y2\nM5\nM2\n', 'Fehler.nc')
  const original = page.getByRole('dialog', { name: 'Fehler.nc', exact: true })
  await original.getByRole('button', { name: 'Zeile 34 in der Datei anzeigen' }).click()
  const code = page.getByRole('dialog', { name: 'G-Code · Fehler.nc' })
  const rows = code.getByRole('region', { name: 'Zeilen der Originaldatei' })
  await expect(rows.locator('[aria-current=true] code')).toHaveText('G0 X900 Y2')
  const go = (name: string) => code.getByRole('button', { name, exact: true }).click()
  await go('Vorherige Seite')
  await expect(code.getByText('Zeile 14 von 36')).toBeVisible()
  await go('Vorherige Seite')
  await expect(rows.getByText(/<img/)).toBeVisible()
  await expect(rows.locator('img,button')).toHaveCount(0)
  await expect(code.locator('img')).toHaveCount(0)
  await code.getByRole('checkbox').check()
  await expect.poll(() => rows.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
  await code.getByRole('searchbox').fill('not found')
  await go('Ersten Treffer suchen')
  await expect(code.getByText('Keine passenden Zeilen')).toBeVisible()
  await scan(page)
  await shot(page, 'source-wrap-de')
  await expect.poll(() => code.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
  await page.keyboard.press('Escape')
  const response = await page.request.get('/api/files/' + item.id + '/preview')
  expect((await response.json()).line).toBe(34)
})
