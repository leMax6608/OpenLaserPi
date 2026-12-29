import { describe, expect, it } from 'vitest'
import { newLaser, namedLaser } from '../src/features/newLaser'
import { profileNumbers, validateProfile } from '../src/features/machine/profileDraft'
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
