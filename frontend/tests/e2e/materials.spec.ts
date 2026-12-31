import { test, expect } from './isolated'
import type { Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { shot, signed, scan } from './helpers'

test('Custom 4 mm wood presets remain independent in the German library and Studio', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 1366, height: 900 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const go = async (name: string) => button(name).click()
  const cut = 'Holz · 4 mm · Schneiden',
    line = 'Holz · 4 mm · Gravieren'
  await page.goto('/#/materials')
  await go('Neues Material')
  await modal.getByLabel('Material', { exact: true }).fill('Holz')
  await modal.getByLabel('Stärke (mm)', { exact: true }).fill('4,0')
  await expect(button('Eine Vorlage speichern')).toBeDisabled()
  await modal.getByRole('checkbox', { name: /Gravieren/ }).check()
  const cutting = modal.getByRole('group', { name: 'Schnitteinstellungen' })
  const engraving = modal.getByRole('group', { name: 'Gravureinstellungen' })
  await expect(cutting.getByLabel('Leistung (%)')).toHaveValue('')
  await shot(page, 'holz-empty')
  await cutting.getByLabel('Geschwindigkeit').fill('1400')
  await cutting.getByLabel('Leistung (%)').fill('101')
  await expect(modal.getByRole('alert')).toContainText('100')
  await cutting.getByLabel('Leistung (%)').fill('13,5')
  await cutting.getByLabel('Durchgänge').fill('3')
  await cutting.getByLabel('Druckluft').check()
  await engraving.getByLabel('Einheiten').selectOption('mm/s')
  await engraving.getByLabel('Geschwindigkeit').fill('38')
  await engraving.getByLabel('Leistung (%)').fill('6')
  await expect(button('Beide Vorlagen speichern')).toBeEnabled()
  await shot(page, 'holz')
  await scan(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 'holz-mobile')
  await scan(page)
  await go('Beide Vorlagen speichern')
  await expect(modal).toHaveCount(0)
  await page.setViewportSize({ width: 1366, height: 900 })
  await expect(button('Bearbeiten · ' + cut)).toBeVisible()
  await expect(button('Bearbeiten · ' + line)).toBeVisible()
  await page.reload()
  await page.getByLabel('Suchen', { exact: true }).fill('Holz 4mm')
  await expect(page.locator('.library-line')).toHaveCount(2)
  await page.getByRole('combobox', { name: 'Alle Stärken' }).selectOption('3')
  await expect(page.locator('.library-line')).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Alle Stärken' }).selectOption('4')
  await expect(page.locator('.library-line')).toHaveCount(2)
  await shot(page, 'holz-library')
  await page.goto('/#/workspace/new')
  await page.getByRole('textbox', { name: 'Projektname' }).fill('Holz · Probeschnitt')
  await go('Material wählen')
  await modal.getByLabel('Material, Sorte oder Stärke suchen').fill('holz 4,0 mm')
  await expect(modal.getByText('Holz · 4 mm', { exact: true }).first()).toBeVisible()
  await shot(page, 'holz-pick')
  await scan(page)
  await modal.getByRole('button', { name: 'Schneiden anwenden' }).click()
  const power = page.getByLabel('Leistung (%)', { exact: true })
  await expect(power).toHaveValue('13,5')
  await expect(page.getByLabel('Durchgänge', { exact: true })).toHaveValue('3')
  await power.fill('8')
  await power.blur()
  await expect(page.getByText('Werte in dieser Kopie geändert.')).toBeVisible()
  await go('Gravieren')
  await expect(power).toHaveValue('6')
  await expect(page.getByLabel('Geschwindigkeit', { exact: true })).toHaveValue('38')
  await go('Schneiden')
  await expect(power).toHaveValue('8')
  await go('Gespeicherte Werte übernehmen')
  await expect(power).toHaveValue('13,5')
  const catalog = await (await page.request.get('/api/materials')).json()
  const entry = catalog.find((r: { name: string }) => r.name === cut)
  expect(entry.data.settings.power).toBe(13.5)
  const updated = await page.request.put('/api/materials/' + entry.id + '?revision=1', {
    headers: { 'X-OpenLaserPi': '1' },
    data: { ...entry.data, settings: { ...entry.data.settings, power: 4 } },
  })
  expect(updated.ok()).toBe(true)
  await expect(page.getByText(/Die gespeicherte Vorlage hat sich geändert/)).toBeVisible()
  await expect(power).toHaveValue('13,5')
  await go('Gespeicherte Werte übernehmen')
  await expect(power).toHaveValue('4')
  await go('Rechteck')
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{10,}/)
  await page.reload()
  await go('G-Code erzeugen')
  await expect(modal.getByLabel(/^Material/)).toHaveValue('Holz · 4 mm')
  await expect(modal.getByText(/1400 mm\/min · 4% · 3/)).toBeVisible()
  await go('G-Code speichern')
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/jobs'))
  await go('Zur Warteschlange')
  const ticket = await (await (await request).response())!.json()
  const details = await (await page.request.get('/api/jobs/' + ticket.id)).json()
  expect(details.metadata.material).toBe('Holz · 4 mm')
  expect(details.state).toBe('queued')
  expect(details.metadata.source.design.layers[0].cut.stock).toMatchObject({
    thickness: 4,
    category: 'Holz',
    revision: 2,
  })
  await go('Vorprüfung')
  await expect(button('Simulation starten')).toBeDisabled()
  await page.getByRole('checkbox', { name: /Ich bin vor Ort/ }).check()
  const started = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/jobs/' + ticket.id + '/start'),
  )
  await go('Simulation starten')
  const snapshot = await (await started).json()
  expect(snapshot.machine.state).toBe('running')
  const context = page.context()
  await page.close()
  expect(context.pages()).toHaveLength(0)
  const record = async () => await (await context.request.get('/api/jobs/' + ticket.id)).json()
  await expect.poll(async () => (await record()).state, { timeout: 30000 }).toBe('completed')
  const finished = await record()
  expect(finished.total).toBeGreaterThan(1)
  expect(finished.sent).toBe(finished.total)
  expect(finished.accepted).toBe(finished.total)
  expect(finished.executed).toBe(finished.total)
  const history = await context.newPage()
  await history.goto('/#/jobs/' + ticket.id)
  await expect(history.locator('.state.completed').first()).toBeVisible()
  await expect(history.getByText('Holz · 4 mm', { exact: true }).first()).toBeVisible()
  const process = history.locator('.job-process')
  await expect(process).toHaveCount(1)
  for (const value of [
    '1400 mm/min',
    '4 %',
    '3 Durchgänge',
    'PWM-Sollwert 40 / 1000',
    'Druckluft',
    'Quellversion 2',
  ]) {
    await expect(process).toContainText(value)
  }
  await expect(history.getByText('Bisher gelaufen · 8× Simulation')).toBeVisible()
  await expect(history.getByText('80,0 × 50,0 mm')).toBeVisible()
  await expect(history.getByText('4,0 %')).toBeVisible()
  await shot(history, 'holz-history')
  await scan(history)
  await history.setViewportSize({ width: 375, height: 812 })
  await process.scrollIntoViewIfNeeded()
  await shot(history, 'holz-history-mobile')
  await scan(history)
  await history.getByRole('button', { name: /Als neue Vorlage speichern/ }).click()
  const editor = history.getByRole('dialog', { name: 'Neue Vorlage' })
  await expect(editor.getByLabel('Stärke (mm)', { exact: true })).toHaveValue('4')
  await expect(editor.getByLabel('Geschwindigkeit', { exact: true })).toHaveValue('1400')
  await expect(editor.getByLabel('Leistung (%)', { exact: true })).toHaveValue('4')
  const newName = 'Holz 4 mm · aus Verlauf'
  await editor.getByLabel('Name', { exact: true }).fill(newName)
  await editor.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(editor).toHaveCount(0)
  const library = await (await context.request.get('/api/materials')).json()
  const byName = (name: string) => library.find((r: { name: string }) => r.name === name)
  expect(byName(cut).revision).toBe(2)
  expect(byName(newName)).toMatchObject({
    revision: 1,
    data: {
      personal: true,
      category: 'Holz',
      thickness: 4,
      source: 'Auftrag ' + ticket.id.slice(0, 12),
      status: 'untested',
      settings: {
        stock: null,
        profileId: 'simulator',
        speed: 1400,
        power: 4,
        passes: 3,
        air: true,
        operation: 'cut',
      },
    },
  })
  expect((await record()).metadata).toEqual(finished.metadata)
})

