import { importExample } from './helpers'
import { test, expect } from './isolated'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { shot, signed, scan } from './helpers'

test('Studio, material copies, compiled artifacts, project revisions and completion', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await signed(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = async (name: string) => button(name).click()
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const number = async (name: string, v: number) => {
    await field(name).fill(String(v))
    await field(name).blur()
  }
  await page.goto('/#/materials')
  await expect(page.getByText('Virtual stock · Cut', { exact: true })).toBeVisible()
  await go('New preset')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Summit · contour')
  await field('Category').fill('Simulation')
  await field('Thickness (mm)').fill('3')
  await field('Thickness (mm)').blur()
  await dialog.getByRole('combobox', { name: 'Process', exact: true }).selectOption('cut')
  await number('Power (%)', 22)
  await number('Speed', 2400)
  await go('Save')
  await expect(dialog).toHaveCount(0)
  await go('Favorite · Summit · contour')
  await expect(button('Favorite · Summit · contour')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.toast button').click()
  await shot(page, 'materials')
  await scan(page)
  await page.getByRole('link', { name: 'Projects' }).click()
  await go('New project')
  await field('Project name').fill('Summit coaster')
  await field('Layer name').fill('Landscape')
  await page
    .getByRole('combobox', { name: /^Preset/ })
    .selectOption({ label: 'Virtual stock · Engrave' })
  await page.locator('input[type=file]').setInputFiles('../examples/summit.svg')
  await expect(button('Layer settings')).toBeVisible()
  await number('X', 165)
  await number('Y', 174)
  await go('Flip horizontally')
  await go('Undo')
  await go('Layers')
  await go('Add layer')
  await field('Layer name').fill('Contour')
  await go('Cut')
  await page
    .getByRole('combobox', { name: /^Preset/ })
    .selectOption({ label: '★ Summit · contour · Personal' })
  await number('Power (%)', 19)
  await go('Engrave')
  await expect(field('Power (%)')).toHaveValue('0')
  await number('Power (%)', 5)
  await go('Cut')
  await expect(field('Power (%)')).toHaveValue('19')
  await go('Ellipse')
  await number('Width', 100)
  await number('Height', 100)
  await number('X', 150)
  await number('Y', 150)
  await go('Layers')
  await go('Save project')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{10,}/)
  await page.locator('.toast button').click()
  await page.reload()
  await expect(field('Project name')).toHaveValue('Summit coaster')
  await page.getByRole('button', { name: /Contour.*Vector cut/ }).click()
  await expect(field('Power (%)')).toHaveValue('19')
  await go('Fit design')
  await shot(page, 'studio')
  await scan(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 'studio-mobile')
  await scan(page)
  await page.setViewportSize({ width: 1024, height: 768 })
  await shot(page, 'studio-tablet')
  await page.setViewportSize({ width: 1440, height: 940 })
  await go('Generate G-code')
  await expect(dialog.locator('canvas')).toBeVisible()
  await expect(dialog.getByText(/2400 mm\/min · 19%/)).toBeVisible()
  await shot(page, 'studio-review')
  await go('Save G-code')
  await expect(dialog.getByText(/Program saved/)).toBeVisible()
  await go('Add to queue')
  await go('Preflight')
  await page.getByRole('checkbox', { name: /I am present/ }).check()
  await go('Start simulation')
  await expect(page.locator('.state.completed').first()).toBeVisible({ timeout: 30000 })
  const archived = page.getByRole('link', { name: 'Original design' })
  await expect(archived).toBeVisible()
  const download = page.waitForEvent('download')
  await archived.click()
  const saved = await download
  const body = await readFile(await saved.path())
  expect(JSON.parse(body.toString()).name).toBe('Summit coaster')
  expect(saved.suggestedFilename()).toContain(
    createHash('sha256').update(body).digest('hex').slice(0, 12),
  )
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 'history-design')
  await scan(page)
  await go('Edit a copy')
  await expect(field('Project name')).toHaveValue('Summit coaster (2)')
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.getByRole('link', { name: 'Materials' }).click()
  await go('Edit · Summit · contour')
  await expect(field('Power (%)')).toHaveValue('22')
  await go('Cancel')
  await page.getByRole('button', { name: 'Material test', exact: true }).first().click()
  await number('Final power (%)', 10)
  await go('Review grid')
  await expect(page.locator('.pattern-cell')).toHaveCount(12)
  await go('Create test project')
  await expect(page.locator('.design-shape')).toHaveCount(12)
  await expect(page.locator('.top .state')).toHaveText('Idle')
  expect(errors).toEqual([])
})

