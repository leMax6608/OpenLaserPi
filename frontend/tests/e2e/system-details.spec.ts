import { readFile } from 'node:fs/promises'
import { test, expect } from './isolated'
import { scan, signed, shot } from './helpers'

test('Version support copy uses a fixed list and diagnostics download only the visible snapshot', async ({
  page,
}) => {
  await signed(page)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined }),
  )
  await page.goto('/#/system')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Copy version details').click()
  const details = JSON.parse(await page.getByLabel('Software versions').inputValue())
  expect(Object.keys(details)).toEqual([
    'openlaserpi',
    'nativeBuild',
    'webBuild',
    'platform',
    'architecture',
    'python',
    'sqlite',
    'schema',
  ])
  let requests = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/api/system')) requests++
  })
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await button('Preview diagnostics').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Event period')
  await expect(dialog).toContainText('Categories')
  const content = await dialog.locator('pre').textContent()
  expect(JSON.parse(content!).runtime.schema).toBe(details.schema)
  expect(downloads).toEqual([])
  await shot(page, 'system-diagnostics')
  await scan(page)
  const wait = page.waitForEvent('download')
  await button('Export diagnostics').click()
  const download = await wait
  expect(download.suggestedFilename()).toBe('OpenLaserPi-diagnostics.json')
  expect(await readFile(await download.path(), 'utf8')).toBe(content)
  expect(requests).toBe(1)
})

test('Keeps unknown update requirements explicit and repeats local impact before preparation', async ({
  page,
}) => {
  await signed(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.route('**/api/system', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), managed: true } })
  })
  let declared = false
  await page.route('**/api/system/releases?channel=*', (route) =>
    route.fulfill({
      json: {
        newer: true,
        channel: 'stable',
        latest: {
          version: '1.0.0',
          sha256: 'a'.repeat(64),
          notes: 'Read this first',
          page: 'https://example.invalid/',
          size: 100,
        },
        impact: declared
          ? {
              minimum: '0.0.1',
              meetsMinimum: true,
              usb: 'repeat',
              protocols: ['grbl'],
              profiles: ['Studio A'],
            }
          : null,
      },
    }),
  )
  await page.goto('/#/system')
  await button('Create backup').click()
  await expect(page.getByText('No successful check recorded')).toBeVisible()
  await button('Verify & review').click()
  await button('Cancel').click()
  await expect(page.getByText(/Last verified on/)).toBeVisible()
  await expect(page.getByText(/No local restore recorded/)).toBeVisible()
  await button('Check GitHub').click()
  const impact = page.locator('.update-impact')
  await expect(impact.getByText('Unknown', { exact: true })).toHaveCount(3)
  declared = true
  await button('Check GitHub').click()
  await expect(impact).toContainText('Studio A')
  await expect(impact).toContainText('Set up again')
  await button('Prepare update').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Studio A')
  await expect(dialog).toContainText('0.0.1')
  await expect(dialog.getByRole('button', { name: 'Prepare update' })).toBeDisabled()
  await shot(page, 'system-update')
  await scan(page)
})
