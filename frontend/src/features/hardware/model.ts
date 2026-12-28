import type { Profile } from '../../api/types'
import { plainNumber, readNumber } from '../../utils/numbers'

export const groups = {
  identity: ['labels', 'manuals', 'host', 'localReview'],
  host: ['install', 'simulation', 'faults', 'recovery', 'peripherals'],
  protection: ['protection', 'workshop', 'isolation'],
  serial: ['identity', 'responses', 'configuration', 'restart'],
} as const
export const statuses = {
  notRun: 'hwOpen',
  recorded: 'hwRecorded',
  attention: 'hwAttention',
} as const
export type Result = keyof typeof statuses
type Checks = Record<(typeof groups)[keyof typeof groups][number], Result>

type Notes = {
  variant: string
  module: string
  board: string
  frame: string
  width: number | null
  height: number | null
  source: string
  observations: string
  checks: Checks
}
export type Draft = Omit<Notes, 'width' | 'height'> & { width: string; height: string }
export type Frame = {
  id: string
  name: string
  watts: number
  width: number
  height: number
  url: string
}
export type Reading = {
  timestamp: number
  version: string
  board: string
  system: 'linux' | 'macos' | 'windows' | 'other'
  architecture: 'arm64' | 'armv7' | 'x64' | 'other'
  kernel: string
  mode: 'idle' | 'simulation' | 'mixed'
  seconds: number
  samples: number
  cpuMean: number
  cpuPeak: number
  memoryPeak: number
  servicePeak: number
  ramTotal: number
  diskFree: number
  temperaturePeak: number | null
}
export type Observation = {
  profileRevision: number
  current: number
  profile: Profile
  previous: number[]
  frames: Frame[]
  revision: number
  updated: number | null
  data: {
    notes: Notes
    firmware: { version: string; protocol: string; settings: Record<string, number> } | null
    samples: Record<string, Reading>
  }
}
export function editNotes(data: Notes, language: string): Draft {
  const format = (value: number | null) => (value === null ? '' : plainNumber(value, language))
  return { ...data, width: format(data.width), height: format(data.height) }
}
export function distance(text: string) {
  if (text.trim() === '') return null
  const n = readNumber(text)
  return n >= 0.001 && n <= 5000 ? n : NaN
}
export function parseNotes(draft: Draft): Notes | undefined {
  const width = distance(draft.width)
  const height = distance(draft.height)
  if (Number.isNaN(width) || Number.isNaN(height)) return
  return { ...draft, width, height }
}
export function counts(checks: Checks) {
  const values = Object.values(checks)
  return {
    count: values.filter((x) => x === 'notRun').length,
    attention: values.filter((x) => x === 'attention').length,
  }
}
