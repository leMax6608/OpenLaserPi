import type { Preview, Profile } from '../api/types'

export function headerDifference(report: Preview) {
  const listed = report.program?.header?.bounds
  if (!listed) return false
  const marks = report.markBounds
  return !marks || listed.some((v, i) => Math.abs(v - marks[i]) > 0.01)
}

export interface Checks {
  limit: string
  pin: boolean
  material: string
  project: string
}
export const emptyChecks: Checks = { limit: '', pin: false, material: '', project: '' }
export function expectations(input: Checks, max: number | null) {
  const { limit, pin } = input
  const value = limit.trim()
  const known = value.length > 0
  const valid =
    !known ||
    (/^\d{1,5}$/.test(value) &&
      Number(value) >= 1 &&
      Number(value) <= 65535 &&
      Number(value) === max)
  const review =
    valid && (pin || known) ? { pinStart: pin, sValueMax: known ? Number(value) : null } : undefined
  return { valid, review }
}

export function exportReport(report: Preview, profile: Profile, hash: string) {
  return {
    version: 1,
    type: 'program-report',
    hash,
    coordinates: 'machine-mm',
    bounds: report.bounds,
    markBounds: report.markBounds,
    offset: report.offset,
    position: report.position,
    blocks: report.total,
    estimatedSeconds: report.seconds,
    profile: {
      maxPower: profile.maxPower,
      maxFeed: profile.maxFeed,
      width: profile.width,
      height: profile.height,
      protocol: profile.protocol,
      axes: profile.axes,
    },
    program: report.program,
  }
}
