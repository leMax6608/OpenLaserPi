import { describe, expect, it } from 'vitest'
import { pixels, converterError } from '../src/features/studio/pdf'

const sample = {
  cols: 3,
  rows: 2,
  pixels: Uint8Array.of(0, 255, 140, 0, 180, 255).buffer,
  width: 25.4,
  height: 12.7,
  pages: 3,
}
describe('PDF channel', () => {
  it('only surfaces approved error categories from the isolated converter', () => {
    for (const code of ['pdfEngine', 'pdfWorker', 'pdfRestricted', 'pdfFailed'])
      expect(converterError(code).code).toBe(code)
    for (const input of ['untrusted', { message: 'pdfWorker' }, {}, null, '__proto__'])
      expect(converterError(input).code).toBe('pdfFailed')
  })
  it('decodes only bounded monochrome pixel buffers and known dimensions', () => {
    const result = pixels(sample, 2)
    expect(result.image).toEqual({ cols: 3, rows: 2, pixels: 'AP+MALT/' })
    expect(result.width).toBe(25.4)
  })
  it.each([
    { cols: 1.5, rows: 4 },
    { cols: 5 },
    { rows: 1001 },
    { pixels: new ArrayBuffer(7) },
    { height: 0 },
    { height: Infinity },
    { width: NaN },
    { width: 5001 },
    { pages: 81 },
    { pages: 1 },
  ])('rejects malformed or unexpected data %j', (patch) => {
    expect(() => pixels({ ...sample, ...patch }, 2)).toThrow('pdfFailed')
  })
})
