import { test, expect } from './isolated'
import { signed, scan, shot } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }
test('Leave a job for the same unsaved drawing without carrying forward a preflight or creating an extra job', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const dialogs: string[] = []
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message())
    await dialog.dismiss()
  })
  await page.goto('/#/workspace/new')
  const name = page.getByLabel('Projektname')
  await name.fill('Gepäckschild')
  await go('Rechteck')
  const width = page.getByLabel('Breite', { exact: true })
  await width.fill('51,5')
  await width.press('Enter')
  await page.getByLabel('Leistung (%)').fill('4')
  await page.getByLabel('Leistung (%)').press('Enter')
  await go('G-Code erzeugen')
  await go('Auftrag vorbereiten')
  await expect(page.getByText(/Vorprüfung bestanden/)).toBeVisible()
  const job = page.url()
  await page.getByRole('checkbox', { name: /Ich bin vor Ort/ }).check()
  await go('Zurück zum Entwurf')
  await expect(name).toHaveValue('Gepäckschild')
  await expect(width).toHaveValue('51,5')
  await expect(page.getByLabel('Leistung (%)')).toHaveValue('4')
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toBeEnabled()
  await page.getByRole('link', { name: 'Maschine', exact: true }).click()
  await page.getByRole('link', { name: 'Studio', exact: true }).click()
  await expect(width).toHaveValue('51,5')
  await page.goto(job)
  await expect(page.getByRole('button', { name: 'Vorprüfung', exact: true })).toBeEnabled()
  await expect(page.getByRole('checkbox', { name: /Ich bin vor Ort/ })).toHaveCount(0)
  expect((await (await page.request.get('/api/jobs')).json()).stats.queued).toBe(1)
  expect(await (await page.request.get('/api/projects')).json()).toEqual([])
  expect(dialogs).toEqual([])
})

test('Independent drafts remain in this tab, discard is explicit, and the saved record reopens after a page switch', async ({
  page,
}) => {
  await signed(page)
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const link = (name: string) => page.getByRole('link', { name, exact: true }).click()
  await page.goto('/#/projects')
  const name = page.getByLabel('Project name')
  for (const item of ['Tag', 'Plate']) {
    await go('New project')
    await name.click()
    await name.pressSequentially(item)
    await expect(name).toHaveValue(item)
    await go('Rectangle')
    await link('Projects')
    await expect(page.getByRole('button', { name: item, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: 'Continue editing' })).toHaveCount(2)
  await shot(page, 'tab-drafts')
  await scan(page)
  await go('Tag')
  await expect(name).toHaveValue('Tag')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await page.reload()
  await expect(name).toHaveValue('Tag')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await go('Save project')
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  const saved = page.url()
  await link('Overview')
  await link('Studio')
  await expect(page).toHaveURL(saved)
  await link('Projects')
  await expect(page.getByRole('button', { name: 'Continue editing' })).toHaveCount(1)
  await go('Discard draft · Plate')
  await go('Cancel')
  await go('Discard draft · Plate')
  await go('Discard draft')
  await expect(page.getByText('Drafts in this tab', { exact: true })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Tag', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Plate', exact: true })).toHaveCount(0)
  expect(await (await page.request.get('/api/projects')).json()).toHaveLength(1)
})

for (const remove of [false, true])
  test(
    'A ' +
      (remove ? 'deleted' : 'concurrently changed') +
      ' project can only receive the tab draft as a copy',
    async ({ page }) => {
      await signed(page)
      const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
      const name = page.getByLabel('Project name')
      await page.goto('/#/workspace')
      await name.fill('Original')
      await go('Rectangle')
      await go('Save project')
      await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
      const key = page.url().split('/').at(-1)
      await name.fill('My local draft')
      await go('Ellipse')
      await page.getByRole('link', { name: 'Overview' }).click()
      const source = await (await page.request.get('/api/projects/' + key)).json()
      const response = remove
        ? await page.request.delete('/api/studio/projects/' + key + '?revision=1', { headers })
        : await page.request.put('/api/projects/' + key + '?revision=1', {
            headers,
            data: { ...source.data, name: 'Other operator' },
          })
      expect(response.ok()).toBe(true)
      await page.getByRole('link', { name: 'Studio' }).click()
      await expect(page.getByText(/The original changed or was removed/)).toBeVisible()
      await expect(name).toHaveValue('My local draft')
      await expect(page.locator('.design-shape')).toHaveCount(2)
      await go('Save project')
      await expect.poll(() => page.url().split('/').at(-1)).not.toBe(key)
      const projects = await (await page.request.get('/api/projects')).json()
      expect(projects.map((r: { name: string }) => r.name).sort()).toEqual(
        remove ? ['My local draft'] : ['My local draft', 'Other operator'],
      )
    },
  )

test('A conflict during save detaches the dirty design and waits for a new explicit save', async ({
  page,
}) => {
  await signed(page)
  const save = page.getByRole('button', { name: 'Save project', exact: true })
  const name = page.getByLabel('Project name')
  await page.goto('/#/workspace/new')
  await name.fill('Plate')
  await page.getByRole('button', { name: 'Ellipse', exact: true }).click()
  await save.click()
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  const url = page.url()
  const key = url.split('/').at(-1)
  await name.fill('My revision')
  const original = await (await page.request.get('/api/projects/' + key)).json()
  const concurrent = await page.request.put('/api/projects/' + key + '?revision=1', {
    headers,
    data: { ...original.data, name: 'Other editor' },
  })
  expect(concurrent.ok()).toBe(true)
  await save.click()
  await expect(page.locator('.content .notice')).toContainText(
    'Saving this draft creates a new project',
  )
  await expect(page).toHaveURL(url)
  await expect(name).toHaveValue('My revision')
  const list = async () => await (await page.request.get('/api/projects')).json()
  expect(await list()).toHaveLength(1)
  await save.click()
  await expect(page).not.toHaveURL(url)
  expect((await list()).map((r: { name: string }) => r.name).sort()).toEqual([
    'My revision',
    'Other editor',
  ])
  await expect(page.locator('.content .notice')).toHaveCount(0)
})

test('One click replaces the generated name and one undo restores it without touching artwork', async ({
  page,
}) => {
  await signed(page)
  const go = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/#/workspace')
  const title = page.getByLabel('Project name')
  const initial = await title.inputValue()
  await go('Rectangle')
  await title.click()
  await title.pressSequentially('Oak 4 mm')
  await title.press('Enter')
  await expect(title).not.toBeFocused()
  await expect(title).toHaveValue('Oak 4 mm')
  await go('Undo')
  await expect(title).toHaveValue(initial)
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await go('Redo')
  await expect(title).toHaveValue('Oak 4 mm')
  await go('Save project')
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  await title.focus()
  await title.press('End')
  await title.pressSequentially(' cut')
  await title.press('Enter')
  await expect(title).toHaveValue('Oak 4 mm cut')
  await go('Undo')
  await expect(title).toHaveValue('Oak 4 mm')
  await expect(page.locator('.dirty')).toHaveCount(0)
})
