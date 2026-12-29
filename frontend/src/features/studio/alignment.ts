import { bounds, round, snap, unitsOf, type Design, type Point, type Shape } from './model'
import { shift, type Region } from './placement'

export type Alignment = {
  source: Region
  area?: Region
  targets: Region[]
}

export type Match = {
  line: number
  side: 'start' | 'center' | 'end'
  target: Region
}
export type Movement = { delta: Point; x?: Match; y?: Match }

// Build once per drag. Pointer moves only consult boxes, even for complex
// lettering. A grouped design has one set of edges and one center.
export function alignmentFor(
  visible: Shape[],
  moving: ReadonlySet<string>,
  area?: Region,
): Alignment {
  const source = bounds(visible.filter((o) => moving.has(o.id)))
  const targets = unitsOf(visible.filter((o) => !moving.has(o.id))).map((unit) => unit.box)
  return { source, area, targets: area ? [area, ...targets] : targets }
}

function axisMove(
  design: Design,
  axis: 'X' | 'Y',
  distance: number,
  origin: number,
  pixel: number,
  references?: Alignment,
): { offset: number; match?: Match } {
  const value = origin + distance
  const radius = pixel * 8
  const fallback = { offset: snap(value, design, axis, radius) - origin }
  if (
    !references ||
    !design.snap ||
    design.guides.some((g) => g.axis === axis && Math.abs(g.position - value) <= radius)
  )
    return fallback

  const { source, targets, area } = references
  const low = axis === 'X' ? 'minX' : 'minY'
  const high = axis === 'X' ? 'maxX' : 'maxY'
  const min = area && shift(area[low] - source[low], area[high] - source[high], 0)
  const max = area && shift(area[low] - source[low], area[high] - source[high], 2)
  // Limit attraction in both screen pixels and physical design units.
  // Never pull an edge beyond the active sheet or bed to match another object.
  let nearest = Math.min(5 * pixel, 3) + 1e-8
  let chosen: { offset: number; match: Match } | undefined
  function consider(offset: number, target: Region, side: Match['side'], line: number) {
    const gap = Math.abs(offset - distance)
    if (
      gap >= nearest ||
      (min !== undefined && max !== undefined && !(min <= offset && offset <= max))
    )
      return
    nearest = gap
    chosen = { offset, match: { target, side, line } }
  }
  for (const target of targets) {
    const a = target[low] - source[low]
    const b = target[high] - source[high]
    // Compare like edges. Adjacent shapes must not be pulled together along
    // a common cut line when the operator is leaving clearance.
    consider(round((a + b) / 2), target, 'center', (target[low] + target[high]) / 2)
    consider(target === area ? min! : round(a), target, 'start', target[low])
    consider(target === area ? max! : round(b), target, 'end', target[high])
  }
  return chosen ?? fallback
}

export function movement(
  design: Design,
  object: Shape,
  delta: Point,
  pixel: number,
  free: boolean,
  references?: Alignment,
): Movement {
  if (free) return { delta }
  const x = axisMove(design, 'X', delta[0], object.x, pixel, references)
  const y = axisMove(design, 'Y', delta[1], object.y, pixel, references)
  return { delta: [x.offset, y.offset], x: x.match, y: y.match }
}
