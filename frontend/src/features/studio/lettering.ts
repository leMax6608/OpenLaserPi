import {
  id,
  makeShape,
  newProcess,
  round,
  type Design,
  type Layer,
  type Shape,
  type Point,
} from './model'
import { centerOf } from './plane'
import { initialPosition, type WorkArea } from './workArea'

export type Outline = { paths: Point[][]; ratio: number }
export type Family = Layer['process']
export type LetterBox = Pick<Shape, 'x' | 'y' | 'width' | 'height' | 'rotation'>

// A filled outline can be above its lettering in the SVG hit order.
// Resolve only an unambiguous text member of the visible group.
export function editableLetter(visible: Shape[], id: string) {
  const shape = visible.find((o) => o.id === id)
  if (shape?.kind === 'text') return shape
  if (!shape?.group) return
  const texts = visible.filter((o) => o.group === shape.group && o.kind === 'text')
  if (texts.length === 1) return texts[0]
}

export function labelTarget(selection: Shape[]): Shape | undefined {
  const item = selection[0]
  if (selection.length === 1 && (item.kind === 'rect' || item.kind === 'ellipse')) return item
}

// Fit in local axes, then rotate the label around the same center as the blank.
// Mirroring a symmetric blank must not reverse the reading direction.
export function fitLabel(blank: Shape, ratio: number): LetterBox | undefined {
  if (!(ratio > 0 && Number.isFinite(ratio))) return
  const factor = blank.kind === 'ellipse' ? 0.85 / Math.SQRT2 : blank.kind === 'text' ? 1 : 0.8
  const height = Math.min(blank.height * factor, (blank.width * factor) / ratio)
  const width = height * ratio
  if (Math.min(height, width) < 0.001) return
  const [cx, cy] = centerOf(blank)
  return {
    x: round(cx - width / 2),
    y: round(cy - height / 2),
    width: round(width),
    height: round(height),
    rotation: blank.rotation,
  }
}

export function textBox(
  area: WorkArea,
  ratio: number,
  index: number,
  blank?: Shape,
  editing?: Shape,
): LetterBox | undefined {
  if (blank) return fitLabel(blank, ratio)
  if (!(ratio > 0 && Number.isFinite(ratio))) return
  const height = editing?.height ?? Math.min(22, area.h * 0.6, (area.w * 0.6) / ratio)
  const width = round(height * ratio)
  if (Math.min(width, height) < 0.001 || width > 5000) return
  if (editing) return { x: editing.x, y: editing.y, width, height, rotation: editing.rotation }
  return {
    width,
    height: round(height),
    rotation: 0,
    ...initialPosition(area, width, height, index),
  }
}

export function vectorProcess(layer: Layer, family: Family) {
  const settings = layer[family]
  return settings.operation === 'raster' ? newProcess('line') : { ...settings }
}

// Keep all other layers in place. A new engraving precedes its source
// outline, a cut follows engraving. Neither operation modifies the preset.
export function withProcessLayer(p: Design, source: Layer, family: Family, name: string) {
  const at = p.layers.indexOf(source)
  if (at < 0 || p.layers.length >= 64) return
  const layer: Layer = {
    ...source,
    id: id(),
    name,
    process: family,
    visible: true,
    cut: vectorProcess(source, 'cut'),
    engrave: vectorProcess(source, 'engrave'),
  }
  const layers = [...p.layers]
  layers.splice(at + (family === 'cut' && source.process !== 'cut' ? 1 : 0), 0, layer)
  return { layer, layers }
}

export function splitProcess(p: Design, source: Layer, selected: string[], name: string) {
  const keys = new Set(selected)
  const items = p.objects.filter((o) => keys.has(o.id))
  if (
    !items.length ||
    items.length !== keys.size ||
    items.some((o) => o.override || o.kind === 'image' || o.layer !== source.id) ||
    !source.visible ||
    !p.objects.some((o) => o.layer === source.id && !keys.has(o.id))
  )
    return
  const groups = new Set(items.map((o) => o.group).filter(Boolean))
  if (p.objects.some((o) => !keys.has(o.id) && o.group && groups.has(o.group))) return
  const next = withProcessLayer(p, source, source.process === 'cut' ? 'engrave' : 'cut', name)
  if (!next) return
  return {
    layer: next.layer,
    project: {
      ...p,
      layers: next.layers,
      objects: p.objects.map((o) => (keys.has(o.id) ? { ...o, layer: next.layer.id } : o)),
    },
  }
}

export function needsTextLayer(source: Layer, family: Family, blank?: Shape) {
  return (
    !!blank || !source.visible || source.process !== family || source[family].operation === 'raster'
  )
}

export function letterProject(
  project: Design,
  source: Layer,
  family: Family,
  box: LetterBox,
  text: string,
  paths: Point[][],
  name: string,
  blank?: Shape,
  editing?: Shape,
) {
  if (editing) {
    const object = { ...editing, ...box, text, paths }
    return {
      object,
      project: { ...project, objects: project.objects.map((o) => (o === editing ? object : o)) },
    }
  }
  const target = needsTextLayer(source, family, blank)
    ? withProcessLayer(project, source, family, name)
    : { layer: source, layers: project.layers }
  if (!target) return
  const object = { ...makeShape('text', name, target.layer.id, box.x, box.y), ...box, text, paths }
  return {
    object,
    project: { ...project, layers: target.layers, objects: [...project.objects, object] },
  }
}
