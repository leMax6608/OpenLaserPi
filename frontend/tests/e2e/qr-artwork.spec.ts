import jsQR from 'jsqr'
import { test, expect } from './isolated'
import { signed, shot, scan, woodRecipe } from './helpers'
import type { Design, Shape } from '../../src/features/studio/model'

// Read the commanded raster back from the downloadable file. No assumptions
// about scan direction, skipped white runs or the QR encoder's source matrix.
function decodeProgram(program: string, s: Shape) {
  const n = s.image!.cols
  const rgba = new Uint8ClampedArray(n * n * 4).fill(255)
  const powers = new Set<number>()
  let current: number | undefined
  const rows = new Set<number>()
  for (const line of program.split('\n')) {
    const match = /^G([01]) X(-?[\d.]+) Y(-?[\d.]+)(?: F[\d.]+)? S(\d+)$/.exec(line)
    if (!match) continue
    const x = Math.round(((Number(match[2]) - s.x) * n) / s.width)
    const row = Math.round(n - 0.5 - ((Number(match[3]) - s.y) * n) / s.height)
    const power = Number(match[4])
    if (match[1] === '1' && power) {
      if (current === undefined || row < 0 || row >= n || x < 0 || x > n)
        throw Error('Invalid raster move')
      powers.add(power)
      rows.add(row)
      for (let i = Math.min(x, current); i < Math.max(x, current); i++) {
        const start = 4 * (row * n + i)
        rgba.fill(0, start, start + 3)
      }
    }
    current = x
  }
  expect([...powers]).toEqual([65])
  expect(Math.min(...rows)).toBeGreaterThan(0)
  expect(Math.max(...rows)).toBeLessThan(n - 1)
  return jsQR(rgba, n, n)?.data
}

