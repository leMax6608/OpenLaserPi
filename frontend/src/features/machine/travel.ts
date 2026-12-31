import type { Machine } from '../../api/types'
import { readNumber } from '../../utils/numbers'
import { workArea, type WorkArea } from '../studio/workArea'

export type XY = { x: number; y: number }
export type Target = XY & { width?: number; height?: number }
export type Inputs = Record<'x' | 'y' | 'width' | 'height', string>
export const precise = (n: number) => +n.toFixed(4)
const between = (n: number, lo: number, hi: number) => n >= lo - 1e-9 && n <= hi + 1e-9

export function targetFrom(values: Inputs, frame: boolean, scale: number): Target {
  const convert = (s: string) => precise(readNumber(s, true) * scale)
  return {
    x: convert(values.x),
    y: convert(values.y),
    ...(frame ? { width: convert(values.width), height: convert(values.height) } : {}),
  }
}

export function inArea(area: WorkArea, point: XY) {
  return between(point.x, area.minX, area.maxX) && between(point.y, area.minY, area.maxY)
}

export function centerTarget(area: WorkArea, point: Target): XY {
  return {
    x: precise(area.minX + (area.w - (point.width ?? 0)) / 2),
    y: precise(area.minY + (area.h - (point.height ?? 0)) / 2),
  }
}

export function planTravel(m: Machine, online: boolean, point: Target, speed: number) {
  const bed = workArea(m, online)
  const { x, y } = point
  const w = point.width ?? 0,
    h = point.height ?? 0
  const frame = point.width != null || point.height != null
  const start = { x: m.work?.[0] ?? 0, y: m.work?.[1] ?? 0 }
  const dx = x - start.x,
    dy = y - start.y
  const distance = Math.hypot(dx, dy) + 2 * (w + h)
  const steps = m.usb?.steps
  const invalid = () => {
    if (!bed.known || !m.work || !m.position) return 'error.changedState'
    if (![x, y, w, h].every(Number.isFinite) || (frame && (w <= 0 || h <= 0)))
      return 'travelNumbers'
    if (!(speed >= 1 && speed <= (m.usb?.feedLimit ?? m.profile.maxFeed ?? 0))) return 'error.feed'
    if (!inArea(bed, point) || !inArea(bed, { x: x + w, y: y + h })) return 'error.bounds'
    const here = Math.hypot(dx, dy) < 1e-9
    if (!frame && here) return 'error.targetHere'
    if (steps) {
      if (!here && Math.abs(dx) * steps[0] < 1 && Math.abs(dy) * steps[1] < 1)
        return 'error.usbStep'
      if (frame && (w * steps[0] < 1 || h * steps[1] < 1)) return 'error.usbStep'
    }
    return ''
  }
  return { bed, point, start, dx, dy, distance, issue: invalid() }
}

export type TravelPlan = ReturnType<typeof planTravel>

export function jogIssue(m: Machine, axis: string, distance: number) {
  const index = m.profile.axes.indexOf(axis)
  if (index < 0 || !m.position || !Number.isFinite(m.position[index])) return 'error.changedState'
  if (index === 2) {
    const target = m.position[index] + distance
    const inside =
      axis === 'A' ? Math.abs(target) <= 360 : target >= 0 && target <= (m.profile.zTravel ?? 0)
    return inside ? '' : 'error.bounds'
  }
  const limit = index ? m.profile.height : m.profile.width
  if (!limit) return 'error.changedState'
  if (!between(m.position[index] + distance, 0, limit)) return 'error.bounds'
  if (m.usb?.steps && Math.abs(distance) * m.usb.steps[index] < 1) return 'error.usbStep'
  return ''
}
