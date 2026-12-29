import { describe, it, expect } from 'vitest'
import { translator } from '../src/locales'
import { bounds, makeShape, newDesign, newLayer } from '../src/features/studio/model'
import { anchors, placementObjects, positionDesign } from '../src/features/studio/placement'

const area = { minX: -80, minY: -50, maxX: 320, maxY: 350, w: 400, h: 400, known: true }
function drawing() {
  const p = newDesign(translator('de'), 'simulator')
  p.objects = [makeShape('rect', 'A', p.layers[0].id, 16, 24)]
  return p
}
describe('Positioning relative to the machine bed or material at work zero', () => {
  it.each(anchors)(
    'positions the real bounds at %s, including shifted work coordinates',
    (anchor) => {
      const p = drawing()
      const before = JSON.stringify(p)
      const result = positionDesign(p, p.objects, area, { margin: 4.5, anchor })
      if (result.issue) throw Error(result.issue)
      const i = anchors.indexOf(anchor)
      expect(result.box.minX).toBe([-75.5, 80, 235.5][i % 3])
      expect(result.box.minY).toBe([295.5, 125, -45.5][Math.floor(i / 3)])
      expect(result.result.objects[0].width).toBe(80)
      expect(JSON.stringify(p)).toBe(before)
      expect(result.result.layers).toBe(p.layers)
    },
  )
  it('uses the work origin for the material lower-left and rejects oversize sheets', () => {
    const p = drawing()
    const options = { anchor: 'ne' as const, margin: 4, sheet: { width: 154, height: 99 } }
    const result = positionDesign(p, p.objects, area, options)
    expect(result.box).toMatchObject({ minX: 70, minY: 45, maxX: 150, maxY: 95 })
    expect(
      positionDesign(p, p.objects, area, { ...options, sheet: { width: 321, height: 80 } }).issue,
    ).toBe('placeStockLimit')
    expect(
      positionDesign(p, p.objects, area, { ...options, sheet: { width: NaN, height: 90 } }).issue,
    ).toBe('placeStockLimit')
    expect(positionDesign(p, p.objects, area, { ...options, margin: 30 }).issue).toBe(
      'placeTooLarge',
    )
    expect(positionDesign(p, p.objects, area, { ...options, margin: -1 }).issue).toBe(
      'placeMarginError',
    )
    expect(positionDesign(p, p.objects, area, { ...options, margin: NaN }).issue).toBe(
      'placeMarginError',
    )
    expect(positionDesign(p, p.objects, { ...area, known: false }, options).issue).toBe(
      'placeUnknown',
    )
  })
  it('moves a rotated mirrored group rigidly while keeping the hidden drawing and settings', () => {
    const p = drawing()
    p.layers.push({ ...newLayer('hidden'), visible: false })
    p.objects[0] = { ...p.objects[0], x: 20.501, y: 50, rotation: 33, group: 'both', mirrorX: true }
    p.objects.push({
      ...makeShape('ellipse', 'B', p.layers[0].id, 31, 20),
      width: 15,
      rotation: 56,
      group: 'both',
    })
    p.objects.push(makeShape('rect', 'C', p.layers[1].id, 0, 0))
    const source = placementObjects(p, [])
    expect(source).toHaveLength(2)
    expect(positionDesign(p, [source[0]], area, { anchor: 'nw', margin: 8 }).issue).toBe(
      'placeGroup',
    )
    const result = positionDesign(p, source, area, { anchor: 'nw', margin: 8 })
    if (result.issue) throw Error(result.issue)
    expect(result.box.minX).toBeCloseTo(-72, 3)
    expect(result.box.minX).toBeGreaterThanOrEqual(-72 - 1e-8)
    expect(result.box.maxY).toBeCloseTo(342, 3)
    expect(result.box.maxY).toBeLessThanOrEqual(342 + 1e-8)
    expect(result.moved[1].x - result.moved[0].x).toBeCloseTo(10.499, 6)
    expect(result.moved[1].y - result.moved[0].y).toBeCloseTo(-30, 6)
    expect(result.moved[0]).toMatchObject({ mirrorX: true, rotation: 33, group: 'both' })
    expect(result.result.objects[2]).toBe(p.objects[2])
    expect(bounds(source).width).toBeCloseTo(result.box.width, 6)
  })
  it('is idempotent at the edges of an inch-sized material across 360 angles', () => {
    const p = drawing()
    p.unit = 'in'
    for (let i = 0; i < 360; i++) {
      p.objects[0].rotation = i
      const options = {
        anchor: anchors[i % anchors.length],
        margin: 0.125 * 25.4,
        sheet: { width: 5 * 25.4, height: 5 * 25.4 },
      }
      const plan = positionDesign(p, p.objects, area, options)
      if (plan.issue) throw Error(plan.issue)
      expect(plan.box.minX).toBeGreaterThanOrEqual(options.margin - 1e-8)
      expect(plan.box.maxY).toBeLessThanOrEqual(127 - options.margin + 1e-8)
      const same = positionDesign(plan.result, plan.moved, area, options)
      expect(Math.abs(same.dx!) + Math.abs(same.dy!)).toBe(0)
    }
  })
})

