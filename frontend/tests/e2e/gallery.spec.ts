import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, shot, scan } from './helpers'
import type { Asset } from '../../src/api/types'
import { bounds, type Design } from '../../src/features/studio/model'

const headers = { 'X-OpenLaserPi': '1' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const gallery = (page: Page) => page.getByRole('dialog')
const shapes = (page: Page) => page.locator('.design-shape')
const image = readFileSync('../examples/summit.svg')
const box = Buffer.from(
  '<svg width="50mm" height="25mm" viewBox="0 0 50 25"><rect width="50" height="25"/></svg>',
)
async function upload(page: Page, name: string, buffer = image, folder = ''): Promise<Asset> {
  const response = await page.request.post('/api/files', {
    headers,
    multipart: {
      folder,
      file: { name, buffer, mimeType: 'application/octet-stream' },
    },
  })
  expect(response.ok()).toBe(true)
  return response.json()
}
async function stored(page: Page): Promise<Design> {
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{32}$/)
  return (await (await page.request.get('/api/projects/' + page.url().split('/').at(-1))).json())
    .data
}
test('German Studio inserts a saved motif into an open project without a new upload or route change', async ({
  page,
}) => {
  await signed(page, 'de')
  const folder = 'Stempel'
  expect((await page.request.post('/api/folders', { headers, data: { name: folder } })).ok()).toBe(
    true,
  )
  const target = await upload(page, 'Bergpanorama.svg', image, folder)
  await upload(page, 'Rahmen.svg', box, folder)
  await upload(page, 'Leuchtturm.svg', readFileSync('../examples/harbor.svg'))
  await upload(page, 'Adresse.nc', Buffer.from('G21 G90\nM5\nG0 X2 Y2\n'))
  await page.goto('/#/workspace/new')
  await page.getByLabel('Projektname').fill('Meine Tafel')
  await button(page, 'Rechteck').click()
  const traffic: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (r.method() !== 'GET' || url.pathname.includes('/studio/assets/'))
      traffic.push(r.method() + ' ' + url.pathname)
  })
  await button(page, 'Aus Dateien einfügen').click()
  const dialog = gallery(page)
  await expect(dialog.getByText('Gefundene Dateien · 3')).toBeVisible()
  await expect(dialog.getByText('Adresse.nc')).toHaveCount(0)
  await expect
    .poll(() =>
      dialog
        .locator('img')
        .evaluateAll((nodes) => nodes.filter((i) => (i as HTMLImageElement).naturalWidth).length),
    )
    .toBe(3)
  await shot(page, 'gallery-de')
  await scan(page)
  await dialog.getByLabel('Ordner', { exact: true }).selectOption(folder)
  await expect(dialog.getByText('Leuchtturm.svg')).toHaveCount(0)
  await dialog.getByLabel('Suchen').fill('qwert')
  await expect(dialog.getByText('Keine passenden Motive gefunden.')).toBeVisible()
  await button(page, 'Alle Motive anzeigen').click()
  await dialog.getByLabel('Suchen').fill('BERG')
  await expect(dialog.getByText('Gefundene Dateien · 1')).toBeVisible()
  await dialog.getByText(target.name).click()
  await expect(dialog).toHaveCount(0)
  await expect(shapes(page)).toHaveCount(2)
  await expect(page).toHaveURL(/workspace\/new$/)
  await expect(page.getByLabel('Projektname')).toHaveValue('Meine Tafel')
  expect(traffic).toEqual(['GET /api/studio/assets/' + target.id])
  await button(page, 'Rückgängig').click()
  await expect(shapes(page)).toHaveCount(1)
  await button(page, 'Wiederholen').click()
  await button(page, 'Projekt speichern').click()
  const design = await stored(page)
  expect(design.objects[1]).toMatchObject({ source: target.name, width: 70, height: 57 })
  expect((await (await page.request.get('/api/files/' + target.id)).json()).revision).toBe(
    target.revision,
  )
})
test('Keep selected files across pages on a phone, arrange them together and handle cancel', async ({
  page,
}) => {
  await signed(page)
  expect(
    (await page.request.put('/api/me', { headers, data: { language: 'en', theme: 'dark' } })).ok(),
  ).toBe(true)
  for (let n = 0; n < 13; n++) await upload(page, 'Label ' + n + '.svg', n % 2 ? box : image)
  await page.setViewportSize({ width: 375, height: 780 })
  await page.goto('/#/workspace/new')
  await button(page, 'Insert from Files').click()
  const dialog = gallery(page)
  await dialog.getByRole('checkbox', { name: /Select Label 12\.svg/ }).check()
  await button(page, 'Next page').click()
  await dialog.getByText('Label 0.svg', { exact: true }).click()
  const arrange = button(page, 'Insert 2 drawings')
  await expect(arrange).toBeEnabled()
  await scan(page)
  await button(page, 'Previous page').click()
  await expect(dialog.getByRole('checkbox', { name: /Select Label 12\.svg/ })).toBeChecked()
  for (const [width, height] of [
    [1440, 940],
    [768, 900],
    [375, 780],
    [320, 640],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(arrange).toBeInViewport()
    const first = dialog.locator('img').first()
    await expect(first).toBeInViewport()
    await expect
      .poll(() => first.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)
    expect(
      await dialog.locator('.art-gallery').evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBe(true)
    await shot(page, 'gallery-dark-' + width)
  }
  await page.setViewportSize({ width: 375, height: 780 })
  await arrange.click()
  await expect(dialog).toHaveAccessibleName('Arrange files')
  await button(page, 'Insert 2 files').click()
  await expect(shapes(page)).toHaveCount(2)
  await button(page, 'Insert from Files').click()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByLabel('Project name').fill('Two logos')
  await button(page, 'Save project').click()
  const design = await stored(page)
  expect(design.objects.map((o) => o.source)).toEqual(['Label 12.svg', 'Label 0.svg'])
  const [a, b] = design.objects.map((object) => bounds([object]))
  const separation = Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY)
  expect(separation).toBeCloseTo(3)
  expect([a.width, a.height, b.width, b.height]).toEqual([70, 57, 70, 57])
})
test('A renamed second drawing cannot partly insert an old selection and retry uses its new revision', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  await button(page, 'Insert from Files').click()
  await expect(gallery(page)).toContainText('No drawings in Files yet')
  await button(page, 'Cancel').click()
  const one = await upload(page, 'First.svg')
  const two = await upload(page, 'Second.svg', box)
  await button(page, 'Insert from Files').click()
  for (const item of [one, two])
    await gallery(page)
      .getByRole('checkbox', { name: new RegExp(item.name) })
      .check()
  const change = '/api/files/' + two.id
  await page.route(
    '**/studio/assets/' + two.id + '?*',
    async (route) => {
      expect(
        (
          await page.request.put(change, {
            headers,
            data: { name: 'Updated.svg', revision: two.revision },
          })
        ).ok(),
      ).toBe(true)
      await route.continue()
    },
    { times: 1 },
  )
  await button(page, 'Insert 2 drawings').click()
  await expect(gallery(page).getByRole('alert')).toContainText('record has changed')
  await button(page, 'Cancel').click()
  await expect(shapes(page)).toHaveCount(0)
  await button(page, 'Insert from Files').click()
  await gallery(page).getByText('Updated.svg', { exact: true }).click()
  await expect(shapes(page)).toHaveCount(1)
})

