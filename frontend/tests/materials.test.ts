import { describe, it, expect } from 'vitest'
import type { Entry, Profile } from '../src/api/types'
import { translator } from '../src/locales'
import {
  appliedEntry,
  blankChoice,
  changedSettings,
  matchesMaterial,
  numeric,
  projectStock,
  quickRecipe,
  stockLabel,
  validChoice,
} from '../src/features/studio/materials'
import { applyPreset, makeShape, newDesign, newRecipe } from '../src/features/studio/model'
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