test('Material grid respects mm/s, copies a chosen cell and rejects invalid settings', async ({
  page,
}) => {
  await signed(page, 'de')
  const headers = { 'X-OpenLaserPi': '1' }
  const source = await page.request.post('/api/materials', {
    headers,
    data: {
      version: 1,
      name: 'Holz 4 mm',
      category: 'Holz',
      variant: 'Birke',
      thickness: 4,
      supplier: 'Werkstatt',
      settings: {
        operation: 'cut',
        speed: 14,
        unit: 'mm/s',
        power: 0,
        passes: 1,
        profileId: 'simulator',
      },
    },
  })
  expect(source.ok()).toBe(true)
  const original = await source.json()
  await page.goto('/#/materials')
  const modal = page.getByRole('dialog')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const number = async (name: string, value: string) => {
    const field = modal.getByLabel(name, { exact: true })
    await field.fill(value)
    await field.blur()
  }
  await go('Materialtest · Holz 4 mm')
  await expect(modal.getByLabel('Endgeschwindigkeit (mm/s)')).toHaveValue('14')
  await go('Schnittdurchgänge')
  await expect(modal.getByText('Endleistung (%)')).toHaveCount(0)
  await number('Durchgänge', '19')
  await expect(modal.getByRole('button', { name: 'Raster prüfen' })).toBeDisabled()
  await number('Durchgänge', '2')
  await number('Endgeschwindigkeit (mm/s)', '24')
  await number('Leistung (%)', '110')
  await go('Raster prüfen')
  await expect(modal.getByLabel('Leistung (%)', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  )
  await number('Leistung (%)', '0')
  await go('Raster prüfen')
  const grid = modal.getByRole('table')
  await expect(grid.getByRole('button')).toHaveCount(12)
  await grid.getByRole('button', { name: /Feld A1/ }).focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowRight')
  const cell = grid.getByRole('button', { name: /Feld B2/ })
  await expect(cell).toBeFocused()
  await expect(cell).toHaveAttribute('aria-pressed', 'true')
  await expect(modal.locator('.pattern-values')).toContainText('19 mm/s · 0 % · 3 Durchgänge')
  await shot(page, 'material-grid')
  await scan(page)
  const file = page.waitForEvent('download')
  await go('Feldwerte herunterladen')
  const csv = await readFile(await (await file).path(), 'utf8')
  expect(csv).toContain('B2,22,22,10,10,cut,19,mm/s,0,3,0,forward,')
  expect(csv.trim().split('\n')).toHaveLength(13)
  await page.setViewportSize({ width: 375, height: 790 })
  await shot(page, 'material-grid-mobile')
  await scan(page)
  await go('Feld als neue Vorlage speichern')
  await expect(modal.getByLabel('Kategorie', { exact: true })).toHaveValue('Holz')
  await expect(modal.getByRole('spinbutton', { name: 'Durchgänge' })).toHaveValue('3')
  await modal.getByLabel('Name', { exact: true }).fill('Holz 4 mm B2')
  await go('Speichern')
  await expect(modal.getByText(/Feld B2 wurde/)).toBeVisible()
  const records = await (await page.request.get('/api/materials')).json()
  const kept = records.find((r: { id: string }) => r.id === original.id)
  const copy = records.find((r: { name: string }) => r.name === 'Holz 4 mm B2')
  expect(kept.data).toEqual(original.data)
  expect(copy.data).toMatchObject({
    thickness: 4,
    variant: 'Birke',
    supplier: 'Werkstatt',
    status: 'untested',
    settings: { speed: 19, unit: 'mm/s', passes: 3, power: 0 },
  })
  expect((await (await page.request.get('/api/jobs')).json()).items).toHaveLength(0)
  await go('Testprojekt erstellen')
  await expect(page.locator('.design-shape')).toHaveCount(12)
  const design = await (
    await page.request.get('/api/projects/' + page.url().split('/').at(-1))
  ).json()
  expect(design.data.objects[5].name).toContain('B2')
  expect(design.data.objects[5].override.stock).toMatchObject({
    id: original.id,
    category: 'Holz',
    thickness: 4,
  })
  expect(design.data.objects[5].override.passes).toBe(3)
})

test('Material grid refuses a stale origin and lets an operator recheck it', async ({ page }) => {
  await signed(page)
  await page.goto('/#/materials')
  const go = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  await go('Material test')
  await go('Review grid')
  await expect(page.getByRole('button', { name: 'Create test project' })).toBeEnabled()
  const other = await page.context().newPage()
  await other.goto('/#/machine')
  await other.getByRole('button', { name: 'Set work zero' }).click()
  await expect(page.getByText('The machine or origin changed.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create test project' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save cell as new preset' })).toBeDisabled()
  await other.close()
  await go('Back')
  await go('Review grid')
  await expect(page.getByRole('button', { name: 'Create test project' })).toBeEnabled()
  expect(await (await page.request.get('/api/projects')).json()).toEqual([])
})

test('Personal wood presets and workshop favorites are independent across signed-in accounts', async ({
  page,
  browser,
  baseURL,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const guest = { name: 'Sawyer', password: randomBytes(18).toString('hex') }
  expect(
    (await page.request.post('/api/users', { headers, data: { ...guest, role: 'operator' } })).ok(),
  ).toBe(true)
  const second = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 } })
  try {
    expect((await second.request.post('/api/login', { headers, data: guest })).ok()).toBe(true)
    const visitor = await second.newPage()
    await Promise.all([page.goto('/#/materials'), visitor.goto('/#/materials')])
    const dialog = page.getByRole('dialog')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const name = 'Testing · wood 4 mm'
    const library = (p: Page) => p.getByRole('combobox', { name: 'Preset library', exact: true })
    await button('New preset').click()
    await expect(dialog.getByLabel('Preset library')).toHaveValue('personal')
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByLabel('Category', { exact: true }).fill('Wood')
    await dialog.getByLabel('Thickness (mm)', { exact: true }).fill('4')
    await dialog.getByLabel('Thickness (mm)', { exact: true }).blur()
    await dialog.getByRole('textbox', { name: 'Notes', exact: true }).fill('Check supplier batch')
    await dialog.getByLabel('Favorite', { exact: true }).check()
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await library(page).selectOption('personal')
    await visitor.getByRole('button', { name: 'Filters', exact: true }).click()
    await library(visitor).selectOption('personal')
    const local = page.locator('.library-line')
    const shared = visitor.locator('.library-line')
    await expect(local).toHaveCount(1)
    await expect(local).toContainText('Personal')
    await expect(shared).toHaveCount(0)
    await local.getByRole('button', { name: 'Duplicate' }).click()
    await dialog.getByLabel('Preset library').selectOption('workshop')
    await expect(dialog).toContainText(
      'Operators can read earlier versions and edit or delete this preset.',
    )
    await dialog.getByRole('textbox', { name: 'Notes', exact: true }).fill('Shared sample')
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await library(page).selectOption('workshop')
    await library(visitor).selectOption('workshop')
    await visitor.getByLabel('Search', { exact: true }).fill('Wood 4mm')
    await expect(shared).toHaveCount(1)
    await expect(shared).toContainText('Shared sample')
    await expect(visitor.getByText('Check supplier batch')).toHaveCount(0)
    const theirs = visitor.getByRole('button', { name: 'Favorite · ' + name, exact: true })
    await expect(theirs).toHaveAttribute('aria-pressed', 'false')
    await expect(button('Favorite · ' + name)).toHaveAttribute('aria-pressed', 'true')
    await button('Favorite · ' + name).click()
    await expect(button('Favorite · ' + name)).toHaveAttribute('aria-pressed', 'false')
    await theirs.click()
    await expect(theirs).toHaveAttribute('aria-pressed', 'true')
    await shot(visitor, 'workshop-wood')
    await scan(visitor)
    await page.reload()
    await library(page).selectOption('workshop')
    await expect(button('Favorite · ' + name)).toHaveAttribute('aria-pressed', 'false')
    await library(page).selectOption('personal')
    await expect(button('Favorite · ' + name)).toHaveAttribute('aria-pressed', 'true')
    await page.goto('/#/workspace/new')
    await button('Choose material').click()
    await dialog.locator('input[type="search"]').fill('Wood 4 mm')
    await expect(dialog.locator('.stock-list button')).toHaveCount(2)
    await expect(dialog.locator('.stock-list')).toContainText('Workshop')
    await expect(dialog.locator('.stock-list')).toContainText('Personal')
  } finally {
    await second.close()
  }
})

test('Review a legacy material collection before importing a private subset', async ({ page }) => {
  await signed(page)
  const collection = {
    version: 1,
    presets: ['cut', 'line'].map((operation) => ({
      version: 1,
      name: 'Ash ' + operation,
      category: 'Ash',
      thickness: 4,
      settings: { operation, power: 0, speed: 370, profileId: 'simulator' },
      status: 'tested',
      notes: 'Old session',
      favorite: true,
    })),
  }
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/#/materials')
  const file = page.locator('input[accept=".json"]')
  const load = () =>
    file.setInputFiles({
      name: 'wood.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(collection)),
    })
  const modal = page.getByRole('dialog')
  const count = async () => (await (await page.request.get('/api/materials')).json()).length
  await load()
  await expect(modal.getByLabel('Preset library')).toHaveValue('personal')
  await expect(modal.getByText(/Old session/)).toHaveCount(2)
  await expect(modal.getByText(/Untested/)).toHaveCount(2)
  await modal.getByRole('button', { name: 'Cancel' }).click()
  expect(await count()).toBe(2)
  await load()
  await modal.getByLabel('Select all presets').uncheck()
  await expect(modal.getByRole('button', { name: 'Import selection (0)' })).toBeDisabled()
  await modal.getByLabel('Keep favorites from file').uncheck()
  await modal.getByLabel('Ash cut').check()
  await shot(page, 'personal-import')
  await scan(page)
  await modal.getByRole('button', { name: 'Import selection (1)' }).click()
  await expect(modal).toHaveCount(0)
  await page.getByRole('button', { name: 'Filters (1)', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Preset library' })).toHaveValue('personal')
  await expect(page.locator('.library-line')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Favorite · Ash cut' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  expect(await count()).toBe(3)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const result = JSON.parse((await readFile(await (await pending).path())).toString())
  expect(result.presets).toHaveLength(1)
  expect(result.presets[0]).toMatchObject({
    name: 'Ash cut',
    personal: true,
    status: 'untested',
    notes: 'Old session',
    favorite: false,
  })
})

async function makeVersionedPreset(page: Page) {
  const headers = { 'X-OpenLaserPi': '1' }
  const resp = await page.request.post('/api/materials', {
    headers,
    data: {
      name: 'Holz 4 mm schneiden',
      category: 'Holz',
      variant: 'Pappel',
      thickness: 4,
      version: 1,
      personal: true,
      favorite: true,
      settings: {
        operation: 'cut',
        speed: 410.5,
        unit: 'mm/min',
        power: 0,
        passes: 2,
        profileId: 'simulator',
      },
    },
  })
  expect(resp.ok()).toBe(true)
  return resp.json()
}

test('Review, export and restore an earlier personal wood recipe after a local edit', async ({
  page,
}) => {
  await signed(page, 'de')
  const original = await makeVersionedPreset(page)
  const route = '/api/materials/' + original.id + '/history'
  const snapshot = async () => (await page.request.get(route)).json()
  await page.goto('/#/materials')
  const dialog = page.getByRole('dialog')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const versions = 'Vorlagenverlauf · Holz 4 mm schneiden'
  await click('Bearbeiten · Holz 4 mm schneiden')
  await dialog.getByLabel('Geschwindigkeit', { exact: true }).fill('520,5')
  await dialog.getByLabel('Durchgänge', { exact: true }).fill('3')
  await dialog.getByLabel('Notizen', { exact: true }).fill('Versuchsreihe B · nur Simulation')
  await click('Speichern')
  await expect(dialog).toHaveCount(0)
  await click(versions)
  await expect(dialog.getByRole('heading', { name: 'Geänderte Werte vergleichen' })).toBeVisible()
  const changes = dialog.locator('.version-pair')
  await expect(changes).toHaveCount(3)
  await expect(changes.first()).toContainText('520,5 mm/min')
  await expect(changes.first()).toContainText('410,5 mm/min')
  await expect(changes.nth(1)).toContainText('Durchgänge')
  const restore = dialog.getByRole('button', { name: 'Als neue Version wiederherstellen' })
  await expect(restore).toBeDisabled()
  await shot(page, 'material-versions')
  await scan(page)
  const saved = page.waitForEvent('download')
  await click('Diesen Stand als ungeprüfte persönliche Kopie herunterladen')
  const body = JSON.parse((await readFile(await (await saved).path())).toString())
  expect(body).toEqual({ version: 1, presets: [{ ...original.data, favorite: false }] })
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'material-versions-small')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await scan(page)
  await dialog.getByRole('checkbox').check()
  await restore.click()
  await expect(dialog).toHaveCount(0)
  const history = await snapshot()
  expect(history.current.revision).toBe(3)
  expect(history.current.data).toEqual(original.data)
  await click(versions)
  const picker = dialog.getByLabel('Frühere Version')
  await expect(picker.locator('option')).toHaveCount(2)
  await dialog.getByRole('checkbox').check()
  await picker.selectOption('1')
  await expect(restore).toBeDisabled()
  await expect(dialog).toContainText('Beide Versionen haben identische Werte.')
  await picker.selectOption('0')
  await click('Als persönliche Kopie bearbeiten')
  await expect(dialog).toContainText('Neue Vorlage')
  await expect(dialog.getByLabel('Geschwindigkeit', { exact: true })).toHaveValue(/520[.,]5/)
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Holz 4 mm schneiden (2)')
  await click('Speichern')
  await expect(dialog).toHaveCount(0)
  const copies = (await (await page.request.get('/api/materials')).json()).filter(
    (e: { name: string }) => e.name.startsWith('Holz'),
  )
  expect(copies).toHaveLength(2)
  const copy = copies.find((e: { id: string }) => e.id !== original.id)
  expect(copy.data).toMatchObject({
    personal: true,
    favorite: false,
    status: 'untested',
    settings: { speed: 520.5, passes: 3 },
  })
  expect((await snapshot()).current.revision).toBe(3)
})

test('A concurrent material edit invalidates an open restoration review', async ({ page }) => {
  await signed(page)
  const first = await makeVersionedPreset(page)
  const route = '/api/materials/' + first.id
  const headers = { 'X-OpenLaserPi': '1' }
  const revise = async (revision: number) =>
    expect(
      (
        await page.request.put(route + '?revision=' + revision, {
          headers,
          data: { ...first.data, notes: 'Fixture ' + revision },
        })
      ).ok(),
    ).toBe(true)
  await revise(1)
  await page.goto('/#/materials')
  await page.getByRole('button', { name: 'Preset history · Holz 4 mm schneiden' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('checkbox').check()
  const restore = dialog.getByRole('button', { name: 'Restore as a new version' })
  await expect(restore).toBeEnabled()
  await revise(2)
  await expect(dialog).toContainText('This preset changed or was removed.')
  await expect(restore).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Edit as a personal copy' })).toHaveCount(0)
  expect((await (await page.request.get(route + '/history')).json()).current.data.notes).toBe(
    'Fixture 2',
  )
})

test('Decimal drafts accept both marks and block Studio output until corrected or cancelled', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/workspace/new')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET' && /\/(projects|generate|preview|materials)$/.test(req.url()))
      requests.push(req.url())
  })
  await button('Rechteck').click()
  await button('Ebenen').click()
  await button('Schneiden').click()
  const save = button('Projekt speichern')
  const power = page.getByLabel('Leistung (%)', { exact: true })
  const pwm = page.getByRole('slider', { name: 'Angeforderte PWM' })
  const speed = page.getByLabel('Geschwindigkeit', { exact: true })
  await expect(save).toBeEnabled()
  await power.fill('16,15')
  await expect(pwm).toHaveValue('16.15')
  await expect(page.getByText('Angeforderte PWM · 162 / 1000')).toBeVisible()
  await power.blur()
  await power.fill('16,,1')
  await power.blur()
  await expect(button('G-Code erzeugen')).toBeDisabled()
  await expect(save).toBeDisabled()
  await expect(button('Als Vorlage speichern')).toBeDisabled()
  await expect(power).toHaveAttribute('aria-invalid', 'true')
  await expect(pwm).toBeDisabled()
  await expect(page.getByText('Angeforderte PWM · —')).toBeVisible()
  await speed.fill('1e3')
  await speed.blur()
  const problem = page.getByRole('button', { name: /Korrigiere das markierte Feld/ })
  await problem.click()
  await expect(power).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(power).toHaveValue('16,15')
  await expect(save).toBeDisabled()
  await problem.click()
  await expect(speed).toBeFocused()
  await speed.fill('600.25')
  await speed.press('Enter')
  await expect(speed).toHaveValue('600,25')
  await expect(save).toBeEnabled()
  await expect(problem).toHaveCount(0)
  expect(requests).toEqual([])
  await button('Als Vorlage speichern').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Holz 4 mm')
  await dialog.getByLabel('Kategorie', { exact: true }).fill('Holz')
  const value = dialog.getByLabel('Leistung (%)', { exact: true })
  await value.fill('101,1')
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(value).toBeFocused()
  expect(requests).toEqual([])
  await value.fill('0,0')
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(requests).toHaveLength(1)
  const rows = await (await page.request.get('/api/materials')).json()
  expect(rows.find((r: { name: string }) => r.name === 'Holz 4 mm').data.settings).toMatchObject({
    operation: 'cut',
    speed: 600.25,
    power: 0,
  })
  await expect(power).toHaveValue('16,15')
})

test('Material comparison leaves exported G-code and library intact', async ({ page }) => {
  await signed(page, 'de')
  const headers = { 'X-OpenLaserPi': '1' }
  const input = await page.request.post('/api/materials', {
    headers,
    data: {
      version: 1,
      name: 'Holz 4 mm schneiden',
      category: 'Holz',
      variant: 'Birke',
      personal: true,
      thickness: 4,
      notes: 'Keep private',
      settings: {
        operation: 'cut',
        speed: 14,
        unit: 'mm/s',
        power: 13.5,
        passes: 3,
        profileId: 'simulator',
      },
    },
  })
  expect(input.ok()).toBe(true)
  const preset = await input.json()
  // An original synthetic path with an untrusted export header.
  const raw = Buffer.from(
    [
      '; LightBurn 1.4.00',
      '; GRBL device profile, current position',
      '; Bounds: X30 Y20 to X42 Y31',
      'G21 G91 G0 X6 Y7',
      'M4 S60',
      '; Layer C03',
      'G1 X12 F480',
      'G1 Y11 F720 S140',
      'M5',
      'M2',
      '',
    ].join('\n'),
  )
  const file = await page.request.post('/api/files', {
    headers,
    multipart: { file: { name: 'Beispiel.gc', mimeType: 'application/octet-stream', buffer: raw } },
  })
  expect(file.ok()).toBe(true)
  const asset = await file.json()
  await page.goto('/#/files/' + asset.id)
  const modal = page.getByRole('dialog')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(modal.getByText('Export prüfen · LightBurn 1.4.00')).toBeVisible()
  await expect(modal.getByText(/Kommentar und berechnete/)).toBeVisible()
  await expect(modal.getByText('X 6 … 18 · Y 7 … 18 mm')).toBeVisible()
  const receive = page.waitForEvent('download')
  await btn('Programmbericht herunterladen').click()
  const content = JSON.parse((await readFile(await (await receive).path())).toString())
  expect(content.hash).toBe(asset.hash)
  expect(content.program.markFeed).toEqual([480, 720])
  expect(content.program.markS).toEqual([60, 140])
  expect(content.program.startDependent).toBe(true)
  expect(content).not.toHaveProperty('segments')
  await modal.getByText('Mit Materialvorlage vergleichen', { exact: true }).click()
  await modal.locator('.compare-program input[type="search"]').fill('Holz 4mm')
  const select = modal.locator('.compare-program select')
  await expect(select.locator('option')).toHaveCount(2)
  await select.selectOption({ index: 1 })
  const table = modal.locator('.reference-table')
  await expect(table).toContainText('8 – 12')
  await expect(table).toContainText('13,50 %')
  await expect(table).toContainText('3×')
  const label = modal.getByRole('textbox', { name: /^Material / })
  await expect(label).toHaveValue('')
  const scale = modal.getByLabel('S-Wert Max des Exports', { exact: true })
  await scale.fill('255')
  await expect(btn('Zur Warteschlange')).toBeDisabled()
  await expect(modal.getByRole('alert')).toContainText('Der angegebene S-Maximalwert')
  await scale.fill('1000')
  await btn('Materialnamen eintragen').click()
  await expect(label).toHaveValue(/Holz.*Birke.*4 mm/)
  await modal.getByRole('checkbox', { name: /Startpunkt und/ }).check()
  await expect(btn('Zur Warteschlange')).toBeEnabled()
  await table.scrollIntoViewIfNeeded()
  await modal.locator('.compare-program').screenshot({ path: '../.tmp/screens/compare-export.png' })
  await scan(page)
  await page.setViewportSize({ width: 375, height: 844 })
  await modal.locator('.compare-program').evaluate((e) => e.scrollIntoView({ block: 'start' }))
  expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await shot(page, 'compare-export-mobile')
  await scan(page)
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/jobs'),
  )
  await btn('Zur Warteschlange').click()
  const job = await (await created).json()
  const url = '/api/jobs/' + job.id
  await expect(page.getByText('Position festgehalten', { exact: true })).toBeVisible()
  await btn('Vorprüfung').click()
  await expect(btn('Simulation starten')).toBeDisabled()
  const meta = (await (await page.request.get(url)).json()).metadata
  expect(meta.review).toMatchObject({
    sValueMax: 1000,
    placement: { position: [0, 0, 0], offset: [0, 0, 0], profile: 'simulator' },
  })
  expect(meta.material).toMatch(/Holz.*Birke.*4 mm/)
  expect(JSON.stringify(meta)).not.toContain('Keep private')
  expect(JSON.stringify(meta)).not.toContain(preset.id)
  await page.getByRole('checkbox', { name: /Ich bin vor Ort/ }).check()
  await btn('Simulation starten').click()
  await expect
    .poll(async () => (await (await page.request.get(url)).json()).state)
    .toBe('completed')
  expect(await (await page.request.get(url + '/download')).body()).toEqual(raw)
  const entries = await (await page.request.get('/api/materials')).json()
  expect(entries.find((e: { id: string }) => e.id === preset.id).data).toEqual(preset.data)
})

