import { maxBatch } from './arrangeFiles'
import { codeFor } from './qrArtwork'

export const maxTableBytes = 32768
export type Columns = { name: number; serial: number; code: number }
export type DataRow = {
  line: number
  label: string
  qr: string
  code?: Exclude<ReturnType<typeof codeFor>, string>
  errors: string[]
}

function record(line: string, delimiter: string) {
  const values: string[] = []
  let cell = '',
    quoted = false,
    closed = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"' && quoted && line[i + 1] === '"') {
      cell += '"'
      i++
      continue
    }
    if (c === '"') {
      if (quoted) {
        closed = true
        quoted = false
      } else if (!cell.trim() && !closed) quoted = true
      else return
    } else if (c === delimiter && !quoted) {
      values.push(cell.trim())
      cell = ''
      closed = false
    } else {
      if (closed && c.trim()) return
      cell += c
    }
  }
  if (quoted) return
  values.push(cell.trim())
  return values
}

// One physical line per sign keeps validation messages tied to source rows.
// Never evaluate spreadsheet formulas or interpret QR payloads as links.
export function readTable(text: string) {
  if (text.length > maxTableBytes || new TextEncoder().encode(text).length > maxTableBytes)
    return 'csvLarge'
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/(?:\r\n|\r|\n)$/, '')
    .split(/\r\n?|\n/)
  if (lines.length < 2) return 'csvHeader'
  if (lines.length > maxBatch + 1) return 'csvCount'
  const candidates = [',', ';', '\t'].map((delimiter) => ({
    delimiter,
    header: record(lines[0], delimiter),
  }))
  const { delimiter, header } = candidates.sort(
    (a, b) => (b.header?.length ?? 0) - (a.header?.length ?? 0),
  )[0]
  if (!header || header.length > 32 || header.some((c) => !c || c.length > 80)) return 'csvHeader'
  const keys = header.map((c) => c.toLowerCase())
  if (new Set(keys).size !== keys.length) return 'csvHeader'
  const find = (pattern: RegExp) => keys.findIndex((c) => pattern.test(c))
  const columns = {
    name: Math.max(0, find(/^(name|label|text|beschriftung)$/)),
    serial: find(/^(nr\.?|nummer|id|number|serial|seriennummer)$/),
    code: find(/^(qr|qr.code|qrcode|qr.inhalt|url|link)$/),
  }
  return { header, columns, lines: lines.slice(1).map((line) => record(line, delimiter)) }
}

export function mapTable(table: Exclude<ReturnType<typeof readTable>, string>, fields: Columns) {
  const indices = Object.values(fields).filter((i) => i >= 0)
  if (
    new Set(indices).size !== indices.length ||
    fields.name < 0 ||
    indices.some((i) => i >= table.header.length)
  )
    return 'csvMapping'
  let total = 0
  return table.lines.map((line, i): DataRow => {
    const name = line?.[fields.name] ?? '',
      serial = line?.[fields.serial] ?? '',
      qr = line?.[fields.code] ?? ''
    const errors: string[] = []
    if (!line || line.length !== table.header.length) errors.push('csvCells')
    if (!name) errors.push('csvMissingName')
    if (fields.serial >= 0 && !serial) errors.push('csvMissingSerial')
    const label = serial ? name + ' · ' + serial : name
    total += [...label].length
    if ([...label].length > 120 || total > 480) errors.push('csvOverflow')
    const code = fields.code >= 0 ? codeFor(qr) : undefined
    if (typeof code === 'string') errors.push(code)
    return { line: i + 2, label, qr, code: typeof code === 'string' ? undefined : code, errors }
  })
}
