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

it('reconstructs the allowed field and earlier stages without carrying device values', () => {
  const values = { stage: 'status', kind: 'status', baud: 115200, lines: 1, bytes: 40 }
  const good = { ...values, field: 'axes', answered: ['status', 'identity'] }
  expect(readback({ ...good, details: 'secret' })).toEqual(good)
  for (const [field, answered] of [
    ['secret', ['status', 'private']],
    ['constructor', ['status', 'status']],
    [false, ['greeting']],
    [['axes'], 'settings'],
    ['__proto__', null],
    ['port', Array(2000).fill('settings')],
  ])
    expect(readback({ ...values, field, answered })).toEqual(values)
  expect(readback({ ...values, kind: 'binary', field: 'axes' })).toEqual({
    ...values,
    kind: 'binary',
  })
})
