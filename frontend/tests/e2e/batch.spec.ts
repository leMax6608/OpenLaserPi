import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, shot, scan } from './helpers'
import type { Design } from '../../src/features/studio/model'
import { bounds } from '../../src/features/studio/model'

const svg = (width = 38, height = 28) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="' +
  width +
  'mm" height="' +
  height +
  'mm" viewBox="0 0 ' +
  width +
  ' ' +
  height +
  '"><rect width="' +
  width +
  '" height="' +
  height +
  '" fill="none" stroke="black"/></svg>'
const picture = (name: string, width?: number, height?: number) => ({
  name,
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(svg(width, height)),
})
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const drawings = (page: Page) => page.locator('input[accept*=".svg"]')
const shapes = (page: Page) => page.locator('svg.design-bed [data-object]')
async function placed(page: Page): Promise<Design> {
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{32}$/)
  return (await (await page.request.get('/api/projects/' + page.url().split('/').at(-1))).json())
    .data
}

test('Arrange SVG, a unit-less DXF and a bitmap with a German decimal gap in one undo step', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/workspace/new')
  const go = (name: string) => button(page, name).click()
  await page.getByLabel('Projektname').fill('Schlüsselanhänger')
  await go('Rechteck')
  const bitmap = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 42
    canvas.height = 21
    canvas.getContext('2d')!.fillRect(4, 4, 30, 16)
    return canvas.toDataURL()
  })
  const dxf =
    '0\nSECTION\n2\nENTITIES\n0\nLWPOLYLINE\n90\n3\n70\n1\n10\n0\n20\n0\n10\n2\n20\n0\n10\n1\n20\n1\n0\nENDSEC\n0\nEOF\n'
  await drawings(page).setInputFiles([
    picture('Birke.svg', 38, 28),
    { name: 'Dreieck.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxf) },
    {
      name: 'Logo.png',
      mimeType: 'image/png',
      buffer: Buffer.from(bitmap.split(',')[1], 'base64'),
    },
  ])
  const modal = page.getByRole('dialog', { name: 'Motive anordnen' })
  await expect(modal.getByText('Dreieck.dxf', { exact: true })).toBeVisible()
  await go('in')
  await expect(modal.getByText('50,8 × 25,4 mm')).toBeVisible()
  await modal.getByLabel('Spalten').selectOption('2')
  const gap = modal.getByLabel('Abstand (mm)')
  await gap.fill('-3')
  await expect(button(page, '3 Motive einfügen')).toBeDisabled()
  await gap.fill('3,5')
  await expect(modal.getByRole('checkbox')).not.toBeChecked()
  await expect(shapes(page)).toHaveCount(1)
  await shot(page, 'batch-1440-de')
  await scan(page)
  const map = modal.locator('.batch-map')
  await expect(map.locator('image')).toHaveCount(1)
  const detail = await map.getAttribute('viewBox')
  await go('Arbeitsfläche zeigen')
  await expect(map).not.toHaveAttribute('viewBox', detail!)
  await go('Motive vergrößern')
  await expect(map).toHaveAttribute('viewBox', detail!)
  for (const width of [768, 375, 320]) {
    await page.setViewportSize({ width, height: 760 })
    await shot(page, 'batch-' + width + '-de')
    expect(await modal.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
    expect(
      await modal.locator('.batch-layout').evaluate((d) => d.scrollWidth - d.clientWidth),
    ).toBeLessThanOrEqual(1)
  }
  await scan(page)
  await go('3 Motive einfügen')
  await expect(shapes(page)).toHaveCount(4)
  await go('Rückgängig')
  await expect(shapes(page)).toHaveCount(1)
  await go('Wiederholen')
  await expect(shapes(page)).toHaveCount(4)
  await go('Projekt speichern')
  const p = await placed(page)
  expect(p.objects.map((o) => o.source)).toEqual(['', 'Birke.svg', 'Dreieck.dxf', 'Logo.png'])
  expect(p.objects.map((o) => o.width)).toEqual([80, 38, 50.8, 60])
  const regions = p.objects.map((o) => bounds([o]))
  for (const [index, b] of regions.entries()) {
    for (const a of regions.slice(0, index))
      expect(
        Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY),
      ).toBeGreaterThanOrEqual(3.49999)
  }
  expect(p.layers.find((l) => l.id === p.objects.at(-1)!.layer)?.engrave).toMatchObject({
    operation: 'raster',
    power: 0,
  })
  expect(p.objects[1].layer).toBe(p.objects[2].layer)
  expect(p.objects[1].layer).not.toBe(p.objects[0].layer)
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
})

