import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { test, expect } from './isolated'
import { scan, signed, shot } from './helpers'

const headers = { 'X-OpenLaserPi': '1' }

async function setup(page: Page, lang: 'de' | 'en') {
  await signed(page, lang)
  const { ports } = await (await page.request.get('/api/machine/ports')).json()
  expect(ports).toHaveLength(1)
  expect(ports[0].serial).toBe('PTY specimen')
  const profile = JSON.parse(await readFile('../profiles/machines/grbl.json', 'utf8'))
  const status = async () => (await (await page.request.get('/api/status')).json()).machine
  const created = await page.request.post('/api/profiles', {
    headers,
    data: { ...profile, port: ports[0].path, name: 'Test GRBL' },
  })
  expect(created.ok()).toBe(true)
  expect(
    (
      await page.request.post('/api/profiles/' + (await created.json()).id + '/select', { headers })
    ).ok(),
  ).toBe(true)
  await page.goto('/#/machine')
  return status
}

test.describe('One-shot diagnostic', () => {
  test.use({ serialRig: true })
  test('One status is a disconnected snapshot and an inspection requires fresh permission', async ({
    page,
  }) => {
    const status = await setup(page, 'en')
    const submit = page.getByRole('button', { name: 'Test USB status (?)', exact: true })
    const consent = page.getByLabel(/I have isolated/)
    await expect(submit).toBeDisabled()
    await consent.check()
    await submit.click()
    await expect(page.getByText(/Status received.*Idle/)).toBeVisible()
    await expect(submit).toBeDisabled()
    await expect(consent).not.toBeChecked()
    expect(await status()).toMatchObject({
      connected: false,
      state: 'disconnected',
      inspection: false,
    })
    // Enumeration is automatic. A second query still needs fresh consent.
    await expect(consent).toBeEnabled()
    await expect(consent).not.toBeChecked()
    await expect(submit).toBeDisabled()
  })
})

test.describe('Unsupported protocol', () => {
  test.use({ serialRig: 'comma' })
  test('German USB diagnosis gives a local next step and only exports the redacted summary', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const status = await setup(page, 'de')
    const consent = page.getByLabel(/Laser und Motoren sind physisch getrennt/)
    await consent.check()
    const submit = page.getByRole('button', { name: 'USB-Status testen (?)' })
    await submit.click()
    const alert = page.getByRole('alert').filter({ hasText: 'älteres GRBL-Format' })
    await expect(alert).toContainText('Statusabfrage (?) · 115200 Baud')
    await expect(submit).toBeDisabled()
    await expect(consent).not.toBeChecked()
    await page.getByText('Details zur Diagnose').click()
    const saved = page.waitForEvent('download')
    await page.getByRole('button', { name: 'USB-Bericht speichern' }).click()
    const file = await saved
    expect(file.suggestedFilename()).toBe('openlaserpi-usb.json')
    const data = JSON.parse(await readFile(await file.path(), 'utf8'))
    expect(data).toEqual({
      version: 1,
      stage: 'status',
      kind: 'comma',
      baud: 115200,
      lines: 1,
      bytes: '<Idle,MPos:42,18,0,WPos:40,15,0>\r\n'.length,
    })
    await shot(page, 'usb-diagnosis-mobile')
    await scan(page)
    expect(await status()).toMatchObject({
      connected: false,
      state: 'disconnected',
      inspection: false,
    })
  })
})