test('Start a new material from a search in the library and Studio without guessing power', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.setViewportSize({ width: 375, height: 812 })
  const modal = page.getByRole('dialog')
  const create = page.getByRole('button', { name: 'Aus Suche anlegen' })
  await page.goto('/#/materials')
  await page.getByLabel('Suchen', { exact: true }).fill('Birke 3,5 mm gravieren')
  await create.click()
  await expect(modal.getByLabel('Material', { exact: true })).toHaveValue('Birke')
  await expect(modal.getByLabel('Stärke (mm)')).toHaveValue('3,5')
  await expect(modal.getByRole('checkbox', { name: /Gravieren/ })).toBeChecked()
  await expect(modal.getByLabel('Leistung (%)')).toHaveValue('')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.goto('/#/workspace/new')
  await page.getByRole('button', { name: 'Material wählen', exact: true }).click()
  await modal.getByLabel('Material, Sorte oder Stärke suchen').fill('Holz 4mm schneiden')
  await create.click()
  await expect(modal.getByLabel('Material', { exact: true })).toHaveValue('Holz')
  await expect(modal.getByLabel('Stärke (mm)')).toHaveValue('4')
  await expect(modal.getByRole('checkbox', { name: /Schneiden/ })).toBeChecked()
  await expect(modal.getByLabel('Leistung (%)')).toHaveValue('')
  await expect(modal.getByLabel('Geschwindigkeit')).toHaveValue('')
  await expect(modal.getByRole('button', { name: 'Speichern und anwenden' })).toBeDisabled()
})