test('Project exchange, live toolpath, controls inside dialogs and keyboard navigation on phones', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = (name: string) => button(name).click()
  await page.goto('/#/projects')
  await page.locator('input[accept=".json"]').setInputFiles('../examples/compass.openlaserpi.json')
  await expect(button('Compass rose')).toBeVisible()
  await page.locator('.toast button').click()
  const records = await (await page.request.get('/api/projects')).json()
  const key = records.find((r: { name: string }) => r.name === 'Compass rose').id
  const project = (await (await page.request.get('/api/projects/' + key)).json()).data
  expect(project.layers[0].engrave.power).toBe(0)
  expect(project.layers[1].cut.power).toBe(0)
  project.layers[0].engrave.power = 24
  project.layers[1].cut.power = 39
  const compiled = await page.request.post('/api/studio/generate', {
    headers,
    data: { project, material: 'Virtual stock' },
  })
  expect(compiled.ok()).toBe(true)
  const { file } = await compiled.json()
  const queued = await page.request.post('/api/jobs', { headers, data: { file: file.id } })
  expect(queued.ok()).toBe(true)
  const job = await queued.json()
  await page.goto('/#/jobs/' + job.id)
  await go('Preflight')
  await page.getByRole('checkbox', { name: /I am present/ }).check()
  await go('Start simulation')
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.locator('.toolpath canvas')).toBeVisible()
  await expect
    .poll(async () => Number(await page.locator('progress').getAttribute('value')), {
      timeout: 15000,
    })
    .toBeGreaterThan(27)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await shot(page, 'live-job')
  await page.screenshot({ path: '../.tmp/screens/overview.png' })
  await go('Customize overview')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Pause' }).click()
  await expect(dialog.getByText('Paused', { exact: true })).toBeVisible()
  await go('Cancel')
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(page.locator('.top .state')).toHaveText('Paused')
  await shot(page, 'job-controls-mobile')
  await page.screenshot({ path: '../.tmp/screens/controls.png' })
  await scan(page)
  await button('Navigation').focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: 'Sign out' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button('Navigation')).toBeFocused()
  await go('Navigation')
  await dialog.getByRole('button', { name: 'Stop' }).click()
  await expect(dialog.getByRole('button', { name: 'Stop' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.top .state')).toHaveText('Idle')
  expect((await (await page.request.get('/api/jobs/' + job.id)).json()).state).toBe('aborted')
})

function twoPages(annotation = false) {
  const stream = '0 g 5 5 50 50 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 144 72] /Resources << >> /Contents 5 0 R ' +
      (annotation ? '/Annots [6 0 R]' : '') +
      ' >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 144] /Resources << >> /Contents 5 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
  ]
  if (annotation)
    objects.push(
      '<< /Type /Annot /Subtype /Link /Rect [0 0 20 20] /A << /S /URI /URI (https://example.invalid/) >> >>',
    )
  let pdf = '%PDF-1.4\n'
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  objects.forEach((value, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += String(i + 1) + ' 0 obj\n' + value + '\nendobj\n'
  })
  return Buffer.from(
    pdf +
      xref +
      'trailer\n<< /Size ' +
      (objects.length + 1) +
      ' /Root 1 0 R >>\nstartxref\n' +
      pdf.length +
      '\n%%EOF\n',
  )
}

