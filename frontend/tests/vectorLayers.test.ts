import { describe, expect, it } from 'vitest'
import { translator } from '../src/locales'
import { bounds, newDesign, newLayer, newProcess } from '../src/features/studio/model'
import { localToWork } from '../src/features/studio/plane'
import {
  inspectArtwork,
  insertDrawing,
  planDrawing,
  type IncomingArtwork,
  type Step,
} from '../src/features/studio/vectorLayers'

const t = translator('en')
const data: IncomingArtwork = {
  kind: 'path',
  width: 120,
  height: 56,
  paths: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ],
    [
      [0.1, 0.2],
      [0.8, 0.2],
    ],
    [
      [0.3, 0.2],
      [0.3, 0.8],
    ],
    [
      [0.4, 0.4],
      [0.5, 0.7],
    ],
  ],
}
const labels = ['#FF0000', '#00FF00', '']
const indexes = [0, 1, 1, 2]
const groups = { source: 'svg', labels, indexes }
const drawing = inspectArtwork({ ...data, groups }, 'sign.svg').drawing!
const area = { minX: -30, minY: -20, maxX: 110, maxY: 100 }
const neutral = { cut: newProcess('cut'), engrave: newProcess('line') }
const selected: Step[] = ['cut', 'engrave', 'engrave']

describe('Source colors and layers', () => {
  it('keeps grouped metadata out of the flat drawing, rejects broken mappings and untrusted labels', () => {
    expect(inspectArtwork(data, 'sign.svg')).toEqual({ data })
    expect(inspectArtwork({ ...data, groups }, 'sign.svg').data).toEqual(data)
    for (const broken of [
      null,
      {},
      { source: 'bad' },
      { ...groups, labels: ['red', 'black', ''] },
      { ...groups, indexes: [0, 1, 1] },
      { ...groups, indexes: [0, 1, 1, 0] },
      { ...groups, indexes: [0, '1', 2, 0] },
      { ...groups, indexes: [0, 1, 1, -1] },
      { ...groups, indexes: [0, 1, 1, 2.1] },
      { ...groups, labels: ['#FF0000', '#FF0000', ''] },
      { ...groups, source: 'dxf', labels: ['Guide', 'onload()', '<tag>'] },
      { ...groups, source: 'dxf', labels: Array.from({ length: 33 }, (_, i) => String(i)) },
    ])
      expect(() => inspectArtwork({ ...data, groups: broken }, 'sign.svg')).toThrow()
    expect(() =>
      inspectArtwork(
        { ...data, paths: Array.from({ length: 5001 }, () => data.paths![0]) },
        'sign.svg',
      ),
    ).toThrow()
  })
  it('retains every offset and subpath once, and puts new engravings ahead of existing cuts', () => {
    const project = newDesign(t, 'simulator')
    project.layers[0].name = 'My marks'
    const original = { ...newLayer('Existing'), process: 'cut' as const }
    project.layers.push(original)
    const plan = planDrawing(drawing, selected, null, area, [])
    if (typeof plan === 'string') throw Error(plan)
    const inserted = insertDrawing(project, drawing, plan, neutral, t)!
    const { layers, objects } = inserted.project
    expect(layers.map((l) => l.name)).toEqual([
      'My marks',
      '#00FF00',
      'Other',
      'Existing',
      '#FF0000',
    ])
    expect(layers[1].id).toBe(inserted.active)
    expect(layers.every((l) => l[l.process].power === 0)).toBe(true)
    expect(objects.map((o) => o.paths.length)).toEqual([1, 2, 1])
    expect(new Set(objects.map((o) => o.group)).size).toBe(1)
    expect(objects[0].group).toBeTruthy()
    expect(objects.map((o) => o.id)).toEqual(inserted.selected)
    const world = objects.flatMap((o) =>
      o.paths.map((path) => path.map((point) => localToWork(o, point))),
    )
    data.paths!.forEach((path, i) =>
      path.forEach(([x, y], j) => {
        expect(world[i][j][0]).toBeCloseTo(plan.layout.x + x * 120, 8)
        expect(world[i][j][1]).toBeCloseTo(plan.layout.y + y * 56, 8)
      }),
    )
    expect(project.objects).toEqual([])
    expect(project.layers).toHaveLength(2)
    layers[1].engrave.speed = 3100
    expect(layers[2].engrave.speed).toBe(neutral.engrave.speed)
    expect(layers[2].engrave.speed).not.toBe(3100)
  })
  it('reserves even hidden work, shrinks uniformly and remeasures after skipping the outline', () => {
    const room = { ...area, maxX: 55 }
    const occupied = [{ ...area, minY: 40 }]
    const plan = planDrawing(drawing, selected, null, room, occupied)
    if (typeof plan === 'string') throw Error(plan)
    expect(plan.layout.scale).toBeLessThan(1)
    const result = insertDrawing(newDesign(t, 'simulator'), drawing, plan, neutral, t)!
    const box = bounds(result.project.objects)
    expect(box.minX).toBeGreaterThanOrEqual(-30 - 1e-8)
    expect(box.maxX).toBeLessThanOrEqual(room.maxX + 1e-8)
    expect(box.maxY).toBeLessThanOrEqual(39 + 1e-8)
    expect(box.width / box.height).toBeCloseTo(120 / 56, 7)
    const subset = planDrawing(drawing, ['omit', 'engrave', 'omit'], null, room, occupied)
    if (typeof subset === 'string') throw Error(subset)
    const insert = insertDrawing(newDesign(t, 'simulator'), drawing, subset, neutral, t)!
    expect(subset.layout.scale).toBe(1)
    expect(insert.project.layers).toHaveLength(1)
    expect(insert.project.objects[0].group).toBeNull()
    expect(bounds(insert.project.objects).width).toBeCloseTo(84)
    expect(planDrawing(drawing, ['omit', 'omit', 'omit'], null, area, [])).toBe('vectorEmpty')
    expect(planDrawing(drawing, selected, null, area, [area])).toBe('vectorNoSpace')
  })
  it('preserves source order as one object and enforces process and object limits atomically', () => {
    const over = inspectArtwork(
      { ...data, groups: { source: 'svg', limit: true } },
      'file.svg',
    ).drawing!
    expect(over.limited).toBe(true)
    const flat = planDrawing(over, [], 'cut', area, [])
    if (typeof flat === 'string') throw Error(flat)
    const project = newDesign(t, 'simulator')
    const result = insertDrawing(project, over, flat, neutral, t)!
    expect(result.project.objects[0].paths).toEqual(data.paths)
    expect(result.project.layers).toHaveLength(1)
    expect(result.project.layers[0].process).toBe('cut')
    expect(
      insertDrawing(project, over, flat, { ...neutral, engrave: newProcess('raster') }, t),
    ).toBeUndefined()
    const full = { ...project, layers: Array.from({ length: 64 }, (_, i) => newLayer(String(i))) }
    expect(insertDrawing(full, over, flat, neutral, t)).toBeUndefined()
    expect(full.layers).toHaveLength(64)
  })
})
