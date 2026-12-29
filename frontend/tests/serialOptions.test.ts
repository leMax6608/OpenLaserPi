import { describe, expect, it } from 'vitest'
import { portSuggestion, surveySelection } from '../src/features/usb/serialOptions'

const path = '/dev/serial/by-id/fake-a'
const a = { device: '/dev/ttyUSB0', path, description: 'First', serial: 'fixture' }
const b = { ...a, device: '/dev/ttyUSB1', path: '/dev/serial/by-id/fake-b', description: 'Second' }
const first = { ...a, ticket: 'old' }
const current = { ...a, ticket: 'new' }

describe('Device selection during disconnected setup', () => {
  it('only suggests a device for a new profile with an unambiguous inventory', () => {
    expect(portSuggestion([], '')).toBe('')
    expect(portSuggestion([a], '')).toBe(path)
    expect(portSuggestion([a, b], '')).toBe('')
    expect(portSuggestion([b], path)).toBe('')
    expect(portSuggestion([b, a], a.device)).toBe(path)
    expect(portSuggestion([a, a], path)).toBe('')
  })
  it('renewing the list can keep a stable path but never the old permit', () => {
    expect(surveySelection([current], '')).toBe('')
    expect(surveySelection([current], path)).toBe('new')
    expect(surveySelection([current], b.path, first)).toBe('new')
    expect(surveySelection([current], path, { ...first, description: 'changed' })).toBe('')
    expect(surveySelection([current, current], path)).toBe('')
    expect(surveySelection([{ ...current, path: a.device }], a.device)).toBe('')
    expect(surveySelection([{ ...current, path: b.path }], b.path, first)).toBe('')
  })
})
