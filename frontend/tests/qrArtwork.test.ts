import { describe, expect, it } from 'vitest'
import jsQR from 'jsqr'
import { translator } from '../src/locales'
import { newDesign, makeShape, newLayer, newProcess } from '../src/features/studio/model'
import { centerOf } from '../src/features/studio/plane'
import {
  codeBox,
  codeFor,
  maxBlank,
  placeCode,
  qrPixels,
  rasterProcess,
  sampleCount,
  isQrArtwork,
} from '../src/features/studio/qrArtwork'
import { qrMatrix } from '../src/utils/qr'

const t = translator('en')
const area = { minX: -30, minY: 10, maxX: 110, maxY: 120 }
const first = newDesign(t, 'simulator')

describe('QR artwork', () => {
  it.each([
    ['Tool 7', 25.3],
    ['Werkstatt · Größe 8', 24],
    ['調整 🪵', 37.5],
    ['a'.repeat(120), 52],
  ] as const)('converts %s to a readable continuous raster', (text, size) => {
    const matrix = qrMatrix(text)
    const process = rasterProcess(size, matrix.length)
    expect(process.power).toBe(0)
    const count = sampleCount(size, matrix.length, process)
    if (typeof count !== 'number') throw Error(count)
    const raster = qrPixels(matrix, count)
    const raw = atob(raster.pixels)
    const data = new Uint8ClampedArray(raw.length * 4).fill(255)
    const margin = Math.ceil((count * 4) / matrix.length)
    expect(raw.length).toBe(count * count)
    for (let i = 0; i < raw.length; i++) {
      const v = raw.charCodeAt(i)
      if (!v) {
        const x = i % count,
          y = Math.floor(i / count)
        expect(Math.min(x, count - 1 - x, y, count - 1 - y)).toBeGreaterThanOrEqual(margin)
        data.fill(0, i * 4, i * 4 + 3)
      }
    }
    expect(jsQR(data, count, count)?.data).toEqual(text)
  })
  it('refuses oversized payloads, ambiguous pixels and settings that invert the border', () => {
    expect(codeFor(' \n ')).toBe('qrEmpty')
    expect(codeFor('x'.repeat(121))).toBe('qrLength')
    expect(codeFor('ä'.repeat(61))).toBe('qrLength')
    expect(codeFor('\ud800')).toBe('qrEncoding')
    expect(codeFor('  Hello world ')).toMatchObject({ text: 'Hello world' })
    const proc = rasterProcess(25, 33)
    expect(sampleCount(16, 33, { ...proc, invert: true })).toBe('qrMode')
    expect(sampleCount(16, 33, { ...proc, threshold: 0 })).toBe('qrMode')
    expect(sampleCount(16, 33, newProcess('line'))).toBe('qrMode')
    expect(sampleCount(1, 33, proc)).toBe('qrPitch')
    expect(sampleCount(999, 33, proc)).toBe('qrPitch')
    expect(() => qrPixels(qrMatrix('Desk'), 470)).toThrow('qrPitch')
  })
  it('keeps the margin on a rotated blank and does not mirror it', () => {
    const blank = {
      ...makeShape('ellipse', 'Plate', first.layers[0].id, 28, 40),
      mirrorX: true,
      rotation: 33,
    }
    const size = maxBlank(blank)
    expect(size).toBeGreaterThan(30)
    expect(codeBox(area, [blank], size + 1, blank)).toBe('qrBlankSize')
    expect(codeBox(area, [blank], size, blank)).toMatchObject({ rotation: 33 })
    const hidden = makeShape('rect', 'Reserved', 'hidden', 36, 43)
    expect(codeBox(area, [blank, hidden], size, blank)).toBe('qrOverlap')
    expect(codeBox(area, [blank], 0)).toEqual('qrSizeIssue')
    expect(codeBox(area, [blank], 140)).toEqual('qrNoSpace')
    expect(codeBox(area, [], size, blank)).toEqual('vectorExpired')
    const box = codeBox(area, [blank], size, blank)
    const code = codeFor('Test')
    if (typeof box === 'string' || typeof code === 'string') throw new Error()
    const cut = { ...first.layers[0], process: 'cut' as const }
    const before = { ...first, layers: [cut], objects: [blank] }
    const out = placeCode(before, t, code, box, rasterProcess(size, code.matrix.length))!
    expect(before.objects).toEqual([blank])
    expect(out.project.layers.map((l) => l.process)).toEqual(['engrave', 'cut'])
    const o = out.project.objects[1]
    expect(isQrArtwork(o)).toBe(true)
    expect(o.mirrorX).toBe(false)
    expect(centerOf(o)[0]).toBeCloseTo(centerOf(blank)[0], 3)
    expect(centerOf(o)[1]).toBeCloseTo(centerOf(blank)[1], 3)
    const revised = codeFor('Other')
    if (typeof revised === 'string') throw new Error()
    const edit = placeCode(out.project, t, revised, box, out.project.layers[0].engrave, o)!
    expect(edit.project.layers).toBe(out.project.layers)
    expect(edit.project.objects[1]).toMatchObject({ id: o.id, layer: o.layer, text: 'Other' })
    expect(o.text).toBe('Test')
    expect(edit.project.objects[1].image).not.toEqual(o.image)
    expect(
      placeCode(
        { ...before, layers: Array.from({ length: 64 }, () => newLayer('existing')) },
        t,
        code,
        box,
        rasterProcess(size, code.matrix.length),
      ),
    ).toBeUndefined()
  })
})
