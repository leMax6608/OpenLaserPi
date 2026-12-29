import { describe, it, expect } from 'vitest'
import type { Segment } from '../src/api/types'
import { shownSegments, moveBounds, nearestSegment, workPoints } from '../src/features/path/steps'

const steps: Segment[] = [
  [0, 0, 10, 5, 0, 1200, 1, 0],
  [10, 5, 20, 5, 22, 523, 2, 0],
  [20, 5, 10, 15, 0, 1200, 5, 1],
  [10, 15, 10, 5, 0.00005, 523, 6, 1],
  [10, 5, 20, 5, 76, 523, 7, 1],
]
describe('Planned moves', () => {
  it('applies display filters and inclusive command ordinals to trace selection together', () => {
    expect(shownSegments(steps, true, true, -1)).toEqual([0, 1, 2, 3, 4])
    expect(shownSegments(steps, true, false, -1)).toEqual([0, 2])
    expect(shownSegments(steps, false, true, 1)).toEqual([3, 4])
    expect(shownSegments(steps, true, true, -1, { first: 2, last: 6 })).toEqual([1, 2, 3])
    expect(shownSegments(steps, true, true, 0, { first: 5, last: 7 })).toEqual([])
    expect(shownSegments(steps, false, false, -1)).toEqual([])
  })
  it('selects the nearest visible chord and keeps a chosen pass on ties', () => {
    expect(nearestSegment(steps, [1, 3], 13, 5.3, 1)).toBe(1)
    expect(nearestSegment(steps, [1, 3, 4], 13, 5.3, 1, 4)).toBe(4)
    expect(nearestSegment(steps, [3], 13, 5.3, 1)).toBe(-1)
    expect(nearestSegment(steps, [3], 10, 15.1, 1)).toBe(3)
    expect(nearestSegment(steps, [3], 10, 19, 1)).toBe(-1)
    expect(nearestSegment(steps, [], 13, 5.3, 1)).toBe(-1)
  })
  it('converts only the readout to work coordinates, including negative values', () => {
    expect(workPoints(steps[2], [15.1, 13.2])).toEqual([4.9, -8.2, -5.1, 1.8])
    expect(moveBounds(steps[2])).toEqual([10, 5, 20, 15])
  })
})
