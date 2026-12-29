import type { Translate } from '../../locales'
import { artwork, fitsArtwork, type Artwork } from './materials'
import {
  insertProcessLayers,
  newLayer,
  newProcess,
  type Design,
  type Layer,
  type Operation,
  type Shape,
} from './model'

export function applicableOperations(kind: Artwork, current: Operation, layer = false) {
  const options: Operation[] = layer
    ? ['line', 'fill', 'raster']
    : ['cut', 'line', 'fill', 'raster']
  // Keep the stored value visible on a previously inconsistent project.
  return options.filter((operation) => operation === current || fitsArtwork(kind, operation))
}

export function acceptsSelection(target: Layer, kind: Artwork) {
  return fitsArtwork(kind, target[target.process].operation)
}

// No settings are inherited from the current or recently selected layer.
// Shape and group identifiers remain stable for undo and multi-selection.
export function ownLayer(project: Design, objects: Shape[], t: Translate) {
  const kind = artwork(objects)
  if (
    project.layers.length >= 64 ||
    (kind !== 'image' && kind !== 'vector') ||
    objects.some((o) => o.override)
  )
    return
  const keys = new Set(objects.map((o) => o.id))
  const layer = newLayer(
    t(kind === 'image' ? 'raster' : 'layer') + ' ' + (project.layers.length + 1),
  )
  if (kind === 'image') layer.engrave = newProcess('raster')
  return {
    layer,
    project: {
      ...project,
      layers: insertProcessLayers(project, [layer]),
      objects: project.objects.map((o) => (keys.has(o.id) ? { ...o, layer: layer.id } : o)),
    },
  }
}

export function repairLayer(project: Design, source: Layer, t: Translate) {
  if (!source.visible || !project.layers.includes(source)) return
  const shapes = project.objects.filter((o) => o.layer === source.id && !o.override)
  const kind = artwork(shapes)
  const operation = source[source.process].operation
  if (fitsArtwork(kind, operation)) return
  if (kind === 'mixed') {
    // Only move the objects that cannot use the current operation.
    return ownLayer(
      project,
      shapes.filter((o) => (o.kind === 'image') !== (operation === 'raster')),
      t,
    )
  }
  const layer: Layer = {
    ...source,
    process: 'engrave',
    engrave: newProcess(kind === 'image' ? 'raster' : 'line'),
  }
  return {
    layer,
    project: { ...project, layers: project.layers.map((l) => (l === source ? layer : l)) },
  }
}
