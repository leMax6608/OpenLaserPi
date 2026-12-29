import { readNumber, plainNumber } from '../src/utils/numbers'
import { describe, it, expect } from 'vitest'
import type { Entry, Profile } from '../src/api/types'
import { cellRecipe, cellValues, cellId, moveCell } from '../src/features/studio/patternModel'
import { translator } from '../src/locales'
import {
  appliedEntry,
  artwork,
  fitsArtwork,
  stockPatch,
  blankChoice,
  processChoice,
  convertSpeed,
  changedSettings,
  matchesMaterial,
  materialDraft,
  numeric,
  projectStock,
  quickRecipe,
  stockLabel,
  validChoice,
} from '../src/features/studio/materials'
import {
  appliedLabel,
  applyPreset,
  makeShape,
  newDesign,
  newRecipe,
  newProcess,
  pwmTarget,
} from '../src/features/studio/model'
import type { Recipe } from '../src/features/studio/model'

const t = translator('de')
const profile = {
  protocol: 'simulator',
  maxFeed: 3000,
  maxPower: 1000,
  capabilities: { air: true },
  module: 'A',
} as Profile
const stock = { category: 'Holz', variant: 'Birke', thickness: 4, supplier: 'Local' }
const choice = { ...blankChoice(true), speed: '42', unit: 'mm/s' as const, power: '9,5' }
const single = quickRecipe('cut', stock, choice, profile, 'simulator', false, '', 'de', t)
const row: Entry<Recipe> = {
  id: 'a',
  kind: 'materials',
  revision: 2,
  name: single.name,
  data: single,
  owner: 'user',
  updated: 1000,
}

