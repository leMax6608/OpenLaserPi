import type { Page } from '@playwright/test'
import { test, expect } from './isolated'
import { scan, shot, signed } from './helpers'

function editor(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const go = async (name: string) => button(name).click()
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const number = async (name: string, value: number) => {
    await field(name).fill(String(value))
    await field(name).blur()
  }
  const screen = async (x: number, y: number) =>
    page.locator('.design-bed').evaluate(
      (svg, [x, y]) => {
        const point = new DOMPoint(x, -y).matrixTransform((svg as SVGSVGElement).getScreenCTM()!)
        return { x: point.x, y: point.y }
      },
      [x, y],
    )
  const pointer = async (key: string) => {
    const grip = await page.locator('[data-grip=' + key + ']').boundingBox()
    expect(grip).not.toBeNull()
    await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2)
  }
  const moveTo = async (x: number, y: number, steps = 1) => {
    const pt = await screen(x, y)
    await page.mouse.move(pt.x, pt.y, { steps })
  }
  const drag = async (key: string, x: number, y: number, cancel = false) => {
    await pointer(key)
    await page.mouse.down()
    await moveTo(x, y, 5)
    await expect(page.locator('.studio-dimensions')).toBeVisible()
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(page.locator('.studio-dimensions')).toHaveCount(0)
  }
  const box = async (left: number, bottom: number, right: number, top: number) => {
    await moveTo(left, bottom)
    await page.mouse.down()
    await moveTo(right, top, 5)
    await expect(page.locator('.studio-marquee')).toBeVisible()
    await page.mouse.up()
  }
  return { button, go, number, field, screen, moveTo, drag, box }
}

test('Drag handles produce the exact reviewed contour and process commands', async ({ page }) => {
  await signed(page)
  const { go, field, drag, number } = editor(page)
  await page.goto('/#/workspace/new')
  await go('Cut')
  await number('Power (%)', 23)
  await go('Rectangle')
  await expect(field('X')).toHaveValue('160')
  await expect(field('Y')).toHaveValue('175')
  await drag('e', 260, 200)
  await expect(field('Width')).toHaveValue('100')
  await drag('n', 210, 235)
  await expect(field('Height')).toHaveValue('60')
  await page.keyboard.down('Shift')
  await drag('rotate', 125, 205)
  await page.keyboard.up('Shift')
  await expect(field('Rotation (°)')).toHaveValue('90')
  await go('Flip horizontally')
  await go('Fit selection')
  await field('Preserve aspect ratio').check()
  await expect(page.locator('[data-grip=e]')).toHaveCount(0)
  await shot(page, 'handles')
  await scan(page)
  await go('Generate G-code')
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('canvas')).toBeVisible()
  await go('Save G-code')
  const link = dialog.getByRole('link', { name: 'Download', exact: true })
  const href = await link.getAttribute('href')
  const file = await page.request.get(href!)
  expect(file.ok()).toBe(true)
  expect((await file.text()).split('\n').filter((line) => /^G[01] /.test(line))).toEqual([
    'G0 X240 Y255 S0',
    'G1 X240 Y155 F600 S230',
    'G1 X180 Y155 F600 S230',
    'G1 X180 Y255 F600 S230',
    'G1 X240 Y255 F600 S230',
  ])
})

test('Selection box, grouped copy, paste, undo and cancelled drags preserve shapes', async ({
  page,
}) => {
  await signed(page)
  const { go, field, box, drag, number } = editor(page)
  await page.goto('/#/workspace/new')
  await go('Rectangle')
  await drag('ne', 300, 250, true)
  await box(140, 160, 260, 260)
  await expect(field('Width')).toHaveValue('80')
  await go('Ellipse')
  await number('X', 280)
  await box(130, 130, 350, 260)
  await expect(field('Width')).toHaveValue('170')
  await expect(page.locator('.selection-scope')).toContainText('Changes affect 2 objects')
  await expect(page.locator('.selection-scope')).toContainText('Different values')
  await go('Group')
  await number('Angle change (°)', 90)
  await expect(field('Height')).toHaveValue('170')
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await expect(page.locator('[data-object]')).toHaveCount(4)
  await page.keyboard.press('Control+x')
  await expect(page.locator('[data-object]')).toHaveCount(2)
  await page.keyboard.press('Control+v')
  await expect(page.locator('[data-object]')).toHaveCount(4)
  await go('Undo')
  await expect(page.locator('[data-object]')).toHaveCount(2)
  await go('Redo')
  await expect(page.locator('[data-object]')).toHaveCount(4)
  await page.keyboard.press('Control+a')
  await expect(field('Height')).toHaveValue('175')
  await page.setViewportSize({ width: 390, height: 844 })
  await go('Fit selection')
  await shot(page, 'handles-phone')
  await scan(page)
  await go('Layers')
  await page.getByRole('button', { name: /^Hide layer/ }).click()
  await expect(page.locator('[data-object]')).toHaveCount(0)
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await page.getByRole('button', { name: /^Show layer/ }).click()
  await expect(page.locator('[data-object]')).toHaveCount(4)
})

