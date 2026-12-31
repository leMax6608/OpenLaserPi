import type { Profile } from '../../api/types'
import { readNumber } from '../../utils/numbers'

export type Frame = {
  id: string
  name: string
  watts: number
  width: number
  height: number
  url: string
}
export type PortChoice = { saved?: boolean; path: string; description: string; ticket: string }
export type SurveyProposal = Pick<
  Profile,
  'name' | 'notes' | 'variant' | 'module' | 'watts' | 'width' | 'height' | 'baud' | 'port'
>
export type Inventory = {
  exclusions?: { duplicate: number; unsupported: number; overflow: number }
  generation: string
  ports: PortChoice[]
  frames: Frame[]
  named: string[]
}
export type Survey = {
  firmware: string
  settings: Record<string, number>
  named: Record<string, string>
  origin: number[]
  position: number[]
  home: number[] | null
  issue: string | null
  powerTargets?: Record<string, string | number>
  controlIssues?: Partial<Record<'espScale' | 'espFullPower' | 'espHoming', string[]>>
  settingIssues?: unknown
}
export function airAvailable(report: Survey) {
  if (report.firmware !== '1.1h.20220925') return true
  const duty = Number(report.named.Air)
  return Number.isInteger(duty) && duty > 0 && duty <= 500
}

export interface Label {
  name: string
  model: string
  manufacturer: string
  variant: string
  module: string
  watts: string
}
export interface Measurements {
  width: string
  height: string
  axes: boolean
  limits: boolean
  air: boolean
  localEnable: boolean
  emergencyStop: boolean
  door: boolean
}

export function labelFor(profile: Profile, frame?: Frame): Label {
  const { manufacturer } = profile
  const module = frame ? frame.name + ' ' + frame.watts + ' W' : ''
  return {
    manufacturer,
    model: frame?.name ?? profile.model,
    name: (frame ? manufacturer + ' ' + module : profile.name + ' · USB').slice(0, 96),
    variant: frame ? module : profile.variant,
    module: frame ? module : profile.module,
    watts: frame ? String(frame.watts) : profile.watts ? String(profile.watts) : '',
  }
}

export const labelFields = ['name', 'manufacturer', 'model', 'variant', 'module', 'watts'] as const
export type SurveyField = keyof Label | 'width' | 'height' | 'limits' | 'axes'
export type SurveyNote = {
  field: SurveyField
  reason: 'missing' | 'invalid' | 'review'
}

export function validLabel(text: string) {
  return !!text.trim() && text.length <= 96 && !/[/\\]|\p{Cc}/u.test(text)
}

export function draftProfile(
  report: Survey,
  label: Label,
  checked: Measurements,
  port: string,
  baud: number,
  frame?: Frame,
) {
  const limits = report.settings
  const width = readNumber(checked.width),
    height = readNumber(checked.height)
  const watts = label.watts.trim() ? readNumber(label.watts) : null
  const homing = limits[22] === 1
  const needsLimits = homing || limits[21] === 1
  const area = {
    width: Math.min(limits[130], frame?.width ?? 5000, 5000),
    height: Math.min(limits[131], frame?.height ?? 5000, 5000),
  }
  const maxWatts = 1000
  const error = !(
    width > 0 &&
    height > 0 &&
    width <= limits[130] &&
    height <= limits[131] &&
    width <= 5000 &&
    height <= 5000
  )
    ? 'surveyRange'
    : frame && (width > frame.width || height > frame.height)
      ? 'surveyFrameExceeded'
      : null
  const measured = !!checked.width && !!checked.height
  const notes: SurveyNote[] = []
  for (const field of ['width', 'height'] as const) {
    const n = field === 'width' ? width : height
    if (!(n > 0 && n <= area[field]))
      notes.push({ field, reason: checked[field].trim() ? 'invalid' : 'missing' })
  }
  for (const field of labelFields) {
    if (field === 'watts') {
      if (watts !== null && !(watts > 0 && watts <= maxWatts))
        notes.push({ field, reason: 'invalid' })
    } else if (!validLabel(label[field]))
      notes.push({ field, reason: label[field].trim() ? 'invalid' : 'missing' })
  }
  if (needsLimits && !checked.limits) notes.push({ field: 'limits', reason: 'review' })
  if (!checked.axes) notes.push({ field: 'axes', reason: 'review' })
  const valid = !!port && !report.issue && !error && !notes.length
  const profile: Profile = {
    version: 1,
    ...label,
    watts,
    protocol: 'grbl',
    port,
    baud,
    firmware: report.firmware,
    width,
    height,
    maxFeed: Math.max(limits[110], limits[111]),
    maxPower: limits[30],
    axes: 'XY',
    origin: 'bottom-left',
    xDirection: 1,
    yDirection: 1,
    zTravel: null,
    notes: '',
    capabilities: {
      air: checked.air && airAvailable(report),
      homing,
      limits: checked.limits,
      rotary: false,
      localEnable: checked.localEnable,
      door: checked.door,
      emergencyStop: checked.emergencyStop,
    },
  }
  return { profile, valid, notes, area, error: measured ? error : null, needsLimits }
}

// User-entered dimensions remain proposals until reviewed. A known origin,
// controller configuration or enabled capability still requires a separate copy.
export function canCompleteFromRead(p: Profile) {
  return (
    p.protocol === 'grbl' &&
    p.axes === 'XY' &&
    p.origin === 'unknown' &&
    p.xDirection === 1 &&
    p.yDirection === 1 &&
    (!p.firmware || !!p.port) &&
    p.maxFeed == null &&
    p.maxPower == null &&
    p.zTravel == null &&
    !Object.values(p.capabilities).some(Boolean)
  )
}

export function needsProfile(p: Profile) {
  return (
    !p.port ||
    !p.width ||
    !p.height ||
    !p.firmware ||
    !p.variant ||
    !p.module ||
    !p.maxFeed ||
    !p.maxPower ||
    p.origin === 'unknown'
  )
}

// Keep all user measurements and capabilities unchanged. A successful read
// can provide a connection without inferring the bed size or verifying axes.
export function connectionOnly(profile: Profile, report: Survey, port: string, baud: number) {
  if (!canCompleteFromRead(profile) || report.issue || !port || !report.firmware) return
  if (profile.port === port && profile.baud === baud && profile.firmware === report.firmware) return
  return { ...profile, port, baud, firmware: report.firmware }
}

export function localInputHint(c: Profile['capabilities'], keyboards: number) {
  if (c.door && c.emergencyStop && c.localEnable) {
    if (c.homing && c.limits && !keyboards) return 'usbCheckReportedInputs'
    return
  }
  if (!c.homing) return 'usbPinFeedback'
  if (!c.limits) return 'usbVerifyLimits'
  if (!keyboards) return 'usbDedicatedKey'
}

export function radioStatus(named: Survey['named']) {
  if (named['Radio/Mode'] !== 'BT') return
  const live = named['Radio/State']
  return live === 'OFF' ? 'surveyRadioOff' : live === 'ON' ? 'surveyRadioOn' : 'surveyRadioUnknown'
}
