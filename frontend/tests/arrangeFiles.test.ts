import { describe, expect, it } from 'vitest'
import { arrangeFiles, type Placed } from '../src/features/studio/arrangeFiles'
import type { Region } from '../src/features/studio/placement'
import { makeShape, bounds } from '../src/features/studio/model'

const box = { minX: -50, minY: -10, maxX: 50, maxY: 40 }
const tile = { width: 20, height: 15 }
const source = [tile, { width: 12, height: 18 }, { width: 28, height: 20 }]
const rectangle = (s: Placed) => ({
  minX: s.x,
  maxX: s.x + s.width,
  minY: s.y,
  maxY: s.y + s.height,
})
function clear(a: Region, b: Region, gap: number) {
  return Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY) >= gap - 1e-8
}

describe('Batch import placement', () => {
  it('uses the shifted work origin, preserves differing dimensions and lays out from top left', () => {
    const result = arrangeFiles(box, [], source, 2, 2, false)!
    expect(result).toMatchObject({
      width: 42,
      height: 40,
      x: -21,
      y: -5,
      columns: 2,
      rows: 2,
      scale: 1,
    })
    expect(result.items).toEqual([
      { x: -17, y: 18.5, width: 20, height: 15 },
      { x: 9, y: 17, width: 12, height: 18 },
      { x: -21, y: -5, width: 28, height: 20 },
    ])
  })
  it('searches both sides of a rotated shape and leaves the requested clearance', () => {
    const shape = {
      ...makeShape('rect', 'older', 'hidden', -18, 8),
      width: 36,
      height: 10,
      rotation: 90,
    }
    const before = bounds([shape])
    const result = arrangeFiles(box, [before], [tile, tile], 5, 0, false)!
    expect(result.columns).toBe(1)
    expect(result.items.every((item) => clear(rectangle(item), before, 5))).toBe(true)
    expect(bounds([shape])).toEqual(before)
  })
  it('does not silently resize oversized artwork or shrink the gap with the artwork', () => {
    const wide = [
      { width: 120, height: 60 },
      { width: 80, height: 20 },
    ]
    expect(arrangeFiles(box, [], wide, 10, 2, false)).toBeUndefined()
    const result = arrangeFiles(box, [], wide, 10, 2, true)!
    expect(result.scale).toBe(0.45)
    expect(result.items[0].width).toBe(54)
    expect(result.items[1].height).toBe(9)
    expect(result.items[1].x - result.items[0].x).toBe(64)
    expect(wide[0].width).toBe(120)
  })
  it('refuses occupied stock, bad gaps, invalid inputs or an impossible inter-part clearance', () => {
    expect(arrangeFiles(box, [box], source, 2, 0, true)).toBeUndefined()
    for (const gap of [-1, NaN, Infinity, 501, 60])
      expect(arrangeFiles(box, [], source, gap, 2, true)).toBeUndefined()
    expect(arrangeFiles(box, [], source, 1, 1.5, true)).toBeUndefined()
    expect(arrangeFiles(box, [], [], 1, 1, true)).toBeUndefined()
    expect(arrangeFiles(box, [], [tile], 1, 1, false)?.items).toEqual([{ ...tile, x: -10, y: 7.5 }])
    expect(arrangeFiles(box, [], Array(13).fill(tile), 1, 1, true)).toBeUndefined()
    expect(arrangeFiles(box, [], [tile, { width: 0, height: 1 }], 1, 1, true)).toBeUndefined()
    expect(arrangeFiles(box, [{ ...box, minX: NaN }], source, 2, 0, true)).toBeUndefined()
  })
  it('prefers the original size, and keeps fractional parts inside the sheet with no overlap', () => {
    let count = 0
    const area = { minX: 2.00005, minY: 4.7, maxX: 64.00002, maxY: 45.8 }
    const obstacles = [
      { minX: 14.5, minY: 16, maxX: 25, maxY: 28.2 },
      { minX: 48, minY: 35, maxX: 56, maxY: 45.8 },
    ]
    for (let n = 2; n <= 12; n++) {
      const parts = Array.from({ length: n }, (_, i) => ({
        width: 7.182125 + i / 9,
        height: 8.272773 + (i % 3),
      }))
      for (let cols = 0; cols <= n; cols++) {
        const gap = 1.75001
        const plan = arrangeFiles(area, obstacles, parts, gap, cols, true)
        if (!plan) continue
        count++
        expect(plan.scale).toBeLessThanOrEqual(1)
        const placed = [...obstacles]
        for (const item of plan.items) {
          const slot = rectangle(item)
          expect(slot.minX).toBeGreaterThanOrEqual(area.minX)
          expect(slot.minY).toBeGreaterThanOrEqual(area.minY)
          expect(slot.maxX).toBeLessThanOrEqual(area.maxX + 1e-8)
          expect(slot.maxY).toBeLessThanOrEqual(area.maxY + 1e-8)
          expect(placed.every((other) => clear(slot, other, gap))).toBe(true)
          placed.push(slot)
        }
      }
    }
    expect(count).toBeGreaterThan(50)
  })
})
