import jsQR from 'jsqr'
import type { Locator } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, shot, scan } from './helpers'

async function readCode(code: Locator) {
  const pixels = await code.evaluate(async (node) => {
    const image = new Image()
    const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(node)], { type: 'image/svg+xml' }),
    )
    try {
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      const side = (canvas.width = canvas.height = image.naturalWidth)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return { data: Array.from(ctx.getImageData(0, 0, side, side).data), side }
    } finally {
      URL.revokeObjectURL(url)
    }
  })
  return jsQR(new Uint8ClampedArray(pixels.data), pixels.side, pixels.side)?.data
}

test('Loopback explains why 127.0.0.1 fails on a phone and cannot create an address or issue credentials', async ({
  page,
}) => {
  await signed(page)
  let pairs = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/api/me/pair')) pairs++
  })
  await page.goto('/#/settings')
  await page.getByRole('button', { name: 'Open on another device' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('127.0.0.1')
  await expect(dialog.getByRole('img')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Copy address' })).toHaveCount(0)
  expect(pairs).toBe(0)
  await scan(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('Read the German QR payload on desktop and a phone, switch network, copy without HTTPS and clear on failure', async ({
  page,
}) => {
  await signed(page, 'de')
  const addresses = ['http://192.168.42.10:8787/', 'http://192.168.42.11:8787/']
  let failed = false
  let reads = 0
  await page.route('**/api/system/access', (route) => {
    reads++
    return failed
      ? route.fulfill({ status: 403, json: { code: 'forbidden' } })
      : route.fulfill({ json: { mode: 'lan', managed: true, filtered: true, addresses } })
  })
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined }),
  )
  await page.goto('/#/settings')
  const dialog = page.getByRole('dialog')
  expect(reads).toEqual(0)
  await page.getByRole('button', { name: 'Auf anderem Gerät öffnen' }).click()
  const code = dialog.getByRole('img', { name: /QR-Code/ })
  const field = dialog.getByRole('textbox', { name: 'Lokale Adresse' })
  await expect(dialog.getByLabel('Serveradresse')).toHaveValue(addresses[0])
  expect(await readCode(code)).toEqual(addresses[0])
  await scan(page)
  await shot(page, 'address-de')
  await dialog.getByLabel('Serveradresse').selectOption({ label: addresses[1] })
  await expect(dialog.getByLabel('Serveradresse')).toHaveValue(addresses[1])
  expect(await readCode(code)).toEqual(addresses[1])
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(page, 'address-phone-de')
  expect(await dialog.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
  await dialog.getByRole('button', { name: 'Adresse kopieren' }).click()
  await expect(dialog).toContainText('Adresse markiert')
  expect(
    await field.evaluate((n: HTMLTextAreaElement) =>
      n.value.slice(n.selectionStart, n.selectionEnd),
    ),
  ).toEqual(addresses[1])
  await dialog.getByText('Die Seite lädt nicht?').click()
  await expect(dialog).toContainText('bestimmten Netz')
  for (const [width, height] of [
    [320, 568],
    [844, 390],
    [768, 1024],
  ]) {
    await page.setViewportSize({ width, height })
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  await scan(page)
  failed = true
  await dialog.getByRole('button', { name: 'Aktualisieren' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(code).toHaveCount(0)
  await expect(field).toHaveCount(0)
  failed = false
  await dialog.getByRole('button', { name: 'Aktualisieren' }).click()
  await expect(dialog.getByLabel('Serveradresse')).toHaveValue(addresses[0])
  expect(reads).toBe(3)
})

test('A managed loopback server offers one terminal command and never changes the listener from the browser', async ({
  page,
}) => {
  await signed(page, 'de')
  const calls: string[] = []
  await page.route('**/api/system/access', (route) => {
    calls.push(route.request().method())
    return route.fulfill({
      json: { mode: 'loopback', managed: true, filtered: false, addresses: [] },
    })
  })
  await page.goto('/#/settings')
  await page.getByRole('button', { name: 'Auf anderem Gerät öffnen' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('textbox', { name: 'Befehl für den Netzwerkzugriff' })).toHaveValue(
    'sudo /opt/openlaserpi/current/deployment/raspberry-pi/network.sh --lan --de',
  )
  await expect(dialog).toContainText('127.0.0.1')
  await expect(dialog.getByRole('img')).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 675 })
  await shot(page, 'access-local-de')
  await scan(page)
  await page.keyboard.press('Escape')
  expect(calls).toEqual(['GET'])
})
