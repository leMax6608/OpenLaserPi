import { test, expect } from './isolated'
import { signed, scan, shot } from './helpers'

test('Place a rectangle on measured material, check its generated frame and undo without motion', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/') && req.method() !== 'GET')
      writes.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/workspace/new')
  await go('Rechteck')
  await go('Entwurf platzieren')
  const apply = modal.getByRole('button', { name: 'Position übernehmen' })
  await expect(apply).toBeDisabled()
  await go('Material')
  await modal.getByLabel('Breite (mm)').fill('154')
  await modal.getByLabel('Höhe (mm)').fill('99')
  const margin = modal.getByLabel('Mindestrand (mm)')
  await margin.fill('30')
  await expect(modal.getByRole('alert')).toContainText('passt')
  await expect(apply).toBeDisabled()
  await margin.fill('4,5')
  await go('Oben rechts')
  await expect(modal.locator('.place-caption')).toContainText('X 69,5 · Y 44,5 mm')
  await expect(apply).toBeEnabled()
  await shot(page, 'place-desktop-de')
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'place-mobile-de')
  await scan(page)
  await apply.click()
  await expect(page.getByLabel('X', { exact: true })).toHaveValue('69,5')
  await expect(page.getByLabel('Y', { exact: true })).toHaveValue('44,5')
  expect(writes).toEqual([])
  const reviewed = page.waitForResponse((r) => r.url().endsWith('/api/studio/preview'))
  await go('Rahmenfahrt')
  const preview = await (await reviewed).json()
  expect(preview.frameBounds).toEqual([69.5, 44.5, 149.5, 94.5])
  await page.keyboard.press('Escape')
  await go('Rückgängig')
  await page
    .getByRole('button', { name: /Rechteck 1/ })
    .first()
    .click()
  await expect(page.getByLabel('X', { exact: true })).toHaveValue('160')
  expect(writes).toEqual(['/api/studio/preview'])
})

test('Selection placement can include every visible object but cannot use a changed work zero', async ({
  page,
}) => {
  await signed(page)
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  await go('Rectangle')
  await go('Ellipse')
  await go('Position design')
  await expect(modal.getByRole('button', { name: 'Selection (1)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await go('All visible')
  await go('Bottom left')
  const apply = modal.getByRole('button', { name: 'Apply position' })
  await expect(apply).toBeEnabled()
  const status = await (await page.request.get('/api/status')).json()
  expect(status.machine.simulation).toBeTruthy()
  expect(
    (
      await page.request.post('/api/machine/control', {
        headers: { 'X-OpenLaserPi': '1' },
        data: { instance: status.instance, epoch: status.machine.epoch, action: 'origin' },
      })
    ).ok(),
  ).toBe(true)
  await expect(apply).toBeDisabled()
  await expect(modal.getByRole('alert')).toContainText('Machine state changed')
  await go('Cancel')
  await go('Position design')
  await go('All visible')
  await go('Bottom left')
  await modal.getByLabel('Min. margin (mm)').fill('2')
  await apply.click()
  const reviewed = page.waitForResponse((r) => r.url().endsWith('/api/studio/preview'))
  await go('Generate G-code')
  const preview = await (await reviewed).json()
  expect(preview.frameBounds.slice(0, 2)).toEqual([2, 2])
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
})
