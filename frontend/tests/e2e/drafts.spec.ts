import { test, expect } from './isolated'
import { password, signed, scan, shot } from './helpers'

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
  await expect(page.locator('.project-location')).toContainText('Nur in diesem Tab')
  await expect(page.locator('#studio-dry')).toHaveText('Nur Fahrbewegungen')
  await expect(
    page.getByRole('button', { name: 'Auftrag prüfen', exact: true }),
  ).toHaveAccessibleDescription('Nur Fahrbewegungen')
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
  const write = page.waitForRequest(
    (r) => r.method() === 'PUT' && r.url().includes('/projects/' + key),
  )
  await save.click()
  expect(new URL((await write).url()).searchParams.get('base')).toBe(original.contentHash)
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

test('Save shortcuts commit the focused field and refuse invalid pending edits', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/workspace/new')
  const title = page.getByLabel('Projektname')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/projects') && req.method() !== 'GET') writes.push(req.method())
  })
  await title.fill('Schild')
  await title.press('Meta+s')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{32}$/)
  const id = page.url().split('/').at(-1)
  await page.getByRole('button', { name: 'Rechteck', exact: true }).click()
  const width = page.getByLabel('Breite', { exact: true })
  await width.fill('29,75')
  await width.press('Control+s')
  await expect(page.locator('.dirty')).toHaveCount(0)
  const record = async () => (await (await page.request.get('/api/projects/' + id)).json()).data
  expect((await record()).objects[0].width).toBe(29.75)
  const power = page.getByLabel('Leistung (%)', { exact: true })
  await power.fill('101')
  await power.press('Control+s')
  await expect(power).toBeFocused()
  await expect(power).toHaveAttribute('aria-invalid', 'true')
  await power.fill('11,25')
  await power.press('Meta+s')
  await expect.poll(async () => (await record()).layers[0].engrave.power).toBe(11.25)
  await title.fill('Fehler/Name')
  await title.press('Control+s')
  await expect(title).toBeFocused()
  expect(writes).toEqual(['POST', 'PUT', 'PUT'])
})

