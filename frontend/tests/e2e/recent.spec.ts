import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, shot, scan, password } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }
const program = 'G21 G90\nM5 S0\nG0 X20 Y7\n'
const shape =
  '<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="30mm" viewBox="0 0 50 30"><circle cx="25" cy="15" r="10"/></svg>'
async function upload(page: Page, name: string, value: string) {
  const request = await page.request.post('/api/files', {
    headers,
    multipart: { file: { name, mimeType: 'application/octet-stream', buffer: Buffer.from(value) } },
  })
  expect(request.ok()).toBe(true)
  return request.json()
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function sample(page: Page) {
  const design = await (await page.request.get('/api/studio/example')).json()
  const posted = await page.request.post('/api/projects', {
    headers,
    data: { ...design, name: 'Sternkarte' },
  })
  expect(posted.ok()).toBe(true)
  return posted.json()
}

test('A first visit offers an explicit zero-output practice project and keeps drafts separate', async ({
  page,
}) => {
  await signed(page, 'de')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST') writes.push(new URL(req.url()).pathname)
  })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/#/dashboard')
  await expect(button(page, 'Datei öffnen')).toBeInViewport()
  await expect(button(page, 'Übungsprojekt anlegen')).toBeInViewport()
  await shot(page, 'start-320')
  await scan(page)
  expect(writes).toEqual([])
  await button(page, 'Übungsprojekt anlegen').click()
  await page.setViewportSize({ width: 1360, height: 900 })
  const title = page.getByLabel('Projektname')
  await expect(title).toHaveValue('Kompassrose')
  const list = await (await page.request.get('/api/projects')).json()
  expect(list).toHaveLength(1)
  const { data } = await (await page.request.get('/api/projects/' + list[0].id)).json()
  for (const layer of data.layers) {
    expect(layer.cut.power).toEqual(0)
    expect(layer.engrave.power).toEqual(0)
  }
  await title.fill('Ungespeicherte Änderung')
  await page.getByRole('link', { name: 'Übersicht', exact: true }).click()
  const work = page.getByRole('region', { name: 'Weiterarbeiten' })
  await expect(work.getByText('Tab-Entwurf')).toBeVisible()
  await expect(work.locator('.design-return')).toHaveCount(1)
  await button(page, 'Neues Projekt').click()
  await title.fill('Zweite Skizze')
  await button(page, 'Rechteck').click()
  await page.getByRole('link', { name: 'Übersicht', exact: true }).click()
  await expect(work.locator('.design-return')).toHaveCount(2)
  await page.reload()
  await work.getByText('Ungespeicherte Änderung').click()
  await expect(title).toHaveValue('Ungespeicherte Änderung')
  expect(writes).toEqual(['/api/projects'])
})

test('Recent projects and files open directly and queued programs never start on review', async ({
  page,
}) => {
  await signed(page, 'de')
  const project = await sample(page)
  const original = await upload(page, 'Schild.svg', shape)
  const file = await upload(page, 'Kontur.nc', program)
  const created = await page.request.post('/api/jobs', { headers, data: { file: file.id } })
  expect(created.ok()).toBe(true)
  const job = await created.json()
  const requests: string[] = []
  page.on('request', (req) => requests.push(new URL(req.url()).pathname))
  await page.goto('/#/dashboard')
  const work = page.getByRole('region', { name: 'Weiterarbeiten' })
  await expect(work.getByText('Sternkarte')).toBeVisible()
  for (const route of ['/api/projects', '/api/files', '/api/jobs', '/api/projects/' + project.id])
    expect(requests).not.toContain(route)
  await shot(page, 'recent-de')
  await scan(page)
  await page.setViewportSize({ width: 350, height: 745 })
  await expect(work.getByText('Sternkarte')).toBeInViewport()
  await shot(page, 'recent-phone-de')
  await scan(page)
  await work.getByText('Sternkarte').click()
  await expect(page).toHaveURL(new RegExp('/workspace/' + project.id + '$'))
  await page.setViewportSize({ width: 1360, height: 920 })
  await expect(page.getByLabel('Projektname')).toHaveValue('Sternkarte')
  await page.goto('/#/dashboard')
  await button(page, 'Schild.svg').click()
  await expect(page).toHaveURL(new RegExp('/workspace/asset/' + original.id + '$'))
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await page.goto('/#/dashboard')
  await button(page, 'Prüfen · Kontur.nc').click()
  await expect(page).toHaveURL(new RegExp('/jobs/' + job.id + '$'))
  await expect(button(page, 'Simulation starten')).toBeDisabled()
  await page.goto('/#/dashboard')
  await page
    .locator('.recent .list-item')
    .filter({ hasText: 'Programm ansehen' })
    .getByRole('button', { name: file.name })
    .click()
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Auftrag vorbereiten' }),
  ).toBeEnabled()
  const jobs = await (await page.request.get('/api/jobs')).json()
  expect(jobs.stats.queued).toBe(1)
  expect(jobs.stats.history).toBe(0)
  expect(requests.some((url) => /\/(frame|start|control)$/.test(url))).toBe(false)
})

test('Project changes refresh the overview and monitors receive no preparation actions', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/')
  await expect(button(page, 'Create practice project')).toBeVisible()
  const project = await sample(page)
  await expect(page.getByText('Sternkarte')).toBeVisible()
  expect(
    (
      await page.request.delete('/api/studio/projects/' + project.id + '?revision=1', { headers })
    ).ok(),
  ).toBe(true)
  await expect(button(page, 'Create practice project')).toBeVisible()
  const file = await upload(page, 'Outline.nc', program)
  expect((await page.request.post('/api/jobs', { headers, data: { file: file.id } })).ok()).toBe(
    true,
  )
  await expect(button(page, 'Review · Outline.nc')).toBeVisible()
  const user = { name: 'Viewer', password }
  expect(
    (await page.request.post('/api/users', { headers, data: { ...user, role: 'monitor' } })).ok(),
  ).toBe(true)
  expect((await page.request.post('/api/login', { headers, data: user })).ok()).toBe(true)
  await page.reload()
  await expect(page.locator('.recent')).toBeVisible()
  await expect(button(page, 'Review · Outline.nc')).toHaveCount(0)
  await expect(button(page, 'New project')).toHaveCount(0)
  await expect(button(page, 'Create practice project')).toHaveCount(0)
  await expect(button(page, 'Open a file')).toHaveCount(0)
  await button(page, 'Customize overview').click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Recent projects, jobs and files').uncheck()
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.recent')).toHaveCount(0)
  await expect(page.locator('.top .state')).toHaveText('Idle')
})
