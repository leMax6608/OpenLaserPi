import { searchKey } from '../../utils/search'
import { plainNumber, readNumber } from '../../utils/numbers'
import type { Entry, Profile } from '../../api/types'
import { translator, type Translate } from '../../locales'
import type { Design, Layer, Operation, Process, Recipe, Shape, Stock } from './model'
import {
  copySettings,
  effective,
  newProcess,
  newRecipe,
  operationName,
  recipeLabel,
  pwmTarget,
  round,
} from './model'

export type StockData = Pick<Stock, 'category' | 'variant' | 'thickness' | 'supplier'>
export type Family = 'cut' | 'engrave'
export type Choice = {
  active: boolean
  speed: string
  power: string
  passes: string
  unit: Process['unit']
  air: boolean
}
export function blankChoice(active: boolean): Choice {
  return { active, speed: '', power: '', passes: '1', unit: 'mm/min', air: false }
}

export function processChoice(
  value: Process | undefined,
  active: boolean,
  language: string,
): Choice {
  if (!value) return blankChoice(active)
  return {
    active,
    speed: stockNumber(value.speed, language),
    unit: value.unit,
    power: stockNumber(value.power, language),
    passes: String(value.passes),
    air: value.air,
  }
}

export function numeric(s: string) {
  return readNumber(s)
}
export function validStockText(s: string) {
  return (
    s.trim().length > 0 &&
    !/[/\\]/.test(s) &&
    Array.from(s.trim()).every((c) => c.charCodeAt(0) >= 32)
  )
}
export function stockNumber(value: number, language: string) {
  return plainNumber(value, language)
}
export function stockLabel(data: StockData, language: string) {
  const illustrative =
    ('source' in data &&
      data.source === 'OpenLaserPi Simulator' &&
      'status' in data &&
      data.status === 'illustrative') ||
    ('id' in data && (data.id === 'example-line' || data.id === 'example-cut'))
  const variant =
    illustrative && data.category === 'Simulation' && data.variant === 'Virtual stock'
      ? translator(language)('virtualStockVariant')
      : data.variant.trim()
  return [data.category.trim(), variant, stockNumber(data.thickness, language) + ' mm']
    .filter(Boolean)
    .join(' · ')
}
export function stockId(data: StockData) {
  return JSON.stringify([
    data.category.trim().toLowerCase(),
    data.variant.trim().toLowerCase(),
    data.thickness,
    data.supplier.trim().toLowerCase(),
  ])
}

export type StockGroup = {
  id: string
  title: string
  supplier: string
  favorite: boolean
  entries: Entry<Recipe>[]
}
// Personal and workshop presets can share a material name without being paired.
export function stockGroups(available: Entry<Recipe>[], language: string) {
  const groups = new Map<string, StockGroup>()
  for (const row of available) {
    const d = row.data
    const id =
      (d.status === 'illustrative' ? 'example-' : '') +
      (d.personal ? 'personal' : 'workshop') +
      stockId(d)
    const group = groups.get(id) ?? {
      id,
      title: stockLabel(d, language),
      supplier: d.supplier,
      favorite: false,
      entries: [],
    }
    if (d.favorite) group.favorite = true
    group.entries.push(row)
    groups.set(id, group)
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(a.entries[0].data.status === 'illustrative') -
        Number(b.entries[0].data.status === 'illustrative') ||
      Number(b.favorite) - Number(a.favorite) ||
      a.title.localeCompare(b.title, language, { numeric: true }),
  )
}

export function quickRecipe(
  family: Family,
  stock: StockData,
  choice: Choice,
  profile: Profile,
  profileId: string,
  favorite: boolean,
  notes: string,
  language: string,
  t: Translate,
  revision = 1,
  engraving?: Process,
  copyFrom?: Process,
): Recipe {
  const special =
    family === 'engrave' && (engraving?.operation === 'raster' || engraving?.operation === 'fill')
      ? engraving
      : undefined
  const process = newProcess(special?.operation ?? (family === 'cut' ? 'cut' : 'line'))
  if (special) {
    process.interval = special.interval
    if (special.operation === 'raster') {
      process.mode = special.mode
      process.threshold = special.threshold
      process.invert = special.invert
    }
  }
  const name =
    stockLabel(stock, language) + ' · ' + t(special ? operationName(special.operation) : family)
  const settings: Process = {
    ...process,
    // Preserve unexposed settings when "Save as material" starts with the
    // current process. The recipe receives a new name and source identity.
    ...(copyFrom?.operation === process.operation ? copyFrom : {}),
    speed: numeric(choice.speed),
    unit: choice.unit,
    power: numeric(choice.power),
    passes: numeric(choice.passes),
    air: choice.air,
    protocol: profile.protocol,
    module: profile.module,
  }
  return { ...newRecipe(settings, profileId, revision), ...stock, name, notes, favorite }
}
// GRBL feed words have at most four fractional digits. Keep enough
// precision in mm/s to reproduce them without rounding past the limit.
export function convertSpeed(speed: number, unit: Process['unit']) {
  if (unit === 'mm/min') return round(speed * 60)
  const exact = speed / 60
  const factor = 1e9
  const nearest = Math.round(exact * factor) / factor
  const seconds = nearest * 60 > speed ? Math.floor(exact * factor) / factor : nearest
  return speed >= 0.01 ? Math.max(0.01 / 60, seconds) : seconds
}
export function speedLimit(p: Profile, unit: Process['unit']) {
  return (p.maxFeed ?? 100000) / (unit === 'mm/s' ? 60 : 1)
}
export function validChoice(value: Choice, profile: Profile) {
  if (!value.active) return true
  const speed = numeric(value.speed),
    passes = numeric(value.passes),
    power = numeric(value.power)
  return (
    speed >= (value.unit === 'mm/s' ? 0.01 / 60 : 0.01) &&
    speed <= speedLimit(profile, value.unit) &&
    passes >= 1 &&
    passes <= 20 &&
    Number.isInteger(passes) &&
    power >= 0 &&
    power <= 100 &&
    (!power || !profile.maxPower || pwmTarget(power, profile.maxPower)! > 0) &&
    (!value.air || profile.capabilities.air)
  )
}

