import { describe, it, expect } from 'vitest'
import type { Preview, Profile } from '../src/api/types'
import { emptyChecks, expectations, exportReport, headerDifference } from '../src/features/exchange'

describe('Compiled program review', () => {
  it('excludes free text, machine identifiers, paths and source pixels from a report', () => {
    const p = {
      position: [0, 0, 0],
      markBounds: [2, 3, 7, 9],
      offset: [0, 0, 0],
      segments: [[0, 0, 1, 1, 20, 900, 2, 0]],
      layers: ['secret'],
      program: { header: null },
    } as Preview
    const cfg = {
      name: 'secret',
      port: 'secret',
      width: 400,
      height: 200,
      maxPower: 1000,
      maxFeed: 6000,
      protocol: 'simulator',
      axes: 'XY',
    } as Profile
    const data = exportReport(p, cfg, 'file-hash')
    expect(data).not.toHaveProperty('segments')
    expect(data.hash).toBe('file-hash')
    expect(JSON.stringify(data)).not.toContain('secret')
    expect(data.profile.maxPower).toBe(1000)
  })
  it('warns about origin differences above the stated display threshold', () => {
    const p = {
      markBounds: [0, 0, 4, 8],
      program: { header: { bounds: [0.001, 0, 4, 8] } },
    } as Preview
    expect(headerDifference(p)).toBe(false)
    expect(headerDifference({ ...p, markBounds: [2, 0, 6, 8] })).toBe(true)
    expect(headerDifference({ ...p, markBounds: null })).toBe(true)
    expect(headerDifference({} as Preview)).toBe(false)
  })
  it('never sends a conflicting maximum or any unasked-for changes', () => {
    expect(expectations(emptyChecks, 1000)).toEqual({ valid: true, review: undefined })
    const check = { ...emptyChecks, pin: true }
    expect(expectations(check, 1000).review).toEqual({ sValueMax: null, pinStart: true })
    for (const limit of ['12', '0', '-1000', '2e4', '1,000', '1000.0', '65536', 'abc']) {
      expect(expectations({ ...check, limit }, 1000)).toEqual({ valid: false, review: undefined })
    }
    expect(expectations({ ...check, limit: '1000' }, 1000)).toEqual({
      valid: true,
      review: { sValueMax: 1000, pinStart: true },
    })
  })
})
