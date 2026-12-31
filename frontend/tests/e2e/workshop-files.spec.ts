import { test, expect } from './isolated'
import { scan, shot, signed } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }
test('Pin, tag and navigate between a saved design, its program and a specific job', async ({
  page,
}) => {
  await signed(page)
  const sample = await (await page.request.get('/api/studio/example')).json()
  const save = async (name: string) =>
    (await page.request.post('/api/projects', { headers, data: { ...sample, name } })).json()
  const first = await save('First series')
  await save('Second series')
  const build = await page.request.post('/api/studio/generate', {
    headers,
    data: { project: first.data, saved: { id: first.id, revision: 1 } },
  })
  expect(build.ok()).toBe(true)
  const file = (await build.json()).file
  const job = await (
    await page.request.post('/api/jobs', { headers, data: { file: file.id } })
  ).json()
  let resolve!: () => void
  const delay = new Promise<void>((r) => {
    resolve = r
  })
  await page.route('**/api/projects/*/thumbnail**', async (route) => {
    await delay
    await route.continue()
  })
  await page.goto('/#/projects')
  await expect(page.locator('.project-art-loading')).toHaveCount(2)
  resolve()
  await expect(page.locator('.project-art-loading')).toHaveCount(0)
  const cards = page.locator('.project-grid article')
  await expect(cards.first()).toContainText('Second series')
  const details = page.getByRole('button', { name: 'Tags and programs · First series' })
  await details.click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('textbox').fill('Crew B, Signage')
  await modal.getByRole('checkbox').check()
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(cards.first()).toContainText('First series')
  await page.getByRole('combobox', { name: 'Project tags' }).selectOption('Crew B')
  await expect(cards).toHaveCount(1)
  await page.getByRole('searchbox').fill('signage')
  await expect(cards).toHaveCount(1)
  await scan(page)
  await details.click()
  await modal.getByRole('button', { name: file.name }).click()
  await expect(modal.getByText('File details')).toBeVisible()
  await modal.getByText('File details').click()
  await expect(modal.getByText('Download the exact design used')).toBeVisible()
  await expect(modal.getByText(/Current project · V1/)).toBeVisible()
  await modal.locator('.library-link button').click()
  await expect(page).toHaveURL(new RegExp('/jobs/' + job.id + '$'))
  await expect(
    page.locator('.library-link').filter({ hasText: 'File revision used' }),
  ).toBeVisible()
})

test('Resolve move conflicts together and keep library entry points usable at 390px', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.request.post('/api/folders', { headers, data: { name: 'Fertig' } })
  for (const [name, folder] of [
    ['Teil.nc', 'Fertig'],
    ['Teil.nc', ''],
    ['Bogen.nc', ''],
  ]) {
    const r = await page.request.post('/api/files', {
      headers,
      multipart: {
        folder,
        file: { name, mimeType: 'text/plain', buffer: Buffer.from('G21 G90\nG1 X1 Y2 F600\n') },
      },
    })
    expect(r.ok()).toBe(true)
  }
  await page.goto('/#/files')
  await expect(page.locator('.list-item')).toHaveCount(3)
  await shot(page, 'library-filters')
  for (const field of ['Ordner', 'Dateityp']) {
    const fits = await page.getByRole('combobox', { name: field, exact: true }).evaluate((node) => {
      const select = node as HTMLSelectElement
      const ctx = document.createElement('canvas').getContext('2d')!
      const css = getComputedStyle(select)
      ctx.font = css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily
      return (
        ctx.measureText(select.selectedOptions[0].text).width +
          parseFloat(css.paddingLeft) +
          parseFloat(css.paddingRight) +
          22 <=
        select.clientWidth
      )
    })
    expect(fits, field).toBe(true)
  }
  await page.getByRole('checkbox', { name: 'Diese Seite auswählen' }).check()
  await page.getByRole('button', { name: 'Auswahl verschieben (3)' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('combobox').selectOption('Fertig')
  await expect(modal).toContainText('Konflikte · 1')
  await expect(modal).toContainText('Unverändert · 1')
  await expect(modal.getByRole('button', { name: /Dateien verschieben/ })).toBeDisabled()
  await scan(page)
  await shot(page, 'library-move')
  await modal.getByRole('button', { name: 'Alle Namensvorschläge übernehmen' }).click()
  await modal.getByRole('button', { name: 'Dateien verschieben (2)' }).click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByText('Teil (2).nc', { exact: true })).toBeVisible()
  await page.locator('input[type=file]').setInputFiles('../examples/compass.openlaserpi.json')
  await page.locator('.upload-issues').getByRole('button', { name: 'Projekt importieren' }).click()
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  expect((await (await page.request.get('/api/files')).json()).total).toBe(3)
})

test('Upload capacity uses the tighter limit and refreshes after importing and deleting', async ({
  page,
}) => {
  await signed(page)
  let hostFull = false
  await page.route('**/api/files?**', async (r) => {
    // Forward native multipart uploads unchanged, including WebKit's file-backed payloads.
    if (r.request().method() !== 'GET') return r.continue()
    const response = await r.fetch()
    const body = await response.json()
    await r.fulfill({
      response,
      json: {
        ...body,
        quota: 1000,
        uploadReserve: hostFull ? Number.MAX_SAFE_INTEGER : body.uploadReserve,
      },
    })
  })
  await page.goto('/#/files')
  const space = page.locator('.upload-space')
  await expect(space).toContainText('1000 B left in the project quota')
  const buffer = Buffer.from('G21 G90\nM5\nG0 X2 Y3\n')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'capacity.nc', mimeType: 'text/plain', buffer })
  await expect(space).toContainText(String(1000 - buffer.length) + ' B left in the project quota')
  const dialog = page.getByRole('dialog')
  if (await dialog.count()) await page.keyboard.press('Escape')
  page.once('dialog', (d) => void d.accept())
  await page
    .locator('.list-item')
    .filter({ hasText: 'capacity.nc' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect(space).toContainText('1000 B left in the project quota')
  hostFull = true
  await page.reload()
  await expect(space).toContainText('0 B left on the host')
  await space.getByRole('button', { name: 'Storage overview' }).click()
  await expect(page).toHaveURL(/system\/storage$/)
  await expect(page.locator('#storage')).toBeInViewport()
})