test('Recover a failed library request in place without reloading the application', async ({
  page,
}) => {
  await signed(page)
  const library = '**/api/materials'
  await page.route(library, (route) => route.fulfill({ status: 503, json: { code: 'offline' } }))
  await page.goto('/#/materials')
  await expect(page.getByText('Material presets are unavailable.', { exact: false })).toBeVisible()
  await page.unroute(library)
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.locator('.library-line').first()).toBeVisible()
})

test('Switch just one process and confirm a personal preset update from Studio', async ({
  page,
}) => {
  await signed(page, 'de')
  const cut = await makeVersionedPreset(page)
  const response = await page.request.post('/api/materials', {
    headers: { 'X-OpenLaserPi': '1' },
    data: {
      ...cut.data,
      name: 'Holz 4 mm gravieren',
      settings: { ...cut.data.settings, operation: 'line', speed: 500 },
    },
  })
  expect(response.ok()).toBe(true)
  await page.goto('/#/workspace/new')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const power = page.getByLabel('Leistung (%)', { exact: true })
  await power.fill('7,5')
  await power.blur()
  await button('Material wählen').click()
  await modal.getByLabel('Material, Sorte oder Stärke suchen').fill('Pappel')
  await expect(modal.getByLabel('Beide Vorlagen laden')).not.toBeChecked()
  await button('Schneiden anwenden').click()
  await expect(power).toHaveValue('0')
  await button('Gravieren').click()
  await expect(power).toHaveValue('7,5')
  await button('Schneiden').click()
  await power.fill('2,5')
  await power.blur()
  await button('Meine Vorlage aktualisieren').click()
  await expect(modal).toContainText('2,5%')
  await expect(modal).toContainText('0%')
  await shot(page, 'personal-values')
  await page.keyboard.press('Escape')
  const entry = async () =>
    (await (await page.request.get('/api/materials')).json()).find(
      (r: { id: string }) => r.id === cut.id,
    )
  expect((await entry()).revision).toBe(1)
  await button('Meine Vorlage aktualisieren').click()
  await button('Vorlage aktualisieren').click()
  await expect(modal).toHaveCount(0)
  await expect(button('Meine Vorlage aktualisieren')).toHaveCount(0)
  expect(await entry()).toMatchObject({
    revision: 2,
    data: { favorite: true, settings: { power: 2.5, stock: null, preset: '' } },
  })
  await expect(power).toHaveValue('2,5')
  await expect(page.getByText(/Die gespeicherte Vorlage hat sich geändert/)).toHaveCount(0)
})

test('Dragging process power previews while held, commits once and supports keyboard changes', async ({
  page,
}) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await go('Rectangle')
  await go('Layers')
  const power = page.getByLabel('Power (%)', { exact: true })
  const slider = page.getByRole('slider', { name: 'Commanded PWM' })
  await expect(power).toHaveValue('0')
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + 11, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.68, y, { steps: 10 })
  await expect.poll(async () => Number(await power.inputValue())).toBeGreaterThan(55)
  await page.mouse.up()
  const entered = await power.inputValue()
  await go('Undo')
  await expect(power).toHaveValue('0')
  await go('Redo')
  await expect(power).toHaveValue(entered)
  await slider.press('ArrowLeft')
  expect(Number(await power.inputValue())).toBeLessThan(Number(entered))
  await go('Undo')
  await expect(power).toHaveValue(entered)
})
