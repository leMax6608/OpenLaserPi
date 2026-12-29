import { test, expect } from './isolated'

test('Application assets travel compressed while the entry page always refreshes', async ({
  page,
}) => {
  const scriptResponse = page.waitForResponse((response) =>
    /\/assets\/index-[\w-]{8}\.js$/.test(response.url()),
  )
  const entry = await page.goto('/')
  const script = await scriptResponse
  expect(entry?.headers()['cache-control']).toContain('no-store')
  expect(script.headers()['content-encoding']).toBe('gzip')
  expect(script.headers().vary).toContain('Accept-Encoding')
  expect(script.headers()['cache-control']).toContain('immutable')
  await expect(page.getByLabel('Username')).toBeVisible()

  const get = (encoding: string) =>
    page.request.get(script.url(), { headers: { 'Accept-Encoding': encoding } })
  const raw = await get('identity')
  const compact = await get('gzip')
  expect(raw.headers()['content-encoding']).toBeUndefined()
  expect(compact.headers()['content-encoding']).toBe('gzip')
  expect(Number(compact.headers()['content-length'])).toBeLessThan(
    Number(raw.headers()['content-length']),
  )
  expect((await compact.body()).equals(await raw.body())).toBe(true)

  const refreshed = await page.reload()
  expect(refreshed?.status()).toBe(200)
  expect(refreshed?.headers()['cache-control']).toContain('no-store')
  await expect(page.getByLabel('Username')).toBeVisible()
})