test('PDF conversion stays local with a page preview and rejects annotations', async ({
  page,
  baseURL,
}) => {
  const violations: string[] = []
  await signed(page)
  page.on('pageerror', (error) => violations.push(error.message))
  page.on('request', (req) => {
    if (req.url().startsWith('http') && !req.url().startsWith(baseURL + '/'))
      violations.push(req.url())
    if (req.postDataBuffer()?.includes('%PDF-')) violations.push('uploaded PDF')
  })
  await page.goto('/#/workspace')
  const upload = (buffer: Buffer) =>
    page
      .locator('input[accept*=".pdf"]')
      .setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer })
  const dialog = page.getByRole('dialog')
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await upload(twoPages())
  await expect(dialog).toContainText('50.8 × 25.4 mm', { timeout: 18000 })
  const dark = await dialog.locator('canvas').evaluate((node) => {
    if (!(node instanceof HTMLCanvasElement)) throw new Error('Missing canvas')
    const canvas = node
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    return data.filter((n, i) => !(i % 4) && n === 0).length
  })
  expect(dark).toBeGreaterThan(50000)
  await shot(page, 'pdf')
  await scan(page)
  await dialog.getByRole('combobox', { name: 'Page', exact: true }).selectOption('2')
  await dialog.getByRole('combobox', { name: 'Long edge (px)' }).selectOption('256')
  await expect(dialog.getByText('25.4 × 50.8 mm')).toBeVisible({ timeout: 18000 })
  await expect(dialog.getByText('128 × 256 px')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'pdf-mobile')
  await scan(page)
  await press('Add raster layer')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await page.setViewportSize({ width: 1440, height: 940 })
  await press('Generate G-code')
  await expect(dialog.getByText(/sample.pdf · Page 2/)).toBeVisible()
  await press('Save G-code')
  await expect(dialog.getByText(/Program saved/)).toBeVisible()
  await page.keyboard.press('Escape')
  await upload(twoPages(true))
  await expect(dialog.getByRole('alert')).toContainText('unsupported content', { timeout: 18000 })
  await expect(dialog.getByRole('button', { name: 'Add raster layer' })).toBeDisabled()
  await press('Cancel')
  await upload(Buffer.alloc(4194305))
  await expect(dialog.getByRole('alert')).toContainText('4 MiB')
  await press('Cancel')
  await upload(Buffer.from('%PDF-1.4\ntruncated'))
  await expect(dialog.getByRole('alert')).toContainText('could not be converted', {
    timeout: 18000,
  })
  await press('Cancel')
  await page.route('**/assets/pdf.min-*.mjs', (route) => route.abort())
  await upload(twoPages())
  await expect(dialog.getByRole('alert')).toContainText('PDF reader could not load')
  await expect(dialog.getByRole('button', { name: 'Add raster layer' })).toBeDisabled()
  expect(violations).toEqual([])
})

