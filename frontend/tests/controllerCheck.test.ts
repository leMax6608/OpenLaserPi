import { it, expect } from 'vitest'
import { controllerCheck, powerReport } from '../src/features/usb/controllerCheck'

const review = {
  firmware: '1.1h.20220925',
  settings: { 30: 1000, 31: 0, 32: 1, 130: 400 },
  named: {
    'Spindle/PWM/Frequency': '5000.000',
    'Laser/FullPower': '255',
    'Spindle/Type': 'PWM',
    'Radio/Mode': 'BT',
    'Radio/State': 'OFF',
    'Homing/Squared': 'XY',
    'X/Home/Mpos': '10.000',
    'Local identity': 'not for export',
  },
  controlIssues: {
    espFullPower: ['Laser/FullPower'],
    espScale: ['Spindle/Type', 'Spindle/PWM/Frequency', 'Other'],
  },
  powerTargets: { 'Spindle/Type': 'LASER', 'Spindle/PWM/Frequency': 1000, Other: 'secret' },
}
it('reports each recognized discrepancy in a stable order', () => {
  expect(controllerCheck(review)).toMatchObject({
    controlIssues: {
      espFullPower: ['Laser/FullPower'],
      espScale: ['Spindle/Type', 'Spindle/PWM/Frequency'],
    },
    powerTargets: { 'Spindle/Type': 'LASER', 'Spindle/PWM/Frequency': 1000 },
  })
})
it('shares only power and radio fields without local identifiers or coordinates', () => {
  expect(powerReport({ ...review, ticket: 'private', port: 'private', user: 'private' })).toEqual({
    version: 1,
    firmware: review.firmware,
    settings: { 30: 1000, 31: 0, 32: 1 },
    named: {
      'Spindle/PWM/Frequency': '5000.000',
      'Laser/FullPower': '255',
      'Spindle/Type': 'PWM',
      'Radio/Mode': 'BT',
      'Radio/State': 'OFF',
    },
  })
})
it('drops unrecognized values and arbitrary data instead of treating them as readings', () => {
  expect(
    powerReport({
      ...review,
      named: {
        'Radio/State': 'OFF\ncredentials',
        'Spindle/Type': 'private',
        'Spindle/PWM/Max': {},
        'Laser/FullPower': '1e8',
      },
      settings: { 30: Infinity, 31: 'private' },
    }),
  ).toMatchObject({ settings: {}, named: {} })
  expect(controllerCheck({ ...review, firmware: 'unexpected' })).toBeUndefined()
  expect(controllerCheck({})).toBeUndefined()
  expect(controllerCheck(null)).toBeUndefined()
})