describe('Opt-in shrink to fit', () => {
  it.each(anchors)(
    'shrinks rotated and mirrored groups together at %s without clipping after rounding',
    (anchor) => {
      const p = drawing()
      const l = p.layers[0]
      p.objects[0] = { ...p.objects[0], width: 395, height: 320, mirrorX: true, group: 'pair' }
      p.objects.push({
        ...makeShape('image', 'Bitmap', l.id, -121.4, -12.1),
        height: 50,
        rotation: 13.123,
        image: { cols: 2, rows: 1, pixels: 'AP8=' },
        group: 'pair',
        override: { ...l.engrave, power: 12.5 },
      })
      p.layers.push({ ...newLayer('hidden'), visible: false })
      p.objects.push(makeShape('rect', 'hidden', p.layers[1].id, 400, 800))
      const margin = 1.09996
      const sheet = { width: 160.00113, height: 145.012293 }
      const opts = { anchor, sheet, margin }
      for (let i = 0; i < 360; i += 11) {
        p.objects[0].rotation = i
        const part = placementObjects(p, [])
        const previous = JSON.stringify(p)
        expect(positionDesign(p, part, area, opts).issue).toBe('placeTooLarge')
        const next = positionDesign(p, part, area, opts, true)
        if (next.issue) throw Error(next.issue)
        expect(next.factor).toBeGreaterThan(0)
        expect(next.factor).toBeLessThan(1)
        const [a, b] = next.moved
        expect(a.width / part[0].width).toBeCloseTo(next.factor, 10)
        expect(b.height / part[1].height).toBeCloseTo(next.factor, 10)
        expect(b.x - a.x).toBeCloseTo((part[1].x - part[0].x) * next.factor, 8)
        expect(b.y - a.y).toBeCloseTo((part[1].y - part[0].y) * next.factor, 8)
        expect(a).toMatchObject({ rotation: i, mirrorX: true, group: 'pair' })
        expect(b.override).toBe(p.objects[1].override)
        expect(b.image).toBe(p.objects[1].image)
        expect(next.result.layers).toBe(p.layers)
        expect(next.result.objects[2]).toBe(p.objects[2])
        const { minX, minY, maxX, maxY } = next.box
        expect(Math.min(minX, minY)).toBeGreaterThanOrEqual(margin - 1e-8)
        expect(Math.min(sheet.width - maxX, sheet.height - maxY)).toBeGreaterThanOrEqual(
          margin - 1e-8,
        )
        expect(Number(Math.min(minX, minY).toFixed(4))).toBeGreaterThanOrEqual(margin - 1e-8)
        expect(sheet.height - Number(maxY.toFixed(4))).toBeGreaterThanOrEqual(margin - 1e-8)
        expect(sheet.width - Number(maxX.toFixed(4))).toBeGreaterThanOrEqual(margin - 1e-8)
        expect(JSON.stringify(p)).toBe(previous)
      }
    },
  )
  it('only shrinks complete, oversized geometry into a usable known area and never enlarges', () => {
    const p = drawing()
    const opts = { anchor: 'center' as const, margin: 4 }
    const same = positionDesign(p, p.objects, area, opts, true)
    expect(same.factor).toBe(1)
    expect(same.box).toMatchObject({ width: 80, height: 50 })
    const small = { ...opts, sheet: { width: 10, height: 20 } }
    expect(positionDesign(p, p.objects, { ...area, known: false }, small, true).issue).toBe(
      'placeUnknown',
    )
    expect(positionDesign(p, p.objects, area, { ...small, margin: 5 }, true).issue).toBe(
      'placeTooLarge',
    )
    p.objects[0].group = 'both'
    p.objects.push({ ...p.objects[0], id: 'other' })
    expect(positionDesign(p, p.objects.slice(0, 1), area, small, true).issue).toBe('placeGroup')
  })
  it('fits a horizontal contour with zero visible height at a shifted bed origin', () => {
    const p = drawing()
    p.objects[0] = {
      ...p.objects[0],
      kind: 'path',
      paths: [
        [
          [0, 0],
          [1, 0],
        ],
      ],
      width: 800,
    }
    const result = positionDesign(p, p.objects, area, { anchor: 'ne', margin: 5 }, true)
    expect(result.box).toMatchObject({ minX: -75, maxX: 315, minY: 345, maxY: 345 })
    expect(result.result?.objects[0].paths).toBe(p.objects[0].paths)
  })
})