test('File library pages, Unicode search, selected links and atomic folder rename', async ({
  page,
}) => {
  await signed(page)
  const program = Buffer.from('G21 G90\nG0 X20 Y30\nM5\n')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const folder = page.getByRole('combobox', { name: 'Folder', exact: true })
  const search = page.getByRole('searchbox')
  const requests: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname === '/api/files' && req.method() === 'GET')
      requests.push(url.searchParams.get('limit') ?? '')
  })
  await page.goto('/#/files')
  await go('New folder')
  await dialog.getByLabel('Name', { exact: true }).fill('Workshop')
  await go('Save')
  await expect(folder).toHaveValue('Workshop')
  const programs = Array.from({ length: 26 }, (_, i) => ({
    name: i ? 'Sheet ' + String(i).padStart(2, '0') + '.gc' : 'Straße%_.gc',
    mimeType: 'text/plain',
    buffer: program,
  }))
  await page.locator('input[type=file]').setInputFiles(programs)
  await expect(page.locator('.toast')).toHaveText('Saved', { timeout: 15000 })
  await expect(page.getByText('Page 1 of 2')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.list-item')).toHaveCount(25)
  await page.getByRole('button', { name: 'Next page', exact: true }).first().click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Straße%_.gc' })).toBeVisible()
  await expect(page.locator('.list-item')).toHaveCount(1)
  await go('Preview')
  await expect(dialog.locator('canvas')).toBeVisible()
  await page.keyboard.press('Escape')
  const item = (await (await page.request.get('/api/files?search=STRASSE')).json()).files[0]
  await go('Rename folder')
  await dialog.getByLabel('Name', { exact: true }).fill('Archive')
  await go('Save')
  await expect(folder).toHaveValue('Archive')
  await search.fill('STRASSE%')
  await expect(page.locator('.list-item')).toHaveCount(1)
  await expect(page.getByText('Page 1 of 2')).toHaveCount(0)
  await go('Duplicate')
  await go('Save')
  await expect(page.locator('.list-item')).toHaveCount(2)
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('name')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.mouse.move(1, 1)
  await search.blur()
  await expect(page.locator('.list-item').first()).toContainText('Straße%_ 2.gc')
  // Opening the preview and duplicate dialogs dismissed the earlier upload confirmation.
  await expect(page.locator('.toast')).toHaveCount(0)
  await shot(page, 'folders-mobile')
  await scan(page)
  await page.setViewportSize({ width: 1280, height: 840 })
  await search.clear()
  await page.getByRole('combobox', { name: 'File type' }).selectOption('design')
  await expect(page.getByText('Files found · 0')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles('../examples/summit.svg')
  await expect(page.locator('.list-item')).toHaveCount(1)
  await page.getByRole('combobox', { name: 'File type' }).selectOption('')
  await expect(page.getByText('Files found · 28')).toBeVisible()
  await page.locator('.toast button').click()
  await page.screenshot({ path: '../.tmp/screens/folders.png' })
  await scan(page)
  await page.goto('/#/files/' + item.id)
  await expect(dialog.getByRole('heading', { name: 'Straße%_.gc' })).toBeVisible()
  await expect(dialog.locator('canvas')).toBeVisible()
  const original = await page.request.get('/api/files/' + item.id + '/download')
  expect(await original.body()).toEqual(program)
  const headers = { 'X-OpenLaserPi': '1' }
  const example = await importExample(page, 'grbl')
  expect((await page.request.post('/api/profiles/' + example + '/select', { headers })).ok()).toBe(
    true,
  )
  await expect(dialog.locator('canvas')).toHaveCount(0)
  await expect(dialog.getByText(/Connect the reviewed USB profile/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'View G-code' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Add to queue' })).toBeDisabled()
  expect((await page.request.post('/api/profiles/simulator/select', { headers })).ok()).toBe(true)
  await expect(dialog.locator('canvas')).toBeVisible()
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every((item) => item === '25')).toBe(true)
})

test('Studio rejects a stale review after origin changes in another client', async ({ page }) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const source = JSON.parse(await readFile('../examples/compass.openlaserpi.json', 'utf8'))
  const saved = await page.request.post('/api/projects', { headers, data: source })
  expect(saved.ok()).toBe(true)
  await page.goto('/#/workspace/' + (await saved.json()).id)
  const other = await page.context().newPage()
  await other.goto('/#/machine')
  const change = async () => {
    await other.getByRole('button', { name: 'Set work zero' }).click()
    await expect(page.getByText('Machine state changed. Recalculate before saving.')).toBeVisible()
  }
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const save = page.getByRole('button', { name: 'Save G-code' })
  const enqueue = page.getByRole('button', { name: 'Add to queue' })
  const retry = page.getByRole('button', { name: 'Recalculate preview' })
  await page.route(
    '**/api/studio/preview',
    (r) => r.fulfill({ status: 503, json: { code: 'offline' } }),
    { times: 1 },
  )
  await go('Generate G-code')
  await retry.click()
  await expect(save).toBeEnabled()
  const stock = page.getByRole('dialog').getByRole('textbox', { name: /Material/ })
  await stock.fill('Birch 4 mm')
  await change()
  await expect(save).toBeDisabled()
  expect((await (await page.request.get('/api/files')).json()).total).toBe(0)
  await retry.click()
  await expect(save).toBeEnabled()
  await expect(stock).toHaveValue('Birch 4 mm')
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/studio/generate'))
  await save.click()
  const review = (await sent).postDataJSON().review
  expect(review.program).toMatch(/^[a-f0-9]{64}$/)
  await expect(enqueue).toBeEnabled()
  await change()
  await expect(enqueue).toBeDisabled()
  await expect(
    page.getByText('The previous program stays in Files', { exact: false }),
  ).toBeVisible()
  await retry.click()
  await expect(save).toBeEnabled()
  await expect(enqueue).toHaveCount(0)
  await page.keyboard.press('Escape')
  await go('Frame workpiece')
  const dialog = page.getByRole('dialog')
  const consent = dialog.getByLabel(/I am present/)
  await consent.check()
  await change()
  await retry.click()
  await expect(consent).not.toBeChecked()
  await expect(dialog.getByRole('button', { name: 'Frame workpiece' })).toBeDisabled()
  expect((await (await page.request.get('/api/files')).json()).total).toBe(1)
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
  await other.close()
})

