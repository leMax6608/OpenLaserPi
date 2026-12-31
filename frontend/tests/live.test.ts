import { describe, it, expect } from 'vitest'
import type { Snapshot } from '../src/api/types'
import { newer, reconnectDelay } from '../src/hooks/useLive'

const state = (instance: string, sequence: number) =>
  ({ instance, sequence, machine: {}, host: {} }) as Snapshot
describe('status ordering', () => {
  it('discards late and duplicate packets even in the same second', () => {
    const current = state('server', 7)
    expect(newer(current, state('server', 5), false)).toBe(false)
    expect(newer(current, state('server', 7), true)).toBe(false)
    expect(newer(current, state('server', 8), true)).toBe(true)
  })
  it('accepts a restarted server only on its live channel', () => {
    const current = state('before', 2000)
    expect(newer(current, state('after', 1), true)).toBe(true)
    expect(newer(state('after', 1), current, false)).toBe(false)
    expect(newer(undefined, state('before', NaN), true)).toBe(false)
  })
})

it('retries quickly once, staggers subsequent checks and keeps jitter at the ceiling', () => {
  expect(reconnectDelay(0, 0)).toBe(1800)
  expect(reconnectDelay(0, 1)).toBe(1800)
  expect(reconnectDelay(1, 0)).toBeGreaterThan(1800)
  expect(reconnectDelay(2, 0)).toBeGreaterThan(reconnectDelay(1, 1))
  expect(reconnectDelay(10000, 0)).toBe(15000)
  expect(reconnectDelay(10000, 1)).toBe(20000)
})
