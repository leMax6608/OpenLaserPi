import { test, expect } from './isolated'
import { signed, scan, shot } from './helpers'

for (const language of ['de', 'en'] as const) {
  test(
    'Phone shortcuts keep geometry, process, drawing and preview in reach · ' + language,
    async ({ page }) => {
      const de = language === 'de'
      await signed(page, language)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const bar = page.locator('.studio-dock')
      const process = button(de ? 'Verfahren' : 'Process')
      const size = button(de ? 'Maße' : 'Size')
      const drawing = button(de ? 'Zeichnung' : 'Drawing')
      const generate = button(de ? 'G-Code erzeugen' : 'Generate G-code')
      const visible = async (selector: string) => {
        await expect(page.locator(selector).first()).toBeInViewport({ ratio: 1 })
        const rect = await page.locator(selector).first().boundingBox()
        const top = await page.locator('.top').boundingBox()
        const bottom = await bar.boundingBox()
        expect(rect!.y).toBeGreaterThanOrEqual(top!.height - 1)
        expect(rect!.y + rect!.height).toBeLessThanOrEqual(bottom!.y + 1)
      }
      await page.setViewportSize({ width: 320, height: 640 })
      await page.goto('/#/workspace/new')
      await expect(generate).toBeDisabled()
      await page.getByLabel(de ? 'Projektname' : 'Project name').fill(de ? 'Anhänger' : 'Tag')
      await button(de ? 'Rechteck' : 'Rectangle').click()
      const bed = page.locator('svg.design-bed')
      const original = await bed.getAttribute('viewBox')
      await button(de ? 'Vergrößern' : 'Zoom in').click()
      const zoomed = await bed.getAttribute('viewBox')
      expect(zoomed).not.toEqual(original)
      await button(de ? 'Projekt speichern' : 'Save project').click()
      await expect(page).toHaveURL(/workspace\/[a-f0-9]{32}$/)
      await expect(
        page.getByRole('button', { name: de ? /^Rechteck 1/ : /^Rectangle 1/ }).first(),
      ).toHaveAttribute('aria-pressed', 'true')
      await expect(button(de ? 'Rückgängig' : 'Undo')).toBeEnabled()
      await expect(bed).toHaveAttribute('viewBox', zoomed!)
      await page.locator('.toast button').click()
      await expect(bar.locator('button')).toHaveCount(5)
      for (const width of [320, 360, 375, 430, 540, 740]) {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 800 })
        await drawing.click()
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
        const metrics = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          clipped: Array.from(
            document.querySelectorAll<HTMLElement>('.studio-actions button'),
          ).some((el) => el.offsetWidth > 0 && el.scrollWidth > el.clientWidth + 1),
          rows: new Set(
            Array.from(document.querySelectorAll('.studio-actions > .btn')).map((el) =>
              Math.round(el.getBoundingClientRect().top / 10),
            ),
          ).size,
        }))
        expect(metrics.width).toBe(width)
        expect(metrics.clipped).toBeFalsy()
        expect(metrics.rows).toBeLessThanOrEqual(2)
        if (width === 320) await scan(page)
      }
      await page.setViewportSize({ width: 375, height: 812 })
      await shot(page, 'toolbar-phone-' + language)
      const more = button(de ? 'Mehr' : 'More')
      await more.click()
      const options = page.getByRole('dialog', {
        name: de ? 'Projekt und Ansicht' : 'Project and view',
      })
      await expect(options.getByText(de ? 'Anhänger' : 'Tag', { exact: true })).toBeVisible()
      await expect(
        options.getByRole('button', { name: de ? 'Kopie speichern' : 'Save a copy' }),
      ).toBeEnabled()
      await shot(page, 'more-tools-' + language)
      const download = page.waitForEvent('download')
      await options
        .getByRole('button', { name: de ? 'Projekt herunterladen' : 'Download project' })
        .click()
      expect((await download).suggestedFilename().normalize('NFC')).toBe(
        (de ? 'Anhänger' : 'Tag') + '.openlaserpi.json',
      )
      await process.click()
      await visible('.quick-layer input')
      const speed = page.locator('.quick-values input').first()
      await speed.fill('0')
      await size.click()
      await expect(speed).toBeFocused()
      await expect(generate).toBeDisabled()
      await speed.press('Escape')
      await size.click()
      await visible('[data-studio-jump="size"] .form-grid input')
      const field = page.getByLabel(de ? 'Breite' : 'Width', { exact: true })
      await field.fill(de ? '41,5' : '41.5')
      await field.press('Enter')
      await process.click()
      await button(de ? 'Schneiden' : 'Cut').click()
      await page.getByLabel(de ? 'Leistung (%)' : 'Power (%)').fill('7')
      await drawing.click()
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
      await page.evaluate(() => document.fonts.ready)
      await page.mouse.move(1, 1)
      await page.screenshot({ path: '../.tmp/screens/studio-phone-' + language + '.png' })
      await scan(page)
      await process.click()
      await visible('.quick-layer input')
      await page.screenshot({ path: '../.tmp/screens/studio-settings-' + language + '.png' })
      await generate.click()
      const modal = page.getByRole('dialog')
      await expect(modal.getByText(/7%/).first()).toBeVisible()
      await expect(
        modal.getByRole('button', { name: de ? 'Auftrag vorbereiten' : 'Prepare job' }),
      ).toBeEnabled()
      await page.keyboard.press('Escape')
      await size.click()
      await expect(field).toHaveValue(de ? '41,5' : '41.5')
      await page.setViewportSize({ width: 1024, height: 768 })
      await expect(size).toBeHidden()
      await expect(generate).toBeVisible()
    },
  )
}