test('PDF reader initiates one private channel from an opaque document', async ({ page }) => {
  await signed(page)
  // Some engines report that frame-ancestors supersedes X-Frame-Options.
  // Collect actual policy violations in both the parent and the child.
  const policy: string[] = []
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.debug('olp-test-csp:' + event.effectiveDirective)
    })
  })
  page.on('console', (m) => {
    if (m.text().startsWith('olp-test-csp:')) policy.push(m.text())
  })
  await page.goto('/#/workspace')
  const observed = await page.evaluate(async () => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts')
    const report: string[] = []
    const controller = new AbortController()
    try {
      return await new Promise<string[]>((resolve) => {
        const deadline = window.setTimeout(() => resolve([...report, 'timeout']), 6000)
        window.addEventListener(
          'message',
          (e) => {
            if (e.source !== frame.contentWindow) return
            if (e.data?.type !== 'olp-pdf-ready') return
            report.push('ready', e.origin, String(e.ports.length))
            const channel = e.ports[0]
            if (!channel) return
            channel.onmessage = ({ data }) => {
              if (data.stage === 'reader') report.push('reader')
              if (data.error) {
                report.push(data.error === 'pdfEngine' ? 'invalid' : 'unexpected')
                clearTimeout(deadline)
                channel.close()
                resolve(report)
              }
            }
            channel.postMessage({ type: 'olp-document', documentBytes: 'invalid' })
          },
          { signal: controller.signal },
        )
        frame.src = '/pdf-frame.html'
        document.body.append(frame)
      })
    } finally {
      controller.abort()
      frame.remove()
    }
  })
  expect({ observed, policy }).toEqual({
    observed: ['ready', 'null', '1', 'reader', 'invalid'],
    policy: [],
  })
})

test('PDF sandbox enforces its storage and connection boundary', async ({ page }) => {
  await signed(page)
  await page.goto('/#/workspace')
  const seen: string[] = []
  await page.route('**/api/health?probe=pdf', async (route) => {
    seen.push('unexpected request')
    await route.abort()
  })
  const attached = page.waitForEvent('framenavigated', {
    predicate: (f) => f.url().endsWith('/pdf-frame.html'),
  })
  await page.evaluate(() => {
    const f = document.createElement('iframe')
    f.src = '/pdf-frame.html'
    document.body.append(f)
  })
  const frame = await attached
  const result = await frame.evaluate(async () => {
    let storage = false
    try {
      storage = !!localStorage
    } catch {
      /* An opaque origin must not have local storage. */
    }
    const blocked = new Promise<string>((resolve) => {
      document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective), {
        once: true,
      })
      setTimeout(() => resolve('missing'), 3000)
    })
    const connected = await fetch('/api/health?probe=pdf').then(
      () => true,
      () => false,
    )
    return { origin: window.origin, storage, connected, directive: await blocked }
  })
  expect({ result, seen }).toEqual({
    result: { origin: 'null', storage: false, connected: false, directive: 'connect-src' },
    seen: [],
  })
})

