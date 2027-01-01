import type { Survey } from './survey'

type Review = Pick<Survey, 'firmware' | 'named' | 'settings' | 'controlIssues' | 'powerTargets'>
const pwm = [
  'Spindle/Type',
  'Spindle/PWM/Invert',
  'Spindle/PWM/Off',
  'Spindle/PWM/Min',
  'Spindle/PWM/Max',
  'Spindle/PWM/Frequency',
]
const constraints = {
  espScale: pwm,
  espFullPower: ['Laser/FullPower'],
  espHoming: ['Homing/Squared', ...Array.from({ length: 6 }, (_, index) => 'Homing/Cycle' + index)],
}
export const sections = ['espScale', 'espFullPower', 'espHoming'] as const
const powerFields = ['Radio/Mode', 'Radio/State', 'Laser/FullPower', ...pwm]
const codes: Record<string, readonly string[]> = {
  'Radio/Mode': ['NONE', 'BT', 'STA', 'AP'],
  'Radio/State': ['ON', 'OFF'],
  'Spindle/Type': ['LASER', 'PWM', 'NONE', 'VFD', 'RELAY'],
  'Spindle/PWM/Invert': ['Off', 'On'],
}

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>
}

// The API grants no authority through this report. Rebuild a display model
// without copying arbitrary keys, device strings or fragments of serial data.
export function controllerCheck(input: unknown): Review | undefined {
  const data = object(input)
  if (data?.firmware !== '1.1h.20220925') return
  const values = object(data.named)
  const numbers = object(data.settings)
  if (!values || !numbers) return
  const named: Review['named'] = {}
  const settings: Review['settings'] = {}
  const controlIssues: NonNullable<Review['controlIssues']> = {}
  const powerTargets: NonNullable<Review['powerTargets']> = {}
  for (const id of [30, 31, 32]) {
    const number = numbers[id]
    if (typeof number === 'number' && Number.isFinite(number) && number >= 0 && number <= 1e9)
      settings[id] = number
  }
  for (const name of powerFields) {
    const value = values[name]
    if (typeof value !== 'string') continue
    if (codes[name] ? codes[name].includes(value) : /^-?[0-9]{1,6}(?:\.[0-9]{1,3})?$/.test(value))
      named[name] = value
  }
  for (const name of constraints.espHoming) {
    const value = values[name]
    if (typeof value === 'string' && /^X?Y?Z?A?B?C?$/.test(value)) named[name] = value
  }
  const issues = object(data.controlIssues)
  for (const section of sections) {
    const fields = issues?.[section]
    if (!Array.isArray(fields)) continue
    const list = constraints[section].filter((key) => fields.includes(key))
    if (list.length) controlIssues[section] = list
  }
  const targets = object(data.powerTargets)
  for (const name of controlIssues.espScale ?? []) {
    const value = targets?.[name]
    if (
      (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e6) ||
      (name === 'Spindle/PWM/Frequency' && value === '1000 / 3000') ||
      (typeof value === 'string' && codes[name]?.includes(value))
    )
      powerTargets[name] = value
  }
  return { firmware: data.firmware, settings, named, controlIssues, powerTargets }
}

// Only the radio and laser scale are shared. Do not include machine geometry,
// user labels, serial identities, coordinates, approval digests or access keys.
export function powerReport(input: unknown) {
  const check = controllerCheck(input)
  if (!check) return
  const { firmware, settings, named } = check
  return {
    version: 1,
    firmware,
    settings,
    named: Object.fromEntries(
      powerFields.filter((key) => key in named).map((key) => [key, named[key]]),
    ),
  }
}
