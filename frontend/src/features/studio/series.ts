import { bounds, copyCapacity, type Design, type Shape } from './model'
import { anchors, positionDesign, shift, type Placement, type Region } from './placement'
import { visibleShapes } from './selection'
import type { WorkArea } from './workArea'

export interface Series {
  count: number
  gap: number
  columns?: number
  seed: string
}

type Layout = { columns: number; rows: number; count: number }
type Single = ReturnType<typeof positionDesign>
type Result = (
  | Single
  | {
      issue:
        'seriesCountError' | 'seriesGapError' | 'seriesLimit' | 'seriesColumnsError' | 'seriesSpace'
    }
) & { capacity: number; layout?: Layout }

// Copies have a common displacement. Quantize outward so the entered
// clearance cannot shrink, even for rotated paths with fractional bounds.
function axis(size: number, gap: number, low: number, high: number) {
  const pitch = Math.ceil((size + gap - 1e-9) * 10000) / 10000
  const space = shift(low, high, 2) - shift(low, high, 0)
  return { pitch, slots: 1 + Math.floor((space + 1e-8) / pitch) }
}

function tile(source: Shape[], number: number, seed: string, dx: number, dy: number): Shape[] {
  const groups = new Map<string, string>()
  const suffix = ' (' + number + ')'
  const prefix = 'c' + seed + '_' + number + '_'
  return source.map((o, index) => {
    if (o.group && !groups.has(o.group)) groups.set(o.group, prefix + 'g' + index)
    return {
      ...o,
      id: prefix + index,
      name:
        Array.from(o.name)
          .slice(0, 96 - suffix.length)
          .join('') + suffix,
      group: o.group ? groups.get(o.group)! : null,
      x: +(o.x + dx).toFixed(10),
      y: +(o.y + dy).toFixed(10),
    }
  })
}

export function arrange(
  project: Design,
  source: Shape[],
  bed: WorkArea,
  options: Placement,
  series?: Series,
): Result {
  if (options.head && series) return { issue: 'placeUnknown', capacity: 0 }
  const single = positionDesign(project, source, bed, options)
  if (single.issue || !series) return { ...single, capacity: 0 }
  const { count, gap, columns: requested, seed } = series
  if (!(gap >= 0.001 && gap <= 10000)) return { issue: 'seriesGapError', capacity: 0 }
  const { inside } = single
  const input = bounds(source)
  const x = axis(input.width, gap, inside.minX - input.minX, inside.maxX - input.maxX)
  const y = axis(input.height, gap, inside.minY - input.minY, inside.maxY - input.maxY)
  if (
    requested !== undefined &&
    (!Number.isSafeInteger(requested) || requested < 1 || requested > x.slots)
  )
    return { issue: 'seriesColumnsError', capacity: 0 }
  const room = (requested ?? x.slots) * y.slots
  const budget = copyCapacity(project, source)
  const capacity = Math.min(room, budget)
  if (!Number.isSafeInteger(count) || count < 2) return { issue: 'seriesCountError', capacity }
  if (count > budget && budget < room) return { issue: 'seriesLimit', capacity }
  if (count > capacity) return { issue: 'seriesSpace', capacity }
  const columns = Math.min(requested ?? x.slots, count)
  const rows = Math.ceil(count / columns)
  const layout = { columns, rows, count }
  const side = anchors.indexOf(options.anchor)
  const left = side % 3 !== 2
  const bottom = side >= 3
  const copies: Shape[] = []
  for (let i = 1; i < count; i++) {
    const row = Math.floor(i / columns)
    const col = i % columns
    const empty = Math.max(0, (row + 1) * columns - count)
    // Keep an incomplete row aligned with the chosen edge.
    const inset = side % 3 === 1 ? empty / 2 : 0
    const dx = (left ? 1 : -1) * (col + inset) * x.pitch
    const dy = (bottom ? 1 : -1) * row * y.pitch
    copies.push(...tile(source, i + 1, seed, dx, dy))
  }
  const next = { ...project, objects: [...project.objects, ...copies] }
  const placed = positionDesign(next, [...source, ...copies], bed, options)
  return { ...placed, capacity, layout }
}

function touches(a: Region, b: Region) {
  return a.minX <= b.maxX && a.minY <= b.maxY && a.maxX >= b.minX && a.maxY >= b.minY
}

// Show the existing artwork. Bounds intersections are advisory, not a
// statement about kerf, containment of nested paths or physical obstructions.
export function nearby(project: Design, source: Shape[], moved: readonly Shape[]) {
  const selected = new Set(source.map((o) => o.id))
  const others = visibleShapes(project).filter((o) => !selected.has(o.id))
  if (!others.length) return { others, overlap: false }
  const boxes = moved.map((o) => bounds([o]))
  const overlap = others.some((shape) => {
    const box = bounds([shape])
    return boxes.some((other) => touches(other, box))
  })
  return { others, overlap }
}
