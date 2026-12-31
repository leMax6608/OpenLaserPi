import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { test, expect } from './isolated'
import { password, scan, shot, signed } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function sample(page: Page) {
  return (await page.request.get('/api/studio/example')).json()
}
async function save(page: Page, data: unknown) {
  const result = await page.request.post('/api/projects', { headers, data })
  expect(result.ok()).toBe(true)
  return result.json()
}
async function gallery(page: Page) {
  const example = await sample(page)
  const shape = { id: 'art', x: 10, y: 10, name: 'Motif', layer: 'dial' }
  for (const [name, file] of [
    ['Bergpanorama', 'summit'],
    ['Hafen · Birke 4 mm', 'harbor'],
  ]) {
    const result = await page.request.post('/api/studio/import', {
      headers,
      multipart: {
        file: {
          name: file + '.svg',
          mimeType: 'image/svg+xml',
          buffer: readFileSync('../examples/' + file + '.svg'),
        },
      },
    })
    expect(result.ok()).toBe(true)
    const drawing = await result.json()
    await save(page, { ...example, name, objects: [{ ...shape, ...drawing }] })
  }
  const text = 'Werkstatt'
  const { paths, ratio } = await (
    await page.request.post('/api/studio/text', { headers, data: { text } })
  ).json()
  await save(page, {
    ...example,
    name: 'Türschild',
    objects: [
      { ...shape, kind: 'text', paths, text, x: 31, y: 21, width: 10 * ratio, height: 10 },
      {
        ...shape,
        kind: 'rect',
        id: 'frame',
        name: 'Frame',
        layer: 'edge',
        width: 32 + 10 * ratio,
        height: 32,
      },
      {
        ...shape,
        kind: 'ellipse',
        id: 'hole',
        name: 'Hole',
        layer: 'edge',
        x: 16,
        y: 24,
        width: 4,
        height: 4,
      },
    ],
  })
  const compass = await save(page, { ...example, name: 'Windrose' })
  return compass.id
}

test('Identify real saved drawings, switch by keyboard and recover two unsaved drawings without writing jobs', async ({
  page,
}) => {
  await signed(page, 'de')
  const compass = await gallery(page)
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') writes.push(new URL(r.url()).pathname)
  })
  await page.setViewportSize({ width: 1420, height: 840 })
  await page.goto('/#/projects')
  const images = page.locator('.project-cover img')
  await expect(images).toHaveCount(4)
  await expect
    .poll(() =>
      images.evaluateAll((list) =>
        list.every((img) => (img as HTMLImageElement).naturalWidth === 216),
      ),
    )
    .toBe(true)
  await shot(page, 'projects-de')
  await scan(page)
  await button(page, 'Windrose').click()
  const title = page.getByLabel('Projektname')
  await expect(title).toHaveValue('Windrose')
  await expect(page).toHaveURL(new RegExp('workspace/' + compass + '$'))
  await page.keyboard.press('Control+o')
  const dialog = page.getByRole('dialog', { name: 'Projekt öffnen' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('searchbox')).toBeFocused()
  await expect(button(page, 'Windrose')).toBeDisabled()
  await expect(images).toHaveCount(4)
  await expect
    .poll(() =>
      images.evaluateAll((list) =>
        list.every((img) => (img as HTMLImageElement).naturalWidth === 216),
      ),
    )
    .toBe(true)
  await shot(page, 'open-project-de')
  await scan(page)
  await dialog.getByRole('searchbox').fill('hafen')
  await expect(dialog.locator('article')).toHaveCount(1)
  await dialog.getByRole('searchbox').press('Enter')
  await expect(title).toHaveValue('Hafen · Birke 4 mm')
  await title.fill('Entwurf · Hafen')
  await button(page, 'Projekt öffnen').click()
  await button(page, 'Neues Projekt').click()
  await expect(title).not.toHaveValue('Entwurf · Hafen')
  await title.fill('Lesezeichen')
  await button(page, 'Rechteck').click()
  await button(page, 'Projekt öffnen').click()
  await button(page, 'Entwurf · Hafen').click()
  await expect(title).toHaveValue('Entwurf · Hafen')
  await button(page, 'Projekt öffnen').click()
  await button(page, 'Lesezeichen').click()
  await expect(title).toHaveValue('Lesezeichen')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await button(page, 'Projekt öffnen').click()
  await button(page, 'Projekte verwalten').click()
  await expect(page.getByRole('heading', { name: 'Projekte', exact: true })).toBeVisible()
  expect(writes).toEqual([])
})

