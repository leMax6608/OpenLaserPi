import { bounds, type Design, type Shape, withinProjectLimits } from './model'
import { visibleShapes } from './selection'
import { canPlace, type WorkArea } from './workArea'

export const anchors = ['nw', 'n', 'ne', 'w', 'center', 'e', 'sw', 's', 'se'] as const
export type Anchor = (typeof anchors)[number]
export type Sheet = { width: number; height: number }
export type Region = Pick<WorkArea, 'minX' | 'minY' | 'maxX' | 'maxY'>
export interface Placement {
  anchor: Anchor
  margin: number
  sheet?: Sheet
  head?: { x: number; y: number }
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
export function shift(low: number, high: number, side: number) {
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

// Normalize the selected contour bounds before scaling. A single positive
// factor preserves rotations, mirrors, offsets and raster aspect ratios. Keep
// the outer edge inside the 0.0001 mm grid used by the program writer.
function fitSource(objects: Shape[], input: ReturnType<typeof bounds>, inside: Region) {
  function space(low: number, high: number) {
    return shift(low, high, 2) - shift(low, high, 0)
  }
  const w = space(inside.minX, inside.maxX)
  const h = space(inside.minY, inside.maxY)
  if (!(w > 0 && h > 0)) return
  const factor = Math.min(w / input.width, h / input.height)
  if (!(factor > 0 && factor < 1)) return
  return {
    factor,
    objects: objects.map((o) => ({
      ...o,
      x: (o.x - input.minX) * factor,
      y: (o.y - input.minY) * factor,
      width: o.width * factor,
      height: o.height * factor,
    })),
  }
}

export function positionDesign(
  p: Design,
  objects: Shape[],
  bed: WorkArea,
  options: Placement,
  resize = false,
) {
  const { margin, sheet, anchor, head } = options
  const index = anchors.indexOf(anchor)
  if (
    !canPlace(bed) ||
    (head && (!bed.known || !Number.isFinite(head.x + head.y) || resize)) ||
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
  if (inside.minX >= inside.maxX || inside.minY >= inside.maxY)
    return { issue: 'placeTooLarge' } as const
  const original = bounds(objects)
  const resized = resize ? fitSource(objects, original, inside) : undefined
  const input = resized ? bounds(resized.objects) : original
  const column = index % 3
  const row = 2 - Math.floor(index / 3)
  // Head alignment is an exact translation, never a request to move. A
  // point near the limit must not silently slide the design back onto the bed.
  const dx = head
    ? head.x - (input.minX + (input.width * column) / 2)
    : shift(inside.minX - input.minX, inside.maxX - input.maxX, column)
  const dy = head
    ? head.y - (input.minY + (input.height * row) / 2)
    : shift(inside.minY - input.minY, inside.maxY - input.maxY, row)
  if (!Number.isFinite(dx + dy)) return { issue: 'placeTooLarge' } as const
  const updates = new Map(
    (resized?.objects ?? objects).map((o) => [
      o.id,
      {
        ...o,
        x: +(o.x + dx).toFixed(10),
        y: +(o.y + dy).toFixed(10),
      },
    ]),
  )
  const result = {
    ...p,
    objects: p.objects.map((o) => updates.get(o.id) ?? o),
  }
  const moved = result.objects.filter((o) => ids.has(o.id))
  const box = bounds(moved)
  if (head && !contains(inside, box)) return { issue: 'placeHeadOutside' } as const
  if (!contains(inside, box) || !withinProjectLimits(result))
    return { issue: 'placeTooLarge' } as const
  return {
    issue: null,
    target,
    box,
    inside,
    dx,
    dy,
    result,
    moved,
    original,
    factor: resized?.factor ?? 1,
  } as const
}
