import type { Translate } from '../../locales'
import { arrangeFiles } from './arrangeFiles'
import {
  bounds,
  duplicate,
  effective,
  insertProcessLayers,
  newLayer,
  newProcess,
  round,
  type Design,
  type Layer,
  type Operation,
  type Shape,
} from './model'
import { canPlace, type WorkArea } from './workArea'

export interface ArtworkClip {
  instance: string
  editor: string
  name: string
  objects: Shape[]
  layers: Pick<Layer, 'id' | 'name'>[]
  operations: Operation[]
  step: number
}

export function copyArtwork(
  project: Design,
  objects: Shape[],
  instance: string,
  editor: string,
  cut = false,
): ArtworkClip | undefined {
  const keys = new Set(objects.map((o) => o.layer))
  const layers = project.layers.filter((l) => keys.has(l.id) && l.visible)
  if (!objects.length || keys.size !== layers.length) return
  const byId = new Map(layers.map((l) => [l.id, l]))
  return {
    instance,
    editor,
    name: project.name,
    objects,
    layers: layers.map(({ id, name }) => ({ id, name })),
    operations: objects.map((o) => effective(o, byId.get(o.layer)!).operation),
    step: cut ? 0 : 1,
  }
}

function inside(area: WorkArea, b: ReturnType<typeof bounds>) {
  const epsilon = 1e-8
  return (
    b.minX >= area.minX - epsilon &&
    b.minY >= area.minY - epsilon &&
    b.maxX <= area.maxX + epsilon &&
    b.maxY <= area.maxY + epsilon
  )
}

// Translate the complete selection. Never scale individual members or move
// objects already on the destination, including those on hidden layers.
function freePosition(project: Design, copies: Shape[], area: WorkArea) {
  const box = bounds(copies)
  const occupied = project.objects.map((o) => bounds([o]))
  if (!occupied.length && inside(area, box)) return copies
  const size = { width: Math.max(box.width, 0.0001), height: Math.max(box.height, 0.0001) }
  const layout = arrangeFiles(area, occupied, [size], 1, 1, false)
  if (!layout) return
  // A rotated corner may lie between two four-decimal coordinate steps.
  const shift = (origin: number, target: number, limit: number, end: number) => {
    const delta = Math.ceil((target - origin) * 10000 - 1e-7) / 10000
    return end + delta > limit + 1e-8 ? round(delta - 0.0001) : delta
  }
  const dx = shift(box.minX, layout.x, area.maxX, box.maxX)
  const dy = shift(box.minY, layout.y, area.maxY, box.maxY)
  const moved = copies.map((o) => ({ ...o, x: round(o.x + dx), y: round(o.y + dy) }))
  const result = bounds(moved)
  if (
    inside(area, result) &&
    !occupied.some(
      (b) =>
        result.maxX > b.minX &&
        result.minX < b.maxX &&
        result.maxY > b.minY &&
        result.minY < b.maxY,
    )
  )
    return moved
}

// A destination may be a different machine or a duplicate with identical
// layer IDs. Recreate operation types, never a tool setting or stock binding.
function transfer(project: Design, clip: ArtworkClip, objects: Shape[], t: Translate) {
  const targets = new Map(
    clip.layers.map((layer) => [
      layer.id,
      { name: layer.name, split: new Map<Operation, Layer>() },
    ]),
  )
  objects.forEach((o, index) => {
    const { name, split } = targets.get(o.layer)!
    const source = clip.operations[index]
    const operation = o.kind === 'image' ? 'raster' : source === 'raster' ? 'line' : source
    let target = split.get(operation)
    if (!target) {
      target = newLayer(name)
      if (operation === 'cut') target.process = 'cut'
      else target.engrave = newProcess(operation)
      split.set(operation, target)
    }
    o.override = null
    o.layer = target.id
  })
  const added = Array.from(targets.values()).flatMap(({ split }) => Array.from(split.values()))
  return insertProcessLayers(project, added, t)
}

export function pasteArtwork(
  project: Design,
  clip: ArtworkClip,
  editor: string,
  area: WorkArea,
  t: Translate,
  separate = false,
) {
  const local = editor === clip.editor
  if (
    local &&
    clip.layers.some((l) => !project.layers.some((target) => target.id === l.id && target.visible))
  )
    return 'studioPasteRemoved'
  const copies = duplicate(clip.objects, 0)
  let placed: Shape[] | undefined
  if (local && !separate) {
    const delta = project.grid * clip.step
    const shifted = copies.map((o) => ({ ...o, x: round(o.x + delta), y: round(o.y + delta) }))
    if (inside(area, bounds(shifted))) placed = shifted
  }
  if (!placed) {
    if (!canPlace(area)) return 'placeUnknown'
    placed = freePosition(project, copies, area)
  }
  if (!placed) return 'artworkNoRoom'
  const layers = local ? project.layers : transfer(project, clip, placed, t)
  return {
    project: { ...project, layers, objects: [...project.objects, ...placed] },
    added: placed,
  }
}
