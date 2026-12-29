import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, WheelEvent, RefObject } from 'react'
import type { Design, Point, Shape } from './model'
import { snap, toggleGroup } from './model'
import { add, subtract } from './plane'
import { nearNode, contour, type Cursor } from './nodes'
import type { NodeTool } from './useNodes'
import {
  applyTransform,
  axes,
  deform,
  enclosed,
  frame,
  translated,
  type Handle,
  type Transform,
  type Frame,
} from './selection'

export type View = { x: number; y: number; width: number; height: number }
type DeviceEvent = PointerEvent<SVGSVGElement>
type Start = {
  source: Design
  pending?: string[]
  touch: number
  at: Point
  screen: Point
  pixel: number
  view: View
}
type Selection = { ids: Set<string>; frame: Frame; transform?: Transform }
type Drag = Start &
  (
    | { mode: 'pan' }
    | { mode: 'vertex'; cursor: Cursor; origin: Point; target?: Point }
    | { mode: 'point' | 'tap' }
    | { mode: 'select'; base: string[]; opposite?: Point }
    | ({ mode: 'handle'; handle: Handle } & Selection)
    | ({ mode: 'move'; object: Shape } & Selection)
  )
type Pinch = { distance: number; center: Point; view: View; pixel: number; anchor: Point }
interface Props {
  project: Design
  nodes: NodeTool
  change: (p: Design) => void
  select: (keys: string[]) => void
  selected: string[]
  path: Point[] | null
  draw: (points: Point[] | null) => void
  objects: Shape[]
  pan: boolean
  multiple: boolean
  editable: boolean
  pixel: number
  view: View
  bedWidth: number
  setView: (v: View) => void
  svg: RefObject<SVGSVGElement | null>
  invalid: () => void
}

