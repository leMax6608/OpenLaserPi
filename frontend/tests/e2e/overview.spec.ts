import { test, expect } from './isolated'
import { signed, scan, shot } from './helpers'

test('Overview separates waiting work, supports a compact position and a browser start page', async ({
  page,
}) => {
  await signed(page)
  const headers = { 'X-OpenLaserPi': '1' }
  const file = await (
    await page.request.post('/api/files', {
      headers,
      multipart: {
        file: {
          name: 'Part.nc',
          mimeType: 'text/plain',
          buffer: Buffer.from('G21 G90\nM5\nG0 X2 Y2\n'),
        },
      },
    })
  ).json()
  const job = await (
    await page.request.post('/api/jobs', { headers, data: { file: file.id } })
  ).json()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  const queue = page.locator('.queue-link')
  await expect(queue).toContainText('1 queued')
  await expect(page.locator('.top .state')).toHaveText('Idle')
  await button('Customize overview').click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel(/Show position/).check()
  await modal.getByLabel('Start page in this browser').selectOption('machine')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(modal).toHaveCount(0)
  await expect(page.locator('.main-bed .coords')).toBeVisible()
  await expect(page.locator('.main-bed .bed')).toHaveCount(0)
  await queue.getByRole('button', { name: 'Review Part.nc' }).click()
  await expect(page).toHaveURL(new RegExp('jobs/' + job.id + '$'))
  await expect(button('Start simulation')).toBeDisabled()
  await page.goto('/')
  await expect(button('X+')).toBeEnabled()
  await page.goto('/#/dashboard')
  await expect(queue).toBeVisible()
  await button('Storage overview').click()
  await expect(page.locator('#storage')).toBeInViewport()
  await expect(page.locator('#storage')).toContainText('Project quota')
  await page.setViewportSize({ width: 1150, height: 550 })
  await page.goto('/#/help')
  await expect(page.locator('nav [aria-current]')).toBeInViewport({ ratio: 0.98 })
  await page.goto('/#/dashboard')
  await expect(page.locator('nav[data-below] [aria-current]')).toBeInViewport({ ratio: 0.98 })
  await page.setViewportSize({ width: 390, height: 840 })
  await expect(page.locator('.machine-name')).toBeVisible()
  await shot(page, 'compact-overview')
  await scan(page)
})
