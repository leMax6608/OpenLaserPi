import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, scan, shot } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }
const list = async (page: Page) => (await page.request.get('/api/jobs')).json()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function sample(page: Page, run = true) {
  const file = await page.request.post('/api/files', {
    headers,
    multipart: {
      file: {
        name: 'Namensschild.nc',
        mimeType: 'text/plain',
        buffer: Buffer.from('G21 G91\nM5 S0\nG0 X4 Y1\n'),
      },
    },
  })
  const created = await page.request.post('/api/jobs', {
    headers,
    data: { file: (await file.json()).id },
  })
  expect(created.ok()).toBe(true)
  const job = await created.json()
  const url = '/api/jobs/' + job.id
  if (run) {
    const { approval } = await (await page.request.post(url + '/preflight', { headers })).json()
    const started = await page.request.post(url + '/start', {
      headers,
      data: { present: true, approval },
    })
    expect(started.ok()).toBe(true)
    await expect.poll(async () => (await list(page)).stats.completed).toBe(1)
  }
  return job
}

test('Review a completed job directly from history without motion or inherited consent', async ({
  page,
}) => {
  await signed(page, 'de')
  const original = await sample(page)
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST') requests.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/jobs')
  const again = button(page, 'Erneut vorbereiten')
  await expect(again).toBeEnabled()
  await page.setViewportSize({ width: 360, height: 780 })
  await shot(page, 'history-actions-de')
  await scan(page)
  const response = page.waitForResponse((res) => res.url().endsWith('/preflight'))
  // Both click events can arrive before a React render. Insert only one copy.
  await again.evaluate((el: HTMLButtonElement) => {
    el.click()
    el.click()
  })
  const review = await (await response).json()
  expect(review.preview.position.slice(0, 2)).toEqual([4, 1])
  const start = button(page, 'Simulation starten')
  await expect(start).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: /Ich bin vor Ort/ })).not.toBeChecked()
  const jobs = await list(page)
  expect(jobs.stats.queued).toBe(1)
  const fresh = jobs.items.find((j: { state: string }) => j.state === 'queued')
  expect(fresh.hash).toEqual(original.hash)
  expect(requests).toEqual([
    '/api/jobs/' + original.id + '/repeat',
    '/api/jobs/' + fresh.id + '/preflight',
  ])
  await expect(page.locator('.history-hint')).toContainText('Startposition geändert')
  await expect(page.locator('.history-hint')).toContainText('Median')
  await expect(page.locator('.review-ok')).toContainText('Nur Fahrbewegungen')
  await shot(page, 'history-review-de')
  await scan(page)
  await button(page, 'Vorheriger Auftrag').click()
  await expect(page).toHaveURL(new RegExp('/jobs/' + original.id + '$'))
  await expect(again).toBeVisible()
  await page.goBack()
  await expect(button(page, 'Vorprüfung')).toBeEnabled()
  await expect(start).toHaveCount(0)
})

test('Retry a failed repeat on the new queue entry without creating more copies', async ({
  page,
}) => {
  await signed(page)
  const original = await sample(page)
  await page.goto('/#/jobs/' + original.id)
  await page.route(
    '**/api/jobs/*/preflight',
    (route) => route.fulfill({ status: 409, json: { code: 'changedState' } }),
    { times: 1 },
  )
  await button(page, 'Prepare again').click()
  await expect(button(page, 'Preflight')).toBeEnabled()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button(page, 'Start simulation')).toHaveCount(0)
  const queued = page.url()
  await page.goto('/#/jobs')
  await button(page, 'Start preflight').click()
  await expect(page).toHaveURL(queued)
  await expect(button(page, 'Start simulation')).toBeDisabled()
  await expect(page.getByText('Previous job')).toBeVisible()
  const jobs = await list(page)
  expect(jobs.stats.queued).toBe(1)
  expect(jobs.stats.completed).toBe(1)
})

test('A slow check cannot take the operator away from the machine page', async ({ page }) => {
  await signed(page)
  await sample(page, false)
  let resume!: () => void
  const pause = new Promise<void>((done) => {
    resume = done
  })
  const started = page.waitForRequest('**/api/jobs/*/preflight')
  await page.route('**/api/jobs/*/preflight', async (route) => {
    await pause
    await route.continue()
  })
  await page.goto('/#/jobs')
  await button(page, 'Start preflight').click()
  await started
  await page.getByRole('link', { name: 'Machine', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Machine', exact: true })).toBeVisible()
  const response = page.waitForResponse('**/api/jobs/*/preflight')
  resume()
  expect((await response).ok()).toBe(true)
  await expect(button(page, 'X+')).toBeEnabled()
  expect((await list(page)).stats.queued).toBe(1)
  await expect(page).toHaveURL(/#\/machine$/)
})