describe('Personal material settings', () => {
  it('renders decimal input independently of the browser locale and preserves small values', () => {
    for (const value of [0, 0.001, 16.15, 5000, 10.000056, 0.00000016, -1.25, 1 / 3, 1e-12]) {
      for (const language of ['de', 'en']) {
        const text = plainNumber(value, language)
        expect(text).not.toContain('e')
        expect(readNumber(text, true)).toBe(value)
      }
    }
    expect(plainNumber(1190.75, 'de')).toBe('1190,75')
    expect(readNumber('-,5', true)).toBe(-0.5)
    expect(readNumber('-,5')).toBeNaN()
    expect(readNumber('9'.repeat(999))).toBeNaN()
    for (const text of ['.', '+4', '+1e+1', '-12,3,7', '1.200,0', '1 000,0', '1/5', '0x1']) {
      expect(readNumber(text, true)).toBeNaN()
    }
  })
  it('localizes a bundled stock label without translating user data', () => {
    const sample = {
      ...single,
      category: 'Simulation',
      name: 'Virtual stock · Cut',
      variant: 'Virtual stock',
      status: 'illustrative' as const,
      source: 'OpenLaserPi Simulator',
    }
    expect(stockLabel(sample, 'de')).toBe('Simulation · Virtuelles Material · 4 mm')
    expect(stockLabel({ ...sample, source: 'Me' } as Recipe, 'de')).toBe(
      'Simulation · Virtual stock · 4 mm',
    )
    const p = applyPreset(newDesign(t, 'simulator').layers[0], sample, {
      ...row,
      id: 'example-cut',
    }).cut
    expect(appliedLabel(p, t)).toBe('Virtuelles Material · Schnitt')
    expect(p.preset).toBe('Virtual stock · Cut')
    expect(appliedLabel({ ...p, stock: null }, t)).toBe(p.preset)
  })
  it('accepts comma and dot and has no default speed or power', () => {
    expect(numeric('4,0')).toBe(4)
    expect(numeric('4.0')).toBe(4)
    for (const s of ['', ' ', '1e2', '--1', '1,2.3', '1/4']) expect(numeric(s)).toBeNaN()
    expect(validChoice(blankChoice(true), profile)).toBe(false)
    expect(validChoice(blankChoice(false), profile)).toBe(true)
    expect(validChoice(choice, profile)).toBe(true)
    for (const data of [{ speed: '51' }, { passes: '0' }, { passes: '2.5' }, { power: '100,5' }])
      expect(validChoice({ ...choice, ...data }, profile)).toBe(false)
    expect(
      validChoice(
        { ...choice, air: true },
        { ...profile, capabilities: { ...profile.capabilities, air: false } },
      ),
    ).toBe(false)
  })
  it('uses the exact thickness, search language and operation in any order', () => {
    expect(stockLabel(stock, 'de')).toBe('Holz · Birke · 4 mm')
    expect(single.name).toBe('Holz · Birke · 4 mm · Schneiden')
    expect(single.settings).toMatchObject({
      operation: 'cut',
      power: 9.5,
      speed: 42,
      unit: 'mm/s',
      module: 'A',
    })
    for (const query of ['schneiden 4mm birke', '4.0 mm Holz', 'local 4,0mm', 'Holz 4'])
      expect(matchesMaterial(single, query, t)).toBe(true)
    expect(matchesMaterial({ ...single, thickness: 14 }, '4 mm', t)).toBe(false)
    expect(matchesMaterial(single, '4,5mm', t)).toBe(false)
    expect(matchesMaterial(single, 'gravieren', t)).toBe(false)
  })
  it('keeps projects independent of duplicate names, edits and deletion', () => {
    const project = newDesign(t, 'simulator')
    const layer = applyPreset(project.layers[0], single, row)
    project.layers[0] = layer
    const process = layer.cut
    expect(changedSettings(row, process)).toBe(false)
    expect(appliedEntry([{ ...row, id: 'other' }, row], process)?.id).toBe(row.id)
    expect(appliedEntry([{ ...row, id: 'other' }], process)).toBeUndefined()
    expect(process.stock).toMatchObject({ ...stock, id: 'a', revision: 2 })
    process.power = 18
    expect(changedSettings(row, process)).toBe(true)
    expect(row.data.settings.power).toBe(9.5)
    expect(projectStock(project)).toEqual([])
    project.objects.push(makeShape('rect', 'Frame', layer.id, 4, 4))
    expect(projectStock(project)).toEqual([process.stock])
    project.objects[0].override = layer.engrave
    expect(projectStock(project)).toEqual([])
    const next = newRecipe(process, 'simulator')
    expect(next).toMatchObject({
      ...stock,
      status: 'untested',
      settings: { power: 18, preset: '', stock: null },
    })
  })
})

describe('Material test grid', () => {
  it('moves from lower left to upper right without wrapping rows', () => {
    expect(cellId(0, 4)).toBe('A1')
    expect(cellId(5, 4)).toBe('B2')
    expect(cellId(99, 10)).toBe('J10')
    expect(moveCell('ArrowLeft', 4, 4, 12)).toBe(4)
    expect(moveCell('ArrowUp', 6, 4, 12)).toBe(10)
    expect(moveCell('ArrowUp', 10, 4, 12)).toBe(10)
    expect(moveCell('ArrowDown', 10, 4, 12)).toBe(6)
    expect(moveCell('End', 6, 4, 12)).toBe(7)
    expect(moveCell('Home', 7, 4, 12)).toBe(4)
    expect(moveCell('ArrowRight', 7, 4, 12)).toBe(7)
    expect(moveCell('Enter', 2, 4, 12)).toBeNull()
  })
  it('exports only numeric or enum values and copies the original stock without a live reference', () => {
    const project = newDesign(t, 'simulator')
    project.name = '=1+1'
    const layer = applyPreset(project.layers[0], single, row)
    const shape = makeShape('rect', '@unsafe', layer.id, 22, 22)
    shape.override = { ...layer.cut, speed: 19, power: 0, passes: 3 }
    project.objects = [shape]
    const copy = cellRecipe(shape, 'B2', project, t)
    expect(copy).toMatchObject({
      ...stock,
      status: 'untested',
      settings: { speed: 19, unit: 'mm/s', stock: null, power: 0, passes: 3 },
    })
    expect(copy.source).toContain('B2')
    const csv = cellValues(project, 1)
    expect(csv).toContain('A1,22,22,80,50,cut,19,mm/s,0,3,0,forward,')
    expect(csv).not.toContain('=1+1')
    expect(csv).not.toContain('@unsafe')
    copy.settings.power = 4
    expect(shape.override.power).toBe(0)
    expect(single.settings.power).toBe(9.5)
  })
})

