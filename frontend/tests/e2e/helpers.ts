import type { Page } from '@playwright/test'
import { expect } from './isolated'
import { AxeBuilder } from '@axe-core/playwright'
import { randomBytes } from 'node:crypto'

export const password = randomBytes(16).toString('hex')
export const shot = async (page: Page, name: string) => {
  await page.mouse.move(1, 1)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '../.tmp/screens/' + name + '.png', fullPage: true })
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width, name).toBeLessThanOrEqual(page.viewportSize()!.width)
}
export const scan = async (page: Page) => {
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect
    .soft(axe.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]))
    .toEqual([])
}
export async function signed(page: Page, language: 'de' | 'en' = 'en') {
  const headers = { 'X-OpenLaserPi': '1' }
  const result = await page.request.post('/api/setup', {
    headers,
    data: {
      name: 'Operator',
      password,
      language,
      theme: 'light',
      mode: 'simulation',
      profile: 'simulator',
      safety: true,
    },
  })
  expect(result.ok()).toBe(true)
}

export async function importExample(page: Page, key = 'sculpfun-s30'): Promise<string> {
  const { readFileSync } = await import('node:fs')
  const record = await page.request.post('/api/profiles', {
    headers: { 'X-OpenLaserPi': '1' },
    data: JSON.parse(readFileSync('../profiles/machines/' + key + '.json', 'utf8')),
  })
  expect(record.ok()).toBe(true)
  return (await record.json()).id
}

export async function woodRecipe(
  page: Page,
  name: string,
  operation: string,
  power: number,
  personal = true,
) {
  const response = await page.request.post('/api/materials', {
    headers: { 'X-OpenLaserPi': '1' },
    data: {
      version: 1,
      name,
      category: 'Holz',
      variant: 'Birke',
      thickness: 4,
      personal,
      favorite: true,
      settings: {
        profileId: 'simulator',
        operation,
        speed: operation === 'cut' ? 860 : 1380,
        power,
        passes: operation === 'cut' ? 2 : 1,
        interval: 0.35,
      },
    },
  })
  expect(response.ok()).toBe(true)
  return response.json()
}
