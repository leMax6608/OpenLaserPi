import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, scan, shot } from './helpers'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const current = async (page: Page) => (await (await page.request.get('/api/status')).json()).machine

test('Studio jogs and sets a work zero without editing the drawing, bypassing review or losing undo', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => button(page, name).click()
  const actions: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/machine/') && req.method() === 'POST')
      actions.push(req.postDataJSON().action)
  })
  await page.goto('/#/workspace/new')
  await go('Rechteck')
  await page.getByLabel('Projektname').fill('Werkstück A')
  await go('Laserkopf bewegen')
  const panel = page.getByRole('region', { name: 'Laserkopf bewegen' })
  await expect(panel).toBeFocused()
  await expect(button(page, 'X−')).toBeDisabled()
  await go('10 mm')
  await button(page, 'X+').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.press('Meta+Enter')
  await button(page, 'X+').press('Shift+Enter')
  expect(
    await button(page, 'X+').evaluate((el) =>
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    ),
  ).toBe(false)
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/workspace\/new$/)
  expect(actions).toEqual([])
  await go('X+')
  await expect.poll(async () => (await current(page)).work).toEqual([10, 0, 0])
  await go('5 mm')
  await go('Y+')
  await expect.poll(async () => (await current(page)).work).toEqual([10, 5, 0])
  await expect(panel.locator('tbody tr').first()).toContainText('10')
  await go('Nullpunkt setzen')
  await expect.poll(async () => (await current(page)).work).toEqual([0, 0, 0])
  await expect(page.locator('.bed-limits')).toContainText('-10')
  await go('X+')
  await expect.poll(async () => (await current(page)).work).toEqual([5, 0, 0])
  await expect(button(page, 'X+')).toBeEnabled()
  await expect(panel.locator('tbody tr').first()).toContainText('5,00')
  await shot(page, 'head-de')
  await scan(page)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(button(page, 'Laserkopf bewegen')).toBeFocused()
  await expect(page.getByLabel('X', { exact: true })).toHaveValue('160')
  await expect(page.getByLabel('Y', { exact: true })).toHaveValue('175')
  await expect(page.getByLabel('Projektname')).toHaveValue('Werkstück A')
  const reviewed = page.waitForResponse('**/api/studio/preview')
  await go('Rahmenfahrt')
  const preview = await (await reviewed).json()
  expect(preview.frameBounds).toEqual([170, 180, 250, 230])
  await page.keyboard.press('Escape')
  await go('Rückgängig')
  await expect(page.getByLabel('Projektname')).not.toHaveValue('Werkstück A')
  await go('Rückgängig')
  await expect(page.locator('.design-shape')).toHaveCount(0)
  expect(actions).toEqual(['jog', 'jog', 'origin', 'jog'])
  expect((await current(page)).position).toEqual([15, 5, 0])
})

test('Small screens keep head controls and return to the same selection, with no motion on touch or pan', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  await button(page, 'Rectangle').click()
  const toggle = button(page, 'Move head')
  for (const [width, height] of [
    [375, 812],
    [320, 640],
    [768, 1024],
    [844, 390],
    [1152, 720],
  ]) {
    await page.setViewportSize({ width, height })
    await toggle.click()
    const panel = page.locator('.head-panel')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.jog')).toBeInViewport({ ratio: 0.99 })
    await expect(toggle.locator('span')).toBeVisible()
    await expect(button(page, 'X+')).toBeEnabled()
    await shot(page, 'head-en-' + width)
    await page.screenshot({ path: '../.tmp/screens/head-view-' + width + '.png' })
    for (const selector of ['.manual', '.jog-actions', '.coords', '.head-panel', '.zoom-row']) {
      const area = page.locator(selector)
      expect(
        await area.evaluate((el) => el.scrollWidth - el.clientWidth),
        selector + ' ' + width,
      ).toBeLessThanOrEqual(1)
    }
    await button(page, 'Back to design').click()
    await expect(page.getByLabel('X', { exact: true })).toHaveValue('160')
  }
  await toggle.click()
  const item = page.locator('.design-shape')
  const original = await item.getAttribute('transform')
  const box = await item.boundingBox()
  const svg = page.locator('.design-bed')
  const view = await svg.getAttribute('viewBox')
  await page.mouse.move(box!.x, box!.y + 10)
  await page.mouse.down()
  await page.mouse.move(box!.x + 23, box!.y + 22, { steps: 4 })
  await page.mouse.up()
  await expect(svg).not.toHaveAttribute('viewBox', view!)
  await expect(item).toHaveAttribute('transform', original!)
  await button(page, 'Center view on head').click()
  const centered = (await svg.getAttribute('viewBox'))!.split(' ').map(Number)
  expect(centered[0] + centered[2] / 2).toBeCloseTo(0)
  expect(centered[1] + centered[3] / 2).toBeCloseTo(0)
  await expect(button(page, 'X+')).toBeEnabled()
  expect((await current(page)).position).toEqual([0, 0, 0])
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(button(page, 'X+')).toHaveCount(0)
})

