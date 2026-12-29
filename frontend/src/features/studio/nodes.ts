import type { Point, Shape } from './model'
import { localToWork, workToLocal } from './plane'

export interface Cursor {
  path: number
  index: number
}
export interface NodeEdit {
  shape: Shape
  cursor: Cursor
}
export type PointAction = 'insert' | 'delete' | 'toggle' | 'start' | 'reverse' | 'removePath'
export const MAX_MARKS = 240
export const firstNode: Cursor = { path: 0, index: 0 }

export function asPath(o: Shape): Shape | undefined {
  if (o.kind === 'image') return undefined
  if (o.kind === 'path') return o
  let paths: Point[][]
  if (o.kind === 'text') paths = o.paths
  else if (o.kind === 'line')
    paths = [
      [
        [0, 0],
        [1, 1],
      ],
    ]
  else if (o.kind === 'rect')
    paths = [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ],
    ]
  else {
    // Match the compiler's ellipse subdivision at the current object size.
    const count =
      o.kind === 'polygon'
        ? o.sides
        : 4 * Math.max(8, Math.ceil((Math.PI * Math.sqrt(Math.max(o.width, o.height) / 0.08)) / 4))
    const path = Array.from({ length: count }, (_, i): Point => [
      0.5 + 0.5 * Math.cos((2 * Math.PI * i) / count),
      0.5 + 0.5 * Math.sin((2 * Math.PI * i) / count),
    ])
    paths = [[...path, path[0]]]
  }
  return { ...o, kind: 'path', text: '', paths }
}

export const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]
export function contour(o: Shape, cursor: Cursor) {
  const k = Math.max(0, Math.min(cursor.path, o.paths.length - 1))
  const path = o.paths[k]
  const closed = path.length >= 3 && same(path[0], path[path.length - 1])
  const count = path.length - Number(closed)
  const index = Math.max(0, Math.min(cursor.index, count - 1))
  return { path, closed, count, index, k, position: localToWork(o, path[index]) }
}

// Changing the local rectangle moves its pivot. Evaluate its new center in
// the old work plane before scaling the fractions of all subpaths together.
export function refit(o: Shape, paths: Point[][]): Shape {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity
  for (const path of paths)
    for (const [x, y] of path) {
      x0 = Math.min(x, x0)
      x1 = Math.max(x, x1)
      y0 = Math.min(y, y0)
      y1 = Math.max(y, y1)
    }
  const u = (x0 + x1) / 2,
    v = (y0 + y1) / 2
  const [x, y] = localToWork(o, [u, v])
  const width = Math.max(0.001, (x1 - x0) * o.width)
  const height = Math.max(0.001, (y1 - y0) * o.height)
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  const point = ([a, b]: Point): Point => [
    clamp(0.5 + ((a - u) * o.width) / width),
    clamp(0.5 + ((b - v) * o.height) / height),
  ]
  return {
    ...o,
    x: x - width / 2,
    y: y - height / 2,
    width,
    height,
    paths: paths.map((p) => p.map(point)),
  }
}

const distinct = (o: Shape, a: Point, b: Point) =>
  Math.hypot((a[0] - b[0]) * o.width, (a[1] - b[1]) * o.height) > 1e-8

// During a gesture only replace the touched contour. Renormalize once on release.
export function moveNode(
  o: Shape,
  cursor: Cursor,
  to: Point,
  preview = false,
): NodeEdit | undefined {
  return updateNode(o, cursor, workToLocal(o, to), preview, false)
}

export function updateNode(
  o: Shape,
  cursor: Cursor,
  local: Point,
  preview = false,
  fixed = true,
): NodeEdit | undefined {
  if (!Number.isFinite(local[0] + local[1]) || (fixed && local.some((v) => v < 0 || v > 1))) return
  const { path, k, index, closed, count } = contour(o, cursor)
  const previous = index > 0 ? path[index - 1] : closed ? path[count - 1] : undefined
  const next = path[index + 1]
  if (
    !preview &&
    !closed &&
    count > 2 &&
    ((!index && !distinct(o, path[count - 1], local)) ||
      (index === count - 1 && !distinct(o, path[0], local)))
  )
    return
  if (
    !preview &&
    ((previous && !distinct(o, previous, local)) || (next && !distinct(o, next, local)))
  )
    return
  const changed = path.slice()
  changed[index] = local
  if (closed && index === 0) changed[count] = local
  const paths = o.paths.slice()
  paths[k] = changed
  return { shape: preview || fixed ? { ...o, paths } : refit(o, paths), cursor: { path: k, index } }
}