test.describe('Direct touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('German touch selection and path placement work without a keyboard', async ({
    page,
    browserName,
  }) => {
    await signed(page, 'de')
    const { button, field, number } = editor(page)
    await page.goto('/#/workspace/new')
    await button('Rechteck').tap()
    await number('X', 80)
    await button('Ellipse').tap()
    await number('X', 240)
    await button('Mehrere Objekte auswählen').tap()
    const pt = await page.locator('.design-bed').evaluate((svg) => {
      const hit = new DOMPoint(80, -200).matrixTransform((svg as SVGSVGElement).getScreenCTM()!)
      return { x: hit.x, y: hit.y }
    })
    await page.touchscreen.tap(pt.x, pt.y)
    await expect(field('Breite')).toHaveValue('210')
    await button('Gruppieren').tap()
    await button('Auswahl einpassen').tap()
    const bed = page.locator('.design-bed')
    const view = await bed.getAttribute('viewBox')
    await bed.scrollIntoViewIfNeeded()
    const area = (await bed.boundingBox())!
    const x = area.x + area.width / 2
    const y = area.y + area.height / 2
    if (browserName === 'chromium') {
      const session = await page.context().newCDPSession(page)
      const points = (d: number) => [
        { x: x - d, y, id: 0 },
        { x: x + d, y, id: 1 },
      ]
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: points(38),
      })
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(68) })
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(bed).not.toHaveAttribute('viewBox', view!)
      await expect(field('Breite')).toHaveValue('210')
      await button('Auswahl einpassen').tap()
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await shot(page, 'handles-touch-de')
    await scan(page)
    await button('Pfad zeichnen').tap()
    const area2 = (await bed.boundingBox())!
    const ax = area2.x + area2.width / 2
    const ay = area2.y + area2.height / 2
    await page.touchscreen.tap(ax - 48, ay - 30)
    await page.touchscreen.tap(ax, ay - 50)
    await page.touchscreen.tap(ax + 48, ay - 30)
    await button('Pfad beenden').tap()
    await expect(page.locator('.design-shape')).toHaveCount(3)
    await button('Rückgängig').tap()
    await expect(page.locator('.design-shape')).toHaveCount(2)
  })
})

test('Node edits survive mirrored rotation, history and the actual G-code export', async ({
  page,
}) => {
  await signed(page)
  const { go, field, moveTo, number } = editor(page)
  await page.goto('/#/workspace/new')
  await go('Cut')
  await number('Power (%)', 23)
  await go('Rectangle')
  await go('Flip horizontally')
  await number('Rotation (°)', 90)
  await go('Convert to path')
  await expect(field('Point X (mm)')).toHaveValue('225')
  await expect(field('Point Y (mm)')).toHaveValue('240')
  await expect(page.locator('[data-vertex]')).toHaveCount(4)
  await moveTo(225, 240)
  await page.mouse.down()
  await moveTo(245, 250, 6)
  await page.mouse.up()
  await expect(field('Point X (mm)')).toHaveValue('245')
  await expect(field('Point Y (mm)')).toHaveValue('250')
  await go('Next point')
  await expect(field('Point X (mm)')).toHaveValue('225')
  await expect(field('Point Y (mm)')).toHaveValue('160')
  await go('Previous point')
  await go('Insert midpoint')
  await expect(field('Point X (mm)')).toHaveValue('235')
  await expect(field('Point Y (mm)')).toHaveValue('205')
  await number('Point X (mm)', 220)
  await go('Delete point')
  await expect(page.locator('[data-vertex]')).toHaveCount(4)
  await page.keyboard.press('Control+z')
  await expect(page.locator('[data-vertex]')).toHaveCount(5)
  await expect(field('Point X (mm)')).toHaveValue('220')
  await go('Open contour')
  await go('Close contour')
  await go('Reverse contour')
  await go('Reverse contour')
  await go('Fit selection')
  await scan(page)
  await shot(page, 'nodes')
  await go('Finish node editing')
  await go('Generate G-code')
  const d = page.getByRole('dialog')
  await expect(d.locator('canvas')).toBeVisible()
  await go('Save G-code')
  const href = await d.getByRole('link', { name: 'Download', exact: true }).getAttribute('href')
  const file = await page.request.get(href!)
  expect((await file.text()).split('\n').filter((l) => /^G[01] /.test(l))).toEqual([
    'G0 X245 Y250 S0',
    'G1 X220 Y205 F600 S230',
    'G1 X225 Y160 F600 S230',
    'G1 X175 Y160 F600 S230',
    'G1 X175 Y240 F600 S230',
    'G1 X245 Y250 F600 S230',
  ])
})

