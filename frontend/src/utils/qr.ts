import { encode } from 'uqr'

export const quietZone = 4

/** Rows include the blank margin. Encode bytes explicitly for consistent Unicode. */
export function qrMatrix(text: string) {
  const bytes = new TextEncoder().encode(text)
  if (bytes.length === 0 || bytes.length > 120) throw new RangeError('qrLength')
  return encode(Array.from(bytes), { ecc: 'M', border: quietZone, maxVersion: 12 }).data
}

export function qrRuns(matrix: boolean[][]) {
  const runs: { x: number; y: number; width: number }[] = []
  matrix.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      if (!row[x]) {
        x++
        continue
      }
      const start = x
      while (row[x]) x++
      runs.push({ x: start, y, width: x - start })
    }
  })
  return runs
}
