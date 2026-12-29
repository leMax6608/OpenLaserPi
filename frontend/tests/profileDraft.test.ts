import { describe, expect, it } from 'vitest'
import { newLaser, namedLaser } from '../src/features/newLaser'
import { profileNumbers, validateProfile } from '../src/features/machine/profileDraft'
import { applyLabel, nameplateFor } from '../src/features/machine/nameplate'
import { translator } from '../src/locales'
const t = translator('de')
describe('Laser profile entry', () => {
  const base = { ...newLaser(), manufacturer: '  Example ', model: 'A 01' }
  const named = namedLaser(base)
  const text = profileNumbers(named, 'de')
  it('uses the label only for blank names and never estimates limits', () => {
    expect(named.name).toBe('Example A 01')
    expect(namedLaser({ ...base, name: 'Personal' }).name).toBe('Personal')
    expect(base.name).toBe('')
    const draft = validateProfile(named, text, t)
    expect(draft.errors).toEqual({})
    expect(draft.profile.width).toBeNull()
    expect(draft.profile.maxPower).toBeNull()
  })
  it('preserves decimals, enforces physical ranges and reports field errors', () => {
    const draft = validateProfile(
      named,
      { ...text, width: '203,75', height: '9.9', maxFeed: '1', maxPower: '65535', watts: '5' },
      t,
    )
    expect(draft.errors).toEqual({})
    expect(draft.profile.width).toBe(203.75)
    expect(draft.profile.maxPower).toBe(65535)
    expect(profileNumbers(draft.profile, 'de').height).toBe('9,9')
    expect(
      validateProfile(
        { ...base, model: 'bad/model' },
        { ...text, width: '1,000.5', height: '5001', maxFeed: '0', maxPower: '0.3', watts: '-2' },
        t,
      ).errors,
    ).toMatchObject({
      name: expect.any(String),
      model: expect.any(String),
      width: expect.any(String),
      height: expect.any(String),
      maxFeed: expect.any(String),
      maxPower: expect.any(String),
      watts: expect.any(String),
    })
  })
  it('requires simulator travel, feed, scale and Z travel only for XYZ', () => {
    const p = { ...named, protocol: 'simulator' as const, axes: 'XYZ' as const }
    expect(Object.keys(validateProfile(p, text, t).errors)).toEqual([
      'width',
      'height',
      'maxFeed',
      'maxPower',
      'zTravel',
    ])
    expect(validateProfile(named, { ...text, zTravel: '50' }, t).profile.zTravel).toBeNull()
  })
})

it('matches only unique, explicit nameplates and keeps user and machine fields intact', () => {
  const base = { ...newLaser(), name: '  Maker   M1 5W ', port: '/dev/ttyUSB0' }
  const hint = { manufacturer: 'MAKER', model: 'M1', watts: 5 }
  const labels = [hint, { ...hint, model: 'M1 Plus', watts: 10 }]
  expect(nameplateFor(base, labels)).toBe(hint)
  expect(nameplateFor({ ...base, name: 'Maker M1 Pl' }, labels)).toBeUndefined()
  expect(nameplateFor({ ...base, name: 'Maker M1 10W' }, labels)).toBeUndefined()
  expect(nameplateFor({ ...base, model: 'M1 Plus' }, labels)).toBeUndefined()
  expect(nameplateFor({ ...base, manufacturer: 'Other' }, labels)).toBeUndefined()
  expect(nameplateFor({ ...base, module: 'Custom' }, labels)).toBeUndefined()
  expect(nameplateFor(base, [hint, hint])).toBeUndefined()
  expect(applyLabel(base, hint)).toEqual({ ...base, ...hint, module: 'M1 5 W', variant: 'M1 5 W' })
})
