import { qrPixels, qrSource, sampleCount } from './qrArtwork'
import type { DataRow } from './signTable'
import type { Translate } from '../../locales'
import { arrangeFiles, maxBatch, type Placed, type Layout } from './arrangeFiles'
import type { Outline } from './lettering'
import {
  id,
  makeShape,
  newLayer,
  insertProcessLayers,
  withinProjectLimits,
  type Design,
  type Layer,
  type Process,
  type Shape,
} from './model'
import type { Region } from './placement'

export type SignSpec = {
  kind: 'rect' | 'ellipse'
  width: number
  height: number
  gap: number
  inset: number
  columns: number
  holes: 0 | 1 | 2
  diameter: number
  qrSize?: number
}
export type Letter = Outline & { value: string; code?: DataRow['code'] }
export type SignPlan = {
  kind: SignSpec['kind']
  layout: Layout
  signs: {
    frame: Placed
    label: Placed & Letter
    holes: Placed[]
    qr?: Placed & NonNullable<DataRow['code']>
  }[]
}
export type SignSettings = { cut: Process; engrave: Process; raster?: Process }

export function readNames(text: string) {
  if (text.length > 1024) return
  // Ignore a trailing spreadsheet newline, but never silently skip a row
  // inside the list. Line numbers in a font error must point at the input.
  const lines = text
    .trimEnd()
    .split(/\r\n?|\n/)
    .map((s) => s.trim())
  if (
    lines.length > maxBatch ||
    lines.some((s) => !s || [...s].length > 120) ||
    lines.reduce((n, s) => n + [...s].length, 0) > 480
  )
    return
  return lines
}

export function signPlan(
  spec: SignSpec,
  area: Region,
  occupied: Region[],
  letters: Letter[],
): SignPlan | string {
  const { kind, width, height, gap, inset, columns, holes, diameter } = spec
  if (!(
    width >= 1 &&
    height >= 1 &&
    width <= 5000 &&
    height <= 5000 &&
    inset >= 0.1 &&
    inset <= 500 &&
    gap >= 0.1 &&
    gap <= 500 &&
    Number.isInteger(columns) &&
    columns >= 0 &&
    columns <= letters.length &&
    (kind === 'rect' || kind === 'ellipse') &&
    [0, 1, 2].includes(holes)
  ))
    return 'signDimensions'
  if (
    !letters.length ||
    letters.length > maxBatch ||
    letters.some((l) => !l.value || !l.paths.length || !Number.isFinite(l.ratio) || l.ratio <= 0)
  )
    return 'signLines'
  // All geometry, including the complete circles, stays inside this
  // rectangle. For an ellipse its four corners are on the outline.
  const factor = kind === 'ellipse' ? Math.SQRT1_2 : 1
  const usableWidth = width * factor - 2 * inset,
    usableHeight = height * factor - 2 * inset
  if (usableWidth <= 0 || usableHeight <= 0) return 'signInset'
  const reserve = holes ? diameter + inset : 0
  if (holes && !(diameter >= 0.1 && diameter <= usableHeight && reserve * holes < usableWidth))
    return 'signHolesFit'
  const codes = letters.some((l) => l.code)
  const size = spec.qrSize ?? 0
  const nameWidth = usableWidth - reserve * holes - (codes ? size + inset : 0)
  if (
    codes &&
    (!letters.every((l) => l.code) || !(size >= 1 && size <= usableHeight && nameWidth > 0))
  )
    return 'csvQrFit'

  const tallest = Math.min(usableHeight, nameWidth / Math.max(...letters.map((l) => l.ratio)))
  if (tallest < 0.1 || letters.some((l) => l.ratio * tallest < 0.1)) return 'signTextFit'
  const layout = arrangeFiles(
    area,
    occupied,
    letters.map(() => ({ width, height })),
    gap,
    columns,
    false,
  )
  if (!layout) return 'signNoSpace'
  const signs = layout.items.map((frame, i) => {
    const line = letters[i]
    const letterWidth = line.ratio * tallest
    const left = frame.x + (width - usableWidth) / 2,
      cy = frame.y + height / 2
    const label = {
      ...line,
      x: left + (holes ? reserve : 0) + (nameWidth - letterWidth) / 2,
      y: cy - tallest / 2,
      width: letterWidth,
      height: tallest,
    }
    const circles = Array.from({ length: holes }, (_, j) => ({
      x: j ? left + usableWidth - diameter : left,
      y: cy - diameter / 2,
      width: diameter,
      height: diameter,
    }))
    const qr = line.code
      ? {
          ...line.code,
          x: left + (holes ? reserve : 0) + nameWidth + inset,
          y: cy - size / 2,
          width: size,
          height: size,
        }
      : undefined
    return { frame, label, holes: circles, qr }
  })
  return { kind, layout, signs }
}

// Called only for a reviewed layout. All text is engraved before any holes
// are cut. The outside profiles always run last, across the entire set.
export function insertSigns(project: Design, plan: SignPlan, settings: SignSettings, t: Translate) {
  if (
    settings.cut.operation !== 'cut' ||
    !['line', 'fill'].includes(settings.engrave.operation) ||
    !plan.signs.length
  )
    return
  const engraving = { ...newLayer(t('signLetters')), engrave: { ...settings.engrave } }
  // One shared cutting layer keeps later power or speed edits consistent
  // for the mounting holes and outside contours. The compiler orders them.
  const contours: Layer = {
    ...newLayer(t('signOutlines')),
    process: 'cut',
    insideFirst: true,
    cut: { ...settings.cut },
  }
  const raster = settings.raster
  const qrLayer =
    raster && plan.signs.some((s) => s.qr)
      ? { ...newLayer(t('qrTitle')), engrave: raster }
      : undefined
  const layers = insertProcessLayers(
    project,
    qrLayer ? [engraving, qrLayer, contours] : [engraving, contours],
    t,
  )
  const parts: Shape[] = []
  for (const [i, { frame, label, holes: circles, qr }] of plan.signs.entries()) {
    const group = id()
    function shape(kind: Shape['kind'], layer: Layer, box: Placed) {
      return {
        ...makeShape(kind, layer.name + ' ' + (i + 1), layer.id, box.x, box.y),
        width: box.width,
        height: box.height,
        group,
      }
    }
    parts.push({ ...shape('text', engraving, label), paths: label.paths, text: label.value })
    if (qr) {
      if (!qrLayer || !raster) return
      const samples = sampleCount(qr.width, qr.matrix.length, raster)
      if (typeof samples === 'string') return
      parts.push({
        ...shape('image', qrLayer, qr),
        source: qrSource,
        text: qr.text,
        image: qrPixels(qr.matrix, samples),
      })
    }
    for (const [n, circle] of circles.entries())
      parts.push({
        ...shape('ellipse', contours, circle),
        name: t('signHole') + ' ' + (i + 1) + '.' + (n + 1),
      })
    parts.push(shape(plan.kind, contours, frame))
  }
  const next = { ...project, layers, objects: [...project.objects, ...parts] }
  if (!withinProjectLimits(next)) return
  return { project: next, selected: parts.map((o) => o.id), active: engraving.id }
}
