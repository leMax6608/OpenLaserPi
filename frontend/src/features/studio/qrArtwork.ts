import type { Translate } from '../../locales'
import { quietZone, qrMatrix } from '../../utils/qr'
import { arrangeFiles } from './arrangeFiles'
import { centerOf } from './plane'
import {
  bounds,
  insertProcessLayers,
  makeShape,
  members,
  newLayer,
  newProcess,
  round,
  withinProjectLimits,
  type Design,
  type Process,
  type Raster,
  type Shape,
} from './model'
import type { Region } from './placement'

export const qrSource = 'OpenLaserPi QR v1'

export function isQrArtwork(shape: Shape) {
  return shape.kind === 'image' && shape.source === qrSource && !!shape.text && !!shape.image
}

export function codeFor(value: string) {
  const text = value.trim()
  if (!text) return 'qrEmpty'
  if (/[\p{Cs}]/u.test(text)) return 'qrEncoding'
  if (new TextEncoder().encode(text).length > 120) return 'qrLength'
  return { text, matrix: qrMatrix(text) }
}

export function rasterProcess(size: number, modules: number) {
  const pitch = Math.ceil((1000 * size) / (modules * 4)) / 1000
  return {
    ...newProcess('raster'),
    mode: 'threshold' as const,
    interval: Math.min(10, Math.max(0.025, pitch)),
  }
}

export function sampleCount(size: number, modules: number, settings: Process) {
  if (
    settings.operation !== 'raster' ||
    settings.invert ||
    (settings.mode === 'threshold' && settings.threshold <= 0)
  )
    return 'qrMode'
  const count = Math.ceil(size / settings.interval)
  if (!Number.isFinite(count) || count > 469 || count < 2 * modules) return 'qrPitch'
  return count
}

// Sample on the compiler's exact raster grid. Rounding the blank margin up
// keeps at least four whole modules on every edge, including fractional pitches.
export function qrPixels(matrix: boolean[][], samples: number): Raster {
  const side = matrix.length
  if (!Number.isInteger(samples) || samples < 2 * side || samples > 469)
    throw new RangeError('qrPitch')
  const border = Math.ceil((samples * quietZone) / side)
  const inner = samples - 2 * border
  const indices = Array.from(
    { length: inner },
    (_, i) => quietZone + Math.floor(((i + 0.5) * (side - 2 * quietZone)) / inner),
  )
  const edge = '\xff'.repeat(border)
  const blank = '\xff'.repeat(samples * border)
  const rows = new Map<number, string>()
  const pixels = indices
    .map((y) => {
      let row = rows.get(y)
      if (!row) {
        row = edge + indices.map((x) => (matrix[y][x] ? '\0' : '\xff')).join('') + edge
        rows.set(y, row)
      }
      return row
    })
    .join('')
  return { cols: samples, rows: samples, pixels: btoa(blank + pixels + blank) }
}

export function maxBlank(blank: Shape) {
  return (
    Math.floor(
      Math.min(blank.width, blank.height) *
        (blank.kind === 'ellipse' ? 0.85 / Math.SQRT2 : 0.8) *
        1000,
    ) / 1000
  )
}

export function codeBox(
  area: Region,
  objects: Shape[],
  size: number,
  blank?: Shape,
  editing?: Shape,
) {
  if (!(size >= 1 && size <= 5000)) return 'qrSizeIssue'
  const anchor = editing ?? blank
  if (!anchor) {
    const layout = arrangeFiles(
      area,
      objects.map((o) => bounds([o])),
      [{ width: size, height: size }],
      1,
      1,
      false,
    )
    if (!layout) return 'qrNoSpace'
    return { ...layout.items[0], rotation: 0 }
  }
  if (!objects.includes(anchor)) return 'vectorExpired'
  if (!editing && blank && size > maxBlank(blank)) return 'qrBlankSize'
  const [cx, cy] = centerOf(anchor)
  const box = {
    width: size,
    height: size,
    x: round(cx - size / 2),
    y: round(cy - size / 2),
    rotation: anchor.rotation,
  }
  const frame = bounds([{ ...anchor, kind: 'image', ...box }])
  if (
    frame.minX < area.minX - 1e-6 ||
    frame.minY < area.minY - 1e-6 ||
    frame.maxX > area.maxX + 1e-6 ||
    frame.maxY > area.maxY + 1e-6
  )
    return 'qrNoSpace'
  if (
    !editing &&
    objects.some((o) => {
      if (o === blank) return false
      const outer = bounds([o])
      return (
        outer.maxX > frame.minX &&
        outer.minX < frame.maxX &&
        outer.maxY > frame.minY &&
        outer.minY < frame.maxY
      )
    })
  )
    return 'qrOverlap'
  return box
}

export function placeCode(
  project: Design,
  t: Translate,
  code: Exclude<ReturnType<typeof codeFor>, string>,
  box: Exclude<ReturnType<typeof codeBox>, string>,
  settings: Process,
  editing?: Shape,
) {
  const samples = sampleCount(box.width, code.matrix.length, settings)
  if (typeof samples === 'string') return
  if (editing && (!isQrArtwork(editing) || !project.objects.includes(editing))) return
  const layer = editing
    ? project.layers.find((l) => l.id === editing.layer)
    : { ...newLayer(t('qrTitle')), engrave: settings }
  if (!layer?.visible) return
  const shape: Shape = {
    ...(editing ?? makeShape('image', t('qrTitle'), layer.id, 0, 0)),
    ...box,
    source: qrSource,
    text: code.text,
    image: qrPixels(code.matrix, samples),
    mirrorX: false,
    mirrorY: false,
  }
  const next: Design = {
    ...project,
    layers: editing ? project.layers : insertProcessLayers(project, [layer], t),
    objects: editing
      ? project.objects.map((o) => (o === editing ? shape : o))
      : [...project.objects, shape],
  }
  if (!withinProjectLimits(next)) return
  return { project: next, selected: members(next.objects, shape.id), active: layer.id }
}