describe('target PWM in the editor', () => {
  it('uses the same half-up decimal points as generated programs', () => {
    for (let i = 0; i < 1000; i++) expect(pwmTarget((i + 0.5) / 10, 1000)).toBe(i + 1)
    expect(pwmTarget(16.15, 1000)).toBe(162)
    expect(pwmTarget(16.149999999999995, 1000)).toBe(161)
    expect(pwmTarget(50, 255)).toBe(128)
    expect(pwmTarget(100, 65535)).toBe(65535)
    expect(pwmTarget(1e-7, 65535)).toBe(0)
    expect(pwmTarget(0, 1000)).toBe(0)
  })
  it('leaves unknown or out-of-range values unavailable', () => {
    for (const ceiling of [null, 0, 65536, 1.5, NaN])
      expect(pwmTarget(16.15, ceiling)).toBeUndefined()
    for (const pct of [NaN, Infinity, -1, 100.1]) expect(pwmTarget(pct, 1000)).toBeUndefined()
  })
})

describe('unit changes preserve the compiled feed', () => {
  it('round-trips fractions and axis limits without overshooting', () => {
    for (const feed of [
      0.01, 0.0123, 1, 7, 90, 456.2137, 1400, 1900, 2200, 4999.9999, 6000, 100000,
    ]) {
      const seconds = convertSpeed(feed, 'mm/s')
      expect(seconds * 60).toBeLessThanOrEqual(feed)
      expect(convertSpeed(seconds, 'mm/min')).toEqual(feed)
    }
  })
  it('rejects power below half a step on a known PWM scale', () => {
    const draft = { ...blankChoice(true), speed: '400', power: '0,01' }
    expect(validChoice(draft, { ...profile, maxPower: 1000 })).toBe(false)
    expect(validChoice(draft, { ...profile, maxPower: 10000 })).toBe(true)
  })
})

describe('Direct Studio material selection', () => {
  it('updates both slots in one edit, never mutates the stock records and rejects ambiguity', () => {
    const line = quickRecipe(
      'engrave',
      stock,
      { ...choice, power: '2' },
      profile,
      'simulator',
      false,
      '',
      'en',
      translator('en'),
    )
    const second = { ...row, data: line, id: 'b' }
    const patch = stockPatch([second, row], 'cut')
    expect(patch).toMatchObject({
      process: 'cut',
      cut: { power: 9.5, stock: { id: 'a' } },
      engrave: { power: 2, stock: { id: 'b' } },
    })
    patch!.cut!.power = 12
    expect(single.settings.power).toBe(9.5)
    expect(stockPatch([second], 'cut')).toEqual({ process: 'engrave', engrave: patch!.engrave })
    expect(stockPatch([row], 'engrave')).toEqual({
      process: 'cut',
      cut: expect.objectContaining({ power: 9.5 }),
    })
    expect(stockPatch([], 'engrave')).toBeUndefined()
    expect(stockPatch([second, second], 'engrave')).toBeUndefined()
    expect(stockPatch([second, row], 'engrave')?.process).toBe('engrave')
  })
  it('distinguishes inherited geometry from object overrides and enforces raster intent', () => {
    const image = makeShape('image', 'Sky', 'a', 0, 0)
    const shape = makeShape('ellipse', 'Plate', 'a', 0, 0)
    expect(artwork([image, shape])).toBe('mixed')
    expect(artwork([{ ...image, override: newProcess('raster') }, shape])).toBe('vector')
    expect(artwork([image, { ...shape, override: newProcess('line') }])).toBe('image')
    expect(artwork([])).toBe('empty')
    for (const kind of ['empty', 'image', 'vector', 'mixed'] as const) {
      expect(fitsArtwork(kind, 'raster')).toBe(kind === 'image' || kind === 'empty')
      for (const op of ['cut', 'line', 'fill'] as const)
        expect(fitsArtwork(kind, op)).toBe(kind === 'vector' || kind === 'empty')
    }
    const original = {
      ...newProcess('raster'),
      power: 90,
      interval: 0.31,
      mode: 'dither' as const,
      invert: true,
      passes: 2,
      air: true,
    }
    const recipe = quickRecipe(
      'engrave',
      stock,
      choice,
      profile,
      'simulator',
      false,
      '',
      'de',
      t,
      3,
      original,
    )
    expect(recipe.settings).toMatchObject({
      power: 9.5,
      speed: 42,
      passes: 1,
      air: false,
      operation: 'raster',
      interval: 0.31,
      mode: 'dither',
      invert: true,
      profileRevision: 3,
    })
    expect(recipe.name).toMatch(/Rastergravur$/)
    expect(
      quickRecipe('cut', stock, choice, profile, 'simulator', false, '', 'de', t, 3, original)
        .settings.operation,
    ).toBe('cut')
  })
})

