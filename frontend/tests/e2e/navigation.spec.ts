import { test, expect } from './isolated'
import { signed, scan } from './helpers'

test('An in-flight URL change cannot redirect or rename the mounted Studio draft', async ({
  page,
}) => {
  await signed(page)
  const key = 'aa77aa77aa77aa77'
  const original = '#/workspace/new/' + key
  await page.goto('/' + original)
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  const studio = page.getByRole('link', { name: 'Studio', exact: true })
  await expect(studio).toHaveAttribute('href', original)
  // Reproduce the gap before the browser delivers hashchange to the router.
  await page.evaluate(() => history.replaceState(null, '', '#/jobs/' + 'a'.repeat(32)))
  await page.getByLabel('Project name').fill('Stay with this design')
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(sessionStorage)
          .filter((name) => name.startsWith('studio.'))
          .map((name) => [
            name.split('.').slice(2).join('.'),
            JSON.parse(sessionStorage.getItem(name)!).project.name,
          ]),
      ),
    )
    .toEqual([['new.' + key, 'Stay with this design']])
  await expect(studio).toHaveAttribute('href', original)
  await page.getByRole('link', { name: 'Machine', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Machine', exact: true })).toBeVisible()
  await studio.click()
  await expect(page.getByLabel('Project name')).toHaveValue('Stay with this design')
})

test('A missing page leaves the live status, other routes and a manual reload available', async ({
  page,
}) => {
  await signed(page, 'de')
  const missing = '**/assets/Projects-*.js'
  await page.route(missing, (route) => route.abort('failed'))
  await page.goto('/#/projects')
  await expect(page.getByRole('alert')).toContainText(
    'Diese Ansicht konnte nicht angezeigt werden.',
  )
  await expect(page.locator('.top .state')).toHaveText('Bereit')
  await expect(page.getByRole('button', { name: 'App neu laden' })).toBeEnabled()
  await scan(page)
  await page.getByRole('link', { name: 'Maschine', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Maschine', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Projekte', exact: true }).click()
  await page.unroute(missing)
  await page.getByRole('button', { name: 'App neu laden' }).click()
  await expect(page.getByRole('heading', { name: 'Projekte', exact: true })).toBeVisible()
  await expect(page.locator('.top .state')).toHaveText('Bereit')
})