test.describe('Imported contours', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('German touch editing detaches the selected SVG contour and saves it separately', async ({
    page,
  }) => {
    await signed(page, 'de')
    const { button, field, number } = editor(page)
    await page.goto('/#/workspace/new')
    await field('Projektname').fill('Konturtest')
    const fixture =
      '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="90mm" viewBox="0 0 100 90"><path d="M0 0 L100 0 L100 90 L0 90 Z M25 25 L75 25 L50 65 Z"/></svg>'
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'Innen.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(fixture) })
    await button('Knoten bearbeiten').tap()
    await number('Kontur', 2)
    await expect(page.locator('[data-vertex]')).toHaveCount(3)
    await button('Auswahl einpassen').tap()
    await page.locator('.design-bed').scrollIntoViewIfNeeded()
    await page.locator('[data-vertex="2"]').tap()
    await expect(field('Punkt')).toHaveValue('3')
    await field('Punkt X (mm)').fill('55,25')
    await field('Punkt X (mm)').blur()
    await expect(field('Punkt X (mm)')).toHaveValue('55,25')
    await button('Hier beginnen').tap()
    await expect(field('Punkt')).toHaveValue('1')
    await button('Kontur abtrennen').tap()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(/Aussparungen/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Bestätigen' }).tap()
    await expect(page.locator('[data-object]')).toHaveCount(2)
    await expect(field('Kontur')).toBeDisabled()
    await expect(field('Punkt X (mm)')).toHaveValue('55,25')
    await expect(page.locator('[data-vertex]')).toHaveCount(3)
    await page.evaluate(() => window.scrollTo(0, 0))
    await scan(page)
    await shot(page, 'nodes-phone-de')
    await button('Fertig').tap()
    await button('Projekt speichern').tap()
    await expect(page).toHaveURL(/workspace\/[0-9a-f]{10,}/)
    await page.reload()
    await expect(page.locator('[data-object]')).toHaveCount(2)
    const key = page.url().split('/').pop()
    const entry = await (await page.request.get('/api/projects/' + key)).json()
    expect(entry.data.objects.map((o: { paths: [number, number][][] }) => o.paths.length)).toEqual([
      1, 1,
    ])
    expect(entry.data.objects[0].paths[0]).toHaveLength(5)
    expect(entry.data.objects[1].paths[0]).toHaveLength(4)
  })
})

