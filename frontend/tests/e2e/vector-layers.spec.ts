import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { shot, signed, scan, woodRecipe } from './helpers'
import { bounds, type Design } from '../../src/features/studio/model'

const headers = { 'X-OpenLaserPi': '1' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const input = (page: Page) => page.locator('input[accept*=".svg"]')
const assignment = (page: Page, name: string, process: string) =>
  page
    .getByRole('dialog')
    .getByRole('group', { name, exact: true })
    .getByRole('button', { name: process, exact: true })
const sample = '../examples/harbor.svg'
const shapes = (page: Page) => page.locator('.design-shape')
async function save(page: Page, label = 'Save project'): Promise<Design> {
  await button(page, label).click()
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{32}$/)
  return (await (await page.request.get('/api/projects/' + page.url().split('/').at(-1))).json())
    .data
}

test('German SVG import skips a guide, preserves the drawing and queues engraving before a cut using a saved 4 mm stock', async ({
  page,
}) => {
  await signed(page, 'de')
  const cut = await woodRecipe(page, 'Kontur', 'cut', 12.5)
  const etch = await woodRecipe(page, 'Linien', 'line', 5)
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Leuchtturm')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(new URL(r.url()).pathname)
  })
  await input(page).setInputFiles(sample)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toHaveAccessibleName('SVG-Farben zuordnen')
  await expect(dialog.locator('.sign-process.engrave')).toContainText('0 %')
  await assignment(page, '#C14C32', 'Schneiden').click()
  await assignment(page, '#6D62CF', 'Auslassen').click()
  await expect(dialog.locator('.vector-map')).toContainText('108 × 60 mm')
  await dialog.getByLabel('Gespeichertes Material').selectOption({ index: 1 })
  await expect(dialog.locator('.sign-process.cut')).toContainText('860 mm/min · 12,5 % · 2×')
  await expect(dialog.locator('.sign-process.engrave')).toContainText('1380 mm/min · 5 %')
  const insert = button(page, '2 Ebenen einfügen')
  const target = dialog.getByRole('button', { name: /#24546A.*36 Pfade/ })
  await target.click()
  await expect(dialog.locator('path.engrave.lit')).toHaveCount(1)
  await expect(dialog.locator('path.cut')).toHaveAttribute('opacity', '0.16')
  await target.click()
  await shot(page, 'harbor-de')
  await scan(page)
  for (const [width, height] of [
    [768, 900],
    [375, 800],
    [320, 670],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(insert).toBeInViewport()
    expect(
      await dialog.locator('.vector-setup').evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBe(true)
    await shot(page, 'harbor-de-' + width)
  }
  await page.setViewportSize({ width: 1440, height: 940 })
  await insert.click()
  await expect(shapes(page)).toHaveCount(2)
  await button(page, 'Rückgängig').click()
  await expect(shapes(page)).toHaveCount(0)
  await button(page, 'Wiederholen').click()
  await expect(shapes(page)).toHaveCount(2)
  expect(writes).toEqual(['/api/studio/import'])
  const design = await save(page, 'Projekt speichern')
  expect(design.layers).toMatchObject([
    { name: '#24546A', process: 'engrave', engrave: { power: 5, stock: { id: etch.id } } },
    { name: '#C14C32', process: 'cut', cut: { power: 12.5, passes: 2, stock: { id: cut.id } } },
  ])
  const { objects } = design
  expect(objects.map((o) => o.paths.length)).toEqual([36, 1])
  expect(objects[0].group).toBeTruthy()
  expect(objects[1].group).toBe(objects[0].group)
  expect(bounds(objects).width).toBeCloseTo(108)
  expect(bounds(objects).height).toBeCloseTo(60)
  await page.reload()
  await button(page, 'Auftrag prüfen').click()
  await expect(page.getByText('Vorprüfung bestanden', { exact: true })).toBeVisible()
  const path = '/api/jobs/' + page.url().split('/').pop()
  const job = await (await page.request.get(path)).json()
  expect(job.state).toBe('queued')
  expect(job.metadata.source.design.objects).toEqual(objects)
  const code = await (await page.request.get(path + '/download')).text()
  expect(code).toMatch(/OLP-LAYER 1 [\s\S]* S50[\s\S]*OLP-LAYER 2 [\s\S]* S125/)
  expect(code).not.toContain('OLP-LAYER 3')
})
test('DXF needs an explicit unit and imports as named groups or one neutral object with no partial edits on cancel', async ({
  page,
}) => {
  await signed(page)
  expect(
    (await page.request.put('/api/me', { headers, data: { language: 'en', theme: 'dark' } })).ok(),
  ).toBe(true)
  await page.goto('/#/workspace/new')
  const drawing =
    '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nFold\n10\n0\n20\n0\n11\n2\n21\n1\n0\nCIRCLE\n8\nHoles\n10\n1\n20\n0.25\n40\n0.1\n0\nENDSEC\n0\nEOF\n'
  const upload = async () => {
    await input(page).setInputFiles({
      name: 'Bracket.dxf',
      mimeType: 'application/dxf',
      buffer: Buffer.from(drawing),
    })
    await button(page, 'in').click()
    await expect(page.getByRole('dialog')).toHaveAccessibleName('Assign DXF layers')
  }
  await upload()
  await assignment(page, 'Holes', 'Cut').click()
  await expect(page.getByRole('dialog')).toContainText('50.8 × 25.4 mm')
  await shot(page, 'layers-dxf')
  await scan(page)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(shapes(page)).toHaveCount(0)
  await upload()
  await assignment(page, 'Holes', 'Skip').click()
  await assignment(page, 'Fold', 'Skip').click()
  await expect(button(page, 'Insert layer')).toBeDisabled()
  await button(page, 'One object').click()
  await button(page, 'Insert layer').click()
  await page.getByLabel('Project name').fill('Bracket')
  const saved = await save(page)
  expect(saved.objects).toHaveLength(1)
  expect(saved.objects[0].paths).toHaveLength(2)
  expect(saved.layers).toMatchObject([{ process: 'engrave', engrave: { power: 0 } }])
})
test('Opening a library design keeps the source unchanged and rechecks placement on a new work zero', async ({
  page,
}) => {
  await signed(page)
  const source =
    '<svg width="800mm" height="20mm" viewBox="0 0 800 20"><path d="M0 0H800"/><path stroke="red" d="M10 15H20"/></svg>'
  const item = await (
    await page.request.post('/api/files', {
      headers,
      multipart: {
        file: { name: 'rail.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(source) },
      },
    })
  ).json()
  const open = async () => page.goto('/#/workspace/asset/' + item.id)
  await open()
  const reduce = page.getByLabel(/Reduce to 50 %/)
  await expect(reduce).toBeVisible()
  await button(page, 'Cancel').click()
  await expect(page).toHaveURL(/#\/files$/)
  await open()
  const insert = button(page, 'Insert 2 layers')
  await expect(insert).toBeDisabled()
  await reduce.check()
  await assignment(page, '#FF0000', 'Cut').click()
  await expect(insert).toBeDisabled()
  await reduce.check()
  const status = await (await page.request.get('/api/status')).json()
  expect(status.machine.simulation).toBe(true)
  expect(
    (
      await page.request.post('/api/machine/control', {
        headers,
        data: { instance: status.instance, epoch: status.machine.epoch, action: 'origin' },
      })
    ).ok(),
  ).toBe(true)
  await button(page, 'Recalculate layout').click()
  await expect(assignment(page, '#FF0000', 'Cut')).toHaveAttribute('aria-pressed', 'true')
  await expect(insert).toBeDisabled()
  await reduce.check()
  await insert.click()
  const design = await save(page)
  expect(bounds(design.objects).width).toBeCloseTo(400)
  expect(await (await page.request.get('/api/files/' + item.id + '/download')).text()).toBe(source)
})
