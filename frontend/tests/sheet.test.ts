import { describe, expect, it } from 'vitest'
import { translator } from '../src/locales'
import { makeShape, newDesign, newLayer } from '../src/features/studio/model'
import {
  sameSheet,
  sheetArea,
  sheetIssue,
  sheetWarning,
  withSheet,
} from '../src/features/studio/sheet'
import { centered } from '../src/features/studio/workArea'

const sheet = { width: 128.001, height: 96.005, margin: 3.5 }
const bed = { minX: -15, minY: -12, maxX: 385, maxY: 388, w: 400, h: 400, known: true }
describe('Measured stock in work coordinates', () => {
  it('updates and removes stock without moving the original drawing or changing a recipe', () => {
    const project = newDesign(translator('de'), 'simulator')
    const result = withSheet(project, sheet)
    expect(project.sheet).toBeUndefined()
    expect(result.objects).toBe(project.objects)
    expect(result.layers).toBe(project.layers)
    expect(withSheet(result, { ...sheet })).toBe(result)
    expect(sameSheet(result.sheet, { ...sheet, margin: 4 })).toBe(false)
    expect(withSheet(result)).toEqual(project)
  })
  it('requires a known area containing both work zero and the far corner', () => {
    expect(sheetIssue(sheet, bed)).toBeUndefined()
    expect(sheetIssue(sheet, { ...bed, known: false })).toBe('placeUnknown')
    expect(sheetIssue(sheet, { ...bed, minY: 1 })).toBe('error.sheetBed')
    expect(sheetIssue(sheet, { ...bed, maxX: 128 })).toBe('error.sheetBed')
    expect(sheetIssue({ ...sheet, margin: Infinity }, bed)).toBe('sheetMarginError')
    expect(sheetIssue({ ...sheet, margin: sheet.height / 2 }, bed)).toBe('sheetMarginError')
  })
  it('checks visible transformed geometry and keeps hidden and unselected layers untouched', () => {
    const p = withSheet(newDesign(translator('en'), 'simulator'), sheet)
    const layer = { ...newLayer('Back'), visible: false }
    p.layers.push(layer)
    p.objects = [
      { ...makeShape('rect', 'Front', p.layers[0].id, 3.5, 4), rotation: 7 },
      makeShape('rect', 'Back', layer.id, 240, 260),
    ]
    expect(sheetWarning(p, bed)).toBe('error.sheetPaths')
    const repaired = centered(p, [p.objects[0]], sheetArea(sheet))
    expect(sheetWarning(repaired, bed)).toBeUndefined()
    expect(repaired.objects[1]).toBe(p.objects[1])
    expect(
      sheetWarning({ ...repaired, layers: [p.layers[0], { ...layer, visible: true }] }, bed),
    ).toBe('error.sheetPaths')
  })
})