test('Inner cuts complete all passes before the outer profile and reject touching paths', async ({
  page,
}) => {
  await signed(page, 'de')
  const { go, field, number } = editor(page)
  await page.goto('/#/workspace/new')
  await field('Projektname').fill('Montageplatte')
  await go('Schneiden')
  await number('Leistung (%)', 14)
  await number('Durchgänge', 2)
  await field('Innenkonturen zuerst schneiden').check()
  await go('Rechteck')
  await field('Name').fill('Außenkante')
  await go('Rechteck')
  await field('Name').fill('Öffnung')
  await number('Breite', 25)
  await number('Höhe', 20)
  await number('X', 160)
  await go('G-Code erzeugen')
  const d = page.getByRole('dialog')
  await expect(d.getByText(/Konturen berühren/)).toBeVisible()
  await expect(d.getByRole('button', { name: 'G-Code speichern' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await number('X', 180)
  await number('Y', 190)
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{10,}/)
  await page.reload()
  await expect(field('Innenkonturen zuerst schneiden')).toBeChecked()
  await go('G-Code erzeugen')
  const order = d.getByRole('combobox', { name: 'Schnittreihenfolge' })
  await expect(order).toBeVisible()
  await go('Nächster Schnitt')
  await expect(order).toHaveValue('0')
  await expect(order.locator('option:checked')).toContainText('Öffnung')
  await expect(d.getByText(/Verschachtelungstiefe 1 · Durchgänge 2/)).toBeVisible()
  const canvas = d.locator('canvas')
  const ink = () => canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL())
  const inner = await ink()
  await go('Nächster Schnitt')
  await expect(order.locator('option:checked')).toContainText('Außenkante')
  await expect(d.getByText(/Verschachtelungstiefe 0 · Durchgänge 2/)).toBeVisible()
  await expect.poll(ink).not.toBe(inner)
  await go('Vorheriger Schnitt')
  await scan(page)
  await shot(page, 'cut-order-de')
  await go('Alle Schnitte anzeigen')
  await go('Schnittfolge abspielen')
  await expect(order).toHaveValue('0')
  await expect(order).toHaveValue('1')
  await expect(order.locator('option:checked')).toContainText('Außenkante')
  await go('Alle Schnitte anzeigen')
  await go('G-Code speichern')
  const link = d.getByRole('link', { name: 'Herunterladen', exact: true })
  const bytes = await (await page.request.get((await link.getAttribute('href'))!)).text()
  expect(bytes.split('\n').filter((l) => l.startsWith('G0 X'))).toEqual([
    'G0 X180 Y190 S0',
    'G0 X180 Y190 S0',
    'G0 X160 Y175 S0',
    'G0 X160 Y175 S0',
  ])
})

test('Align an engraving on a blank in one drag, then undo or switch to grid only', async ({
  page,
}) => {
  await signed(page, 'de')
  const { go, number, field, moveTo } = editor(page)
  await page.goto('/#/workspace/new')
  await go('Rechteck')
  await number('Breite', 118)
  await number('Höhe', 82)
  await number('X', 57)
  await number('Y', 85)
  await go('Ellipse')
  await number('X', 260)
  await number('Y', 121)
  const drag = async () => {
    await moveTo(285, 146)
    await page.mouse.down()
    await moveTo(116.7, 126.8, 6)
    await expect(page.locator('.studio-dimensions')).toContainText('ΔX')
  }
  await drag()
  await expect(page.locator('[data-align-x="center"]')).toHaveAttribute('x1', '116')
  await expect(page.locator('[data-align-y="center"]')).toHaveAttribute('y1', '126')
  await page.screenshot({ path: '../.tmp/screens/alignment-de.png' })
  await page.mouse.up()
  await expect(page.locator('.studio-alignment')).toHaveCount(0)
  await expect(field('X')).toHaveValue('91')
  await expect(field('Y')).toHaveValue('101')
  // Cross the drag threshold and return to the same aligned position.
  await moveTo(116, 126)
  await page.mouse.down()
  await moveTo(148, 130, 4)
  await moveTo(117.8, 127.6, 4)
  await page.mouse.up()
  await expect(field('X')).toHaveValue('91')
  await expect(field('Y')).toHaveValue('101')
  await go('Rückgängig')
  await expect(field('X')).toHaveValue('260')
  await expect(field('Y')).toHaveValue('121')

  await page.keyboard.down('Alt')
  await drag()
  await expect(page.locator('.studio-alignment')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await expect(page.locator('.studio-dimensions')).toHaveCount(0)

  const setting = page.getByLabel('Kanten und Mitten beim Ziehen einrasten')
  await go('Ansicht und Raster')
  await expect(setting).toBeChecked()
  await setting.uncheck()
  await go('Anwenden')
  await expect(page.getByRole('button', { name: 'Wiederholen', exact: true })).toBeEnabled()
  await drag()
  await expect(page.locator('.studio-alignment')).toHaveCount(0)
  await page.mouse.up()
  await expect(field('X')).toHaveValue('90')
  await expect(field('Y')).toHaveValue('100')
  await page.reload()
  await go('Ansicht und Raster')
  await expect(setting).not.toBeChecked()
  await scan(page)
})

test.describe('Shape interiors on touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('Tap inside nested outlines or start a selection box inside a larger blank', async ({
    page,
  }) => {
    await signed(page)
    await page.goto('/#/workspace/new')
    const { go, field, number, screen, box } = editor(page)
    const shape = async (name: string, x: number, y: number) => {
      await go(name)
      await number('X', x)
      await number('Y', y)
    }
    await shape('Ellipse', 112, 110)
    await shape('Polygon', 243, 116)
    await number('Rotation (°)', 27)
    await go('Flip horizontally')
    await shape('Rectangle', 45, 70)
    await number('Width', 290)
    await number('Height', 200)
    const clear = async () => {
      await page.keyboard.press('Escape')
      await page.evaluate(() => window.scrollTo(0, 0))
      await expect(page.locator('[data-grip]')).toHaveCount(0)
    }
    const tap = async (x: number, y: number, expected: number) => {
      await clear()
      const pt = await screen(x, y)
      await page.touchscreen.tap(pt.x, pt.y)
      await expect(field('X')).toHaveValue(String(expected))
    }
    await tap(137, 135, 112)
    await tap(268, 141, 243)
    await tap(200, 201, 45)
    // An actual stroke wins over the later, enclosing shape.
    await tap(112, 135, 112)
    await clear()
    await page.keyboard.down('Shift')
    await box(82, 91, 188, 186)
    await page.keyboard.up('Shift')
    await expect(field('X')).toHaveValue('112')
    await expect(field('Width')).toHaveValue('50')
    await scan(page)
  })
})

