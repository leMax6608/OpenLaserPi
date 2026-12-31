import { describe, it, expect } from 'vitest'
import type { Profile } from '../src/api/types'
import {
  connectionOnly,
  localInputHint,
  radioStatus,
  canCompleteFromRead,
  labelFor,
  draftProfile,
  type Survey,
  type Measurements,
} from '../src/features/usb/survey'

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
  localEnable: false,
  emergencyStop: false,
  door: false,
  air: false,
}

describe('guided GRBL profile', () => {
  it.each(['door', 'localEnable', 'emergencyStop'] as const)(
    'records %s independently',
    (field) => {
      const { profile } = draftProfile(
        reading,
        labelFor(original, frame),
        { ...point, [field]: true },
        '/dev/test',
        115200,
        frame,
      )
      expect(profile.capabilities).toMatchObject({
        door: false,
        emergencyStop: false,
        localEnable: false,
        [field]: true,
      })
    },
  )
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

describe('guided profile review', () => {
  const review = (
    checks: Partial<Measurements>,
    details: Partial<ReturnType<typeof labelFor>> = {},
    settings: Record<number, number> = {},
  ) =>
    draftProfile(
      { ...reading, settings: { ...reading.settings, ...settings } },
      { ...labelFor(original, frame), ...details },
      { ...point, ...checks },
      '/dev/test',
      115200,
      frame,
    )
  it('presents the first unfinished field in visual order and explains every invalid setting', () => {
    const result = review(
      { width: '', height: '500', axes: false, limits: false },
      { name: 'Bad/Profile', variant: ' ', module: 'Tool\u0000', watts: '9000' },
    )
    expect(result.notes).toEqual([
      { field: 'width', reason: 'missing' },
      { field: 'height', reason: 'invalid' },
      { field: 'name', reason: 'invalid' },
      { field: 'variant', reason: 'missing' },
      { field: 'module', reason: 'invalid' },
      { field: 'watts', reason: 'invalid' },
      { field: 'limits', reason: 'review' },
      { field: 'axes', reason: 'review' },
    ])
    expect(result.valid).toBe(false)
    expect(result.error).toBeNull()
  })
  it('uses the tighter of controller and frame for each dimension', () => {
    const result = review({ width: '375', height: '386' }, {}, { 130: 374.5 })
    expect(result.area).toEqual({ width: 374.5, height: 385 })
    expect(result.notes.map((n) => n.field)).toEqual(['width', 'height'])
    expect(result.valid).toBe(false)
    expect(review({ width: '374,5', height: '385' }, {}, { 130: 374.5 }).valid).toBe(true)
  })
  it.each(['0', '-1', '1e1', '1000.0001', '5 W', 'NaN'])(
    'directs the user to the optical rating for %s',
    (watts) => {
      const report = review({}, { watts })
      expect(report.valid).toBe(false)
      expect(report.notes).toEqual([{ field: 'watts', reason: 'invalid' }])
    },
  )
  it('allows an unknown optical rating and requires limits when hard limits are on without homing', () => {
    const result = review({ limits: false }, { watts: '' }, { 21: 1, 22: 0 })
    expect(result.notes).toEqual([{ field: 'limits', reason: 'review' }])
    expect(result.profile.watts).toBeNull()
    expect(result.valid).toBe(false)
    expect(review({ limits: false }, { watts: '' }, { 21: 0, 22: 0 }).valid).toBe(true)
  })
  it('cannot accept a measurement above the profile format limit even when reported by a controller', () => {
    const result = draftProfile(
      { ...reading, settings: { ...reading.settings, 130: 5100 } },
      labelFor(original, frame),
      { ...point, width: '5001' },
      '/dev/test',
      115200,
    )
    expect(result.notes).toEqual([{ field: 'width', reason: 'invalid' }])
    expect(result.area.width).toBe(5000)
    expect(result.valid).toBe(false)
  })
})

it('cannot carry an air selection into an ESP32 profile without pump evidence', () => {
  const withAir = (report: Survey) =>
    draftProfile(
      report,
      labelFor(original, frame),
      { ...point, air: true },
      '/dev/test',
      115200,
      frame,
    ).profile.capabilities.air
  expect(withAir(reading)).toBe(false)
  expect(withAir({ ...reading, named: { Air: '250' } })).toBe(true)
  expect(withAir({ ...reading, named: { Air: '0' } })).toBe(false)
})

it('saves only the USB link when the device is readable but control is blocked', () => {
  const profile = {
    ...original,
    protocol: 'grbl',
    axes: 'XY',
    origin: 'unknown',
    xDirection: 1,
    yDirection: 1,
    capabilities: { air: false },
    width: null,
    height: null,
  } as Profile
  const report: Survey = {
    ...reading,
    controlIssues: { espScale: ['Spindle/Type'] },
    named: { 'Radio/Mode': 'BT', 'Spindle/Type': 'PWM' },
  }
  const saved = connectionOnly(profile, report, '/dev/test', 115200)!
  expect(saved).toEqual({ ...profile, port: '/dev/test', baud: 115200, firmware: reading.firmware })
  expect(canCompleteFromRead(saved)).toBe(true)
  expect(connectionOnly(saved, report, '/dev/test', 115200)).toBeUndefined()
  expect(
    connectionOnly(profile, { ...report, issue: 'usbSettings' }, '/dev/test', 115200),
  ).toBeUndefined()
})

it('distinguishes a stored Bluetooth mode from a live radio report', () => {
  const bt = { 'Radio/Mode': 'BT' }
  expect(radioStatus(bt)).toBe('surveyRadioUnknown')
  expect(radioStatus({ ...bt, 'Radio/State': 'OFF' })).toBe('surveyRadioOff')
  expect(radioStatus({ ...bt, 'Radio/State': 'ON' })).toBe('surveyRadioOn')
  expect(radioStatus({ ...bt, 'Radio/State': 'off' })).toBe('surveyRadioUnknown')
})
it('only suggests the keyboard route with homing and switches', () => {
  const inputs = { homing: true, limits: true } as Profile['capabilities']
  expect(localInputHint(inputs, 0)).toBe('usbDedicatedKey')
  expect(localInputHint(inputs, 1)).toBeUndefined()
  const declared = { ...inputs, door: true, emergencyStop: true, localEnable: true }
  expect(localInputHint(declared, 0)).toBe('usbCheckReportedInputs')
  expect(localInputHint(declared, 1)).toBeUndefined()
  expect(localInputHint({ ...inputs, homing: false }, 1)).toBe('usbPinFeedback')
  expect(localInputHint({ ...inputs, limits: false }, 1)).toBe('usbVerifyLimits')
})
