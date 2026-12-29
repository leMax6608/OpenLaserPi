import { describe, expect, it } from 'vitest'
import type { Machine, Profile } from '../src/api/types'
import { makeShape, bounds, newDesign } from '../src/features/studio/model'
import {
  centered,
  workArea,
  canPlace,
  drawingArea,
  initialPosition,
  selectionFrame,
  ticks,
} from '../src/features/studio/workArea'
import { translator } from '../src/locales'

const machine = {
  simulation: true,
  profile: { width: 380, height: 385 } as Profile,
  offset: [55, 87.5, 0],
}
const area = workArea(machine, true)
describe('work-space limits', () => {
  it('uses the same shift for bounds, new geometry, metric and inch rulers', () => {
    expect(area).toEqual({
      known: true,
      w: 380,
      h: 385,
      minX: -55,
      minY: -87.5,
      maxX: 325,
      maxY: 297.5,
    })
    expect(initialPosition(area, 80, 50, 0)).toEqual({ x: 95, y: 80 })
    expect(initialPosition(area, 378, 380, 2)).toEqual({ x: -53, y: -82.5 })
    expect(ticks(-350, 850, 50, -55, 325)).toEqual([-50, 0, 50, 100, 150, 200, 250, 300])
    expect(ticks(-200, 270, 25.4, -55, 325)).toEqual([-50.8, -25.4, 0, 25.4, 50.8])
    expect(ticks(-200, 10, 1, -55, 325)).toEqual([])
    expect(ticks(-1, 2000, 0.00001, -55, 325)).toHaveLength(150)
    expect(ticks(0, 100, 0, 0, 100)).toEqual([])
  })
  it('requires a live virtual frame before offering centering', () => {
    for (const ctx of [
      workArea({ ...machine, offset: null }, true),
      workArea({ ...machine, simulation: false }, true),
      workArea({ ...machine, profile: { ...machine.profile, width: null } }, true),
      workArea({ ...machine, offset: [NaN, 0, 0] }, true),
      workArea(machine, false),
    ]) {
      expect(ctx.known).toBe(false)
      expect(selectionFrame(ctx, [makeShape('rect', 'Demo', 'a', 0, 0)])).toBeUndefined()
    }
  })
  it('moves a rotated selection together, preserving other shapes and undo state', () => {
    const project = newDesign(translator('de'), 'simulator')
    const first = { ...makeShape('rect', 'First', 'a', 320, 160), rotation: 39, mirrorX: true }
    const second = makeShape('line', 'Second', 'a', 270, 100)
    const rest = makeShape('ellipse', 'Keep', 'a', 75, 75)
    project.objects = [first, second, rest]
    expect(selectionFrame(area, [first, second])).toMatchObject({ fits: true, outside: true })
    const after = centered(project, [first, second], area)
    expect(after.objects[2]).toBe(rest)
    expect(after.objects[0].x - after.objects[1].x).toBeCloseTo(50, 5)
    expect(first.x).toBe(320)
    const result = bounds(after.objects.slice(0, 2))
    expect((result.minX + result.maxX) / 2 + 55).toBeCloseTo(190, 3)
    expect((result.minY + result.maxY) / 2 + 87.5).toBeCloseTo(192.5, 3)
    expect(selectionFrame(area, after.objects.slice(0, 2))?.outside).toBe(false)
    expect(centered(project, [{ ...first, width: 900 }], area)).toBe(project)
    expect(centered(project, [], area)).toBe(project)
  })
})

describe('drawing with a disconnected profile', () => {
  const profile = { width: 380, height: 385 } as Profile
  const disconnected = {
    ...machine,
    profile,
    simulation: false,
    state: 'disconnected',
    connected: false,
    inspection: false,
    observation: null,
    job: null,
    fault: null,
  }
  it('can place a design with nominal dimensions without asserting a real origin', () => {
    const plan = drawingArea(disconnected, true)
    expect(plan).toMatchObject({
      known: false,
      planning: true,
      minX: 0,
      minY: 0,
      maxX: 380,
      maxY: 385,
    })
    expect(canPlace(plan)).toBe(true)
    expect(canPlace(workArea(disconnected, true))).toBe(false)
    expect(
      drawingArea({ ...disconnected, simulation: true, connected: true, state: 'idle' }, true),
    ).toMatchObject({
      known: true,
      planning: false,
      minX: -55,
      minY: -87.5,
    })
  })

  it('does not silently fall back during faults, stale status, inspection or incomplete profiles', () => {
    expect(canPlace(drawingArea(disconnected, false))).toBe(false)
    for (const change of [
      { state: 'unknown' },
      { state: 'alarm' },
      { state: 'idle' },
      { state: 'running' },
      { connected: true },
      { inspection: true },
      { fault: 'fault' },
      { usb: { active: false, uncertain: true } as Machine['usb'] },
      { profile: { ...profile, width: null } },
      { profile: { ...profile, height: NaN } },
    ]) {
      expect(canPlace(drawingArea({ ...disconnected, ...change }, true))).toBe(false)
    }
  })
})
