import type { Point, Shape } from './model'

// Geometry is always in the work plane (Y increases upwards). Mirror in
// local axes before rotation, the same order used by the job compiler.
export const centerOf = (o: Shape): Point => [o.x + o.width / 2, o.y + o.height / 2]
export const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]]
export const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
export function rotate([x, y]: Point, degrees: number): Point {
  const rad = (degrees * Math.PI) / 180
  const c = Math.cos(rad),
    s = Math.sin(rad)
  return [x * c - y * s, x * s + y * c]
}
export function localToWork(o: Shape, [u, v]: Point): Point {
  return add(
    centerOf(o),
    rotate(
      [(u - 0.5) * o.width * (o.mirrorX ? -1 : 1), (v - 0.5) * o.height * (o.mirrorY ? -1 : 1)],
      o.rotation,
    ),
  )
}
export function workToLocal(o: Shape, point: Point): Point {
  const [x, y] = rotate(subtract(point, centerOf(o)), -o.rotation)
  return [0.5 + (o.mirrorX ? -x : x) / o.width, 0.5 + (o.mirrorY ? -y : y) / o.height]
}

// Use actual geometry for alignment and containment. A rotated ellipse,
// triangle or open path can be much smaller than its rotated editor frame.
export function bounds(objects: Shape[]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  function visit(x: number, y: number) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  for (const o of objects) {
    const [x, y] = centerOf(o)
    const [ux, uy] = rotate([((o.mirrorX ? -1 : 1) * o.width) / 2, 0], o.rotation)
    const [vx, vy] = rotate([0, ((o.mirrorY ? -1 : 1) * o.height) / 2], o.rotation)
    const record = (a: number, b: number) => visit(x + ux * a + vx * b, y + uy * a + vy * b)
    switch (o.kind) {
      case 'line':
        record(-1, -1)
        record(1, 1)
        break
      case 'ellipse': {
        const w = Math.hypot(ux, vx)
        const h = Math.hypot(uy, vy)
        visit(x - w, y - h)
        visit(x + w, y + h)
        break
      }
      case 'polygon':
        for (let i = 0; i < o.sides; i++) {
          const a = (i * 2 * Math.PI) / o.sides
          record(Math.cos(a), Math.sin(a))
        }
        break
      case 'path':
      case 'text':
        for (const path of o.paths) for (const [a, b] of path) record(2 * a - 1, 2 * b - 1)
        break
      default:
        record(-1, -1)
        record(-1, 1)
        record(1, -1)
        record(1, 1)
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}
