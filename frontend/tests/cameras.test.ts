import { describe, it, expect } from 'vitest'
import type { Camera } from '../src/features/cameras/model'
import {
  parseMark,
  complete,
  startPoints,
  percent,
  plotted,
  emptyPoint,
} from '../src/features/cameras/alignment'

describe('Independent image observations', () => {
  const chart = { provider: 'chart' } as Camera
  const physical = { provider: 'usb' } as Camera
  it('separates the lower-left bed reference from the upper-left image', () => {
    const p = startPoints(chart, 'alignment', 405, 400, 'de')
    expect(p[0]).toEqual({ x: '101,25', y: '300', u: '', v: '' })
    expect(p[1].x).toBe('303,75')
    expect(p[2].y).toBe('100')
    expect(p.every((d) => !complete(parseMark(d, 405, 400), true))).toBe(true)
    const ready = parseMark({ ...p[0], u: '25', v: '25,5' }, 405, 400)
    expect(ready).toEqual({ x: 101.25, y: 300, u: 0.25, v: 0.255 })
    expect(complete(ready, true)).toBe(true)
  })
  it('does not invent any points for physical sources', () => {
    for (const purpose of ['corners', 'alignment'] as const) {
      const drafts = startPoints(physical, purpose, 400, 400, 'en')
      expect(drafts).toEqual(Array(purpose === 'corners' ? 4 : 3).fill(emptyPoint))
      expect(drafts.every((d) => !plotted(parseMark(d, 400, 400)))).toBe(true)
    }
    expect(
      startPoints(chart, 'corners', 400, 400, 'en').every((p) =>
        complete(parseMark(p, 400, 400), false),
      ),
    ).toBe(true)
  })
  it('keeps negative, missing or overflow marks out of reports', () => {
    const p = { x: '99', y: '198', u: '100', v: '0' }
    expect(complete(parseMark(p, 100, 200), true)).toBe(true)
    for (const error of [
      { x: '101' },
      { y: '200,01' },
      { x: '-1' },
      { v: '' },
      { u: 'Infinity' },
      { x: '8e12' },
      { u: '25%' },
    ]) {
      expect(complete(parseMark({ ...p, ...error }, 100, 200), true)).toBe(false)
    }
    expect([percent(-0.1, 'de'), percent(1.001, 'en'), percent(0.198, 'de')]).toEqual([
      '0',
      '100',
      '19,8',
    ])
  })
})
