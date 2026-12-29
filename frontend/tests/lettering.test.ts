import { describe, expect, it } from 'vitest'
import { translator } from '../src/locales'
import {
  effective,
  makeShape,
  newDesign,
  newLayer,
  newProcess,
  type Shape,
} from '../src/features/studio/model'
import { centerOf, localToWork, workToLocal } from '../src/features/studio/plane'
import {
  fitLabel,
  labelTarget,
  letterProject,
  splitProcess,
  textBox,
  vectorProcess,
} from '../src/features/studio/lettering'

const path: [number, number][][] = [
  [
    [0, 0],
    [1, 1],
  ],
]
const area = { minX: -10, minY: -5, maxX: 90, maxY: 45, w: 100, h: 50, known: true }
function design() {
  const project = newDesign(translator('de'), 'simulator')
  const layer = project.layers[0]
  layer.process = 'cut'
  layer.cut = { ...layer.cut, power: 17, speed: 790, passes: 3 }
  layer.engrave = { ...layer.engrave, power: 4, speed: 35, unit: 'mm/s', preset: 'Wood' }
  const blank = {
    ...makeShape('rect', 'Frame', layer.id, 12.5, 23),
    width: 38,
    height: 14,
    rotation: 32,
    mirrorX: true,
  }
  const motif = makeShape('ellipse', 'Hole', layer.id, 24, 26)
  project.objects = [blank, motif]
  return { project, layer, blank, motif }
}

describe('Fitting labels in the work plane', () => {
  for (const kind of ['rect', 'ellipse'] as const) {
    it.each([0.3, 1, 6, 40])(
      'keeps ' + kind + ' label corners inside the rotated shape at width/height %s',
      (ratio) => {
        const { blank } = design()
        const target = { ...blank, kind }
        const geometry = fitLabel(target, ratio)!
        const label = { ...makeShape('text', 't', target.layer, 0, 0), ...geometry }
        expect(label.rotation).toBe(32)
        expect(label.mirrorX).toBe(false)
        expect(Math.abs(label.height * ratio - label.width)).toBeLessThan(0.003)
        centerOf(label).forEach((value, i) => expect(value).toBeCloseTo(centerOf(blank)[i], 3))
        for (const u of [0, 1])
          for (const v of [0, 1]) {
            const [x, y] = workToLocal(target, localToWork(label, [u, v]))
            expect(x).toBeGreaterThan(0)
            expect(y).toBeGreaterThan(0)
            expect(Math.max(x, y)).toBeLessThan(1)
            if (kind === 'ellipse') expect(Math.hypot(x - 0.5, y - 0.5)).toBeLessThan(0.43)
          }
      },
    )
  }
  it('does not silently fit on multiple objects, a path or a degenerate rectangle', () => {
    const { blank, motif } = design()
    expect(labelTarget([blank, motif])).toBeUndefined()
    expect(labelTarget([{ ...blank, kind: 'path' }])).toBeUndefined()
    expect(labelTarget([blank])).toBe(blank)
    expect(fitLabel({ ...blank, width: 0.0001 }, 2)).toBeUndefined()
    expect(fitLabel(blank, Infinity)).toBeUndefined()
    expect(textBox(area, 3, 0)).toEqual({ width: 60, height: 20, x: 10, y: 10, rotation: 0 })
  })
  it('keeps the previous label when changing the text on an existing layer', () => {
    const { project, layer, blank } = design()
    const geometry = fitLabel(blank, 2)!
    const first = letterProject(project, layer, 'engrave', geometry, 'A', path, 'Text 1', blank)!
    const second = letterProject(
      first.project,
      first.project.layers[0],
      'engrave',
      fitLabel(first.object, 3)!,
      'AA',
      path,
      'Text 2',
      first.object,
      first.object,
    )!
    expect(first.object.text).toBe('A')
    expect(second.object.text).toBe('AA')
    expect(second.object.id).toBe(first.object.id)
    expect(second.project.layers).toBe(first.project.layers)
    expect(second.project.objects).toHaveLength(3)
    expect(second.object.height).toBeLessThan(first.object.height)
  })
})

describe('Independent processes for the current selection', () => {
  it('copies settings onto a new engraving layer before the outline and leaves the original intact', () => {
    const { project, layer, blank, motif } = design()
    const { layer: extra, project: changed } = splitProcess(project, layer, [motif.id], 'Logo')!
    expect(changed.layers).toEqual([extra, layer])
    expect(project.layers).toEqual([layer])
    expect(changed.objects[0]).toBe(blank)
    expect(motif.layer).toBe(layer.id)
    expect(effective(changed.objects[1], extra)).toEqual(layer.engrave)
    expect(extra.engrave).not.toBe(layer.engrave)
    expect(extra.cut).not.toBe(layer.cut)
    expect(changed.objects[1].layer).toEqual(extra.id)
    layer.process = 'engrave'
    expect(
      splitProcess(project, layer, [blank.id], 'Outline')!.project.layers.map((l) => l.process),
    ).toEqual(['engrave', 'cut'])
  })
  it('accepts a complete group but never strips overrides or splits a group by accident', () => {
    const { project, layer, blank, motif } = design()
    const logo = { ...motif, id: 'logo', group: 'g' }
    project.objects.push(logo)
    motif.group = 'g'
    expect(splitProcess(project, layer, [logo.id], 'parts')).toBeUndefined()
    const ids = [motif.id, logo.id]
    expect(
      splitProcess(project, layer, ids, 'parts')
        ?.project.objects.filter((o) => o.group === 'g')
        .map((o) => o.layer),
    ).not.toContain(blank.layer)
    motif.override = newProcess('line')
    expect(splitProcess(project, layer, ids, 'parts')).toBeUndefined()
    motif.override = null
    project.layers.push(...Array.from({ length: 63 }, () => newLayer('layer')))
    expect(splitProcess(project, layer, ids, 'parts')).toBeUndefined()
  })
  it('does not apply pixel settings to vector paths', () => {
    const { layer, project, motif } = design()
    layer.engrave = { ...newProcess('raster'), power: 42 }
    expect(vectorProcess(layer, 'engrave')).toMatchObject({ operation: 'line', power: 0 })
    const image: Shape = { ...motif, kind: 'image' }
    expect(
      splitProcess(
        { ...project, objects: [project.objects[0], image] },
        layer,
        [image.id],
        'Raster',
      ),
    ).toBeUndefined()
  })
})