function midpoint(map: Map<number, Point>) {
  const [a, b] = map.values()
  return {
    center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point,
    distance: Math.hypot(...subtract(a, b)),
  }
}
function magnified(v: View, factor: number, at: Point, delta: Point = [0, 0]): View {
  return {
    x: at[0] + (v.x - at[0]) * factor - delta[0],
    y: at[1] + (v.y - at[1]) * factor - delta[1],
    width: v.width * factor,
    height: v.height * factor,
  }
}
export function useCanvas({
  project: p,
  nodes,
  change,
  select,
  selected,
  path,
  draw,
  objects,
  pan,
  multiple,
  editable,
  pixel,
  view: v,
  bedWidth,
  setView,
  svg,
  invalid,
}: Props) {
  const [pointer, show] = useState<Point>()
  const [drag, dragging] = useState<Drag>()
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<Pinch | null>(null)
  const [pinching, scale] = useState(false)
  const point = ({ clientX, clientY }: Pick<PointerEvent, 'clientX' | 'clientY'>): Point => {
    const pt = new DOMPoint(clientX, clientY).matrixTransform(
      svg.current!.getScreenCTM()!.inverse(),
    )
    return [pt.x, -pt.y]
  }
  const snapped = ([x, y]: Point, free: boolean): Point =>
    free ? [x, y] : [snap(x, p, 'X', pixel * 8), snap(y, p, 'Y', pixel * 8)]
  function cancel() {
    dragging(undefined)
    pinch.current = null
    touches.current.clear()
    scale(false)
  }
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape)
    }
  }, [])
  function down(e: DeviceEvent) {
    if (e.button > 1) return
    const screen: Point = [e.clientX, e.clientY]
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, screen)
      e.currentTarget.setPointerCapture(e.pointerId)
      if (touches.current.size > 1) {
        dragging(undefined)
        const pair = midpoint(touches.current)
        pinch.current = {
          ...pair,
          view: v,
          pixel,
          anchor: point({ clientX: pair.center[0], clientY: pair.center[1] }),
        }
        scale(true)
        return
      }
    }
    if (!e.isPrimary || drag) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const start: Start = { source: p, touch: e.pointerId, at: point(e), view: v, pixel, screen }
    if (pan || e.button === 1) return dragging({ ...start, mode: 'pan' })
    if (path) return dragging({ ...start, mode: 'point' })
    if (nodes.shape && editable) {
      const size = e.pointerType === 'touch' ? 18 : 10
      const marker = (e.target as Element).closest('[data-vertex]')?.getAttribute('data-vertex')
      const cursor =
        marker != null
          ? { path: nodes.cursor.path, index: Number(marker) }
          : nearNode(nodes.shape, start.at, size * pixel)
      if (!cursor) return dragging({ ...start, mode: 'pan' })
      const origin = contour(nodes.shape, cursor).position
      return dragging({ ...start, mode: 'vertex', cursor, origin })
    }
    const target = e.target as Element
    const handle = target.closest('[data-grip]')?.getAttribute('data-grip')
    const group = (keys: string[]) => {
      const ids = new Set(keys)
      const shapes = objects.filter((o) => ids.has(o.id))
      return { ids: new Set(shapes.map((o) => o.id)), frame: frame(shapes) }
    }
    if (editable && handle && (handle === 'rotate' || Object.hasOwn(axes, handle))) {
      dragging({ ...start, ...group(selected), mode: 'handle', handle: handle as Handle })
      return
    }
    const id = target.closest('[data-object]')?.getAttribute('data-object')
    const object = id && objects.find((o) => o.id === id)
    const extend = multiple || e.shiftKey || e.ctrlKey || e.metaKey
    if (!object) {
      dragging({ ...start, mode: 'select', base: extend ? selected : [] })
      return
    }
    const ids =
      extend || !selected.includes(object.id)
        ? toggleGroup(objects, selected, object.id, extend)
        : selected
    // A second finger can turn an apparent tap into a pinch gesture.
    // Delay changes to the selection until the first contact ends.
    if (e.pointerType === 'touch') start.pending = ids
    else select(ids)
    if (editable && ids.includes(object.id))
      dragging({ ...start, ...group(ids), mode: 'move', object })
    else if (start.pending) dragging({ ...start, mode: 'tap' })
  }
  function move(e: DeviceEvent) {
    const screen: Point = [e.clientX, e.clientY]
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, screen)
    const zooming = pinch.current
    if (zooming && touches.current.size >= 2) {
      const pair = midpoint(touches.current)
      const factor = Math.max(
        0.5 / zooming.view.width,
        Math.min(
          (bedWidth * 8) / zooming.view.width,
          Math.max(1, zooming.distance) / Math.max(1, pair.distance),
        ),
      )
      const [dx, dy] = subtract(pair.center, zooming.center)
      setView(
        magnified(zooming.view, factor, zooming.anchor, [
          dx * zooming.pixel * factor,
          -dy * zooming.pixel * factor,
        ]),
      )
      return
    }
    const at = point(e)
    show(path ? snapped(at, e.altKey) : at)
    if (!drag || drag.touch !== e.pointerId || drag.source !== p) return
    const [dx, dy] = subtract(screen, drag.screen)
    if (drag.mode === 'pan') {
      setView({ ...drag.view, x: drag.view.x - dx * drag.pixel, y: drag.view.y + dy * drag.pixel })
      return
    }
    const moved = Math.hypot(dx, dy) > 2
    if (drag.mode === 'vertex') {
      const target = moved ? snapped(add(drag.origin, subtract(at, drag.at)), e.altKey) : undefined
      if (target) show(target)
      dragging({ ...drag, target })
    } else if (drag.mode === 'select') {
      dragging({ ...drag, opposite: moved ? at : undefined })
    } else if (drag.mode === 'move') {
      const origin: Point = [drag.object.x, drag.object.y]
      const end = snapped(add(origin, subtract(at, drag.at)), e.altKey)
      dragging({
        ...drag,
        transform: moved ? translated(drag.frame, subtract(end, origin)) : undefined,
      })
    } else if (drag.mode === 'handle') {
      dragging({
        ...drag,
        transform: moved
          ? deform(
              drag.frame,
              drag.handle,
              drag.at,
              at,
              e.altKey ? { ...p, snap: false } : p,
              pixel * 8,
              e.shiftKey,
            )
          : undefined,
      })
    }
  }
  function up(e: DeviceEvent) {
    touches.current.delete(e.pointerId)
    if (pinch.current) {
      if (touches.current.size < 2) {
        pinch.current = null
        scale(false)
      }
      return
    }
    if (!drag || drag.touch !== e.pointerId) return
    dragging(undefined)
    if (p !== drag.source) return
    if (drag.pending) select(drag.pending)
    if (drag.mode === 'vertex' && nodes.shape && editable) {
      if (drag.target) nodes.move(drag.target, drag.cursor)
      else nodes.seek(drag.cursor)
    } else if (drag.mode === 'select') {
      select(drag.opposite ? enclosed(objects, drag.at, drag.opposite, drag.base) : drag.base)
    } else if (drag.mode === 'point' && path && editable && path.length < 5000) {
      draw([...path, snapped(point(e), e.altKey)])
    } else if ((drag.mode === 'move' || drag.mode === 'handle') && drag.transform && editable) {
      const updated = applyTransform(p, drag.ids, drag.transform)
      if (updated) change(updated)
      else invalid()
    }
  }
  function zoom(factor: number, at: Point = [v.x + v.width / 2, v.y + v.height / 2]) {
    if (drag || pinching || v.width * factor < 0.5 || v.width * factor > bedWidth * 8) return
    setView(magnified(v, factor, at))
  }
  function wheel(e: WheelEvent<SVGSVGElement>) {
    const delta = e.deltaMode ? Math.sign(e.deltaY) * 100 : e.deltaY
    zoom(Math.exp(Math.min(0.3, Math.max(-0.3, delta * (e.ctrlKey ? 0.009 : 0.00165)))), point(e))
  }
  return {
    pointer,
    drag: drag?.source === p ? drag : undefined,
    zoom,
    events: {
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: up,
      onPointerCancel: cancel,
      onLostPointerCapture: (e: DeviceEvent) => {
        if (drag?.touch === e.pointerId || touches.current.has(e.pointerId)) cancel()
      },
      onPointerLeave: () => show(undefined),
      onWheel: wheel,
    },
  }
}
