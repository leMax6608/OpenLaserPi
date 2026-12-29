import { describe, expect, it } from 'vitest'
import { translator } from '../src/locales'
import {
  bounds,
  copyCapacity,
  makeShape,
  newDesign,
  newLayer,
  newProcess,
} from '../src/features/studio/model'
import { anchors, placementObjects } from '../src/features/studio/placement'
import { arrange, nearby } from '../src/features/studio/series'

const bed = { minX: -20, minY: -10, maxX: 380, maxY: 390, w: 400, h: 400, known: true }
const options = { anchor: 'ne' as const, sheet: { width: 260, height: 130 }, margin: 5 }
const series = { count: 5, gap: 5, seed: 'sample' }
function project() {
  const p = newDesign(translator('de'), 'simulator')
  p.objects = [makeShape('rect', 'Card', p.layers[0].id, 160, 175)]
  return p
}

describe('Arranging multiple pieces as one project edit', () => {
  it('uses the entire original once and fits an incomplete row against the chosen edge', () => {
    const p = project()
    const before = JSON.stringify(p)
    const result = arrange(p, p.objects, bed, options, series)
    if (result.issue) throw Error(result.issue)
    expect(result.capacity).toBe(6)
    expect(result.layout).toEqual({ columns: 3, rows: 2, count: 5 })
    expect(result.moved.map((o) => [o.x, o.y])).toEqual([
      [175, 75],
      [90, 75],
      [5, 75],
      [175, 20],
      [90, 20],
    ])
    expect(result.moved[0].id).toBe(p.objects[0].id)
    expect(result.moved[4].name).toBe('Card (5)')
    expect(result.box).toMatchObject({ minX: 5, minY: 20, maxX: 255, maxY: 125 })
    expect(JSON.stringify(p)).toBe(before)
    expect(result.result.layers).toBe(p.layers)
    expect(arrange(p, p.objects, bed, options, series)).toEqual(result)
  })
  it('centers a short final row and accepts an explicit column count', () => {
    const p = project()
    const plan = arrange(
      p,
      p.objects,
      bed,
      { ...options, anchor: 'center' },
      { ...series, count: 3, columns: 2 },
    )
    if (plan.issue) throw Error(plan.issue)
    expect(plan.capacity).toBe(4)
    expect(plan.moved.map((o) => [o.x, o.y])).toEqual([
      [47.5, 12.5],
      [132.5, 12.5],
      [90, 67.5],
    ])
  })
  it('keeps mirrored group members, local settings, hidden objects and layer references intact', () => {
    const p = project()
    const layer = newLayer('Face')
    p.layers.push(layer, { ...newLayer('Notes'), visible: false })
    p.objects[0] = { ...p.objects[0], name: '😀'.repeat(96), group: 'g' }
    p.objects.push(
      {
        ...makeShape('ellipse', 'Hole', layer.id, 170, 180),
        width: 10,
        height: 10,
        rotation: 36,
        mirrorX: true,
        group: 'g',
        override: { ...newProcess('line'), power: 7.25 },
      },
      makeShape('rect', 'Note', p.layers[2].id, 0, 0),
    )
    const selection = placementObjects(p, [])
    const result = arrange(p, selection, bed, options, series)
    if (result.issue) throw Error(result.issue)
    expect(result.result.objects[2]).toBe(p.objects[2])
    expect(result.moved).toHaveLength(10)
    expect(new Set(result.moved.map((o) => o.id)).size).toBe(10)
    expect(new Set(result.moved.map((o) => o.group)).size).toBe(5)
    for (let i = 0; i < 10; i += 2) {
      const [a, b] = result.moved.slice(i, i + 2)
      expect(a.group).toBe(b.group)
      expect(Array.from(a.name).length).toBeLessThanOrEqual(96)
      expect([b.x - a.x, b.y - a.y]).toEqual([10, 5])
      expect(b).toMatchObject({
        mirrorX: true,
        rotation: 36,
        layer: layer.id,
        override: { power: 7.25 },
      })
    }
    expect(arrange(p, [selection[0]], bed, options, series).issue).toBe('placeGroup')
  })
  it.each(anchors)(
    'preserves fractional clearance for rotated and mirrored shapes at %s',
    (anchor) => {
      const p = project()
      for (let angle = 0; angle < 360; angle += 7) {
        p.objects[0] = {
          ...p.objects[0],
          x: 20.001296,
          y: 3.000069,
          width: 32.337,
          height: 13.003,
          rotation: angle,
          mirrorX: true,
        }
        const result = arrange(
          p,
          p.objects,
          bed,
          { anchor, margin: 4.05 },
          { ...series, count: 7, gap: 1.55, columns: 3 },
        )
        if (result.issue) throw Error(result.issue)
        const boxes = result.moved.map((o) => bounds([o]))
        for (let i = 0; i < boxes.length; i++) {
          const a = boxes[i]
          expect(a.minX).toBeGreaterThanOrEqual(-15.950001)
          expect(a.maxY).toBeLessThanOrEqual(385.950001)
          for (const b of boxes.slice(i + 1)) {
            expect(
              Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY),
            ).toBeGreaterThanOrEqual(1.549999)
          }
        }
      }
    },
  )
  it('rejects invalid quantities, impossible clearances and stale geometry without silently clipping', () => {
    const p = project()
    for (const n of [0, -1, 1.5, NaN, Infinity]) {
      expect(arrange(p, p.objects, bed, options, { ...series, count: n }).issue).toBe(
        'seriesCountError',
      )
      expect(arrange(p, p.objects, bed, options, { ...series, columns: n }).issue).toBe(
        'seriesColumnsError',
      )
    }
    for (const gap of [0, -1, NaN, Infinity, 0.0001])
      expect(arrange(p, p.objects, bed, options, { ...series, gap }).issue).toBe('seriesGapError')
    expect(arrange(p, p.objects, bed, options, { ...series, count: 7 })).toMatchObject({
      issue: 'seriesSpace',
      capacity: 6,
    })
    expect(arrange(p, p.objects, bed, options, { ...series, columns: 4 }).issue).toBe(
      'seriesColumnsError',
    )
    expect(arrange(p, p.objects, { ...bed, known: false }, options, series).issue).toBe(
      'placeUnknown',
    )
    expect(arrange(p, p.objects, bed, { ...options, margin: 300 }, series).issue).toBe(
      'placeTooLarge',
    )
  })
  it('checks raster, point and object budgets before generating any excess copies', () => {
    const p = project()
    expect(copyCapacity(p, p.objects)).toBe(1000)
    p.objects[0] = {
      ...p.objects[0],
      kind: 'image',
      image: { cols: 1000, rows: 900, pixels: 'A'.repeat(1200000) },
    }
    expect(arrange(p, p.objects, bed, options, series)).toMatchObject({
      issue: 'seriesLimit',
      capacity: 2,
    })
    p.objects[0] = {
      ...p.objects[0],
      image: null,
      kind: 'path',
      paths: [Array.from({ length: 50000 }, (_, i) => [i % 2, i % 2])],
    }
    expect(copyCapacity(p, p.objects)).toBe(1)
    expect(arrange(p, p.objects, bed, options, { ...series, count: 1e9 })).toEqual({
      issue: 'seriesLimit',
      capacity: 1,
    })
  })
  it('identifies nearby unselected shapes without moving or copying them', () => {
    const p = project()
    const a = makeShape('rect', 'Keep', p.layers[0].id, 175, 75)
    p.objects.push(a)
    const source = [p.objects[0]]
    const result = arrange(p, source, bed, options, series)
    if (result.issue) throw Error(result.issue)
    expect(result.result.objects[1]).toBe(a)
    expect(nearby(p, source, result.moved)).toEqual({ others: [a], overlap: true })
    a.x = 300
    expect(nearby(p, source, result.moved).overlap).toBe(false)
  })
})