test('German QR artwork survives undo, save, reopen and engraving as a readable G-code raster', async ({
  page,
}) => {
  await signed(page, 'de')
  const raster = await woodRecipe(page, 'Birke · QR', 'raster', 6.5)
  await woodRecipe(page, 'Umriss', 'cut', 11)
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Werkzeugfach')
  await go('QR-Code')
  const insert = page.getByRole('button', { name: 'Code einfügen', exact: true })
  await expect(insert).toBeDisabled()
  const value = 'Werkstatt · Fräser 3 mm'
  await modal.getByLabel('Text oder Link').fill(value)
  await modal.getByLabel('Seitenlänge mit Rand (mm)').fill('35,7')
  const select = modal.getByLabel('Vorlage für Bildgravur')
  await expect(select.locator('option')).toHaveCount(2)
  await select.selectOption({ index: 1 })
  await expect(modal).toContainText('1380 mm/min · 6,5 %')
  await expect(insert).toBeEnabled()
  await shot(page, 'qr-artwork-de')
  await scan(page)
  for (const [width, height] of [
    [320, 568],
    [375, 812],
    [768, 1024],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
    expect(
      await modal.locator('.code-layout').evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1)
    const preview = modal.locator('.qr-matrix')
    await expect.soft(preview).toBeInViewport({ ratio: 0.99 })
    await expect.soft(modal.getByText(/1380 mm/)).toBeInViewport({ ratio: 0.95 })
    await page.screenshot({ path: '../.tmp/screens/qr-artwork-de-' + width + '.png' })
  }
  await page.setViewportSize({ width: 1400, height: 940 })
  await insert.click()
  await expect(modal).toHaveCount(0)
  await expect(page.locator('.design-shape image')).toHaveCount(1)
  await go('Rückgängig')
  await expect(page.locator('.design-shape')).toHaveCount(0)
  await go('Wiederholen')
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  await page.reload()
  await expect(page.locator('.design-shape image')).toHaveCount(1)
  await go('Zeichnung einpassen')
  await shot(page, 'qr-bed-de')
  await go('Auftrag prüfen')
  await expect(page.getByText('Vorprüfung bestanden', { exact: true })).toBeVisible()
  const path = '/api/jobs/' + page.url().split('/').pop()
  const job = await (await page.request.get(path)).json()
  expect(job.state).toBe('queued')
  const design: Design = job.metadata.source.design
  expect(design.layers).toMatchObject([
    {
      engrave: {
        operation: 'raster',
        power: 6.5,
        stock: { id: raster.id, revision: raster.revision },
      },
    },
  ])
  expect(design.objects).toMatchObject([{ text: value, kind: 'image', width: 35.7, height: 35.7 }])
  const program = await (await page.request.get(path + '/download')).text()
  expect(program).not.toContain(value)
  expect(decodeProgram(program, design.objects[0])).toBe(value)
})

test('Center on an existing blank, invalidate placement on work zero change, edit in place and keep zero output', async ({
  page,
}) => {
  await signed(page)
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  await page.goto('/#/workspace/new')
  await go('Rectangle')
  await go('QR code')
  const field = modal.getByLabel('Text or link')
  await field.fill('ü'.repeat(61))
  await expect(modal.getByRole('alert')).toContainText('120 UTF-8 bytes')
  await field.fill('A1')
  await modal.getByLabel('Side including margin (mm)').fill('51')
  await expect(modal.getByRole('alert')).toContainText('too large for this shape')
  await modal.getByLabel('Side including margin (mm)').fill('25')
  const status = await (await page.request.get('/api/status')).json()
  expect(status.machine.simulation).toBe(true)
  expect(
    (
      await page.request.post('/api/machine/control', {
        headers: { 'X-OpenLaserPi': '1' },
        data: { action: 'origin', instance: status.instance, epoch: status.machine.epoch },
      })
    ).ok(),
  ).toBe(true)
  await expect(modal.getByRole('alert')).toContainText('work zero changed')
  await go('Recalculate layout')
  await expect(field).toHaveValue('A1')
  await go('Insert code')
  await expect(page.locator('.design-shape image')).toHaveCount(1)
  await page.locator('.design-shape image').dblclick({ force: true })
  await expect(field).toHaveValue('A1')
  await field.fill('Nr. 8')
  await go('Apply changes')
  await expect(page.locator('.design-shape')).toHaveCount(2)
  await go('Save project')
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  const saved = await (
    await page.request.get('/api/projects/' + page.url().split('/').pop())
  ).json()
  const { objects, layers }: Design = saved.data
  expect(objects[1]).toMatchObject({ text: 'Nr. 8', width: 25, height: 25 })
  expect(layers.find((l) => l.id === objects[1].layer)!.engrave.power).toEqual(0)
  expect(objects[1].x + 12.5).toBeCloseTo(objects[0].x + objects[0].width / 2, 3)
  expect(objects[1].y + 12.5).toBeCloseTo(objects[0].y + objects[0].height / 2, 3)
})

test('The empty bed opens real creation tools and keeps all drawing tools in reach', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/workspace/new')
  const start = page.getByRole('group', { name: 'Zeichnung beginnen' })
  const dialog = page.getByRole('dialog')
  await expect(start.getByRole('button')).toHaveCount(4)
  for (const [width, height] of [
    [1440, 940],
    [1280, 720],
    [1024, 768],
    [982, 720],
    [820, 1180],
    [768, 1024],
    [740, 390],
    [540, 780],
    [475, 750],
    [375, 812],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height })
    await shot(page, 'start-' + width)
    const oneRow = async (selector: string) => {
      const centres = await page.locator(selector).evaluateAll((els) =>
        els.map((el) => {
          const { top, height } = el.getBoundingClientRect()
          return top + height / 2
        }),
      )
      expect.soft(centres, selector + ' at ' + width).toHaveLength(4)
      expect
        .soft(Math.max(...centres) - Math.min(...centres), selector + ' at ' + width)
        .toBeLessThan(5)
    }
    await oneRow('.layer-actions button')
    if (width <= 760) await oneRow('.studio-actions > .btn:not(.icon)')
    for (const [part, selector] of [
      ['actions', '.studio-start'],
      ['tools', '.drawing-tools'],
    ]) {
      const rail = page.locator(selector)
      const failures = await rail.evaluate((el) => {
        const area = el.getBoundingClientRect()
        return [...el.querySelectorAll('button')]
          .map(
            (btn) =>
              [
                btn.getAttribute('aria-label') || btn.textContent,
                btn.getBoundingClientRect(),
              ] as const,
          )
          .filter(
            ([, r]) =>
              r.x < area.x - 1 ||
              r.y < area.y - 1 ||
              r.right > area.right + 1 ||
              r.bottom > area.bottom + 1 ||
              r.width < 28 ||
              r.height < 32,
          )
          .map(([label, r]) => [label, Math.round(r.width), Math.round(r.height)])
      })
      expect.soft(failures, part + ' at ' + width).toEqual([])
    }
  }
  await scan(page)
  for (const name of [
    'Text auf der Fläche erstellen',
    'Schild oder Anhänger gestalten',
    'Dateien aus der Bibliothek einfügen',
    'QR-Code aus Text oder Link erstellen',
  ]) {
    await start.getByRole('button', { name }).click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  await start.getByRole('button', { name: 'QR-Code aus Text oder Link erstellen' }).click()
  await dialog.getByLabel('Text oder Link').fill('Test')
  await dialog.getByRole('button', { name: 'Code einfügen' }).click()
  await expect(start).toHaveCount(0)
  await expect(page.locator('.design-shape image')).toHaveCount(1)
})