describe('Place an existing design at a stationary work position', () => {
  it.each(anchors)('aligns the rotated, mirrored group at %s with no resize', (anchor) => {
    const p = drawing()
    p.objects[0] = { ...p.objects[0], x: 20.501, y: 50, rotation: 33, group: 'both', mirrorX: true }
    p.objects.push({
      ...makeShape('ellipse', 'B', p.layers[0].id, 31, 20),
      width: 15,
      rotation: 56,
      group: 'both',
    })
    const before = JSON.stringify(p)
    const head = { x: 120.0123, y: 102.5321 }
    const result = positionDesign(p, p.objects, area, { margin: 4.5, anchor, head })
    if (result.issue) throw Error(result.issue)
    const i = anchors.indexOf(anchor)
    const { box, moved } = result
    expect(box.minX + (box.width * (i % 3)) / 2).toBeCloseTo(head.x, 8)
    expect(box.maxY - (box.height * Math.floor(i / 3)) / 2).toBeCloseTo(head.y, 8)
    expect(moved[1].x - moved[0].x).toBeCloseTo(p.objects[1].x - p.objects[0].x, 8)
    expect(result.factor).toBe(1)
    expect(JSON.stringify(p)).toBe(before)
    expect(result.result.layers).toBe(p.layers)
  })
  it('respects sheet margins, a shifted lower limit, and rejects unknown references', () => {
    const p = drawing()
    const options = { anchor: 'sw' as const, margin: 4.5, head: { x: -75.5, y: -45.5 } }
    expect(positionDesign(p, p.objects, area, options).box).toMatchObject({
      minX: -75.5,
      minY: -45.5,
    })
    const sheet = { width: 100, height: 65 }
    for (const head of [
      { x: 4.499, y: 5 },
      { x: 17, y: 5 },
      { x: 5, y: -0.2 },
    ]) {
      expect(positionDesign(p, p.objects, area, { ...options, sheet, head }).issue).toBe(
        'placeHeadOutside',
      )
    }
    expect(
      positionDesign(p, p.objects, area, { ...options, sheet, head: { x: 4.5, y: 4.5 } }).box,
    ).toMatchObject({ minX: 4.5, minY: 4.5 })
    expect(
      positionDesign(p, p.objects, { ...area, known: false, planning: true }, options).issue,
    ).toBe('placeUnknown')
    expect(positionDesign(p, p.objects, area, { ...options, head: { x: NaN, y: 0 } }).issue).toBe(
      'placeUnknown',
    )
    expect(positionDesign(p, p.objects, area, options, true).issue).toBe('placeUnknown')
  })
})
