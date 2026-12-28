import type { Entry, Profile } from '../../api/types'
import type { Translate } from '../../locales'

export type Operation = 'cut' | 'line' | 'fill' | 'raster'
export interface Stock {
  id: string
  revision: number
  category: string
  variant: string
  supplier: string
  thickness: number
}
export interface Process {
  operation: Operation
  speed: number
  unit: 'mm/min' | 'mm/s'
  power: number
  passes: number
  air: boolean
  interval: number
  direction: 'forward' | 'reverse' | 'alternate'
  optimize: boolean
  mode: 'gray' | 'dither' | 'threshold'
  threshold: number
  invert: boolean
  preset: string
  stock?: Stock | null
  profileId: string
  profileRevision?: number | null
  protocol: Profile['protocol'] | null
  module: string
}
export interface Recipe {
  version: 1
  name: string
  description: string
  category: string
  variant: string
  thickness: number
  supplier: string
  notes: string
  source: string
  status: 'illustrative' | 'untested' | 'tested'
  personal?: boolean
  favorite: boolean
  settings: Process
}
export interface Raster {
  cols: number
  rows: number
  pixels: string
}
export type Point = [number, number]
export type Kind = 'rect' | 'ellipse' | 'line' | 'polygon' | 'path' | 'image' | 'text'
export interface Shape {
  id: string
  layer: string
  name: string
  kind: Kind
  x: number
  y: number
  width: number
  height: number
  rotation: number
  mirrorX: boolean
  mirrorY: boolean
  sides: number
  paths: Point[][]
  text: string
  image: Raster | null
  group: string | null
  override: Process | null
  source: string
}
export interface Layer {
  id: string
  name: string
  visible: boolean
  process: 'cut' | 'engrave'
  cut: Process
  engrave: Process
}
export interface Guide {
  axis: 'X' | 'Y'
  position: number
}
export interface Design {
  version: 1
  name: string
  machineId: string
  unit: 'mm' | 'in'
  snap: boolean
  grid: number
  guides: Guide[]
  layers: Layer[]
  objects: Shape[]
  notes: string
}
export interface Summary {
  id: string
  name: string
  machineId: string
  revision: number
  objects: number
  layers: number
  updated: number
}
export const id = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
export const newProcess = (operation: Operation): Process => ({
  operation,
  speed: operation === 'cut' ? 600 : 1500,
  unit: 'mm/min',
  power: 0,
  passes: 1,
  air: false,
  interval: 0.25,
  direction: operation === 'raster' ? 'alternate' : 'forward',
  optimize: false,
  mode: 'gray',
  threshold: 128,
  invert: false,
  preset: '',
  profileId: '',
  protocol: null,
  module: '',
})
export function newRecipe(settings: Process, profileId: string, revision = 1): Recipe {
  return {
    version: 1,
    name: '',
    description: '',
    category: settings.stock?.category ?? '',
    variant: settings.stock?.variant ?? '',
    thickness: settings.stock?.thickness ?? 0,
    supplier: settings.stock?.supplier ?? '',
    notes: '',
    source: '',
    status: 'untested',
    personal: true,
    favorite: false,
    settings: {
      ...settings,
      stock: null,
      preset: '',
      profileId,
      profileRevision: !profileId
        ? null
        : settings.profileId === profileId
          ? (settings.profileRevision ?? 1)
          : revision,
    },
  }
}
export function newLayer(name: string): Layer {
  return {
    id: id(),
    name,
    visible: true,
    process: 'engrave',
    cut: newProcess('cut'),
    engrave: newProcess('line'),
  }
}
export function newDesign(t: Translate, machineId: string): Design {
  return {
    version: 1,
    name: t('untitled'),
    machineId,
    unit: 'mm',
    grid: 5,
    snap: true,
    guides: [],
    notes: '',
    layers: [newLayer(t('layer') + ' 1')],
    objects: [],
  }
}
export function makeShape(kind: Kind, name: string, layer: string, x: number, y: number): Shape {
  return {
    id: id(),
    layer,
    name,
    kind,
    x,
    y,
    width: kind === 'rect' ? 80 : 50,
    height: kind === 'line' ? 25 : 50,
    rotation: 0,
    mirrorX: false,
    mirrorY: false,
    sides: 6,
    paths: [],
    text: '',
    image: null,
    source: '',
    group: null,
    override: null,
  }
}
// Match the compiler's decimal half-up rounding, including values such
// as 16.15 % where binary multiplication would produce 161.49999999999997.
export function pwmTarget(percent: number, ceiling: number | null): number | undefined {
  if (
    !Number.isFinite(percent) ||
    percent < 0 ||
    percent > 100 ||
    !ceiling ||
    !Number.isInteger(ceiling) ||
    ceiling < 1 ||
    ceiling > 65535
  )
    return undefined
  // At the highest supported scale, all fractions that stringify in
  // exponential notation have a PWM target strictly below half a step.
  if (percent < 1e-6) return 0
  const [whole, fraction = ''] = String(percent).split('.')
  const numerator = BigInt(whole + fraction) * BigInt(ceiling)
  const denominator = 10n ** BigInt(fraction.length + 2)
  return Number((numerator + denominator / 2n) / denominator)
}

