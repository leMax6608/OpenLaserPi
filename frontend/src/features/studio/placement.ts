import { bounds, type Design, type Shape, withinProjectLimits } from './model'
import { visibleShapes } from './selection'
import type { WorkArea } from './workArea'

export const anchors = ['nw', 'n', 'ne', 'w', 'center', 'e', 'sw', 's', 'se'] as const
export type Anchor = (typeof anchors)[number]
export type Sheet = { width: number; height: number }
export type Region = Pick<WorkArea, 'minX' | 'minY' | 'maxX' | 'maxY'>
export interface Placement {
  anchor: Anchor
  margin: number
  sheet?: Sheet
}

const epsilon = 1e-8
function contains(box: Region, inner: Region) {
  return (
    inner.minX >= box.minX - epsilon &&
    inner.minY >= box.minY - epsilon &&
    inner.maxX <= box.maxX + epsilon &&
    inner.maxY <= box.maxY + epsilon
  )
}

// Translate by the same increment for every object. Round toward the inside
// of the chosen region so a rotated or mirrored edge never crosses the inset.
function shift(low: number, high: number, side: number) {
  const scale = 10000
  const first = Math.ceil((low - epsilon) * scale)
  const last = Math.floor((high + epsilon) * scale)
  if (first > last) return NaN
  const place = side === 0 ? first : side === 2 ? last : Math.round((first + last) / 2)
  return place / scale
}

export function placementObjects(p: Design, selected: readonly string[]) {
  const ids = new Set(selected)
  return visibleShapes(p).filter((o) => !ids.size || ids.has(o.id))
}

export function positionDesign(p: Design, objects: Shape[], bed: WorkArea, options: Placement) {
  const { margin, sheet, anchor } = options
  const index = anchors.indexOf(anchor)
  if (
    !bed.known ||
    !Number.isFinite(bed.minX + bed.minY + bed.maxX + bed.maxY) ||
    bed.maxX <= bed.minX ||
    bed.maxY <= bed.minY
  )
    return { issue: 'placeUnknown' } as const
  if (!objects.length || index < 0) return { issue: 'placeEmpty' } as const
  const ids = new Set(objects.map((o) => o.id))
  const groups = new Set(objects.map((o) => o.group).filter(Boolean))
  if (p.objects.some((o) => o.group && groups.has(o.group) && !ids.has(o.id)))
    return { issue: 'placeGroup' } as const
  const target: Region = sheet ? { minX: 0, minY: 0, maxX: sheet.width, maxY: sheet.height } : bed
  if (!contains(bed, target) || target.minX >= target.maxX || target.minY >= target.maxY)
    return { issue: 'placeStockLimit' } as const
  if (!Number.isFinite(margin) || margin < 0) return { issue: 'placeMarginError' } as const
  const inside = {
    minX: target.minX + margin,
    minY: target.minY + margin,
    maxX: target.maxX - margin,
    maxY: target.maxY - margin,
  }
  const input = bounds(objects)
  const dx = shift(inside.minX - input.minX, inside.maxX - input.maxX, index % 3)
  const dy = shift(inside.minY - input.minY, inside.maxY - input.maxY, 2 - Math.floor(index / 3))
  if (!Number.isFinite(dx + dy)) return { issue: 'placeTooLarge' } as const
  const result = {
    ...p,
    objects: p.objects.map((o) =>
      ids.has(o.id) ? { ...o, x: +(o.x + dx).toFixed(10), y: +(o.y + dy).toFixed(10) } : o,
    ),
  }
  const moved = result.objects.filter((o) => ids.has(o.id))
  const box = bounds(moved)
  if (!contains(inside, box) || !withinProjectLimits(result))
    return { issue: 'placeTooLarge' } as const
  return { issue: null, target, box, inside, dx, dy, result, moved } as const
}