test('Drop requires an explicit size change and opt-in for reusing a powered layer', async ({
  page,
}) => {
  await signed(page)
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/')) requests.push(new URL(r.url()).pathname)
  })
  await page.goto('/#/workspace/new')
  await page.getByLabel('Project name').fill('Postcards')
  await button(page, 'Cut').click()
  const power = page.getByLabel('Power (%)')
  await power.fill('17.5')
  await power.blur()
  const data = await page.evaluateHandle(
    (body) => {
      const files = new DataTransfer()
      for (const name of ['front.svg', 'back.svg'])
        files.items.add(new File([body], name, { type: 'image/svg+xml' }))
      return files
    },
    svg(480, 256),
  )
  const bed = page.locator('svg.design-bed')
  await bed.dispatchEvent('dragover', { dataTransfer: data })
  await bed.dispatchEvent('drop', { dataTransfer: data })
  await data.dispose()
  const dialog = page.getByRole('dialog', { name: 'Arrange files' })
  const apply = button(page, 'Insert 2 files')
  const scale = dialog.getByRole('checkbox', { name: /Reduce all designs/ })
  const same = dialog.getByRole('checkbox', { name: /Use layer/ })
  await expect(same).not.toBeChecked()
  await expect(scale).not.toBeChecked()
  await expect(apply).toBeDisabled()
  await scale.check()
  await expect(apply).toBeEnabled()
  await dialog.getByLabel('Columns').selectOption('2')
  await expect(scale).not.toBeChecked()
  await expect(apply).toBeDisabled()
  await scale.check()
  await same.check()
  await expect(dialog).toContainText('17.5 %')
  await shot(page, 'batch-scale-en')
  await scan(page)
  await apply.click()
  await expect(shapes(page)).toHaveCount(2)
  await button(page, 'Save project').click()
  const record = await placed(page)
  expect(record.objects[0].width).toBeLessThan(200)
  expect(record.objects[1].height).toBeCloseTo(record.objects[0].width * (256 / 480))
  expect(record.layers).toHaveLength(1)
  expect(record.layers[0]).toMatchObject({ process: 'cut', cut: { power: 17.5 } })
  expect(requests.filter((r) => r === '/api/studio/import')).toHaveLength(2)
  expect(requests.some((r) => r.startsWith('/api/machine/') || r.startsWith('/api/jobs'))).toBe(
    false,
  )
})

test('Failed batches and mixed programs stay out of the design, file store and queue', async ({
  page,
}) => {
  await signed(page)
  const imported: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/studio/import')) imported.push(r.method())
  })
  await page.goto('/#/workspace/new')
  await button(page, 'Rectangle').click()
  const input = drawings(page)
  for (const name of ['run.NC', 'cut.gcode', 'part.pdf', 'drawing.openlaserpi.json', 'logo.txt']) {
    await input.setInputFiles([picture('valid.svg'), picture(name)])
    await expect(page.getByRole('alert')).toContainText(
      'Open a project, PDF or G-code file separately.',
    )
  }
  await input.setInputFiles(Array.from({ length: 13 }, (_, i) => picture(i + '.svg')))
  await expect(page.getByRole('alert')).toContainText(/up to 12 designs/)
  expect(imported).toEqual([])
  await input.setInputFiles([
    picture('valid.svg'),
    {
      name: 'invalid.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>bad()</script></svg>'),
    },
    picture('after.svg'),
  ])
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('alert')).toContainText('Your drawing is unchanged.')
  await expect(page.getByText('Choose up to 12 designs at a time.')).toHaveCount(0)
  await expect(modal.getByText('invalid.svg')).toBeVisible()
  expect(imported).toEqual(['POST', 'POST'])
  await button(page, 'Cancel').click()
  await expect(shapes(page)).toHaveCount(1)
  expect((await (await page.request.get('/api/files')).json()).total).toBe(0)
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
  await button(page, 'Undo').click()
  await expect(shapes(page)).toHaveCount(0)
})

test('Changing the work zero while arranging requires a new layout, without inserting anything', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  await button(page, 'Rectangle').click()
  const modal = page.getByRole('dialog', { name: 'Arrange files' })
  await drawings(page).setInputFiles([picture('A.svg'), picture('B.svg')])
  await expect(button(page, 'Insert 2 files')).toBeEnabled()
  const status = await (await page.request.get('/api/status')).json()
  expect(status.machine.simulation).toBe(true)
  expect(
    (
      await page.request.post('/api/machine/control', {
        headers: { 'X-OpenLaserPi': '1' },
        data: { instance: status.instance, epoch: status.machine.epoch, action: 'origin' },
      })
    ).ok(),
  ).toBe(true)
  await expect(modal.getByRole('alert')).toContainText('Machine state changed')
  await expect(button(page, 'Insert 2 files')).toHaveCount(0)
  await button(page, 'Cancel').click()
  await expect(shapes(page)).toHaveCount(1)
  await button(page, 'Undo').click()
  await expect(shapes(page)).toHaveCount(0)
})
