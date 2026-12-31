import { test, expect } from './isolated'
import { scan, shot, signed, woodRecipe } from './helpers'
const headers = { 'X-OpenLaserPi': '1' }
test('Compare feeds in one unit and keep observations separate from preset edits', async ({
  page,
}) => {
  await signed(page)
  const a = await woodRecipe(page, 'Line A', 'line', 0)
  const b = await woodRecipe(page, 'Line B', 'line', 10)
  const update = await page.request.put('/api/materials/' + b.id + '?revision=1', {
    headers,
    data: {
      ...b.data,
      settings: { ...b.data.settings, speed: 23, unit: 'mm/s', passes: 2, air: true },
    },
  })
  expect(update.ok()).toBe(true)
  await page.goto('/#/materials')
  await expect(page.getByRole('heading', { name: 'Examples and simulation presets' })).toBeVisible()
  for (const name of ['Line A', 'Line B'])
    await page.getByRole('checkbox', { name: 'Compare ' + name }).check()
  await page.getByRole('button', { name: 'Compare presets' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('columnheader', { name: 'Property' })).toBeVisible()
  await expect(modal.getByRole('row').filter({ hasText: 'Speed' })).toContainText(
    '1380 mm/min1380 mm/min',
  )
  await expect(modal.getByRole('row').filter({ hasText: 'Speed' })).not.toHaveClass(/values-differ/)
  for (const field of ['Power', 'Passes', 'Air assist'])
    await expect(modal.getByRole('row').filter({ hasText: field })).toHaveClass(/values-differ/)
  await scan(page)
  await shot(page, 'material-comparison')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Test results · Line A' }).click()
  const save = modal.getByRole('button', { name: 'Save result' })
  await expect(save).toBeDisabled()
  await modal.getByLabel('Test cell').fill('b2')
  await modal.getByRole('textbox', { name: 'Observation' }).fill('Light edges')
  await save.click()
  await expect(modal.locator('.test-note')).toContainText('Light edges')
  await expect(modal.locator('.test-note')).toContainText('B2')
  await scan(page)
  await shot(page, 'material-result')
  const history = await (await page.request.get('/api/materials/' + a.id + '/history')).json()
  expect(history.current.revision).toBe(1)
  expect(history.current.data.status).toBe('untested')
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
})
test('Keep the firmware report in advanced tools for a simulator-only list', async ({ page }) => {
  await signed(page)
  await page.goto('/#/profiles')
  const report = page.getByRole('button', { name: 'Review firmware report' })
  await expect(page.locator('.firmware-extra')).toBeVisible()
  await expect(report).toBeHidden()
  await page.locator('.firmware-extra summary').click()
  await expect(report).toBeVisible()
  await expect(page.locator('.firmware-entry')).toContainText('GRBL')
})
