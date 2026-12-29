import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, scan } from './helpers'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function records(page: Page) {
  const { items } = await (await page.request.get('/api/jobs')).json()
  const { total } = await (await page.request.get('/api/files')).json()
  return { jobs: items.length, files: total }
}
function track(page: Page) {
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') sent.push(new URL(request.url()).pathname)
  })
  return sent
}

test('Review a drawing in one step and reuse only identical queued work', async ({ page }) => {
  await signed(page, 'de')
  const sent = track(page)
  const review = button(page, 'Auftrag prüfen')
  const passed = page.getByText('Vorprüfung bestanden', { exact: true })
  const reused = page.getByText(/Dieses Programm ist schon vorgemerkt/)
  const back = button(page, 'Zurück zum Entwurf')
  const consent = page.getByRole('checkbox', { name: /Ich bin vor Ort/ })
  await page.goto('/#/workspace/new')
  await expect(review).toBeDisabled()
  await page.getByLabel('Projektname').fill('Schlüsselanhänger')
  await button(page, 'Rechteck').click()
  for (const width of [1440, 1280, 1180, 1024, 945, 768, 360, 320]) {
    await page.setViewportSize({ width, height: width < 600 ? 744 : 900 })
    await expect(review).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const centers = await page.locator('.studio-actions button').evaluateAll((elements) =>
      elements
        .filter((el) => el.clientWidth)
        .map((el) => {
          const { top, height } = el.getBoundingClientRect()
          return top + height / 2
        }),
    )
    if (width >= 1024)
      expect(Math.max(...centers) - Math.min(...centers), String(width)).toBeLessThan(5)
    await page.screenshot({ path: '../.tmp/screens/review-' + width + '-de.png' })
  }
  await review.click()
  await expect(passed).toBeVisible()
  await expect(reused).toHaveCount(0)
  await expect(consent).not.toBeChecked()
  await expect(button(page, 'Simulation starten')).toBeDisabled()
  await scan(page)
  const url = page.url()
  expect(await records(page)).toEqual({ jobs: 1, files: 1 })
  await consent.check()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(consent).not.toBeChecked()
  await consent.check()
  await back.click()
  await expect(review).toBeEnabled()
  await review.focus()
  await page.keyboard.press('Meta+Enter')
  await expect(passed).toBeVisible()
  await expect(reused).toBeVisible()
  await expect(page).toHaveURL(url)
  await expect(consent).not.toBeChecked()
  expect(await records(page)).toEqual({ jobs: 1, files: 1 })
  await back.click()
  await button(page, 'Verfahren').click()
  await page.getByLabel('Leistung (%)').fill('10')
  await expect(page.getByLabel('Leistung (%)')).toHaveValue('10')
  await review.click()
  await expect(passed).toBeVisible()
  await expect(reused).toHaveCount(0)
  await expect(page).not.toHaveURL(url)
  expect(await records(page)).toEqual({ jobs: 2, files: 2 })
  expect(sent.filter((path) => path.endsWith('/preflight'))).toHaveLength(3)
  expect(sent.filter((path) => /\/(frame|start|control)$/.test(path))).toEqual([])
})

test('Prepare a file twice or explicitly add a separate copy to the queue', async ({ page }) => {
  await signed(page)
  const sent = track(page)
  await page.goto('/#/workspace/new')
  await page.getByLabel('Project name').fill('Workshop')
  await button(page, 'Ellipse').click()
  await button(page, 'Generate G-code').click()
  await button(page, 'Save G-code').click()
  await button(page, 'Add to queue').click()
  await expect(page).toHaveURL(/jobs\/[a-f0-9]+$/)
  const file = (await (await page.request.get('/api/files')).json()).files[0].id
  for (let i = 0; i < 2; i++) {
    await page.goto('/#/files/' + file)
    await button(page, 'Prepare job').click()
    await expect(page.getByText(/This exact program was already queued/)).toBeVisible()
    await expect(page.getByText('Preflight passed', { exact: true })).toBeVisible()
    expect(await records(page)).toEqual({ jobs: 1, files: 1 })
  }
  await page.goto('/#/files/' + file)
  await button(page, 'Add to queue').click()
  await expect.poll(() => records(page)).toEqual({ jobs: 2, files: 1 })
  expect(sent.filter((path) => path.endsWith('/preflight'))).toHaveLength(2)
  expect(sent.filter((path) => /\/(frame|start|control)$/.test(path))).toEqual([])
})

test('Discard a delayed review when leaving the editor without saving or queueing', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  await page.getByLabel('Project name').fill('Archive')
  await button(page, 'Rectangle').click()
  const sent = track(page)
  let release!: () => void
  const pause = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/studio/preview', async (route) => {
    const response = await route.fetch()
    await pause
    await route.fulfill({ response })
  })
  const started = page.waitForRequest('**/api/studio/preview')
  await button(page, 'Review job').click()
  await started
  await page.goto('/#/projects')
  await expect(button(page, 'Review job')).toHaveCount(0)
  const response = page.waitForResponse('**/api/studio/preview')
  release()
  await response
  await expect(page).toHaveURL(/projects$/)
  expect(await records(page)).toEqual({ jobs: 0, files: 0 })
  expect(sent).toEqual(['/api/studio/preview'])
})

test('Phone navigation cannot take focus back from a new edit before the next paint', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 320, height: 744 })
  await page.goto('/#/workspace/new')
  await button(page, 'Rechteck').click()
  const speed = page.getByLabel('Vorschub (mm/min)')
  const power = page.getByLabel('Leistung (%)')
  await expect(power).toBeVisible()
  // Keep the tap and the next focus in a single frame, without timer sleeps.
  for (const [label, field] of [
    ['Verfahren', power],
    ['Maße', page.getByLabel('Breite', { exact: true })],
    ['Verfahren', speed],
  ] as const) {
    await expect(field).toBeVisible()
    const control = await button(page, label).elementHandle()
    await field.evaluate(async (input, control) => {
      if (!(control instanceof HTMLButtonElement)) throw new Error('Missing Studio button')
      control.click()
      await Promise.resolve()
      input.focus()
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }, control)
    await expect(field).toBeFocused({ timeout: 1000 })
    await control.dispose()
  }
  await speed.fill('1234')
  await power.fill('17,5')
  const preview = page.waitForRequest(
    (r) => r.url().endsWith('/api/studio/preview') && r.method() === 'POST',
  )
  await button(page, 'Auftrag prüfen').click()
  const requested = (await preview).postDataJSON().layers[0].engrave
  expect(requested).toMatchObject({ speed: 1234, power: 17.5 })
  await expect(page.getByText('Vorprüfung bestanden', { exact: true })).toBeVisible()
  await expect(button(page, 'Simulation starten')).toBeDisabled()
})
