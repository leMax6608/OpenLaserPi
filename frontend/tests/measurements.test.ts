import { describe, expect, it } from 'vitest'
import { formatUptime, measurements } from '../src/utils/format'

describe('machine readouts', () => {
  it('uses localized days for long host uptime, keeping precise hours for shorter times', () => {
    expect(formatUptime(0, 'de')).toBe('00:00:00')
    expect(formatUptime(86399, 'en')).toBe('23:59:59')
    expect(formatUptime(86401, 'de')).toBe('1 Tag · 00:00:01')
    expect(formatUptime(1134549, 'en')).toBe('13 days · 03:09:09')
    expect(formatUptime(-1, 'de')).toBe('—')
  })
  it.each([
    ['de', ','],
    ['en', '.'],
  ])('displays positions and memory with the %s decimal separator', (lang, dot) => {
    const { decimal, number, bytes } = measurements(lang)
    expect(number(-1234.125, ' mm', 3)).toBe('-1234' + dot + '125 mm')
    expect(decimal(0.01)).toBe('0' + dot + '01')
    expect(decimal(1234)).toBe('1234')
    expect(number(0, ' °', 2)).toBe('0' + dot + '00 °')
    expect(bytes(1536)).toBe('1' + dot + '5 KiB')
    expect(bytes(0)).toBe('0 B')
    expect(number(undefined, ' W')).toBe('—')
    expect(number(NaN)).toBe('—')
    expect(bytes(Infinity)).toBe('—')
  })
})
