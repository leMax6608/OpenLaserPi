import { describe, it, expect } from 'vitest'
import { readback } from '../src/features/usb/readback'

describe('USB report export', () => {
  const values = { stage: 'status', kind: 'comma', baud: 115200, bytes: 42, lines: 1 }
  it('only carries counters, query stage, shape and baud into a shareable report', () => {
    const raw = { ...values, text: 'private', id: 'secret', port: '/dev/pty', user: 'test' }
    expect(readback(raw)).toEqual(values)
  })
  it('rejects unknown response properties and invalid counts', () => {
    for (const bad of [
      { stage: 'secret' },
      { kind: 'secret' },
      { kind: 'constructor' },
      { baud: 55555 },
      { lines: -1 },
      { bytes: Infinity },
      { bytes: 0 },
      { bytes: 2.5 },
      { lines: '7' },
      { lines: 10240000 },
    ]) {
      expect(readback({ ...values, ...bad })).toBeUndefined()
    }
    for (const bad of [null, true, 'bad', 1, []]) expect(readback(bad)).toBeUndefined()
  })
})