test('The project shelf fits a phone, landscape and tablet and keeps the selected machine', async ({
  page,
}) => {
  await signed(page, 'de')
  const key = await gallery(page)
  await save(page, { ...(await sample(page)), name: 'Sondermaß', machineId: 'different' })
  await page.goto('/#/workspace/' + key)
  await expect(page.getByLabel('Projektname')).toHaveValue('Windrose')
  await button(page, 'Projekt öffnen').click()
  const dialog = page.getByRole('dialog')
  const toggle = dialog.getByRole('checkbox', { name: 'Nur aktuelles Profil' })
  await expect(toggle).toBeVisible()
  for (const [width, height] of [
    [320, 680],
    [375, 780],
    [844, 390],
    [768, 1024],
  ]) {
    await page.setViewportSize({ width, height })
    await shot(page, 'open-project-' + width)
    for (const selector of ['dialog', '.project-picker', '.project-shelf', '.project-picks']) {
      expect(
        await page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth),
        selector,
      ).toBeLessThanOrEqual(1)
    }
  }
  await toggle.check()
  await expect(button(page, 'Sondermaß')).toHaveCount(0)
  await toggle.uncheck()
  await button(page, 'Sondermaß').click()
  await expect(page.getByLabel('Projektname')).toHaveValue('Sondermaß')
  await expect(page.getByRole('button', { name: 'G-Code erzeugen' })).toBeDisabled()
  expect((await (await page.request.get('/api/status')).json()).machine.profileId).toBe('simulator')
  await page.goto('/#/projects')
  await expect(button(page, 'Sondermaß')).toBeVisible()
  for (const [width, height] of [
    [320, 680],
    [375, 780],
    [844, 390],
    [768, 1024],
  ]) {
    await page.setViewportSize({ width, height })
    await shot(page, 'projects-' + width)
  }
})