// Only explicit mm measurements are dimensions. Never infer speed or power.
export function materialDraft(query: string, filter: string, t: Translate) {
  const words = query
    .trim()
    .replace(/(\d)\s+mm\b/gi, '$1mm')
    .split(/\s+/)
  const measures = words.filter((word) => /^\d+(?:[.,]\d+)?mm$/i.test(word))
  const family = (word: string) =>
    (['cut', 'engrave'] as const).find((k) => t(k).toLowerCase() === word.toLowerCase())
  const modes = words.filter(family)
  const size = numeric(measures[0]?.slice(0, -2) ?? '')
  const fallback = numeric(filter)
  if (
    measures.length > 1 ||
    modes.length > 1 ||
    (measures.length && !(size >= 0.001 && size <= 500))
  )
    return { category: '' }
  const name = words.filter((w) => w !== measures[0] && w !== modes[0]).join(' ')
  return {
    category: name.length <= 96 && validStockText(name) ? name : '',
    thickness: measures.length ? size : fallback >= 0.001 && fallback <= 500 ? fallback : undefined,
    mode: modes.length ? family(modes[0]) : undefined,
  }
}

export function matchesMaterial(recipe: Recipe, query: string, t: Translate) {
  const p = recipe.settings
  const sources = [
    recipeLabel(recipe, t),
    recipe.category,
    recipe.variant,
    recipe.supplier,
    recipe.description,
    recipe.notes,
    recipe.source,
    t(operationName(p.operation)),
    t(p.operation === 'cut' ? 'cut' : 'engrave'),
    t(recipe.status),
    p.module,
    p.protocol || '',
  ]
  const normalize = (text: string) => searchKey(text).replace(/(\d),(\d)/g, '$1.$2')
  const text = normalize(sources.join(' '))
  const words = normalize(query)
    .replace(/(\d)\s+mm\b/g, '$1mm')
    .trim()
    .split(/\s+/)
  return words.every((word) => {
    const thickness = /^(\d+(?:\.\d+)?)(mm)?$/.exec(word)
    if (thickness && thickness[2]) return Number(thickness[1]) === recipe.thickness
    return (thickness && Number(thickness[1]) === recipe.thickness) || text.includes(word)
  })
}

export function appliedEntry(rows: Entry<Recipe>[], p: Process) {
  if (!p.preset) return
  if (p.stock) return rows.find((row) => row.id === p.stock!.id)
  const matches = rows.filter(
    (row) => row.name === p.preset && row.data.settings.operation === p.operation,
  )
  return matches.length === 1 ? matches[0] : undefined
}

export function changedSettings(row: Entry<Recipe>, p: Process) {
  const original = row.data.settings
  return (Object.keys(original) as (keyof Process)[]).some(
    (key) => key !== 'preset' && key !== 'stock' && original[key] !== p[key],
  )
}

export function projectStock(project: Design) {
  const materials = new Map<string, Stock>()
  for (const layer of project.layers) {
    if (!layer.visible) continue
    for (const obj of project.objects) {
      if (obj.layer !== layer.id) continue
      const { stock } = effective(obj, layer)
      if (stock) materials.set(stockId(stock), stock)
    }
  }
  return [...materials.values()]
}

export type Artwork = 'empty' | 'image' | 'vector' | 'mixed'

// A shape with its own process is independent of the layer's presets.
export function artwork(shapes: Pick<Shape, 'kind' | 'override'>[]): Artwork {
  let image = false,
    vector = false
  for (const shape of shapes) {
    if (shape.override) continue
    if (shape.kind === 'image') image = true
    else vector = true
  }
  return image && vector ? 'mixed' : image ? 'image' : vector ? 'vector' : 'empty'
}
export function fitsArtwork(kind: Artwork, op: Operation) {
  return kind === 'empty' || (kind !== 'mixed' && (kind === 'image') === (op === 'raster'))
}

export function hasSettings(layer: Layer): boolean {
  function customized(p: Process, defaults: Process) {
    return (
      !!p.stock ||
      !!p.profileRevision ||
      (Object.keys(defaults) as (keyof Process)[]).some((key) => p[key] !== defaults[key])
    )
  }
  return customized(layer.cut, newProcess('cut')) || customized(layer.engrave, newProcess('line'))
}

export function stockPatch(rows: Entry<Recipe>[], preferred: Family): Partial<Layer> | undefined {
  const patch: Partial<Layer> = {}
  for (const row of rows) {
    const key = row.data.settings.operation === 'cut' ? 'cut' : 'engrave'
    if (patch[key]) return
    patch[key] = copySettings(row.data, row)
  }
  if (!patch.cut && !patch.engrave) return
  patch.process = patch[preferred] ? preferred : patch.cut ? 'cut' : 'engrave'
  return patch
}
