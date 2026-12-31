import { baudRates } from './serialOptions'
const romStages = ['boot', 'load', 'alignment', 'entry', 'banner'] as const
const stages = [
  'greeting',
  'status',
  'identity',
  'startup',
  'settings',
  'modes',
  'offsets',
  'named',
] as const
const kinds = [
  'silent',
  'blank',
  'delimiter',
  'binary',
  'comma',
  'status',
  'banner',
  'espBoot',
  'message',
  'setting',
  'response',
  'text',
  'oversize',
  'partial',
] as const

const identityIssues = [
  'version',
  'controller',
  'options',
  'variable',
  'capacity',
  'espBuild',
] as const
const fields = [
  'state',
  'field',
  'position',
  'axes',
  'coordinates',
  'offset',
  'rates',
  'machine',
  'output',
  'extension',
] as const
const replies = ['status', 'identity', 'startup', 'settings', 'modes', 'offsets'] as const

// These are outgoing request names from the documented Grbl_Esp32 build.
// Only a name already known here can appear in the portable report.
const channels = new Set([
  'Radio/Mode',
  'Radio/State',
  'Spindle/Type',
  'Laser/FullPower',
  'Spindle/PWM/Invert',
  'Spindle/PWM/Off',
  'Spindle/PWM/Min',
  'Spindle/PWM/Max',
  'Spindle/PWM/Frequency',
  'Homing/Squared',
  ...Array.from({ length: 6 }, (_, index) => 'Homing/Cycle' + index),
  'X/Home/Mpos',
  'Y/Home/Mpos',
  'Air',
])

type DiagnosticSummary = {
  stage: (typeof stages)[number]
  kind: (typeof kinds)[number]
  lines: number
  bytes: number
  baud: number
  rom?: (typeof romStages)[number]
  frameBytes?: number
  channel?: string
  reply?: { kind: 'alarm' | 'error'; number: number }
  identityIssue?: (typeof identityIssues)[number]
  field?: (typeof fields)[number]
  answered?: (typeof replies)[number][]
}

// Rebuild from primitive values. Never put response text, URLs, identity or
// unexpected fields from an API or upstream proxy in a shared diagnostic.
export function readback(value: unknown): DiagnosticSummary | undefined {
  if (!value || typeof value !== 'object') return
  const {
    stage,
    kind,
    lines,
    bytes,
    baud,
    field,
    identityIssue,
    answered,
    channel,
    reply,
    rom,
    frameBytes,
  } = value as DiagnosticSummary
  if (
    !stages.includes(stage) ||
    !kinds.includes(kind) ||
    !baudRates.includes(baud) ||
    !Number.isSafeInteger(lines) ||
    lines < 0 ||
    lines > 2048 ||
    !Number.isSafeInteger(bytes) ||
    bytes < lines ||
    bytes > 1048576
  )
    return
  const result: DiagnosticSummary = { stage, kind, lines, bytes, baud }
  if (stage === 'greeting' && rom && romStages.includes(rom) && lines > 0) {
    result.rom = rom
    if (
      typeof frameBytes === 'number' &&
      Number.isSafeInteger(frameBytes) &&
      frameBytes > 0 &&
      frameBytes <= bytes
    )
      result.frameBytes = frameBytes
  }
  if (stage === 'named' && typeof channel === 'string' && channels.has(channel))
    result.channel = channel
  if (
    kind === 'response' &&
    lines > 0 &&
    reply &&
    typeof reply === 'object' &&
    !Array.isArray(reply)
  ) {
    const { kind: category, number } = reply
    if (
      (category === 'alarm' || category === 'error') &&
      Number.isInteger(number) &&
      number >= 0 &&
      number <= 99999
    )
      result.reply = { kind: category, number }
  }
  if (
    stage === 'identity' &&
    kind === 'response' &&
    lines > 0 &&
    !reply &&
    identityIssue &&
    identityIssues.includes(identityIssue)
  )
    result.identityIssue = identityIssue
  if (kind === 'status' && field && fields.includes(field)) result.field = field
  if (
    Array.isArray(answered) &&
    answered.length &&
    answered.length <= replies.length &&
    answered.every((code) => replies.includes(code)) &&
    new Set(answered).size === answered.length
  )
    result.answered = [...answered]
  return result
}
