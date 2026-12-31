import { plainNumber, readNumber } from '../../utils/numbers'
import type { Camera, Corner } from './model'

export type Purpose = 'alignment' | 'corners'
export interface Frame {
  src: string
  ticket: string
  time: number
}
export interface Report {
  cameraId: string
  cameraRevision: number
  profile: string
  profileRevision: number
  frameTime: number
  checkedAt: number
  bed: Corner
  chart: boolean
  pixels: Corner
  maximum: number
  rms: number
  mmPerPixel: Corner
  marks: { reference: Corner; observed: Corner; dx: number; dy: number; distance: number }[]
}
export interface Draft {
  x: string
  y: string
  u: string
  v: string
}
export type Mark = { [k in keyof Draft]: number }
export const emptyPoint: Draft = { x: '', y: '', u: '', v: '' }
const targets: Corner[] = [
  [0.25, 0.25],
  [0.75, 0.25],
  [0.75, 0.75],
  [0.25, 0.75],
]
export function percent(n: number, language: string) {
  return plainNumber(+Math.min(100, Math.max(0, n * 100)).toFixed(6), language)
}

export function startPoints(
  cam: Camera,
  purpose: Purpose,
  w: number,
  h: number,
  language: string,
): Draft[] {
  const simulated = cam.provider === 'chart'
  if (purpose === 'alignment') {
    return simulated
      ? targets.map(([u, v]) => ({
          ...emptyPoint,
          x: plainNumber(u * w, language),
          y: plainNumber((1 - v) * h, language),
        }))
      : Array(3).fill(emptyPoint)
  }
  const defaults: Corner[] = simulated
    ? [
        [1 / 11, 1 / 11],
        [10 / 11, 1 / 11],
        [10 / 11, 10 / 11],
        [1 / 11, 10 / 11],
      ]
    : []
  const prior = cam.config?.calibration?.corners ?? defaults
  return targets.map((_, i) =>
    prior[i]
      ? { ...emptyPoint, u: percent(prior[i][0], language), v: percent(prior[i][1], language) }
      : emptyPoint,
  )
}

export function parseMark(point: Draft, w: number, h: number): Mark {
  function numeric(key: keyof Draft, max: number) {
    const n = readNumber(point[key])
    return n >= 0 && n <= max ? n : NaN
  }
  return {
    x: numeric('x', w),
    y: numeric('y', h),
    u: numeric('u', 100) / 100,
    v: numeric('v', 100) / 100,
  }
}
export const plotted = (p: Mark) => Number.isFinite(p.u) && Number.isFinite(p.v)
export const complete = (p: Mark, measure: boolean) =>
  plotted(p) && (!measure || (Number.isFinite(p.x) && Number.isFinite(p.y)))