describe('remembering the current layer in the material library', () => {
  it.each(['cut', 'line', 'fill', 'raster'] as const)(
    'copies %s values including the less common settings without relabeling the original',
    (operation) => {
      const data = {
        ...newProcess(operation),
        preset: 'Original',
        stock: { ...stock, id: 'original', revision: 4 },
        power: 9.75,
        speed: 12.5,
        unit: 'mm/s' as const,
        air: true,
        passes: 4,
        direction: 'reverse' as const,
        optimize: true,
        interval: 0.14,
        mode: 'threshold' as const,
        threshold: 170,
        invert: true,
      }
      const fields = processChoice(data, true, 'de')
      expect(fields).toEqual({
        active: true,
        speed: '12,5',
        unit: 'mm/s',
        power: '9,75',
        passes: '4',
        air: true,
      })
      const saved = quickRecipe(
        operation === 'cut' ? 'cut' : 'engrave',
        stock,
        fields,
        profile,
        'simulator',
        true,
        '',
        'de',
        t,
        3,
        data,
        data,
      )
      expect(saved.settings).toEqual({
        ...data,
        protocol: profile.protocol,
        module: profile.module,
        profileId: 'simulator',
        profileRevision: 3,
        preset: '',
        stock: null,
      })
      expect(saved.personal).toBe(true)
      expect(saved.status).toBe('untested')
      saved.settings.speed = 1
      expect(data.speed).toBe(12.5)
      expect(data.stock.id).toBe('original')
    },
  )
  it('leaves unavailable processes blank and retains the opt-in state', () => {
    expect(processChoice(undefined, true, 'de')).toEqual(blankChoice(true))
    expect(processChoice(single.settings, false, 'en')).toMatchObject({
      active: false,
      power: '9.5',
    })
  })
})

it('extracts explicit thickness and operation but never process parameters from a search', () => {
  expect(materialDraft('Holz 4mm schneiden', '', t)).toEqual({
    category: 'Holz',
    thickness: 4,
    mode: 'cut',
  })
  expect(materialDraft('3,5 mm Birke gravieren', '', t)).toEqual({
    category: 'Birke',
    thickness: 3.5,
    mode: 'engrave',
  })
  expect(materialDraft('White oak 4.5 mm engrave', '', translator('en'))).toEqual({
    category: 'White oak',
    thickness: 4.5,
    mode: 'engrave',
  })
  expect(materialDraft('A3', '2', t)).toMatchObject({ category: 'A3', thickness: 2 })
  expect(materialDraft('Holz 4', '', t).thickness).toBeUndefined()
  for (const q of ['1mm 2mm', 'Holz 900 mm', 'Holz 4mm schneiden gravieren'])
    expect(materialDraft(q, '', t)).toEqual({ category: '' })
})
