import { test, expect } from './isolated'
import { signed, scan, shot } from './helpers'
import type { Page } from '@playwright/test'

const vector =
  '<svg xmlns="http://www.w3.org/2000/svg" width="55mm" height="31mm" viewBox="0 0 55 31"><rect x="3" y="2" width="47" height="25" fill="none" stroke="black"/></svg>'
const program = '; Fixture\nG21 G90\nM5\nG0 X2 Y2\nM4 S70\nG1 X18 F1500\nM5\n'
async function drop(
  page: Page,
  selector: string,
  files: { name: string; body: string }[],
  capture?: string,
) {
  const dataTransfer = await page.evaluateHandle((files) => {
    const data = new DataTransfer()
    for (const f of files)
      data.items.add(
        new File([f.body], f.name, {
          type: f.name.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : 'text/plain',
        }),
      )
    return data
  }, files)
  const target = page.locator(selector)
  await target.dispatchEvent('dragover', { dataTransfer })
  if (capture) {
    await expect(page.locator('.studio-drop, .start-upload.over')).toBeVisible()
    await shot(page, capture)
  }
  await target.dispatchEvent('drop', { dataTransfer })
  await dataTransfer.dispose()
}
test('A drawing on Overview opens selected in Studio and a dropped program goes to a separate immutable preview', async ({
  page,
}) => {
  await signed(page, 'de')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/') && req.method() !== 'GET')
      writes.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/dashboard')
  await expect(page.getByRole('button', { name: 'Datei öffnen' })).toBeVisible()
  await shot(page, 'quick-open-de')
  await scan(page)
  await page.setViewportSize({ width: 375, height: 800 })
  await shot(page, 'quick-open-mobile-de')
  await scan(page)
  await page.setViewportSize({ width: 1280, height: 840 })
  await drop(page, '.overview .bed', [{ name: 'Tag.svg', body: vector }])
  await expect(page).toHaveURL(/workspace\/asset\/[a-f0-9]{32}$/)
  await expect(page.getByLabel('Projektname')).toHaveValue('Tag.svg')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await expect(page.getByLabel('Breite', { exact: true })).toHaveValue('47')
  await expect(page.locator('input[accept*=".svg"]')).toHaveAttribute('accept', /\.nc/)
  await expect
    .poll(async () =>
      page
        .locator('svg.design-bed')
        .evaluate((node) => (node as SVGSVGElement).viewBox.baseVal.width),
    )
    .toBeLessThan(150)
  await shot(page, 'reveal-import')
  await page.getByLabel('Projektname').fill('Neuer Anhänger')
  const bed = 'svg.design-bed'
  await drop(page, bed, [{ name: 'Detail.svg', body: vector }], 'drop-studio')
  await expect(page.locator('.design-shape')).toHaveCount(2)
  await drop(page, bed, [{ name: 'Transfer.NC', body: program }])
  await expect(page).toHaveURL(/files\/[a-f0-9]{32}$/)
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('button', { name: 'Auftrag vorbereiten' })).toBeEnabled()
  const asset = page.url().split('/').at(-1)
  expect(await (await page.request.get('/api/files/' + asset + '/download')).text()).toBe(program)
  expect(writes).toEqual(['/api/files', '/api/studio/import', '/api/files'])
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Studio' }).click()
  await expect(page.getByLabel('Projektname')).toHaveValue('Neuer Anhänger')
  await expect(page.locator('.design-shape')).toHaveCount(2)
  const list = await (await page.request.get('/api/files')).json()
  expect(list.total).toBe(2)
  expect((await (await page.request.get('/api/jobs')).json()).stats.queued).toBe(0)
})

test('Choosing a program on Overview goes straight to review; failed uploads and multi-file drops stay on the page', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/')
  const file = page.locator('.start-upload input[type=file]')
  await drop(page, '.start-upload', [
    { name: 'a.gc', body: program },
    { name: 'b.svg', body: vector },
  ])
  await expect(page.getByRole('alert')).toContainText('Choose one file')
  await file.setInputFiles({
    name: 'Executable.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(vector.replace('</svg>', '<script>alert(42)</script></svg>')),
  })
  await expect(page.getByRole('alert')).not.toContainText('Choose one file')
  await expect(page.locator('.start-upload')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open a file' })).toBeEnabled()
  expect((await (await page.request.get('/api/files')).json()).total).toBe(0)
  await file.setInputFiles('../examples/outline.gcode')
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Prepare job' })).toBeEnabled()
  await expect(page.getByRole('heading', { name: 'outline.gcode' })).toBeVisible()
  expect((await (await page.request.get('/api/jobs')).json()).stats.queued).toBe(0)
})

