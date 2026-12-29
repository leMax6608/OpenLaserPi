import { ApiError } from '../../api/http'
import type { Translate } from '../../locales'
import { arrangeFiles, type Layout } from './arrangeFiles'
import {
  artworkName,
  bounds,
  id,
  importedObject,
  insertProcessLayers,
  newLayer,
  withinProjectLimits,
  type Design,
  type Imported,
  type Layer,
  type Point,
  type Process,
} from './model'
import { refit } from './nodes'
import type { Region } from './placement'

export type IncomingArtwork = Imported & { groups?: unknown }
export type Step = Layer['process'] | 'omit'
type Group = { label: string; paths: Point[][] }
export type PendingDrawing = {
  source: 'svg' | 'dxf'
  asset: Imported
  name: string
  parts: Group[]
  limited: boolean
}

export function inspectArtwork(incoming: IncomingArtwork, name: string) {
  // Never spread grouping hints into a project, even in the flat fallback.
  const { groups, ...data } = incoming
  const paths = data.paths
  if (paths && paths.length > 5000) throw new ApiError('limit')
  if (groups === undefined) return { data }
  if (
    !groups ||
    typeof groups !== 'object' ||
    data.kind !== 'path' ||
    !paths?.length ||
    !('source' in groups) ||
    !(groups.source === 'svg' || groups.source === 'dxf')
  )
    throw new ApiError('unsafeDesign')
  const drawing: PendingDrawing = {
    source: groups.source,
    asset: data,
    name,
    parts: [],
    limited: false,
  }
  if ('limit' in groups && groups.limit === true) {
    drawing.limited = true
    return { data, drawing }
  }
  if (!('labels' in groups) || !('indexes' in groups)) throw new ApiError('unsafeDesign')
  const { labels, indexes } = groups
  const safe = drawing.source === 'svg' ? /^#[A-F0-9]{6}$/ : /^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,47}$/
  if (
    !Array.isArray(labels) ||
    labels.length < 2 ||
    labels.length > 32 ||
    new Set(labels).size !== labels.length ||
    !labels.every((l) => typeof l === 'string' && (l === '' || safe.test(l))) ||
    !Array.isArray(indexes) ||
    indexes.length !== paths.length
  )
    throw new ApiError('unsafeDesign')
  drawing.parts = labels.map((label: string) => ({ label, paths: [] }))
  for (const [i, path] of paths.entries()) {
    const index: unknown = indexes[i]
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || !drawing.parts[index])
      throw new ApiError('unsafeDesign')
    drawing.parts[index].paths.push(path)
  }
  if (drawing.parts.some((g) => !g.paths.length)) throw new ApiError('unsafeDesign')
  return { data, drawing }
}

export type Choice = Exclude<Step, 'omit'>
type Assigned = Group & { process: Choice }
export type DrawingPlan = { parts: Assigned[]; layout: Layout; x: number; y: number }

// Keep source order within each layer. The whole selection shares one
// transform even if the user discards an outer guide or agrees to shrink it.
export function planDrawing(
  { asset, parts }: PendingDrawing,
  choices: Step[],
  single: Choice | null,
  area: Region,
  occupied: Region[],
): DrawingPlan | string {
  const selected: Assigned[] = []
  if (single) {
    selected.push({ label: '', paths: asset.paths!, process: single })
  } else {
    for (const [i, part] of parts.entries()) {
      const process = choices[i]
      if (process === 'cut' || process === 'engrave') selected.push({ ...part, process })
    }
  }
  if (!selected.length) return 'vectorEmpty'
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    top = -Infinity
  for (const part of selected)
    for (const path of part.paths)
      for (const [u, v] of path) {
        x = Math.min(x, u * asset.width)
        y = Math.min(y, v * asset.height)
        right = Math.max(right, u * asset.width)
        top = Math.max(top, v * asset.height)
      }
  const size = { width: Math.max(0.001, right - x), height: Math.max(0.001, top - y) }
  const layout = arrangeFiles(area, occupied, [size], 1, 1, true)
  if (!layout) return 'vectorNoSpace'
  return { layout, parts: selected, x, y }
}

export function insertDrawing(
  project: Design,
  drawing: PendingDrawing,
  plan: DrawingPlan,
  settings: Record<Choice, Process>,
  t: Translate,
) {
  const { layout, parts } = plan
  if (
    !parts.length ||
    settings.cut.operation !== 'cut' ||
    !['line', 'fill'].includes(settings.engrave.operation)
  )
    return
  const group = parts.length > 1 ? id() : null
  const { width, height } = drawing.asset
  const additions: Layer[] = []
  const objects = parts.map(({ label, paths, process }) => {
    const name =
      label ||
      (parts.length === 1 && paths === drawing.asset.paths ? t('vectorSingle') : t('vectorUnknown'))
    const layer: Layer = { ...newLayer(name), process, [process]: { ...settings[process] } }
    additions.push(layer)
    const shape = importedObject(drawing.asset, drawing.name, layer.id)
    const placed = {
      ...shape,
      group,
      name: artworkName(artworkName(drawing.name, 40) + ' · ' + name),
      x: layout.x - plan.x * layout.scale,
      y: layout.y - plan.y * layout.scale,
      width: width * layout.scale,
      height: height * layout.scale,
    }
    // A flat import already has normalized coordinates. Re-fitting could
    // change their last bit and the digest of an otherwise identical file.
    return paths === drawing.asset.paths ? placed : refit(placed, paths)
  })
  const layers = insertProcessLayers(project, additions, t)
  const result = { ...project, layers, objects: [...project.objects, ...objects] }
  const extent = bounds(objects)
  if (
    !withinProjectLimits(result) ||
    extent.minX < layout.x - 1e-8 ||
    extent.maxX > layout.x + layout.width + 1e-8 ||
    extent.minY < layout.y - 1e-8 ||
    extent.maxY > layout.y + layout.height + 1e-8
  )
    return
  const active = additions.find((l) => l.process === 'engrave') ?? additions[0]
  return { project: result, selected: objects.map((o) => o.id), active: active.id }
}
