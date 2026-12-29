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
    await expect(modal.getByText(/Zeile 12007/)).toBeVisible()
    await expect(modal.getByText('S321 · 32,1 %')).toBeVisible()
    await expect(modal.getByText('X21 Y20 → X100 Y100')).toBeVisible()
    await modal.getByRole('button', { name: 'Fahrt zentrieren' }).tap()
    await shot(page, 'path-steps-de')
    await scan(page)
    await modal.getByRole('button', { name: 'Vorherige Teilstrecke' }).tap()
    await expect(modal.getByText('S145 · 14,5 %')).toBeVisible()
  })
})