test('A single program opens on upload while multiple uploads leave the library usable', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/files')
  const modal = page.getByRole('dialog')
  const input = page.locator('input[type=file]')
  await page.route(
    '**/api/files/*/preview',
    (r) => r.fulfill({ status: 503, json: { code: 'transferBusy' } }),
    { times: 1 },
  )
  await input.setInputFiles('../examples/outline.gcode')
  await expect(modal.getByRole('button', { name: 'Prepare job' })).toBeDisabled()
  await modal.getByRole('button', { name: 'Try again' }).click()
  await expect(modal.getByRole('button', { name: 'Prepare job' })).toBeEnabled()
  expect((await (await page.request.get('/api/jobs')).json()).stats.total).toBe(0)
  await page.keyboard.press('Escape')
  await input.setInputFiles(['../examples/outline.gcode', '../examples/summit.svg'])
  await expect(page.locator('.list-item')).toHaveCount(2)
  await expect(modal).toHaveCount(0)
  await input.setInputFiles({
    name: 'outline.gcode',
    mimeType: 'text/plain',
    buffer: Buffer.from(program),
  })
  await expect(modal.getByRole('heading', { name: 'outline (2).gcode' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.list-item')).toHaveCount(3)
  await input.setInputFiles({
    name: 'outline.gcode',
    mimeType: 'text/plain',
    buffer: Buffer.from(program),
  })
  await expect(modal.getByRole('heading', { name: 'outline (2).gcode' })).toBeVisible()
  expect((await (await page.request.get('/api/files')).json()).total).toBe(3)
})

test('Drop two drawings together from Overview, keep zero output and cancel without replaying on refresh', async ({
  page,
}) => {
  await signed(page)
  const designs = [
    { name: 'Tag.svg', body: vector },
    { name: 'Plate.SVG', body: vector },
  ]
  const posted: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') posted.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/dashboard')
  await drop(page, '.start-upload', designs)
  const modal = page.getByRole('dialog', { name: 'Arrange files' })
  await expect(modal.getByRole('button', { name: 'Insert 2 files' })).toBeEnabled()
  await expect(page.locator('.design-shape')).toHaveCount(0)
  await expect(modal).toContainText('0 %')
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await page.reload()
  await expect(page.getByLabel('Project name')).toBeVisible()
  expect(posted).toEqual(['/api/studio/import', '/api/studio/import'])
  await page.getByRole('link', { name: 'Overview' }).click()
  await page.locator('.start-upload input[type=file]').setInputFiles(
    designs.map((f) => ({
      name: f.name,
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(f.body),
    })),
  )
  await modal.getByRole('button', { name: 'Insert 2 files' }).click()
  await expect(page.locator('.design-shape')).toHaveCount(2)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.locator('.design-shape')).toHaveCount(0)
  expect(posted).toEqual(Array(4).fill('/api/studio/import'))
  expect((await (await page.request.get('/api/files')).json()).total).toBe(0)
  expect((await (await page.request.get('/api/jobs')).json()).items).toEqual([])
})

