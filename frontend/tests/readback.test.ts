import { describe, it, expect } from 'vitest'
import { settingIssues } from '../src/features/usb/settingConcerns'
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

it('keeps bounded error numbers and the outgoing query, never setting values or error text', () => {
  const values = { stage: 'named', kind: 'response', baud: 115200, bytes: 10, lines: 1 }
  const reply = { kind: 'error', number: 9 }
  const channel = 'Laser/FullPower'
  expect(
    readback({ ...values, reply: { ...reply, text: 'secret' }, channel, setting: 'private' }),
  ).toEqual({ ...values, reply, channel })
  for (const bad of [
    null,
    [],
    { kind: 'name', number: 1 },
    { kind: 'alarm', number: '9' },
    { kind: 'alarm', number: -1 },
    { ...reply, number: 0.5 },
    { ...reply, number: 100000 },
  ]) {
    expect(readback({ ...values, reply: bad, channel: 'Laser/FullPower=private' })).toEqual(values)
  }
  expect(
    readback({ ...values, stage: 'status', channel, reply: { kind: 'alarm', number: 3 } }),
  ).toEqual({ ...values, stage: 'status', reply: { kind: 'alarm', number: 3 } })
  expect(readback({ ...values, kind: 'binary', reply })).toEqual({ ...values, kind: 'binary' })
  expect(readback({ ...values, lines: 0, reply })).toEqual({ ...values, lines: 0 })
})

it('only reports an allow-listed build issue on the identity query', () => {
  const values = { stage: 'identity', kind: 'response', baud: 115200, bytes: 42, lines: 1 }
  const reason = { ...values, identityIssue: 'espBuild' }
  expect(readback({ ...reason, build: 'private' })).toEqual(reason)
  expect(readback({ ...reason, identityIssue: 'secret' })).toEqual(values)
  expect(readback({ ...reason, stage: 'status' })).toEqual({ ...values, stage: 'status' })
})

it('shows only allow-listed setting problems with the relevant GRBL setting numbers', () => {
  expect(
    settingIssues({
      profileScale: [30],
      missing: [131, 10],
      profileWidth: [131],
      profileFeed: [110, 110],
      extra: ['private'],
      laser: ['32'],
    }),
  ).toEqual([
    { reason: 'missing', ids: [10, 131] },
    { reason: 'profileScale', ids: [30] },
  ])
  expect(settingIssues(null)).toEqual([])
})

it('exports the last known ESP32 stage without exporting untrusted startup text', () => {
  const values = { stage: 'greeting', kind: 'text', lines: 9, bytes: 288, baud: 115200 }
  const known = { ...values, rom: 'load', frameBytes: 21 }
  expect(readback({ ...known, line: 'private' })).toEqual(known)
  expect(readback({ ...known, rom: 'private' })).toEqual(values)
  expect(readback({ ...known, frameBytes: 999 })).toEqual({ ...values, rom: 'load' })
})