test('Deleting the last preset keeps text and a way to continue at zero without restarting', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const put = await page.request.put('/api/me', {
    headers,
    data: { language: 'en', theme: 'dark' },
  })
  expect(put.ok()).toBe(true)
  const preset = await woodRecipe(page, 'Raster', 'raster', 12)
  await page.goto('/#/workspace/new')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  await go('QR code')
  const modal = page.getByRole('dialog')
  const text = 'Shelf A · 52'
  const field = modal.getByLabel('Text or link')
  await field.fill(text)
  const choice = modal.getByLabel('Image engraving preset')
  await choice.selectOption({ index: 1 })
  const insert = page.getByRole('button', { name: 'Insert code', exact: true })
  await expect(insert).toBeEnabled()
  await expect(modal).toContainText('12 %')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await shot(page, 'qr-artwork-dark')
  await scan(page)
  const remove = await page.request.delete(
    '/api/studio/materials/' + preset.id + '?revision=' + preset.revision,
    { headers },
  )
  expect(remove.ok()).toBe(true)
  await expect(modal.getByRole('alert')).toContainText('Preset changed')
  await expect(insert).toBeDisabled()
  await choice.selectOption({ index: 0 })
  await expect(field).toHaveValue(text)
  await expect(modal).toContainText('Starts at 0 %')
  await insert.click()
  await go('Objects (1)')
  await go('Edit QR code · QR code')
  await expect(field).toHaveValue(text)
  await expect(modal).toContainText('0 %')
  await go('Apply changes')
  await expect(page.locator('.design-shape image')).toHaveCount(1)
})

test('The action row fits the remaining width with a gutter and wider lettering', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/workspace/new')
  const actions = page.locator('.studio-actions')
  const commands = actions.locator(':scope > .btn:not(.icon)')
  await expect(commands).toHaveCount(4)
  // Reproduce reserved scrollbar space independently of the OS scrollbar policy.
  await page.addStyleTag({
    content:
      '.studio-actions {margin-inline-end: 18px} .studio-actions > .btn {letter-spacing: .01em}',
  })
  await page.evaluate(() => document.fonts.ready)
  for (const saved of [false, true]) {
    if (saved) {
      await page.getByRole('button', { name: 'Rechteck', exact: true }).click()
      await page.getByRole('button', { name: 'Projekt speichern', exact: true }).click()
      await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
    }
    for (const width of [320, 350, 351, 365, 366, 375, 400, 415, 456, 475, 510, 540, 640, 760]) {
      await page.setViewportSize({ width, height: 780 })
      // Wait for the responsive menu to pick up the media-query change.
      // Saved projects have an additional labelled command outside the menu.
      await expect(commands).toHaveCount(saved && width > 530 ? 5 : 4)
      const { tops, clipped } = await actions.evaluate((row) => {
        const btns = [...row.querySelectorAll<HTMLElement>(':scope > .btn:not(.icon)')]
        const edge = row.getBoundingClientRect().right
        return {
          tops: btns.map((btn) => btn.offsetTop),
          clipped: btns.some(
            (btn) =>
              btn.scrollWidth > btn.clientWidth + 1 || btn.getBoundingClientRect().right > edge + 1,
          ),
        }
      })
      const label = String(width) + (saved ? ' saved' : ' empty')
      expect.soft(new Set(tops).size, label).toBe(1)
      expect.soft(clipped, label).toBeFalsy()
    }
  }
})

test('File commands and preflight stay together at desktop widths with a saved design', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/workspace/new')
  const actions = page.locator('.studio-actions')
  const primary = actions.locator('.studio-dry .primary')
  await expect(primary).toBeVisible()
  await page.addStyleTag({
    content: '.studio-actions {margin-inline-end:18px} .studio-actions .btn {letter-spacing:.01em}',
  })
  await page.evaluate(() => document.fonts.ready)
  for (const saved of [false, true]) {
    if (saved) {
      await page.getByRole('button', { name: 'Rechteck', exact: true }).click()
      await page.getByRole('button', { name: 'Projekt speichern', exact: true }).click()
      await expect(actions.locator('.save-project-copy')).toBeVisible()
      await expect(primary).toHaveAccessibleDescription('Nur Fahrbewegungen')
    }
    for (const width of [1024, 1136, 1200, 1230, 1280, 1312, 1366, 1440, 1512, 1570, 1680]) {
      await page.setViewportSize({ width, height: 800 })
      const { count, delta, clipped } = await actions.evaluate((row) => {
        const buttons = [
          ...row.querySelectorAll<HTMLElement>('.btn:not(.icon):not(.ghost)'),
        ].filter((btn) => !!btn.clientHeight)
        const centers = buttons.map((btn) => {
          const box = btn.getBoundingClientRect()
          return box.y + box.height / 2
        })
        return {
          count: buttons.length,
          delta: Math.max(...centers) - Math.min(...centers),
          clipped: buttons.some((btn) => btn.scrollWidth > btn.clientWidth + 1),
        }
      })
      const label = String(width) + (saved ? ' saved' : ' new')
      expect.soft(count, label).toBe(saved ? 7 : 6)
      expect.soft(delta, label).toBeLessThanOrEqual(3)
      expect.soft(clipped, label).toBeFalsy()
    }
  }
})