test('Open a downloaded project directly, preserve the original and never treat JSON as a program or machine profile', async ({
  page,
}) => {
  await signed(page, 'de')
  const posted: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') posted.push(new URL(req.url()).pathname)
  })
  const title = page.getByLabel('Projektname')
  const file = page.locator('.start-upload input[type=file]')
  await page.goto('/')
  await file.setInputFiles('../profiles/machines/simulator.json')
  await expect(page.getByRole('alert')).toContainText('OpenLaserPi-Projekt')
  await expect(page.locator('.start-upload')).toBeVisible()
  await drop(page, '.start-upload', [{ name: 'Mistake.json', body: program }])
  await expect(page.getByRole('alert')).toContainText('OpenLaserPi-Projekt')
  await file.setInputFiles('../examples/compass.openlaserpi.json')
  await expect(title).toHaveValue('Compass rose')
  const saved = page.url().split('/').at(-1)
  await title.fill('Meine Änderungen')
  const original = await (await page.request.get('/api/projects/' + saved)).json()
  await drop(page, 'svg.design-bed', [{ name: 'Export.JSON', body: JSON.stringify(original.data) }])
  await expect(title).toHaveValue('Compass rose (2)')
  await expect(page.locator('.design-shape')).toHaveCount(original.data.objects.length)
  expect(await (await page.request.get('/api/projects/' + saved)).json()).toEqual(original)
  await page.getByRole('button', { name: 'Projekt öffnen', exact: true }).click()
  await page.getByRole('button', { name: 'Meine Änderungen', exact: true }).click()
  await expect(title).toHaveValue('Meine Änderungen')
  await drop(page, 'svg.design-bed', [
    { name: 'Invalid.json', body: JSON.stringify({ ...original.data, objects: [{ id: 'bad' }] }) },
  ])
  await expect(page.getByRole('alert')).toContainText('OpenLaserPi-Projekt')
  await expect(title).toHaveValue('Meine Änderungen')
  expect(posted).toEqual(['/api/projects', '/api/projects', '/api/projects'])
  expect(await (await page.request.get('/api/projects')).json()).toHaveLength(2)
  expect((await (await page.request.get('/api/files')).json()).total).toBe(0)
  expect((await (await page.request.get('/api/jobs')).json()).items).toEqual([])
  expect((await (await page.request.get('/api/status')).json()).machine.profileId).toBe('simulator')
})

test('The project download opens again without overwriting the saved design or its settings', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const source = await (await page.request.get('/api/studio/example')).json()
  source.layers[0].engrave.power = 3.5
  source.layers[1].cut.power = 8
  const created = await (await page.request.post('/api/projects', { headers, data: source })).json()
  await page.goto('/#/projects')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download · Compass rose' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('Compass rose.openlaserpi.json')
  const { readFile } = await import('node:fs/promises')
  const bytes = await readFile(await file.path())
  expect(JSON.parse(bytes.toString())).toEqual(created.data)
  expect(bytes.length).toBeLessThan(Buffer.byteLength(JSON.stringify(created.data, null, 2)))
  await page.getByRole('link', { name: 'Overview' }).click()
  await page.locator('.start-upload input[type=file]').setInputFiles({
    name: file.suggestedFilename(),
    mimeType: 'application/json',
    buffer: bytes,
  })
  await expect(page.getByLabel('Project name')).toHaveValue('Compass rose (2)')
  const key = page.url().split('/').at(-1)
  expect(key).not.toBe(created.id)
  const copy = await (await page.request.get('/api/projects/' + key)).json()
  expect(copy.data).toEqual({ ...created.data, name: 'Compass rose (2)' })
  expect((await (await page.request.get('/api/jobs')).json()).items).toEqual([])
})

test('Keep successful files, continue the unsent tail and retry only a failed upload', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/#/files')
  const files = ['Vorlage', 'Ausfall', 'Schluss'].map((name) => ({
    name: name + '.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(vector),
  }))
  const attempts: string[] = []
  await page.route('**/api/files?collision=keep', async (route) => {
    const packet = route.request().postDataBuffer()!.toString()
    const file = files.find((f) => packet.includes(f.name))
    attempts.push(file?.name ?? 'missing')
    if (attempts.length === 2) await route.fulfill({ status: 503, json: { code: 'transferBusy' } })
    else await route.continue()
  })
  await page.locator('input[type=file]').setInputFiles(files)
  const receipt = page.getByRole('region', { name: 'Dateiübertragung' })
  await expect(receipt).toContainText('1 von 3 gespeichert')
  await expect(receipt).toContainText('Ausfall.svg')
  await expect(receipt).toContainText('Noch ausstehend · 1')
  expect(attempts).toEqual(['Vorlage.svg', 'Ausfall.svg'])
  await scan(page)
  await shot(page, 'continue-uploads')
  await receipt.getByRole('button', { name: 'Übertragung fortsetzen' }).click()
  await expect(receipt).toContainText('2 von 3 gespeichert')
  await receipt.getByRole('button', { name: 'Fehlgeschlagene erneut senden' }).click()
  await expect(receipt).toContainText('3 von 3 gespeichert')
  expect(attempts).toEqual(['Vorlage.svg', 'Ausfall.svg', 'Schluss.svg', 'Ausfall.svg'])
  await expect(page.locator('.list-item')).toHaveCount(3)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await (await page.request.get('/api/jobs')).json()).stats.total).toBe(0)
})