export function profileChanged(p: Process, key: string, revision: number) {
  return !!key && p.profileId === key && (p.profileRevision ?? 1) !== revision
}
export function compatible(p: Process, profile: Profile, key: string, revision = 1) {
  return (
    (!p.profileId || p.profileId === key) &&
    !profileChanged(p, key, revision) &&
    (!p.protocol || p.protocol === profile.protocol) &&
    (!p.module || p.module === profile.module) &&
    (!p.air || profile.capabilities.air) &&
    pwmTarget(p.power, profile.maxPower) !== undefined &&
    p.speed > 0 &&
    p.speed * (p.unit === 'mm/s' ? 60 : 1) <= (profile.maxFeed ?? 0)
  )
}
export const operationName = (k: Operation) =>
  k === 'line' ? 'vectorLine' : k === 'cut' ? 'vectorCut' : k
export const round = (n: number) => Math.round(n * 10000) / 10000
export function copySettings(recipe: Recipe, row?: Entry<Recipe>): Process {
  const { category, variant, thickness, supplier } = recipe
  const stock = row
    ? { id: row.id, revision: row.revision, category, variant, thickness, supplier }
    : null
  return { ...recipe.settings, preset: recipe.name, stock }
}
export function applyPreset(layer: Layer, recipe: Recipe, row?: Entry<Recipe>): Layer {
  const process = recipe.settings.operation === 'cut' ? 'cut' : 'engrave'
  return { ...layer, process, [process]: copySettings(recipe, row) }
}
export function effective(o: Shape, layer: Layer) {
  return o.override || layer[layer.process]
}
export function bounds(objects: Shape[]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const o of objects) {
    const angle = (o.rotation * Math.PI) / 180
    const w = Math.abs(Math.cos(angle)) * o.width + Math.abs(Math.sin(angle)) * o.height
    const h = Math.abs(Math.sin(angle)) * o.width + Math.abs(Math.cos(angle)) * o.height
    const cx = o.x + o.width / 2,
      cy = o.y + o.height / 2
    minX = Math.min(minX, cx - w / 2)
    maxX = Math.max(maxX, cx + w / 2)
    minY = Math.min(minY, cy - h / 2)
    maxY = Math.max(maxY, cy + h / 2)
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}
export function align(objects: Shape[], key: string): Shape[] {
  const box = bounds(objects)
  return objects.map((o) => {
    const b = bounds([o])
    const dx =
      key === 'alignLeft'
        ? box.minX - b.minX
        : key === 'alignRight'
          ? box.maxX - b.maxX
          : key === 'alignCenterX'
            ? box.minX + box.width / 2 - b.minX - b.width / 2
            : 0
    const dy =
      key === 'alignBottom'
        ? box.minY - b.minY
        : key === 'alignTop'
          ? box.maxY - b.maxY
          : key === 'alignCenterY'
            ? box.minY + box.height / 2 - b.minY - b.height / 2
            : 0
    return { ...o, x: round(o.x + dx), y: round(o.y + dy) }
  })
}
export function members(objects: Shape[], key: string) {
  const group = objects.find((o) => o.id === key)?.group
  return group ? objects.filter((o) => o.group === group).map((o) => o.id) : [key]
}
export function reorder<T>(items: T[], index: number, delta: number) {
  const rows = items.slice()
  if (index < 0 || index >= rows.length || index + delta < 0 || index + delta >= rows.length)
    return rows
  const [item] = rows.splice(index, 1)
  rows.splice(index + delta, 0, item)
  return rows
}
export function snapshot<T>(past: T[], current: T, limit = 40) {
  return [...past.slice(1 - limit), current]
}
export function moveSelection(project: Design, ids: string[], dx: number, dy: number): Design {
  return {
    ...project,
    objects: project.objects.map((o) =>
      ids.includes(o.id) ? { ...o, x: round(o.x + dx), y: round(o.y + dy) } : o,
    ),
  }
}
export function snap(value: number, design: Design, axis: 'X' | 'Y', radius: number) {
  if (!design.snap) return round(value)
  const guide = design.guides
    .filter((g) => g.axis === axis && Math.abs(g.position - value) <= radius)
    .sort((a, b) => Math.abs(a.position - value) - Math.abs(b.position - value))[0]
  return round(guide?.position ?? Math.round(value / design.grid) * design.grid)
}
export function appliedLabel(p: Process, t: Translate) {
  if (p.stock?.id === 'example-cut' && p.preset === 'Virtual stock · Cut') return t('virtualCut')
  if (p.stock?.id === 'example-line' && p.preset === 'Virtual stock · Engrave')
    return t('virtualEngrave')
  return p.preset
}
export function recipeLabel(d: Recipe, t: Translate) {
  if (d.status === 'illustrative' && d.source === 'OpenLaserPi Simulator') {
    if (d.name === 'Virtual stock · Cut') return t('virtualCut')
    if (d.name === 'Virtual stock · Engrave') return t('virtualEngrave')
  }
  return d.name
}
export type Imported = Pick<Shape, 'kind' | 'width' | 'height'> &
  Partial<Pick<Shape, 'paths' | 'image'>>
