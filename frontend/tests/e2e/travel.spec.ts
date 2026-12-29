import { test, expect } from './isolated'
import { scan, signed, shot } from './helpers'

test('Manual XY positioning in German uses a shifted work origin and never moves on map selection', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/machine')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const modal = page.getByRole('dialog')
  const current = async () => (await (await page.request.get('/api/status')).json()).machine
  const enter = async (label: string, value: string) =>
    modal.getByLabel(label, { exact: true }).fill(value)
  const run = button('Bewegung simulieren')
  const open = button('Position und Rahmen')
  await open.click()
  await expect(run).toBeDisabled()
  await button('Auf Bett zentrieren').click()
  const map = modal.locator('button.travel-map')
  await map.click({ position: { x: 120, y: 130 } })
  const x = modal.getByLabel('Zielpunkt X (mm)', { exact: true })
  const picked = parseFloat((await x.inputValue()).replace(',', '.'))
  await map.press('ArrowRight')
  expect(parseFloat((await x.inputValue()).replace(',', '.'))).toBeCloseTo(picked + 1)
  expect((await current()).position).toEqual([0, 0, 0])
  await enter('Zielpunkt X (mm)', '25,4')
  await enter('Zielpunkt Y (mm)', '10')
  await run.click()
  await expect.poll(async () => (await current()).position).toEqual([25.4, 10, 0])
  await button('Nullpunkt setzen').click()
  await expect.poll(async () => (await current()).work).toEqual([0, 0, 0])
  await open.click()
  await button('Rechteck').click()
  await enter('Untere linke Ecke X (mm)', '-25,5')
  await enter('Untere linke Ecke Y (mm)', '5,5')
  await enter('Breite (mm)', '80')
  await enter('Höhe (mm)', '38')
  await expect(run).toBeDisabled()
  await enter('Untere linke Ecke X (mm)', '-15')
  await expect(run).toBeEnabled()
  await shot(page, 'travel-de')
  await scan(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'travel-narrow-de')
  await run.click()
  await expect.poll(async () => (await current()).state, { timeout: 10000 }).toBe('idle')
  await expect.poll(async () => (await current()).work).toEqual([-15, 5.5, 0])
  await page.getByLabel('Einheiten zum Verfahren').selectOption('in/min')
  await open.click()
  await enter('Zielpunkt X (in)', '-0,125')
  await enter('Zielpunkt Y (in)', '1')
  await run.click()
  await expect.poll(async () => (await current()).state).toBe('idle')
  const state = await current()
  expect(state.work[0]).toBeCloseTo(-3.175)
  expect(state.work[1]).toBeCloseTo(25.4)
  expect(state.pwm).toBe(0)
})

test('Jog distances are one tap, local decimals keep units and selecting a step never moves the machine', async ({
  page,
}) => {
  await signed(page, 'de')
  const go = (name: string) => page.getByRole('button', { name, exact: true })
  const current = async () => (await (await page.request.get('/api/status')).json()).machine
  const actions: { action: string; speed: number; delta: number }[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/machine/control'))
      actions.push(request.postDataJSON())
  })
  await page.goto('/#/machine')
  const shortcuts = page.getByRole('group', { name: 'Schnelle Schrittwahl' })
  const size = page.getByLabel('Schrittweite (mm)')
  const units = page.getByLabel('Einheiten zum Verfahren')
  const x = go('X+')
  await expect(shortcuts.getByRole('button')).toHaveCount(4)
  await expect(go('1 mm')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.jog').getByRole('button')).toHaveCount(4)
  await expect(go('Referenzfahrt')).toBeEnabled()
  await go('10 mm').click()
  await expect(x).toHaveAccessibleDescription('10 mm')
  await size.selectOption({ label: '25' })
  await expect(shortcuts.locator('[aria-pressed=true]')).toHaveCount(0)
  await expect(x).toHaveAccessibleDescription('25 mm')
  await go('0,1 mm').click()
  await expect(size).toHaveValue('0.1')
  await units.selectOption('mm/s')
  const speed = page.getByLabel('Geschwindigkeit (mm/s)', { exact: true })
  await expect(speed).toHaveValue('10')
  for (const bad of ['', '0', '3,', '-3,5', '9e2', '100000']) {
    await speed.fill(bad)
    await expect(x).toBeDisabled()
    await expect(go('Referenzfahrt')).toBeDisabled()
    await expect(go('Zum Nullpunkt')).toBeDisabled()
    await expect(go('Position und Rahmen')).toBeDisabled()
  }
  await speed.fill('3,5')
  await expect(x).toBeEnabled()
  await expect(go('X−')).toBeDisabled()
  await expect(go('0,1 mm')).toHaveAttribute('aria-pressed', 'true')
  await expect(x).toHaveAccessibleDescription('0,1 mm')
  for (const width of [1440, 1120, 820, 390, 320]) {
    await page.setViewportSize({ width, height: width > 600 ? 940 : 810 })
    await shot(page, 'manual-' + width + '-de')
    for (const section of ['.coords', '.manual', '.jog-settings', '.jog-actions']) {
      expect(
        await page.locator(section).evaluate((el) => el.scrollWidth - el.clientWidth),
        section,
      ).toBeLessThanOrEqual(1)
    }
    const sizes = await shortcuts
      .getByRole('button')
      .evaluateAll((nodes) =>
        nodes.map((el) => [el.clientWidth, el.getBoundingClientRect().height]),
      )
    expect(sizes.every(([w, h]) => w >= 42 && h >= 44)).toBe(true)
  }
  await scan(page)
  expect(actions).toHaveLength(0)
  await x.click()
  await expect.poll(async () => (await current()).position[0]).toBe(0.1)
  expect(actions).toHaveLength(1)
  expect(actions[0]).toMatchObject({ action: 'jog', speed: 210, delta: 0.1 })
  await units.selectOption('in/min')
  await go('0,5 in').click()
  await expect(x).toHaveAccessibleDescription('0,5 in')
  await units.selectOption('mm/min')
  await expect(page.getByLabel('Geschwindigkeit (mm/min)')).toHaveValue('210')
  await expect(x).toHaveAccessibleDescription('12,7 mm')
  await go('Trennen').click()
  await expect(shortcuts.getByRole('button').first()).toBeDisabled()
  await go('Verbinden').click()
  await expect(x).toBeEnabled()
  await expect(x).toHaveAccessibleDescription('1 mm')
  expect(actions.map(({ action }) => action)).toEqual(['jog', 'disconnect', 'connect'])
})
