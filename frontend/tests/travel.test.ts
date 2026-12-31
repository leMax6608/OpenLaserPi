import { describe, expect, it } from 'vitest'
import { manualAccess } from '../src/features/machine/manualAccess'
import type { Machine } from '../src/api/types'
import {
  jogIssue,
  centerTarget,
  planTravel,
  targetFrom,
  type Target,
} from '../src/features/machine/travel'

const m = {
  profile: { axes: 'XY', width: 70, height: 60, maxFeed: 6000 },
  simulation: false,
  work: [5, 5, 0],
  offset: [10, 20, 0],
  position: [15, 25, 0],
  usb: { active: true, steps: [100, 200], feedLimit: 1500 },
} as Machine
const plan = (p: Target, speed = 600) => planTravel(m, true, p, speed)
describe('Manual work positioning', () => {
  it('uses the same signed coordinates as the GRBL path planner', () => {
    const r = plan({ x: -10, y: -20, width: 70, height: 60 })
    expect(r.issue).toBe('')
    expect(r.dx).toBe(-15)
    expect(r.dy).toBe(-25)
    expect(r.bed).toMatchObject({ minX: -10, maxX: 60, minY: -20, maxY: 40 })
    expect(r.distance).toBeCloseTo(Math.hypot(15, 25) + 260)
    expect(centerTarget(r.bed, { x: 10, y: 15, width: 20, height: 30 })).toEqual({ x: 15, y: -5 })
    expect(centerTarget(r.bed, { x: 0, y: 0 })).toEqual({ x: 25, y: 10 })
  })
  it('uses decimal marks and converts inches before rounding the wire coordinates', () => {
    const fields = { x: '-0,125', y: '0.3', width: '1', height: '1,25' }
    expect(targetFrom(fields, true, 25.4)).toEqual({
      x: -3.175,
      y: 7.62,
      width: 25.4,
      height: 31.75,
    })
    expect(targetFrom(fields, false, 1)).toEqual({ x: -0.125, y: 0.3 })
    expect(targetFrom({ ...fields, x: '0.1234567' }, false, 1).x).toBe(0.1235)
  })
  it.each([
    [{ x: 5, y: 5 }, 'error.targetHere'],
    [{ x: 5.0001, y: 5 }, 'error.usbStep'],
    [{ x: 5, y: 5, width: 10, height: 0.001 }, 'error.usbStep'],
    [{ x: 5, y: 5, width: -1, height: 6 }, 'travelNumbers'],
    [{ x: -10, y: -20, width: 70, height: 60.0001 }, 'error.bounds'],
    [{ x: NaN, y: 0 }, 'travelNumbers'],
  ] as const)('rejects %o', (target, reason) => {
    expect(plan(target).issue).toBe(reason)
  })
  it('checks remaining step distance independently for each axis', () => {
    expect(jogIssue(m, 'X', -0.005)).toBe('error.usbStep')
    expect(jogIssue(m, 'Y', -0.005)).toBe('')
    expect(jogIssue(m, 'X', -15)).toBe('')
    expect(jogIssue(m, 'X', -15.001)).toBe('error.bounds')
    expect(jogIssue(m, 'Y', 35.001)).toBe('error.bounds')
  })
  it('checks Z travel and rotation in their own units', () => {
    const xyz: Machine = { ...m, profile: { ...m.profile, axes: 'XYZ', zTravel: 5 } }
    expect(jogIssue(xyz, 'Z', 5)).toBe('')
    expect(jogIssue(xyz, 'Z', 5.01)).toBe('error.bounds')
    expect(jogIssue(xyz, 'Z', -1)).toBe('error.bounds')
    const rotary: Machine = { ...m, profile: { ...m.profile, axes: 'XYA' } }
    expect(jogIssue(rotary, 'A', -360)).toBe('')
    expect(jogIssue(rotary, 'A', 361)).toBe('error.bounds')
    expect(jogIssue(rotary, 'Z', 1)).toBe('error.changedState')
  })
  it('uses the live speed cap and expires on stale data', () => {
    expect(plan({ x: 0, y: 0 }, 1500.0001).issue).toBe('error.feed')
    expect(planTravel(m, false, { x: 0, y: 0 }, 600).issue).toBe('error.changedState')
  })
})

describe('Manual access', () => {
  const active = {
    ...m,
    connected: true,
    state: 'idle',
    air: false,
    usb: { ...m.usb, owned: true },
  } as Machine
  it('distinguishes operating state from a missing connection', () => {
    expect(manualAccess(active, true, true)).toEqual({ idle: true, free: true, reason: null })
    for (const [state, reason] of [
      ['paused', 'manualPaused'],
      ['running', 'studioNeedsIdle'],
      ['homing', 'studioNeedsIdle'],
      ['unreferenced', 'usbPrepare'],
      ['alarm', 'manualFault'],
      ['unknown', 'studioNeedsIdle'],
    ]) {
      expect(manualAccess({ ...active, state }, true, true)).toEqual({
        idle: false,
        free: false,
        reason,
      })
    }
    expect(manualAccess({ ...active, connected: false }, true, true).reason).toBe('needIdle')
    expect(manualAccess({ ...active, air: true }, true, true)).toEqual({
      idle: false,
      free: true,
      reason: 'error.airActive',
    })
  })
  it('requires live feedback, a known pose and the session that owns the connection', () => {
    for (const patch of [
      { work: null },
      { position: null },
      { offset: null },
      { usb: { ...active.usb, owned: false } },
      { usb: { ...active.usb, active: false } },
      { usb: { ...active.usb, uncertain: true } },
    ]) {
      expect(manualAccess({ ...active, ...patch } as Machine, true, true)).toMatchObject({
        idle: false,
        free: false,
      })
    }
    expect(manualAccess(active, false, true).reason).toBe('offline')
    expect(manualAccess(active, true, false).reason).toBe('readOnly')
  })
})