export function nodeAction(o: Shape, cursor: Cursor, action: PointAction): NodeEdit | undefined {
  const { path, k, index, closed, count } = contour(o, cursor)
  const paths = o.paths.slice()
  if (action === 'removePath') {
    if (paths.length <= 1) return
    paths.splice(k, 1)
    return { shape: refit(o, paths), cursor: { path: Math.min(k, paths.length - 1), index: 0 } }
  }
  let points = path.slice(0, count)
  let pick = index
  let close = closed
  switch (action) {
    case 'insert': {
      const a = path[index],
        b = path[index + 1]
      if (!b || !distinct(o, a, b)) return
      const halfway: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      if (!distinct(o, a, halfway)) return
      points.splice(index + 1, 0, halfway)
      pick++
      break
    }
    case 'delete': {
      if (count <= (closed ? 3 : 2)) return
      const a = index > 0 ? path[index - 1] : closed ? path[count - 1] : undefined
      const b = path[index + 1]
      if (a && b && !distinct(o, a, b)) return
      points.splice(index, 1)
      pick = Math.min(index, points.length - 1)
      break
    }
    case 'toggle':
      if (count < 3 || (!closed && !distinct(o, points[0], points[count - 1]))) return
      close = !closed
      break
    case 'start':
      if (!closed || !index) return
      points = points.slice(index).concat(points.slice(0, index))
      pick = 0
      break
    case 'reverse':
      if (closed) {
        points = [points[0], ...points.slice(1).reverse()]
        pick = (count - index) % count
      } else {
        points.reverse()
        pick = count - 1 - index
      }
      break
  }
  if (close) points.push(points[0])
  paths[k] = points
  return {
    shape: action === 'delete' ? refit(o, paths) : { ...o, paths },
    cursor: { path: k, index: pick },
  }
}

export function detach(o: Shape, cursor: Cursor, id: string): [Shape, Shape] | undefined {
  const { path } = contour(o, cursor)
  const original = nodeAction(o, cursor, 'removePath')
  if (!original) return
  const separate = refit(
    {
      ...o,
      id,
      group: null,
      name: Array.from(o.name).slice(0, 86).join('') + ' (' + (cursor.path + 1) + ')',
    },
    [path],
  )
  return [original.shape, separate]
}

export function nearNode(o: Shape, target: Point, threshold: number): Cursor | undefined {
  const [x, y] = workToLocal(o, target)
  let result: Cursor | undefined
  for (let k = 0; k < o.paths.length; k++) {
    const path = o.paths[k]
    for (let i = 0; i < path.length; i++) {
      const delta = Math.hypot((path[i][0] - x) * o.width, (path[i][1] - y) * o.height)
      if (delta < threshold) {
        result = { path: k, index: i }
        threshold = delta
      }
    }
  }
  return result
}

// Limit DOM size independently of file complexity. Keep the active node and
// its neighbors interactive even when the visible contour is very dense.
export function markers(
  o: Shape,
  cursor: Cursor,
  view: { x: number; y: number; width: number; height: number },
  pixel: number,
) {
  const { path, count, index, closed } = contour(o, cursor)
  const inside = (i: number) => {
    const [x, y] = localToWork(o, path[i])
    return (
      x >= view.x - 12 * pixel &&
      y >= view.y - 12 * pixel &&
      x <= view.x + view.width + 12 * pixel &&
      y <= view.y + view.height + 12 * pixel
    )
  }
  const visible: number[] = []
  for (let i = 0; i < count; i++) if (inside(i)) visible.push(i)
  const keys = new Set<number>([0, index])
  if (index || closed) keys.add((index + count - 1) % count)
  if (index < count - 1 || closed) keys.add((index + 1) % count)
  const room = MAX_MARKS - keys.size
  for (let j = 0; j < Math.min(visible.length, room); j++)
    keys.add(visible[Math.floor(j * Math.max(1, visible.length / room))])
  // Paint the selected handle last.
  keys.delete(index)
  keys.add(index)
  return [...keys].map((i) => ({ i, position: localToWork(o, path[i]) }))
}
