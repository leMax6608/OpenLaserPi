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
    await page.getByText('Status fields received').click()
    await expect(page.getByText('MPos', { exact: true })).toBeVisible()
    await expect(page.getByText('FS', { exact: true })).toBeVisible()
    await expect(page.getByText('Reported', { exact: true })).toBeVisible()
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

test.describe('A contradictory status frame', () => {
  test.use({ serialRig: 'activity' })
  test('An Idle label cannot hide reported output, accessory activity or triggered inputs', async ({
    page,
  }) => {
    const status = await setup(page, 'de')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByLabel(/Laser und Motoren sind physisch getrennt/).check()
    const result = page.waitForResponse('**/api/machine/inspect')
    await page.getByRole('button', { name: 'USB-Status testen (?)' }).click()
    const data = await (await result).json()
    expect(data).toEqual({
      state: 'Idle',
      shape: {
        greeting: 'none',
        position: 'WPos',
        rates: 'FS',
        offset: false,
        activity: true,
        inputs: true,
        locked: false,
      },
    })
    const warning = page.getByRole('alert').filter({ hasText: 'Idle' })
    await expect(warning).toContainText('aktives Zubehör')
    await expect(warning).toContainText('Ein Eingang war aktiv')
    await expect(page.locator('.usb-read-status')).toContainText('Maschinenposition (MPos)')
    await page.getByText('Empfangene Statusfelder').click()
    await expect(page.getByText('In dieser Abfrage nicht enthalten')).toBeVisible()
    await expect(page.getByText('WPos', { exact: true })).toBeVisible()
    await expect(page.getByText('private-fixture')).toHaveCount(0)
    await shot(page, 'idle-conflict-de')
    await scan(page)
    expect(await status()).toMatchObject({
      connected: false,
      state: 'disconnected',
      inspection: false,
    })
  })
})

for (const kind of ['axes', 'settings'] as const) {
  test.describe('One diagnostic attempt · ' + kind, () => {
    test.use({ serialRig: kind })
    test('The failed step is visible with no retry and no device values in the export', async ({
      page,
    }) => {
      const axes = kind === 'axes'
      await page.setViewportSize({ width: axes ? 360 : 390, height: 820 })
      const status = await setup(page, axes ? 'de' : 'en')
      const consent = page.getByLabel(
        axes ? /Laser und Motoren sind physisch getrennt/ : /I have isolated/,
      )
      await consent.check()
      const requests: string[] = []
      page.on('request', (req) => {
        if (req.method() !== 'GET') requests.push(new URL(req.url()).pathname)
      })
      const submit = page.getByRole('button', {
        name: axes ? 'Controller auslesen' : 'Inspect controller',
        exact: true,
      })
      await submit.click()
      const region = page.locator('.usb-read-error')
      await expect(region).toContainText(
        axes ? 'Anzahl der Positionswerte' : 'Controller settings ($$)',
      )
      if (!axes) {
        await expect(region).toContainText('Earlier replies · Status (?) → Firmware ($I)')
        await expect(region).toContainText('setting could not be read')
      }
      await expect(region).not.toContainText('private-fixture')
      await expect(submit).toBeDisabled()
      await expect(consent).not.toBeChecked()
      await region.locator('summary').click()
      const saved = page.waitForEvent('download')
      await region.getByRole('button').click()
      const report = JSON.parse(await readFile(await (await saved).path(), 'utf8'))
      expect(report).toEqual({
        version: 1,
        baud: 115200,
        lines: 1,
        bytes: expect.any(Number),
        ...(axes
          ? { stage: 'status', kind: 'status', field: 'axes' }
          : { stage: 'settings', kind: 'setting', answered: ['status', 'identity'] }),
      })
      expect(requests).toEqual(['/api/machine/inspect'])
      await shot(page, 'readback-' + kind)
      await scan(page)
      expect(await status()).toMatchObject({
        connected: false,
        state: 'disconnected',
        inspection: false,
      })
    })
  })
}

test.describe('A rejected identity query', () => {
  test.use({ serialRig: 'rejected' })
  test('Keep the numeric error local and export a bounded report without assigning an unverified meaning', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    const status = await setup(page, 'de')
    const consent = page.getByLabel(/Laser und Motoren sind physisch getrennt/)
    await consent.check()
    const requests: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST') requests.push(new URL(request.url()).pathname)
    })
    await page.getByRole('button', { name: 'Controller auslesen', exact: true }).click()
    const issue = page.locator('.usb-read-error')
    await expect(issue).toContainText('Firmware ($I)')
    await expect(issue.locator('code')).toHaveText('error:9')
    await expect(issue).toContainText('Handbuch der installierten Controller-Firmware')
    await expect(consent).not.toBeChecked()
    await issue.locator('summary').click()
    const saved = page.waitForEvent('download')
    await issue.getByRole('button').click()
    const report = JSON.parse(await readFile(await (await saved).path(), 'utf8'))
    expect(report).toEqual({
      version: 1,
      baud: 115200,
      stage: 'identity',
      kind: 'response',
      reply: { kind: 'error', number: 9 },
      bytes: 9,
      lines: 1,
      answered: ['status'],
    })
    expect(requests).toEqual(['/api/machine/inspect'])
    expect(await status()).toMatchObject({
      connected: false,
      state: 'disconnected',
      inspection: false,
    })
    await shot(page, 'readback-code-de')
    await scan(page)
  })
})
