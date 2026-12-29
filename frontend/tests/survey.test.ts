import { describe, it, expect } from 'vitest'
import type { Profile } from '../src/api/types'
import { labelFor, draftProfile, type Survey, type Measurements } from '../src/features/usb/survey'

const reading: Survey = {
  settings: { 22: 1, 21: 0, 30: 255, 110: 4000, 111: 5000, 130: 400, 131: 410 },
  firmware: '1.1h.20220925',
  issue: null,
  origin: [0, 0, 0],
  home: [0, 0],
  position: [0, 0, 0],
  named: {},
}
const original = { manufacturer: 'Example', name: 'Original model', model: 'XY' } as Profile
const frame = { id: 'a', watts: 5, name: 'XY', width: 380, height: 385, url: 'https://example.com' }
const point: Measurements = {
  width: '379,5',
  height: '385',
  axes: true,
  limits: true,
  feedback: false,
  air: false,
}

describe('guided GRBL profile', () => {
  it('uses the controller scale, selected label and independent measurements', () => {
    const label = labelFor(original, frame)
    const result = draftProfile(reading, label, point, '/dev/test', 115200, frame)
    expect(result.valid).toBe(true)
    expect(result.profile).toMatchObject({
      name: 'Example XY 5 W',
      module: 'XY 5 W',
      maxPower: 255,
      maxFeed: 5000,
      width: 379.5,
      height: 385,
      watts: 5,
      capabilities: { homing: true, limits: true, localEnable: false, air: false },
    })
    expect(original.name).toBe('Original model')
    expect(reading.settings[130]).toBe(400)
  })
  it.each([
    [{ width: '380.001' }, 'surveyFrameExceeded'],
    [{ height: '386' }, 'surveyFrameExceeded'],
    [{ height: '411' }, 'surveyRange'],
    [{ width: '3e2' }, 'surveyRange'],
    [{ height: '-0.1' }, 'surveyRange'],
    [{ width: '' }, null],
    [{ limits: false }, null],
    [{ axes: false }, null],
  ] as const)('rejects invalid measurements and missing reviews %o', (change, reason) => {
    const result = draftProfile(
      reading,
      labelFor(original, frame),
      { ...point, ...change },
      '/dev/test',
      115200,
      frame,
    )
    expect(result.valid).toBe(false)
    expect(result.error).toBe(reason)
  })
  it('does not infer safety capabilities, watts or homing from readings', () => {
    const label = labelFor(original)
    expect(label.watts).toBe('')
    const physical = { ...reading, settings: { ...reading.settings, 22: 0 } }
    const result = draftProfile(
      physical,
      { ...label, variant: 'V2', module: 'Example' },
      { ...point, limits: false },
      '/dev/test',
      9600,
    )
    expect(result.valid).toBe(true)
    expect(result.profile).toMatchObject({
      watts: null,
      capabilities: {
        homing: false,
        limits: false,
        door: false,
        emergencyStop: false,
        localEnable: false,
      },
    })
    expect(
      draftProfile(
        { ...reading, issue: 'espHoming' },
        labelFor(original, frame),
        point,
        '/dev/test',
        115200,
        frame,
      ).valid,
    ).toBe(false)
  })
})