test('Only explicitly pasted image files enter the drawing, observe the project title and undo together with it', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  const name = page.getByLabel('Project name')
  await expect(name).toBeVisible()
  const posted: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST') posted.push(new URL(req.url()).pathname)
  })
  const paste = (content: 'image' | 'code' | 'text', target = 'svg.design-bed') =>
    page
      .locator(target)
      .first()
      .evaluate(async (el, content) => {
        const data = new DataTransfer()
        if (content === 'code')
          data.items.add(new File(['G0 X10\n'], 'first.nc', { type: 'text/plain' }))
        else if (content === 'image') {
          const canvas = document.createElement('canvas')
          canvas.width = 16
          canvas.height = 8
          canvas.getContext('2d')!.fillRect(5, 2, 7, 5)
          const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)))
          data.items.add(new File([png], 'Seal.png', { type: 'image/png' }))
        } else {
          data.setData('text/plain', 'G21\nG90\n')
          data.setData('text/html', '<img src="https://example.invalid/x.png">')
        }
        const event = new Event('paste', { cancelable: true, bubbles: true })
        Object.defineProperty(event, 'clipboardData', { value: data })
        return !el.dispatchEvent(event)
      }, content)
  const original = await name.inputValue()
  expect(await paste('text')).toBe(false)
  expect(await paste('code')).toBe(false)
  expect(await paste('image', '.project-id input')).toBe(false)
  await button(page, 'Insert from Files').click()
  expect(await paste('image')).toBe(false)
  await button(page, 'Cancel').click()
  expect(posted).toEqual([])
  expect(await paste('image')).toBe(true)
  await expect(shapes(page)).toHaveCount(1)
  await expect(name).toHaveValue('Seal.png')
  // Pixel previews are debounced and may complete on either side of undo.
  // Wait for real rendered images and verify the import requests separately.
  await expect(page.locator('.design-shape image')).toHaveCount(1)
  expect(posted).toContain('/api/studio/pixels')
  await button(page, 'Undo').click()
  await expect(name).toHaveValue(original)
  await expect(shapes(page)).toHaveCount(0)
  await button(page, 'Redo').click()
  await name.fill('Two seals')
  await name.blur()
  expect(await paste('image')).toBe(true)
  await expect(shapes(page)).toHaveCount(2)
  await expect(name).toHaveValue('Two seals')
  await expect(page.locator('.design-shape image')).toHaveCount(2)
  expect(posted.filter((route) => route !== '/api/studio/pixels')).toEqual([
    '/api/studio/import',
    '/api/studio/import',
  ])
  await button(page, 'Save project').click()
  const design = await stored(page)
  expect(design.objects.every((o) => o.width === 60 && o.height === 30)).toBe(true)
  expect(design.objects[0].layer).not.toBe(design.objects[1].layer)
  const [a, b] = design.objects.map((object) => bounds([object]))
  expect(
    Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY),
  ).toBeGreaterThanOrEqual(1)
  expect((await (await page.request.get('/api/files')).json()).total).toBe(0)
})
