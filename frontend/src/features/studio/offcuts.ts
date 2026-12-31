import type { Region } from './placement'

export const areaOf = (r: Region) => (r.maxX - r.minX) * (r.maxY - r.minY)
const sorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b)

// Sweep the actual box edges. A histogram of free vertical distances finds
// the maximum empty axis-aligned rectangle even with uneven cell widths.
// The union of occupied rectangles is counted once, including nested holes.
function measure(sheet: Region, boxes: Region[]) {
  const x = sorted([sheet.minX, sheet.maxX, ...boxes.flatMap((b) => [b.minX, b.maxX])])
  const y = sorted([sheet.minY, sheet.maxY, ...boxes.flatMap((b) => [b.minY, b.maxY])])
  const events = boxes
    .flatMap((b) => {
      const from = x.indexOf(b.minX),
        to = x.indexOf(b.maxX)
      return [
        { y: b.minY, from, to, change: 1 },
        { y: b.maxY, from, to, change: -1 },
      ]
    })
    .sort((a, b) => a.y - b.y)
  const changes = new Int32Array(x.length)
  const bottom = new Float64Array(x.length).fill(sheet.minY)
  const edges = new Int32Array(x.length),
    bases = new Float64Array(x.length)
  let cursor = 0,
    used = 0,
    maximum = 0
  let best: Region | undefined
  for (let row = 1; row < y.length; row++) {
    const top = y[row],
      base = y[row - 1]
    while (cursor < events.length && events[cursor].y <= base) {
      const { from, to, change } = events[cursor++]
      changes[from] += change
      changes[to] -= change
    }
    let count = 0,
      depth = 0
    for (let i = 0; i < x.length; i++) {
      count += changes[i]
      if (count || i === x.length - 1) {
        bottom[i] = top
        if (count) used += (top - base) * (x[i + 1] - x[i])
      }
      let start = i
      while (depth && bases[depth - 1] < bottom[i]) {
        depth--
        start = edges[depth]
        const value = (x[i] - x[start]) * (top - bases[depth])
        if (value > maximum) {
          maximum = value
          best = { minX: x[start], maxX: x[i], minY: bases[depth], maxY: top }
        }
      }
      if (bottom[i] < top && (!depth || bases[depth - 1] !== bottom[i])) {
        edges[depth] = start
        bases[depth++] = bottom[i]
      }
    }
  }
  return { used, best }
}

export function estimateOffcuts(sheet: Region, occupied: Region[], gap = 0) {
  // Reserve at least the minimum editor precision for a zero-width line.
  const pad = Math.max(0, gap / 2)
  const boxes = occupied
    .map((b) => ({
      minX: Math.max(sheet.minX, b.minX - Math.max(pad, b.maxX === b.minX ? 0.0005 : 0)),
      minY: Math.max(sheet.minY, b.minY - Math.max(pad, b.maxY === b.minY ? 0.0005 : 0)),
      maxX: Math.min(sheet.maxX, b.maxX + Math.max(pad, b.maxX === b.minX ? 0.0005 : 0)),
      maxY: Math.min(sheet.maxY, b.maxY + Math.max(pad, b.maxY === b.minY ? 0.0005 : 0)),
    }))
    .filter((b) => b.minX < b.maxX && b.minY < b.maxY)
  const pieces: Region[] = []
  const total = areaOf(sheet)
  let used = 0
  for (let index = 0; index < 3; index++) {
    const next = measure(sheet, boxes)
    if (!index) used = Math.min(total, next.used)
    if (
      !next.best ||
      Math.min(next.best.maxX - next.best.minX, next.best.maxY - next.best.minY) < 0.001
    )
      break
    pieces.push(next.best)
    boxes.push(next.best)
  }
  return { total, used, pieces }
}
