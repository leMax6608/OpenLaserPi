import type { Machine } from '../../api/types'
import { bounds, moveSelection, round, type Design, type Shape } from './model'

// A design is expressed in work coordinates. The machine rectangle, camera,
// ruler limits and selection tools must all apply the same inverse offset.
export function workArea(
  machine: Pick<Machine, 'profile' | 'offset' | 'simulation' | 'usb'>,
  online: boolean,
) {
  const { profile: p, offset } = machine
  const w = p.width ?? 400
  const h = p.height ?? 400
  const known = !!(
    online &&
    (machine.simulation || (machine.usb?.active && !machine.usb.uncertain)) &&
    offset &&
    p.width &&
    p.height &&
    Number.isFinite(offset[0]) &&
    Number.isFinite(offset[1])
  )
  const minX = known && offset ? 0 - offset[0] : 0
  const minY = known && offset ? 0 - offset[1] : 0
  return { w, h, minX, minY, maxX: minX + w, maxY: minY + h, known }
}
export type WorkArea = ReturnType<typeof workArea> & { planning?: boolean }

// This rectangle is for drawing only. Keep the actual pose unknown. Cameras,
// controller actions and job review must continue to use live evidence.
type LayoutMachine = Pick<
  Machine,
  | 'profile'
  | 'simulation'
  | 'offset'
  | 'usb'
  | 'state'
  | 'connected'
  | 'inspection'
  | 'observation'
  | 'job'
  | 'fault'
>
export function drawingArea(machine: LayoutMachine, online: boolean) {
  const bed = workArea(machine, online)
  const { width, height } = machine.profile
  const planning = !!(
    online &&
    !machine.simulation &&
    machine.state === 'disconnected' &&
    !machine.connected &&
    !machine.inspection &&
    !machine.observation &&
    !machine.usb?.active &&
    !machine.usb?.uncertain &&
    !machine.fault &&
    !machine.job &&
    width &&
    height &&
    width > 0 &&
    height > 0 &&
    Number.isFinite(width + height)
  )
  return { ...bed, planning }
}

export function canPlace(area: WorkArea) {
  return area.known || !!area.planning
}

export function ticks(start: number, span: number, step: number, min: number, max: number) {
  const values: number[] = []
  if (!(step > 0) || !Number.isFinite(step)) return values
  const first = Math.ceil(Math.max(start, min) / step - 1e-10)
  const last = Math.floor(Math.min(start + span, max) / step + 1e-10)
  for (let i = first; i <= last && values.length < 150; i++) values.push(i === 0 ? 0 : i * step)
  return values
}

// Initial placement only. Later profile/zero changes never move the design.
export function initialPosition(area: WorkArea, width: number, height: number, index: number) {
  const shift = (index % 10) * 5
  const position = (origin: number, space: number) => {
    const stagger = Math.max(0, Math.min(space / 2, shift))
    return round(origin + space / 2 + stagger)
  }
  return { x: position(area.minX, area.w - width), y: position(area.minY, area.h - height) }
}

export function selectionFrame(area: WorkArea, shapes: Shape[]) {
  if (!canPlace(area) || !shapes.length) return
  const b = bounds(shapes)
  const slack = 1e-8
  const outside =
    b.minX < area.minX - slack ||
    b.minY < area.minY - slack ||
    b.maxX > area.maxX + slack ||
    b.maxY > area.maxY + slack
  const fits = b.width <= area.w + slack && b.height <= area.h + slack
  const dx = round(area.minX + area.w / 2 - (b.minX + b.maxX) / 2)
  const dy = round(area.minY + area.h / 2 - (b.minY + b.maxY) / 2)
  return { outside, fits, dx, dy }
}

export function centered(project: Design, shapes: Shape[], area: WorkArea) {
  const frame = selectionFrame(area, shapes)
  return frame?.fits
    ? moveSelection(
        project,
        shapes.map((o) => o.id),
        frame.dx,
        frame.dy,
      )
    : project
}
