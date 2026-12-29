import { api } from '../../api/http'
import { designTypes } from '../openFile'
import { maxBatch, type Layout } from './arrangeFiles'
import {
  type Design,
  type Imported,
  type Layer,
  type Shape,
  newLayer,
  newProcess,
  withinProjectLimits,
} from './model'

const accepted = new Set(designTypes.split(','))

// Individual content checks and the configured upload cap remain server-side.
export function batchIssue(files: Pick<File, 'name' | 'size'>[]) {
  if (files.length < 2 || files.length > maxBatch) return 'batchLimit'
  if (
    files.some((file) => !accepted.has(file.name.slice(file.name.lastIndexOf('.')).toLowerCase()))
  )
    return 'batchTypes'
  if (files.reduce((total, file) => total + file.size, 0) > 32 * 1024 * 1024) return 'batchBytes'
}

export async function readArtwork(file: File, unit: string, signal?: AbortSignal) {
  const body = new FormData()
  body.append('file', file)
  body.append('unit', unit)
  return api<Imported>('/studio/import', 'POST', body, signal)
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
