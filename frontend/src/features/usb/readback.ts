import { baudRates } from './serialOptions'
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

type DiagnosticSummary = {
  stage: (typeof stages)[number]
  kind: (typeof kinds)[number]
  lines: number
  bytes: number
  baud: number
  field?: (typeof fields)[number]
  answered?: (typeof replies)[number][]
}

// Rebuild from primitive values. Never put response text, URLs, identity or
// unexpected fields from an API or upstream proxy in a shared diagnostic.
export function readback(value: unknown): DiagnosticSummary | undefined {
  if (!value || typeof value !== 'object') return
  const { stage, kind, lines, bytes, baud, field, answered } = value as DiagnosticSummary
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
