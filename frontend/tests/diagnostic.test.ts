import { describe, it, expect } from 'vitest'
import type { UsbIncident } from '../src/api/types'
import { translations, translator } from '../src/locales'
import { faultText, replyCode, replyMeaning } from '../src/features/usb/diagnostic'

const base: UsbIncident = {
  dialect: 'grbl',
  phase: 'running',
  at: 5,
  kind: 'alarm',
  number: 10,
  sent: 2,
  accepted: 1,
  executed: 0,
  line: 3,
}
const key = (name: string) => name

describe('Controller codes', () => {
  it('distinguishes vendor answers even when the number is identical', () => {
    expect(replyCode(base)).toBe('ALARM:10')
    expect(replyMeaning(base, key)).toBe('incidentUnknown')
    expect(replyMeaning({ ...base, dialect: 'esp32' }, key)).toBe('espAlarm.10')
    expect(replyMeaning({ ...base, kind: 'error', number: 38 }, key)).toBe('grblError.38')
    expect(replyMeaning({ ...base, kind: 'error', number: 38, dialect: 'esp32' }, key)).toBe(
      'espError.38',
    )
  })
  it('retains the numeric code without guessing when identity or meaning is unknown', () => {
    const error = { ...base, kind: 'error' as const, dialect: 'unknown' as const, number: 20 }
    expect(replyCode(error)).toBe('error:20')
    expect(replyMeaning(error, key)).toBe('incidentUnknown')
    expect(replyMeaning({ ...base, number: 593 }, key)).toBe('incidentUnknown')
    expect(replyCode({ ...error, kind: null, number: null })).toBe('')
    expect(replyCode()).toBe('')
    expect(replyCode({ ...error, number: NaN })).toBe('')
  })
  for (const lang of ['en', 'de']) {
    it('looks up every implemented meaning and stage in ' + lang, () => {
      const t = translator(lang)
      for (const dialect of ['grbl', 'esp32'] as const) {
        for (const kind of ['alarm', 'error'] as const) {
          for (let number = 1; number < 141; number++) {
            const item = { ...base, kind, number, dialect }
            const result = replyMeaning(item, key)
            expect(translations[lang][result]).toBeTruthy()
            expect(replyMeaning(item, t)).toBe(translations[lang][result])
          }
        }
      }
      for (const phase of [
        'opening',
        'idle',
        'reference',
        'homing',
        'manual',
        'validating',
        'running',
        'holding',
        'paused',
        'resuming',
        'draining',
      ]) {
        expect(translations[lang]['incidentStage.' + phase]).toBeTruthy()
      }
    })
  }
})

it.each(['en', 'de'] as const)('reports an uncertain USB timeout once in %s', (lang) => {
  const t = translator(lang)
  expect(faultText('timeout', { uncertain: true }, t)).toBe(
    t('usbTimeoutCause') + ' ' + t('usbUncertain'),
  )
  expect(faultText('timeout', undefined, t)).toBe(t('error.timeout'))
  expect(faultText('door', { uncertain: true }, t)).toBe(t('error.door') + ' ' + t('usbUncertain'))
})