test('The bed, ruler, camera and compiler use the same shifted work coordinates', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const status = async () => (await page.request.get('/api/status')).json()
  const virtual = async (action: string, axis = 'X', delta = 0) => {
    const state = await status()
    expect(state.machine.simulation).toBe(true)
    const result = await page.request.post('/api/machine/control', {
      headers,
      data: {
        action,
        axis,
        delta,
        speed: 5000,
        instance: state.instance,
        epoch: state.machine.epoch,
      },
    })
    expect(result.ok()).toBe(true)
    await expect.poll(async () => (await status()).machine.state).toBe('idle')
  }
  await virtual('jog', 'X', 80)
  await virtual('jog', 'Y', 50)
  await virtual('origin')
  const camera = await page.request.post('/api/cameras', {
    headers,
    data: {
      name: 'Bed check',
      provider: 'chart',
      enabled: true,
      calibration: {
        corners: [
          [0.1, 0.1],
          [0.9, 0.1],
          [0.9, 0.9],
          [0.1, 0.9],
        ],
      },
    },
  })
  expect(camera.ok()).toBe(true)
  const machineCalls: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/machine/control')) machineCalls.push(req.url())
  })
  await page.goto('/#/workspace/new')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const bed = page.locator('svg.design-bed')
  const surface = bed.locator('.work-surface')
  await expect(surface).toHaveAttribute('x', '-80')
  await expect(surface).toHaveAttribute('y', '-350')
  await expect(bed.locator('text').filter({ hasText: '-50' }).first()).toBeVisible()
  await expect(page.locator('.bed-limits')).toContainText('X -80 … 320 · Y -50 … 350 mm')
  await page.getByRole('combobox', { name: 'Camera overlay' }).selectOption({ index: 1 })
  const image = bed.locator('image')
  await expect(image).toHaveAttribute('x', '-80')
  await expect(image).toHaveAttribute('y', '-350')
  await button('Rectangle').click()
  const x = page.getByLabel('X', { exact: true })
  const y = page.getByLabel('Y', { exact: true })
  await expect(x).toHaveValue('80')
  await expect(y).toHaveValue('125')
  const center = button('Center on bed')
  await expect(center).toBeDisabled()
  await x.fill('290')
  await x.blur()
  await expect(page.getByText(/selection frame extends/)).toBeVisible()
  await button('Generate G-code').click()
  await expect(page.getByRole('dialog')).toContainText('The path leaves the machine work area.')
  await page.keyboard.press('Escape')
  await center.click()
  await expect(x).toHaveValue('80')
  await expect(page.getByText(/selection frame extends/)).toHaveCount(0)
  await shot(page, 'bed-offset')
  await scan(page)
  const preview = page.waitForResponse((r) => r.url().endsWith('/api/studio/preview'))
  await button('Generate G-code').click()
  const report = await (await preview).json()
  expect(report.offset).toEqual([80, 50, 0])
  expect(report.bounds.slice(2)).toEqual([240, 225])
  await page.keyboard.press('Escape')
  await button('Undo').click()
  await button('Objects (1)').click()
  await page
    .getByRole('button', { name: /Rectangle 1/ })
    .first()
    .click()
  await expect(x).toHaveValue('290')
  await center.click()
  await page.setViewportSize({ width: 375, height: 812 })
  const top = await surface.boundingBox()
  const bar = await page.locator('.camera-overlay').boundingBox()
  expect(top!.y).toBeGreaterThan(bar!.y + bar!.height)
  await shot(page, 'bed-offset-mobile')
  await scan(page)
  expect(machineCalls).toEqual([])
  await virtual('jog', 'X', 10)
  await virtual('origin')
  await expect(surface).toHaveAttribute('x', '-90')
  await expect(x).toHaveValue('80')
  await expect(center).toBeEnabled()
})

test('Open a PDF on Overview and choose a page locally in a separate Studio drawing', async ({
  page,
}) => {
  await signed(page)
  const sent: string[] = []
  page.on('request', (req) => {
    if (
      req.postDataBuffer()?.includes('%PDF-') ||
      (/\/api\/(projects|files|jobs|studio\/import)/.test(req.url()) && req.method() !== 'GET')
    )
      sent.push(new URL(req.url()).pathname)
  })
  await page.goto('/#/workspace/new')
  const name = page.getByLabel('Project name')
  await name.fill('Keep this draft')
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  await page.getByRole('link', { name: 'Overview' }).click()
  const file = page.locator('.start-upload input[type=file]')
  await file.setInputFiles({
    name: 'Brochure.PDF',
    mimeType: 'application/pdf',
    buffer: twoPages(),
  })
  await expect(page).toHaveURL(/workspace\/new\/[a-f0-9]{16}$/)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('50.8 × 25.4 mm', { timeout: 18000 })
  await dialog.getByRole('combobox', { name: 'Page', exact: true }).selectOption('2')
  await expect(dialog).toContainText('25.4 × 50.8 mm', { timeout: 18000 })
  await dialog.getByRole('button', { name: 'Add raster layer' }).click()
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await expect(name).toHaveValue(/Brochure.PDF/)
  await page.reload()
  await expect(name).toHaveValue(/Brochure.PDF/)
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Open project', exact: true }).click()
  await page.getByRole('button', { name: 'Keep this draft', exact: true }).click()
  await expect(name).toHaveValue('Keep this draft')
  expect(sent).toEqual([])
})
