import type { Machine, Profile } from '../../api/types'
import type { Translate } from '../../locales'
import { plainNumber, readNumber } from '../../utils/numbers'

export const dimensions = ['width', 'height', 'maxFeed', 'maxPower', 'watts', 'zTravel'] as const
export type Dimension = (typeof dimensions)[number]
export type Numbers = Record<Dimension, string>
export function profileNumbers(profile: Profile, language: string) {
  return Object.fromEntries(
    dimensions.map((k) => [k, profile[k] == null ? '' : plainNumber(profile[k], language)]),
  ) as Numbers
}

export function canSelect(m: Machine) {
  return (
    !m.job &&
    !m.fault &&
    !m.inspection &&
    !m.usb?.active &&
    (m.state === 'idle' || m.state === 'disconnected')
  )
}

export function profileIdentity(data: Profile, t: Translate) {
  const profile = { ...data }
  const errors: Partial<Record<keyof Profile, string>> = {}
  for (const k of ['manufacturer', 'model', 'name'] as const) {
    profile[k] = data[k].trim()
    if (
      !profile[k] ||
      profile[k].length > 96 ||
      /[/\\]/.test(profile[k]) ||
      Array.from(profile[k]).some((c) => c.charCodeAt(0) < 32)
    )
      errors[k] = t(!profile[k] && k !== 'name' ? 'profileMissingName' : 'profileBadName', {
        field: t(k),
      })
  }
  return { profile, errors }
}

export function validateProfile(data: Profile, text: Numbers, t: Translate) {
  const { profile, errors } = profileIdentity(data, t)
  for (const key of dimensions) {
    if (key === 'zTravel' && data.axes !== 'XYZ') {
      profile.zTravel = null
      continue
    }
    const raw = text[key].trim()
    if (!raw && (data.protocol !== 'simulator' || key === 'watts')) {
      profile[key] = null
      continue
    }
    const value = readNumber(raw)
    const limit = key === 'watts' ? 1000 : 5000
    if (key === 'maxPower') {
      if (!Number.isInteger(value) || value < 1 || value > 65535)
        errors[key] = t('profilePowerRange')
    } else if (key === 'maxFeed') {
      if (!(value >= 1 && value <= 100000)) errors[key] = t('profileFeedRange')
    } else if (!(value > 0 && value <= limit))
      errors[key] = t('profileRange', { field: t(key), limit })
    profile[key] = value
  }
  return { profile, errors }
}
