import { plainNumber, readNumber } from '../../utils/numbers'
import type { Entry, Profile } from '../../api/types'
import { translator, type Translate } from '../../locales'
import type { Design, Process, Recipe, Stock } from './model'
import {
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
): Recipe {
  const process = newProcess(family === 'cut' ? 'cut' : 'line')
  const name = stockLabel(stock, language) + ' · ' + t(family)
  const settings: Process = {
    ...process,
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
  const normalize = (text: string) =>
    text
      .toLowerCase()
      .replace(/(\d),(\d)/g, '$1.$2')
      .normalize('NFC')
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