test('Keep an unfinished path on its layer across reload and edit the points independently of earlier shapes', async ({
  page,
}) => {
  await signed(page, 'de')
  await page.goto('/#/workspace/new')
  const { button, go, field } = editor(page)
  await go('Rechteck')
  await go('Pfad zeichnen')
  const point = async (x: string, y: string, prefix = 'Δ') => {
    await field(prefix + 'X (mm)').fill(x)
    await field(prefix + 'Y (mm)').fill(y)
    await go('Punkt hinzufügen')
  }
  await point('24,5', '42', '')
  await field('Abstand zum letzten Punkt').check()
  await point('20', '0')
  await point('0', '12')
  await page.locator('.pen-inspector').focus()
  await page.keyboard.press('Meta+z')
  await expect(page.getByText('2 Punkte', { exact: false })).toBeVisible()
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await go('Wiederholen')
  await expect(page.getByText('3 Punkte', { exact: false })).toBeVisible()
  await page.keyboard.down('Shift')
  await editor(page).moveTo(90, 90)
  await expect(page.locator('.path-menu')).toContainText('45')
  await page.mouse.down()
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(button('Pfad schließen')).toBeDisabled()
  await point('0', '14')
  await expect(button('Wiederholen')).toBeDisabled()
  await expect(button('Projekt speichern')).toBeDisabled()
  await page.goto('/#/projects')
  await expect(page.getByText(/Pfad in Arbeit · 3/)).toBeVisible()
  await page.goBack()
  await page.reload()
  await expect(button('Pfad schließen')).toBeEnabled()
  await shot(page, 'pen-editor')
  await page.setViewportSize({ width: 360, height: 800 })
  await shot(page, 'pen-editor-phone')
  await scan(page)
  await page.setViewportSize({ width: 1360, height: 940 })
  await page.locator('.pen-inspector').focus()
  await page.keyboard.press('Shift+Enter')
  await expect(page.locator('.design-shape')).toHaveCount(2)
  await expect(field('Breite')).toHaveValue('20')
  await expect(field('Höhe')).toHaveValue('14')
  await go('Rückgängig')
  await expect(page.locator('.design-shape')).toHaveCount(1)
  await go('Wiederholen')
  await go('Projekt speichern')
  await expect(page).toHaveURL(/workspace\/[0-9a-f]{32}$/)
  const saved = await (
    await page.request.get('/api/projects/' + page.url().split('/').pop())
  ).json()
  expect(saved.data.objects[1]).toMatchObject({
    kind: 'path',
    x: 24.5,
    y: 42,
    width: 20,
    height: 14,
    paths: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  })
})
