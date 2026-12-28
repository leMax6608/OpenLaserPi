import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { signed, shot, scan } from './helpers'

test.use({ usbRig: true })
const headers = { 'X-OpenLaserPi': '1' }
async function station(page: Page, lang: 'en' | 'de' = 'en') {
  await signed(page, lang)
  const data = JSON.parse(await readFile('../tests/fixtures/usb-xy.json', 'utf8'))
  const created = await page.request.post('/api/profiles', { headers, data })
  expect(created.ok()).toBe(true)
  const record = await created.json()
  expect(
    (await page.request.post('/api/profiles/' + record.id + '/select', { headers })).ok(),
  ).toBe(true)
  await page.goto('/#/machine')
  return async () => (await (await page.request.get('/api/status')).json()).machine
}

test('Supervised USB via a private PTY, two enrollment stages and a confirmed job', async ({
  page,
  rig,
}) => {
  const machine = await station(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const submit = (name: string) => modal.getByRole('button', { name, exact: true })
  const enroll = async (laser: boolean) => {
    await button('Set up USB control').click()
    if (laser) await modal.getByRole('combobox', { name: /^Mode/ }).selectOption('laser')
    await modal.getByLabel('Lower left X (mm)').fill('-100')
    await modal.getByLabel('Lower left Y (mm)').fill('-100')
    await modal
      .getByRole('combobox', { name: /^Dedicated USB keyboard/ })
      .selectOption({ index: 1 })
    await expect(submit('Read and prepare local review')).toBeDisabled()
    for (const box of await modal.getByRole('checkbox').all()) await box.check()
    await submit('Read and prepare local review').click()
    await expect(modal.getByLabel('Local setup command')).toHaveValue(
      /^sudo .*usb_setup\.py [a-f0-9]{64}$/,
    )
    expect((await machine()).connected).toBe(false)
    rig.signal('approve')
    await expect
      .poll(
        async () => (await (await page.request.get('/api/machine/usb/configuration')).json()).stage,
      )
      .toBe(laser ? 'laser' : 'motion')
    await submit('Refresh configuration').click()
    await button('Open USB connection').click()
    await expect(submit('Connect and read controller')).toBeDisabled()
    await modal.getByRole('checkbox').check()
    await submit('Connect and read controller').click()
    await expect.poll(async () => (await machine()).state).toBe('unreferenced')
    await button('Home axes').click()
    await confirm('Establish reference')
    await expect.poll(async () => (await machine()).state).toBe('idle')
    await expect(button('X+')).toBeEnabled()
  }
  const confirm = async (name: string) => {
    const send = submit(name)
    await expect(submit('Stop')).toBeVisible()
    if (name === 'Resume job') await expect(submit('Resume')).toHaveCount(0)
    await expect(modal.getByText('Press and release F8 on the Pi')).toBeVisible()
    await expect(send).toBeDisabled()
    await modal.getByLabel(/I am at the machine/).check()
    await modal.getByRole('checkbox').last().check()
    await expect(send).toBeDisabled()
    if (name === 'Start USB job') {
      await page.mouse.move(1, 1)
      await page.screenshot({ path: '../.tmp/screens/usb-approval.png' })
    }
    rig.signal('confirm')
    await expect(send).toBeEnabled()
    await send.click()
    await expect(modal).toHaveCount(0)
  }
  await enroll(false)
  await button('X+').click()
  await confirm('Move axis')
  await expect.poll(async () => (await machine()).position).toEqual([2, 1, 0])
  await shot(page, 'usb-motion')
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'usb-motion-phone')
  await page.setViewportSize({ width: 1440, height: 940 })
  await scan(page)
  const source = (await readFile('../tests/fixtures/mixed.gcode', 'utf8'))
    .split('\n')
    .slice(1)
    .join('\n')
  const file = await page.request.post('/api/files', {
    headers,
    multipart: {
      file: { name: 'Virtual joint.nc', mimeType: 'text/plain', buffer: Buffer.from(source) },
    },
  })
  expect(file.ok()).toBe(true)
  const job = await page.request.post('/api/jobs', {
    headers,
    data: { file: (await file.json()).id },
  })
  expect(job.ok()).toBe(true)
  const id = (await job.json()).id
  const path = '/#/jobs/' + id
  await page.goto(path)
  await button('Preflight').click()
  await page.getByLabel(/I am present and have checked/).check()
  await expect(button('Start USB job')).toBeDisabled()
  await button('Frame without laser').click()
  await confirm('Frame with output off')
  await expect.poll(async () => (await machine()).state).toBe('idle')
  await page.goto('/#/machine')
  await button('Disconnect').click()
  await expect(button('Set up USB control')).toBeEnabled()
  await enroll(true)
  await page.goto(path)
  await button('Preflight').click()
  await page.getByLabel(/I am present and have checked/).check()
  await button('Start USB job').click()
  await confirm('Start USB job')
  await expect.poll(async () => (await machine()).usb.phase).toBe('running')
  await button('Pause').click()
  await expect.poll(async () => (await machine()).state).toBe('paused')
  await button('Resume').click()
  await confirm('Resume job')
  await expect.poll(async () => (await machine()).usb.phase).toBe('running')
  rig.signal('release')
  await expect
    .poll(async () => (await (await page.request.get('/api/jobs/' + id)).json()).state)
    .toBe('completed')
  await page.goto('/#/machine')
  rig.signal('drop')
  await expect.poll(async () => (await machine()).usb.uncertain).toBeTruthy()
  await expect(page.getByText(/A stop is unconfirmed/).first()).toBeVisible()
  await button('Review USB fault').click()
  await modal.getByRole('checkbox').check()
  await submit('Acknowledge isolation').click()
  await expect.poll(async () => (await machine()).state).toBe('disconnected')
})

test('German USB review on a phone never treats the power switch as a guard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const machine = await station(page, 'de')
  await page.getByRole('button', { name: 'USB-Steuerung einrichten' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText(/Über die Tastatur erkennt der Pi/)).toBeVisible()
  await modal.getByLabel('Links unten X (mm)').fill('-100,0')
  await modal.getByLabel('Links unten Y (mm)').fill('-100')
  await page.screenshot({ path: '../.tmp/screens/usb-setup-phone-de.png' })
  await page.setViewportSize({ width: 320, height: 740 })
  expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await shot(page, 'usb-setup-narrow-de')
  await scan(page)
  expect((await machine()).connected).toBe(false)
})