test('Monitors can identify and read drawings without local drafts or editing actions', async ({
  page,
}) => {
  await signed(page)
  const user = { name: 'GalleryReader', password }
  expect(
    (await page.request.post('/api/users', { headers, data: { ...user, role: 'monitor' } })).ok(),
  ).toBe(true)
  await save(page, await sample(page))
  await page.goto('/#/workspace/new')
  await page.getByLabel('Project name').fill('Private tab draft')
  await button(page, 'Rectangle').click()
  expect((await page.request.post('/api/login', { headers, data: user })).ok()).toBe(true)
  await page.goto('/#/projects')
  await page.reload()
  await expect(button(page, 'Compass rose')).toBeVisible()
  await expect(button(page, 'New project')).toHaveCount(0)
  await expect(page.getByText('Private tab draft')).toHaveCount(0)
  await expect(page.locator('.project-actions .btn')).toHaveCount(2)
  await button(page, 'Tags and programs · Compass rose').click()
  const links = page.getByRole('dialog')
  await expect(links.getByRole('textbox')).toBeDisabled()
  await expect(links.getByRole('checkbox')).toBeDisabled()
  await expect(links.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.project-cover img')).toBeVisible()
  await button(page, 'Compass rose').click()
  await expect(page.getByLabel('Project name')).toBeDisabled()
  await button(page, 'Open project').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Private tab draft')).toHaveCount(0)
  await expect(button(page, 'New project')).toHaveCount(0)
  await expect(button(page, 'Compass rose')).toBeDisabled()
  await button(page, 'Manage projects').click()
  await expect(page).toHaveURL(/#\/projects$/)
})

test('Keep the only in-memory drawing if this tab cannot store the current version', async ({
  page,
}) => {
  await signed(page)
  await save(page, await sample(page))
  await page.goto('/#/workspace/new')
  const name = page.getByLabel('Project name')
  await name.fill('Before')
  await button(page, 'Rectangle').click()
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('studio.')) throw new DOMException('Full', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await name.fill('My latest changes')
  await button(page, 'Open project').click()
  await button(page, 'Compass rose').click()
  await expect(page.getByText(/Save this project before opening another one/)).toBeVisible()
  await expect(name).toHaveValue('My latest changes')
  await page.getByRole('link', { name: 'Projects', exact: true }).click()
  await button(page, 'Compass rose').click()
  await expect(button(page, 'Back to my drawing')).toBeVisible()
  await button(page, 'Back to my drawing').click()
  await expect(name).toHaveValue('My latest changes')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await button(page, 'Save project').click()
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  await button(page, 'Open project').click()
  await button(page, 'Compass rose').click()
  await expect(name).toHaveValue('Compass rose')
  expect(
    (await (await page.request.get('/api/projects')).json()).map((p: { name: string }) => p.name),
  ).toContain('My latest changes')
})

test('Rename, duplicate, save a copy and keep a newer version from another editor', async ({
  page,
}) => {
  await signed(page)
  const data = await sample(page)
  const entry = await save(page, data)
  const path = '/api/projects/' + entry.id
  await page.goto('/#/projects')
  await button(page, 'Rename project · Compass rose').click()
  const modal = page.getByRole('dialog', { name: 'Rename project' })
  const name = modal.getByLabel('Project name')
  await expect(name).toBeFocused()
  await name.fill('Bad/name')
  await expect(button(page, 'Save')).toBeDisabled()
  await name.fill('Badge')
  await name.press('Enter')
  await expect(modal).toHaveCount(0)
  await expect(button(page, 'Badge')).toBeVisible()
  await expect(page.locator('.project-cover img')).toHaveAttribute('src', /revision=2$/)
  const after = (await (await page.request.get(path)).json()).data
  expect(after).toEqual({ ...entry.data, name: 'Badge' })
  await button(page, 'Duplicate · Badge').click()
  await button(page, 'Duplicate · Badge (2)').click()
  await expect(button(page, 'Badge (3)')).toBeVisible()
  await button(page, 'Rename project · Badge').click()
  await name.fill('My edit')
  expect(
    (
      await page.request.put(path + '?revision=2', {
        headers,
        data: { ...data, name: 'New version' },
      })
    ).ok(),
  ).toBe(true)
  await expect(modal.getByRole('alert')).toContainText('updated in another window')
  await expect(button(page, 'Save')).toBeDisabled()
  await button(page, 'Cancel').click()
  await expect(button(page, 'New version')).toBeVisible()
  await button(page, 'Badge (2)').click()
  await button(page, 'Save a copy').click()
  await expect(page.getByLabel('Project name')).toHaveValue('Badge (4)')
  expect((await (await page.request.get(path)).json()).data.name).toBe('New version')
  const projects = await (await page.request.get('/api/projects')).json()
  expect(projects).toHaveLength(4)
})

test('Bound the gallery, search with the keyboard, show unavailable art and recover a failed request in dark mode', async ({
  page,
}) => {
  await signed(page)
  expect(
    (await page.request.put('/api/me', { headers, data: { language: 'en', theme: 'dark' } })).ok(),
  ).toBe(true)
  const data = await sample(page)
  for (let n = 1; n <= 13; n++) {
    await save(page, {
      ...data,
      name: 'Item ' + n,
      objects: n === 12 ? [] : data.objects,
      layers:
        n === 13 ? data.layers.map((item: object) => ({ ...item, visible: false })) : data.layers,
    })
  }
  await page.route(
    '**/api/projects',
    (route) => route.fulfill({ status: 503, json: { code: 'maintenance' } }),
    { times: 1 },
  )
  await page.goto('/#/projects')
  await button(page, 'Try again').click()
  const grid = page.locator('.project-grid')
  await expect(grid.locator('article')).toHaveCount(12)
  await expect(grid.getByText('No preview')).toBeVisible()
  await expect(grid.getByText('Empty drawing')).toBeVisible()
  await button(page, 'Next page').click()
  await expect(grid.locator('article')).toHaveCount(1)
  await expect(button(page, 'Item 1')).toBeVisible()
  await button(page, 'Previous page').click()
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('name')
  await expect(grid.locator('article').first()).toContainText('Item 1')
  const search = page.getByRole('searchbox')
  await search.fill('Absent')
  await expect(button(page, 'Show all projects')).toBeVisible()
  await button(page, 'Show all projects').click()
  await search.fill('Item 1')
  await expect(grid.locator('article')).toHaveCount(5)
  await search.press('Enter')
  await expect(page).toHaveURL(/#\/projects$/)
  await search.press('ArrowDown')
  await expect(button(page, 'Item 1')).toBeFocused()
  await shot(page, 'projects-dark')
  await scan(page)
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Project name')).toHaveValue('Item 1')
  await button(page, 'Open project').click()
  await expect(page.getByRole('dialog').locator('article')).toHaveCount(12)
  await scan(page)
  await page.keyboard.press('Escape')
  await expect(button(page, 'Open project')).toBeFocused()
})

test('Copy an actual drawing to a new phone project at zero power, undo, save and clear', async ({
  page,
}) => {
  await signed(page, 'de')
  const sampleData = await sample(page)
  const original = await save(page, { ...sampleData, name: 'Windrose' })
  await page.goto('/#/workspace/' + original.id)
  const shapes = page.locator('[data-object]')
  await expect(shapes).toHaveCount(original.data.objects.length)
  await page.keyboard.press('Control+a')
  await page.setViewportSize({ width: 360, height: 800 })
  await button(page, 'Auswahl kopieren').click()
  await expect(button(page, 'Einfügen')).toBeInViewport()
  await button(page, 'Projekt öffnen').click()
  await button(page, 'Neues Projekt').click()
  await expect(shapes).toHaveCount(0)
  await expect(page.getByText('Neue Ebenen mit 0 % Leistung')).toBeVisible()
  await shot(page, 'paste-project-de')
  await button(page, 'Einfügen').click()
  await expect(shapes).toHaveCount(original.data.objects.length)
  await button(page, 'Rückgängig').click()
  await expect(shapes).toHaveCount(0)
  await button(page, 'Wiederholen').click()
  await expect(shapes).toHaveCount(original.data.objects.length)
  await button(page, 'Studio-Zwischenablage leeren').click()
  await expect(button(page, 'Einfügen')).toHaveCount(0)
  await page.getByLabel('Projektname', { exact: true }).fill('Deckel')
  const created = page.waitForResponse(
    (r) => r.url().endsWith('/api/projects') && r.request().method() === 'POST',
  )
  await button(page, 'Projekt speichern').click()
  const { data } = await (await created).json()
  expect(data.objects).toHaveLength(original.data.objects.length)
  for (const layer of data.layers) {
    expect(layer.cut.power).toBe(0)
    expect(layer.engrave.power).toBe(0)
  }
  for (const o of data.objects) expect(o.override).toBeNull()
  await scan(page)
})
