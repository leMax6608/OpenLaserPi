import { expect, test } from 'vitest'
import { areaOf, estimateOffcuts } from '../src/features/studio/offcuts'
const rect = (minX: number, minY: number, maxX: number, maxY: number) => ({
  minX,
  minY,
  maxX,
  maxY,
})
const sheet = rect(1, 1, 11, 11)
test('reserves the union inside the margin and finds disjoint remaining strips', () => {
  const boxes = [rect(0, 0, 6, 6), rect(4, 4, 11, 6), rect(2, 2, 3, 3)]
  const result = estimateOffcuts(sheet, boxes)
  expect(result.total).toBe(100)
  expect(result.used).toBe(25 + 14 - 4)
  expect(result.pieces).toEqual([rect(1, 6, 11, 11), rect(6, 1, 11, 4)])
  expect(estimateOffcuts(sheet, [sheet]).pieces).toEqual([])
  expect(estimateOffcuts(sheet, []).pieces).toEqual([sheet])
  expect(estimateOffcuts(sheet, [rect(2, 2, 10, 10)], 2).used).toBe(100)
})
test('compares the maximum empty rectangle against an exhaustive grid', () => {
  let seed = 5
  const next = () => {
    seed = (seed * 48271) % 2147483647
    return seed % 6
  }
  for (let trial = 0; trial < 40; trial++) {
    const occupied = Array.from({ length: 6 }, () => {
      const x = next(),
        y = next()
      return rect(x, y, x + 1, y + 1)
    })
    const result = estimateOffcuts(rect(0, 0, 6, 6), occupied)
    const intersects = (a: typeof sheet, b: typeof sheet) =>
      a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY
    for (const piece of result.pieces) {
      let best = 0
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 6; j++)
          for (let x = i + 1; x <= 6; x++)
            for (let y = j + 1; y <= 6; y++) {
              const box = rect(i, j, x, y)
              if (!occupied.some((o) => intersects(o, box))) best = Math.max(best, areaOf(box))
            }
      expect(areaOf(piece)).toBe(best)
      expect(occupied.some((o) => intersects(o, piece))).toBe(false)
      occupied.push(piece)
    }
  }
})
