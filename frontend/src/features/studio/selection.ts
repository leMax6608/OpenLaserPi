import type { Design, Point, Shape } from './model'
import { round, snap, withinProjectLimits } from './model'
import { bounds, subtract, add, centerOf, rotate } from './plane'

export const axes = {
  nw: [-1, 1],
  ne: [1, 1],
  se: [1, -1],
  sw: [-1, -1],
  w: [-1, 0],
  e: [1, 0],
  s: [0, -1],
  n: [0, 1],
} as const
export type Handle = keyof typeof axes | 'rotate'
export interface Frame {
  center: Point
  width: number
  height: number
  angle: number
}
export interface Transform {
  from: Frame
  to: Frame
  sx: number
  sy: number
}
export function frame(objects: Shape[]): Frame {
  if (objects.length === 1) {
    const o = objects[0]
    return { center: centerOf(o), width: o.width, height: o.height, angle: o.rotation }
  }
  const b = bounds(objects)
  return {
    center: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2],
    width: Math.max(0.001, b.width),
    height: Math.max(0.001, b.height),
    angle: 0,
  }
}
export function resizePoint(f: Frame, handle: keyof typeof axes): Point {
  const [a, b] = axes[handle]
  return add(f.center, rotate([(a * f.width) / 2, (b * f.height) / 2], f.angle))
}

// The opposite edge/corner stays fixed in work coordinates. Corners keep
// the aspect ratio. Only individual objects get independent axis handles,
// because anisotropically scaling rotated groups would require shearing.
export function deform(
  f: Frame,
  handle: Handle,
  at: Point,
  current: Point,
  design: Design,
  radius: number,
  shift: boolean,
): Transform {
  if (handle === 'rotate') {
    const a = subtract(at, f.center)
    const b = subtract(current, f.center)
    const delta = (Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 180) / Math.PI
    const angle = shift
      ? Math.round((f.angle + delta) / 15) * 15
      : Math.round((f.angle + delta) * 10) / 10
    return { from: f, to: { ...f, angle }, sx: 1, sy: 1 }
  }
  const [a, b] = axes[handle]
  const start = resizePoint(f, handle)
  const target = add(start, subtract(current, at))
  const snapped: Point = [
    snap(target[0], design, 'X', radius),
    snap(target[1], design, 'Y', radius),
  ]
  const [x, y] = rotate(subtract(snapped, start), -f.angle)
  let sx = a ? Math.max(0.001, f.width + a * x) / f.width : 1
  let sy = b ? Math.max(0.001, f.height + b * y) / f.height : 1
  if (a && b) {
    // Project the snapped point onto the anchor diagonal. A handle
    // dragged through its anchor stops there and never flips a design.
    const delta = (a * x * f.width + b * y * f.height) / (f.width ** 2 + f.height ** 2)
    sx = sy = Math.max(Math.min(1, 0.001 / Math.min(f.width, f.height)), 1 + delta)
  }
  const width = f.width * sx
  const height = f.height * sy
  const center = add(
    f.center,
    rotate([(a * (width - f.width)) / 2, (b * (height - f.height)) / 2], f.angle),
  )
  return { from: f, to: { ...f, center, width, height }, sx, sy }
}

export function translated(f: Frame, delta: Point): Transform {
  return { from: f, to: { ...f, center: add(f.center, delta) }, sx: 1, sy: 1 }
}

// Render one SVG transform during a gesture. Pixel buffers and potentially
// large path strings stay intact until the gesture commits one undo step.
export function preview({ from, to, sx, sy }: Transform) {
  return (
    'translate(' +
    to.center.join(' ') +
    ') rotate(' +
    to.angle +
    ') scale(' +
    sx +
    ' ' +
    sy +
    ') rotate(' +
    -from.angle +
    ') translate(' +
    -from.center[0] +
    ' ' +
    -from.center[1] +
    ')'
  )
}
export function transformed(o: Shape, { from, to, sx, sy }: Transform): Shape {
  const [x, y] = rotate(subtract(centerOf(o), from.center), -from.angle)
  const [cx, cy] = add(to.center, rotate([x * sx, y * sy], to.angle))
  const width = sx === 1 ? o.width : Math.max(0.00000001, Math.round(o.width * sx * 1e8) / 1e8)
  const height = sy === 1 ? o.height : Math.max(0.00000001, Math.round(o.height * sy * 1e8) / 1e8)
  const angle = round(o.rotation + to.angle - from.angle)
  return {
    ...o,
    x: round(cx - width / 2),
    y: round(cy - height / 2),
    width,
    height,
    rotation: Math.abs(angle) > 3600 ? angle % 360 : angle,
  }
}
export function applyTransform(
  project: Design,
  ids: ReadonlySet<string>,
  change: Transform,
): Design | undefined {
  const objects = project.objects.map((o) => (ids.has(o.id) ? transformed(o, change) : o))
  const result = { ...project, objects }
  return withinProjectLimits(result) ? result : undefined
}
export function visibleShapes(project: Design) {
  const visible = new Set(project.layers.filter((l) => l.visible).map((l) => l.id))
  return project.objects.filter((o) => visible.has(o.layer))
}
export function rectangle(a: Point, b: Point) {
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    width: Math.abs(a[0] - b[0]),
    height: Math.abs(a[1] - b[1]),
  }
}
export function enclosed(objects: Shape[], a: Point, b: Point, previous: string[] = []) {
  const area = rectangle(a, b)
  const ids = new Set(previous)
  const groups = new Set<string>()
  for (const o of objects) {
    const box = bounds([o])
    if (
      box.minX >= area.x - 1e-8 &&
      box.minY >= area.y - 1e-8 &&
      box.maxX <= area.x + area.width + 1e-8 &&
      box.maxY <= area.y + area.height + 1e-8
    ) {
      if (o.group) groups.add(o.group)
      ids.add(o.id)
    }
  }
  for (const o of objects) if (o.group && groups.has(o.group)) ids.add(o.id)
  return [...ids]
}

export function mirrorSelection(objects: Shape[], axis: 'X' | 'Y'): Shape[] {
  const [cx, cy] = frame(objects).center
  return objects.map((o) => ({
    ...o,
    rotation: -o.rotation,
    ...(axis === 'X'
      ? { x: round(2 * cx - o.x - o.width), mirrorX: !o.mirrorX }
      : { y: round(2 * cy - o.y - o.height), mirrorY: !o.mirrorY }),
  }))
}
export function batchTransform(
  objects: Shape[],
  key: 'x' | 'y' | 'width' | 'height' | 'angle',
  value: number,
): Shape[] {
  const f = frame(objects)
  const [x, y] = f.center
  const factor = key === 'width' ? value / f.width : key === 'height' ? value / f.height : 1
  const angle = key === 'angle' ? value : 0
  const to = {
    ...f,
    angle,
    center: [
      key === 'x' ? value + f.width / 2 : x + ((factor - 1) * f.width) / 2,
      key === 'y' ? value + f.height / 2 : y + ((factor - 1) * f.height) / 2,
    ] as Point,
  }
  return objects.map((o) => transformed(o, { from: f, to, sx: factor, sy: factor }))
}