test('Unavailable storage leaves Studio usable and warns while the latest draft is volatile', async ({
  page,
}) => {
  await signed(page)
  await page.addInitScript(() => {
    for (const key of ['localStorage', 'sessionStorage'])
      Object.defineProperty(window, key, {
        configurable: true,
        get() {
          throw new DOMException('Denied', 'SecurityError')
        },
      })
  })
  await page.goto('/#/workspace/new')
  await page.getByLabel('Project name').fill('Drawing')
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  const fallback = page.getByRole('button', { name: 'Download project', exact: true })
  await expect(fallback).toBeVisible()
  const result = page.waitForEvent('download')
  await fallback.click()
  expect((await result).suggestedFilename()).toBe('Drawing.openlaserpi.json')
  await page.route('**/api/me/recent', (r) => r.fulfill({ status: 503, json: { code: 'offline' } }))
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  const draft = page.getByRole('button', { name: /Drawing.*Save before reloading/ })
  await expect(draft).toBeVisible()
  await page.getByRole('link', { name: 'Projects', exact: true }).click()
  await expect(page.getByText('Save before reloading', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Drawing', exact: true }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Drawing')
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).last().click()
  await expect(page.getByRole('dialog')).toContainText('Signing out will lose')
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Studio', exact: true }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Drawing')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await page.getByRole('button', { name: 'Save project', exact: true }).click()
  await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
  await expect(fallback).toHaveCount(0)
  await page.getByLabel('Project name').fill('Edited')
  const projectId = page.url().split('/').pop()
  await page.route(
    '**/api/projects/' + projectId,
    (r) => r.fulfill({ status: 503, json: { code: 'offline' } }),
    { times: 1 },
  )
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByRole('button', { name: /Edited.*Save before reloading/ }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Edited')
  await expect(page.getByText('Local edits are open.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Save a copy', exact: true }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Edited (2)')
  await expect(fallback).toHaveCount(0)
  await expect(page.getByText('Could not store a temporary copy.', { exact: false })).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.design-shape')).toHaveCount(1)
})

test('A damaged tab copy remains downloadable until explicitly discarded', async ({ page }) => {
  await signed(page)
  await page.goto('/#/workspace/new')
  await page.getByLabel('Project name').fill('Recover')
  const key = await page.evaluate(() =>
    Object.keys(sessionStorage).find((key) => key.endsWith('.new'))!,
  )
  await page.evaluate((key) => {
    const draft = JSON.parse(sessionStorage.getItem(key)!)
    draft.project.layers = [null]
    sessionStorage.setItem(key, JSON.stringify(draft))
  }, key)
  await page.reload()
  await expect(page.getByText('Studio could not read', { exact: false })).toBeVisible()
  expect(await page.evaluate((key) => sessionStorage.getItem(key), key)).toContain('Recover')
  const result = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  expect((await result).suggestedFilename()).toBe('studio-draft.json')
  await page.getByRole('button', { name: 'Discard draft', exact: true }).click()
  await expect(page.getByLabel('Project name')).toBeVisible()
  expect(await page.evaluate((key) => sessionStorage.getItem(key), key)).toBe(null)
})

test('Retry opening a project and draw without reviving a hidden cut', async ({ page }) => {
  await signed(page)
  const sample = await (await page.request.get('/api/studio/example')).json()
  const layer = sample.layers[0]
  layer.process = 'cut'
  layer.cut.power = 37
  layer.visible = false
  const created = await page.request.post('/api/projects', {
    headers,
    data: {
      ...sample,
      name: 'Protected outline',
      layers: [layer],
      objects: sample.objects.filter((object: { layer: string }) => object.layer === layer.id),
    },
  })
  expect(created.ok()).toBe(true)
  const original = await created.json()
  const route = '/api/projects/' + original.id
  await page.route('**' + route, (r) => r.fulfill({ status: 503, json: { code: 'offline' } }), {
    times: 1,
  })
  await page.goto('/#/workspace/' + original.id)
  await expect(page.getByText('Could not open this project.')).toBeVisible()
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Protected outline')
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await page.getByRole('button', { name: 'Save project', exact: true }).click()
  await expect(page.locator('.dirty')).toHaveCount(0)
  const { data } = await (await page.request.get(route)).json()
  expect(data.layers).toHaveLength(2)
  expect(data.layers[0].engrave.power).toBe(0)
  expect(data.layers[1]).toEqual(original.data.layers[0])
  expect(data.objects.at(-1).layer).toBe(data.layers[0].id)
})

for (const account of ['Operator', 'Another']) {
  test(
    'A volatile drawing survives expired sign-in only for its owner · ' + account,
    async ({ page }) => {
      await signed(page)
      if (account !== 'Operator')
        expect(
          (
            await page.request.post('/api/users', {
              headers,
              data: { name: account, password, role: 'operator' },
            })
          ).ok(),
        ).toBe(true)
      await page.addInitScript(() => {
        Object.defineProperty(window, 'sessionStorage', {
          configurable: true,
          get() {
            throw new DOMException('Denied', 'SecurityError')
          },
        })
      })
      await page.goto('/#/workspace/new')
      const name = page.getByLabel('Project name')
      await name.fill('Unpublished')
      await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
      await expect(page.locator('.design-shape')).toHaveCount(1)
      await page.context().clearCookies()
      const save = page.getByRole('button', { name: 'Save project', exact: true })
      await save.click()
      await expect(
        page.getByText('Your drawing is only in this tab.', { exact: false }),
      ).toBeVisible()
      await expect(page.locator('body')).not.toContainText('Unpublished')
      await page.getByLabel('Username').fill(account)
      await page.locator('input[type=password]').fill(password)
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      if (account === 'Operator') {
        await expect(name).toHaveValue('Unpublished')
        await expect(page.locator('.design-shape')).toHaveCount(1)
        await save.click()
        await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
      } else {
        await expect(page.locator('.top .state')).toBeVisible()
        await expect(page.locator('body')).not.toContainText('Unpublished')
        await page.getByRole('link', { name: 'Studio', exact: true }).click()
        await expect(name).toBeVisible()
        await expect(name).not.toHaveValue('Unpublished')
        await expect(page.locator('.design-shape')).toHaveCount(0)
      }
    },
  )
}
