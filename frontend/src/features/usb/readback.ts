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

type DiagnosticSummary = {
  stage: (typeof stages)[number]
  kind: (typeof kinds)[number]
  lines: number
  bytes: number
  baud: number
}

// Rebuild from primitive values. Never put response text, URLs, identity or
// unexpected fields from an API or upstream proxy in a shared diagnostic.
export function readback(value: unknown): DiagnosticSummary | undefined {
  if (!value || typeof value !== 'object') return
  const { stage, kind, lines, bytes, baud } = value as DiagnosticSummary
  if (
    !stages.includes(stage) ||
    !kinds.includes(kind) ||
    ![9600, 19200, 38400, 57600, 115200, 230400, 250000].includes(baud) ||
    !Number.isSafeInteger(lines) ||
    lines < 0 ||
    lines > 2048 ||
    !Number.isSafeInteger(bytes) ||
    bytes < lines ||
    bytes > 1048576
  )
    return
  return { stage, kind, lines, bytes, baud }
}