export function importShape(
  project: Design,
  layer: Layer,
  asset: Imported,
  name: string,
  t: Translate,
) {
  const raster = asset.kind === 'image'
  const dedicated = raster || layer[layer.process].operation === 'raster'
  const target = dedicated ? newLayer(raster ? t('image') : t('newLayer')) : layer
  if (raster) target.engrave = newProcess('raster')
  const o = {
    ...makeShape(asset.kind, name.slice(0, 96), target.id, 0, 0),
    ...asset,
    source: name.slice(0, 160),
  }
  return {
    project: {
      ...project,
      layers: dedicated ? [...project.layers, target] : project.layers,
      objects: [...project.objects, o],
    },
    object: o,
  }
}
export function localizePath(points: Point[], closed: boolean) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const x = Math.min(...xs),
    y = Math.min(...ys)
  const width = Math.max(0.001, Math.max(...xs) - x),
    height = Math.max(0.001, Math.max(...ys) - y)
  const path: Point[] = points.map(([a, b]) => [(a - x) / width, (b - y) / height])
  if (closed) path.push(path[0])
  return { x, y, width, height, paths: [path] }
}
export function duplicate(objects: Shape[], dx: number) {
  const groups = new Map<string, string>()
  return objects.map((o) => {
    if (o.group && !groups.has(o.group)) groups.set(o.group, id())
    return {
      ...o,
      id: id(),
      group: o.group ? groups.get(o.group)! : null,
      x: round(o.x + dx),
      y: round(o.y + dx),
    }
  })
}
export function toggleGroup(objects: Shape[], selection: string[], key: string, extend: boolean) {
  const keys = members(objects, key)
  if (!extend) return keys
  return selection.includes(key)
    ? selection.filter((k) => !keys.includes(k))
    : [...new Set([...selection, ...keys])]
}