test('Move the drawing to the stationary head, keep the measured sheet and reject an expired preview', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => button(page, name).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  await go('Rechteck')
  await go('Entwurf platzieren')
  await go('Material')
  await modal.getByLabel('Breite (mm)').fill('179')
  await modal.getByLabel('Höhe (mm)').fill('99')
  await modal.getByLabel('Mindestrand (mm)').fill('5')
  await go('Position übernehmen')
  await go('Laserkopf bewegen')
  await go('Motiv am Kopf ausrichten')
  await expect(modal.getByRole('alert')).toContainText('Materialrand')
  const apply = button(page, 'Position übernehmen')
  await expect(apply).toBeDisabled()
  await page.keyboard.press('Escape')
  await go('Position und Rahmen')
  await modal.getByLabel('Zielpunkt X (mm)', { exact: true }).fill('52,5')
  await modal.getByLabel('Zielpunkt Y (mm)', { exact: true }).fill('31')
  await go('Bewegung simulieren')
  await expect.poll(async () => (await current(page)).work).toEqual([52.5, 31, 0])
  await go('Motiv am Kopf ausrichten')
  await go('Zentriert')
  await expect(modal.locator('.place-caption')).toContainText('X 12,5 · Y 6 mm')
  await expect(modal.locator('.place-head')).toBeVisible()
  await shot(page, 'align-at-head-de')
  await scan(page)
  for (const [width, height] of [
    [320, 648],
    [375, 812],
    [768, 1024],
    [1440, 940],
  ]) {
    await page.setViewportSize({ width, height })
    await shot(page, 'align-at-head-' + width)
    for (const selector of ['.placement', '.place-controls', '.place-options']) {
      expect(
        await modal.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1)
    }
  }
  await apply.click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByLabel('X', { exact: true })).toHaveValue('12,5')
  await expect(page.getByLabel('Y', { exact: true })).toHaveValue('6')
  await expect(page.locator('.sheet-line')).toContainText('179 × 99')
  const reviewed = page.waitForResponse('**/api/studio/preview')
  await go('Rahmenfahrt')
  const preview = await (await reviewed).json()
  expect(preview.frameBounds).toEqual([12.5, 6, 92.5, 56])
  expect((await current(page)).position).toEqual([52.5, 31, 0])
  await page.keyboard.press('Escape')
  await go('Rückgängig')
  await expect(page.getByLabel('X', { exact: true })).toHaveValue('49,5')
  await go('Entwurf platzieren')
  await modal.getByRole('button', { name: 'Laserkopf', exact: true }).click()
  await expect(apply).toBeEnabled()
  const status = await (await page.request.get('/api/status')).json()
  const origin = await page.request.post('/api/machine/control', {
    headers: { 'X-OpenLaserPi': '1' },
    data: { instance: status.instance, epoch: status.machine.epoch, action: 'origin' },
  })
  expect(origin.ok()).toBe(true)
  await expect(apply).toBeDisabled()
  await expect(modal.locator('.place-head')).toHaveCount(0)
  await expect(modal.getByRole('alert')).toBeVisible()
  await page.keyboard.press('Escape')
  expect((await current(page)).position).toEqual([52.5, 31, 0])
})
