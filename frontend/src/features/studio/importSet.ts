import type { IncomingArtwork } from './vectorLayers'
import type { Asset } from '../../api/types'
import { api, ApiError } from '../../api/http'
import { designTypes } from '../openFile'
import { canPlace, centered, type WorkArea } from './workArea'
import { arrangeFiles, maxBatch, type Layout } from './arrangeFiles'
import {
  type Design,
  type Layer,
  type Shape,
  bounds,
  newLayer,
  newProcess,
  withinProjectLimits,
} from './model'

export type ArtworkFile = File | Asset

const accepted = new Set(designTypes.split(','))

export function isArtwork(file: Pick<File, 'name'>) {
  return accepted.has(file.name.slice(file.name.lastIndexOf('.')).toLowerCase())
}

// Individual content checks and the configured upload cap remain server-side.
export function batchIssue(files: Pick<File, 'name' | 'size'>[]) {
  if (files.length < 2 || files.length > maxBatch) return 'batchLimit'
  if (!files.every(isArtwork)) return 'batchTypes'
  if (files.reduce((total, file) => total + file.size, 0) > 32 * 1024 * 1024) return 'batchBytes'
}

export async function readArtwork(
  file: ArtworkFile,
  unit: string,
  signal?: AbortSignal,
  layers = false,
) {
  if ('id' in file) {
    if (file.kind !== 'design') throw new ApiError('compiled')
    if (
      !/^[a-f0-9]{32}$/.test(file.id) ||
      !Number.isSafeInteger(file.revision) ||
      file.revision < 1
    )
      throw new ApiError('invalid')
    const query = new URLSearchParams({ unit, revision: String(file.revision) })
    if (layers) query.set('layers', 'true')
    return api<IncomingArtwork>('/studio/assets/' + file.id + '?' + query, 'GET', undefined, signal)
  }
  const body = new FormData()
  body.append('file', file)
  body.append('unit', unit)
  return api<IncomingArtwork>(
    '/studio/import' + (layers ? '?layers=true' : ''),
    'POST',
    body,
    signal,
  )
}

// Keep a first drawing at its original work origin when it fits. Repeated
// imports reserve existing and hidden geometry. Never rescale a single import.
export function positionImport(project: Design, added: Shape, area: WorkArea) {
  if (!canPlace(area)) return { project, crowded: false }
  const occupied = project.objects.filter((o) => o.id !== added.id).map((o) => bounds([o]))
  if (
    !occupied.length &&
    !project.sheet &&
    added.x >= area.minX &&
    added.y >= area.minY &&
    added.x + added.width <= area.maxX &&
    added.y + added.height <= area.maxY
  )
    return { project, crowded: false }
  const layout = arrangeFiles(area, occupied, [added], 1, 1, false)
  if (layout)
    return {
      project: {
        ...project,
        objects: project.objects.map((o) => (o.id === added.id ? { ...o, ...layout.items[0] } : o)),
      },
      crowded: false,
    }
  // An oversized drawing stays editable and can use the existing fit action.
  return { project: centered(project, [added], area), crowded: occupied.length > 0 }
}

export function acceptsVectors(layer: Layer) {
  return layer.visible && layer[layer.process].operation !== 'raster'
}

// No changes are visible to the editor until the entire set has passed the
// budget checks and the user has seen the dimensions and chosen a process.
export function insertFiles(
  project: Design,
  parts: Shape[],
  plan: Layout,
  layerName: string,
  source?: Layer,
) {
  if (
    plan.items.length !== parts.length ||
    parts.length < 2 ||
    parts.length > maxBatch ||
    (source && (!acceptsVectors(source) || !project.layers.includes(source)))
  )
    return
  const created: Layer[] = []
  const vectors = source ?? newLayer(layerName)
  const imports = parts.map((part, index) => {
    let target = vectors
    if (part.kind === 'image') {
      target = newLayer(part.name)
      target.engrave = newProcess('raster')
      created.push(target)
    }
    return { ...part, ...plan.items[index], layer: target.id, group: null, override: null }
  })
  if (!source && imports.some((o) => o.kind !== 'image')) created.push(vectors)
  // Place the neutral engraving layers before an existing cut. Never reorder
  // the existing layers or inherit the power of a previous raster image.
  const layers = [...project.layers]
  const firstCut = layers.findIndex((l) => l.process === 'cut')
  layers.splice(firstCut < 0 ? layers.length : firstCut, 0, ...created)
  const next = { ...project, layers, objects: [...project.objects, ...imports] }
  if (!withinProjectLimits(next)) return
  return { project: next, selected: imports.map((o) => o.id), active: imports.at(-1)!.layer }
}
