import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, shot, scan } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }
const program = 'G21 G90\nM5\nG0 X2 Y2\nM4 S200\nG1 X32 Y18 F1200\nM5\n'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function frame(page: Page, source: string, de = false) {
  await signed(page, de ? 'de' : 'en')
  const uploaded = await page.request.post('/api/files', {
    headers,
    multipart: { file: { name: 'Hotel.nc', mimeType: 'text/plain', buffer: Buffer.from(source) } },
  })
  expect(uploaded.ok()).toBe(true)
  const checks: Record<string, unknown>[] = []
  const motions: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'POST') return
    if (req.url().endsWith('/preflight')) checks.push(req.postDataJSON())
    if (/\/(frame|control|start)$/.test(req.url())) motions.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/files/' + (await uploaded.json()).id)
  await button(page, de ? 'Auftrag vorbereiten' : 'Prepare job').click()
  const presence = page.getByRole('checkbox', { name: de ? /Ich bin vor Ort/ : /I am present/ })
  await presence.check()
  const endpoint = page.waitForResponse((r) => r.url().endsWith('/frame'))
  await button(page, de ? 'Rahmen ohne Laser' : 'Frame without laser').click()
  const sent = await endpoint
  expect(sent.ok()).toBe(true)
  const ref = (await sent.json()).machine.job.frameRef
  expect(ref).toMatch(/^[a-f0-9]{32}$/)
  return { checks, motions, presence, ref }
}

test('Frame on a phone, check this same file once and wait for fresh consent', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  const { checks, motions, presence, ref } = await frame(page, program, true)
  await expect(page.getByText(/Rahmenfahrt beendet. Erneute Prüfung bestanden/)).toBeVisible()
  expect(checks).toHaveLength(2)
  expect(checks[1].afterFrame).toBe(ref)
  expect(motions).toHaveLength(1)
  await expect(presence).not.toBeChecked()
  const start = button(page, 'Simulation starten')
  await expect(start).toBeDisabled()
  await expect(page.locator('.job-facts')).toContainText('30,0 × 16,0 mm')
  await expect(page.locator('.job-facts')).toContainText('20,0 %')
  await expect(page.getByRole('timer')).toContainText(/\d+:\d\d/)
  await shot(page, 'frame-checked-phone')
  await page.setViewportSize({ width: 320, height: 660 })
  await shot(page, 'frame-checked-320')
  await page.setViewportSize({ width: 1320, height: 950 })
  await shot(page, 'frame-checked-de')
  await page.setViewportSize({ width: 360, height: 780 })
  await scan(page)
  const records = (await (await page.request.get('/api/jobs')).json()).items
  expect(records).toHaveLength(1)
  expect(records[0].state).toBe('queued')
  await presence.check()
  await start.click()
  await expect(page.locator('.state.completed').first()).toBeVisible()
  expect(motions).toHaveLength(2)
  expect(checks).toHaveLength(2)
})

test('Abort during the outline keeps the original queue entry and stops review', async ({
  page,
}) => {
  const { checks, motions } = await frame(page, program.replace('X32 Y18', 'X270 Y200'))
  await expect(page.getByText('Tracing the frame with the laser off')).toBeVisible()
  await expect(button(page, 'Remove from queue')).toHaveCount(0)
  await button(page, 'Stop').click()
  await expect(button(page, 'Preflight')).toBeEnabled()
  await expect(button(page, 'Start simulation')).toHaveCount(0)
  expect(checks).toHaveLength(1)
  expect(motions).toHaveLength(2)
  expect((await (await page.request.get('/api/jobs')).json()).stats.queued).toBe(1)
})

test('A reload during framing does not trigger inspection on reconnect', async ({ page }) => {
  const { checks, motions } = await frame(page, program.replace('X32 Y18', 'X195 Y100'))
  await expect(page.getByText('Tracing the frame with the laser off')).toBeVisible()
  await page.reload()
  await expect(button(page, 'Preflight')).toBeEnabled({ timeout: 15000 })
  expect(checks).toHaveLength(1)
  expect(motions).toHaveLength(1)
})

test('Relative toolpaths are left for explicit inspection', async ({ page }) => {
  const { checks, motions } = await frame(page, program.replace('G90', 'G91'))
  await expect(page.getByText(/The starting position matters/)).toBeVisible()
  await expect(button(page, 'Preflight')).toBeEnabled()
  expect(checks).toHaveLength(1)
  expect(motions).toHaveLength(1)
})

test('A rejected second inspection leaves a single manual retry without motion', async ({
  page,
}) => {
  await page.route('**/api/jobs/*/preflight', (route) =>
    route.request().postDataJSON().afterFrame
      ? route.fulfill({ status: 409, json: { code: 'changedState' } })
      : route.continue(),
  )
  const { checks, motions } = await frame(page, program)
  await expect(page.getByRole('alert').first()).toBeVisible()
  await expect(button(page, 'Preflight')).toBeEnabled()
  expect(checks).toHaveLength(2)
  await button(page, 'Preflight').click()
  await expect(button(page, 'Start simulation')).toBeDisabled()
  expect(checks).toHaveLength(3)
  expect(checks[2].afterFrame).toBeUndefined()
  expect(motions).toHaveLength(1)
  expect((await (await page.request.get('/api/jobs')).json()).stats.queued).toBe(1)
})
