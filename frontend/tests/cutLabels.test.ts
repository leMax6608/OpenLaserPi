import { expect, test } from 'vitest'
import { cutLabels } from '../src/features/path/cutLabels'
import type { Segment } from '../src/api/types'
test('uses compiler order for filtered and sampled paths without renumbering', () => {
  const segments: Segment[] = [
    [0, 0, 4, 5, 0, 0, 12, 2],
    [4, 5, 8, 7, 90, 0, 13, 2],
    [8, 7, 3, 7, 50, 0, 27, 3],
  ]
  const ranges = [
    { first: 11, last: 15 },
    { first: 16, last: 18 },
    { first: 26, last: 29 },
  ]
  expect(cutLabels(segments, ranges, -1, true, true)).toEqual([
    { order: 1, x: 4, y: 5 },
    { order: 3, x: 3, y: 7 },
  ])
  expect(cutLabels(segments, ranges, 3, false, true)).toEqual([{ order: 3, x: 3, y: 7 }])
  expect(cutLabels(segments, ranges, 2, false, true)).toEqual([{ order: 1, x: 8, y: 7 }])
})
