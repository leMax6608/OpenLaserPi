import type { Bounds, Segment } from '../../api/types'

export type BlockRange = { first: number; last: number }

export function shownSegments(
  segments: Segment[],
  travel: boolean,
  mark: boolean,
  layer: number,
  range?: BlockRange,
) {
  const visible: number[] = []
  for (let i = 0; i < segments.length; i++) {
    const [, , , , power, , block, l] = segments[i]
    if ((power ? !mark : !travel) || (layer !== -1 && layer !== l)) continue
    if (range && (block < range.first || block > range.last)) continue
    visible.push(i)
  }
  return visible
}

export function nearestSegment(
  segments: Segment[],
  ids: number[],
  x: number,
  y: number,
  radius: number,
  current = -1,
) {
  let best = radius ** 2,
    found = -1
  for (const id of ids) {
    const [ax, ay, bx, by] = segments[id]
    const dx = bx - ax,
      dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    const delta = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
    if (delta < best || (found >= 0 && delta === best && id === current)) {
      best = delta
      found = id
    }
  }
  return found
}

export function moveBounds([a, b, x, y]: Segment): Bounds {
  return [Math.min(a, x), Math.min(b, y), Math.max(a, x), Math.max(b, y)]
}

export function workPoints([a, b, x, y]: Segment, [dx, dy]: number[]) {
  return [a - dx, b - dy, x - dx, y - dy].map((v) => Number(v.toFixed(4)))
}
