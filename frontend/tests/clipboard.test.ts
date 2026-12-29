import { describe, expect, it } from 'vitest'
import { copyArtwork, pasteArtwork } from '../src/features/studio/clipboard'
import { bounds, makeShape, newDesign, newProcess } from '../src/features/studio/model'
import { sheetArea } from '../src/features/studio/sheet'
import { translator } from '../src/locales'

const t = translator('en')
const area = sheetArea({ width: 200, height: 200, margin: 5 })

describe('Studio clipboard', () => {
  it('moves a rotated, mirrored group intact across profiles and units, stripping process values', () => {
    const source = newDesign(t, 'a')
    const layer = source.layers[0]
    layer.engrave.power = 50
    const override = { ...newProcess('cut'), power: 73, passes: 5, air: true, preset: 'old' }
    source.objects = [
      {
        ...makeShape('rect', 'card', layer.id, 251, 204),
        rotation: 35,
        mirrorX: true,
        group: 'both',
        override,
      },
      { ...makeShape('ellipse', 'hole', layer.id, 272, 210), group: 'both' },
      {
        ...makeShape('image', 'photo', layer.id, 287, 211),
        image: { cols: 1, rows: 1, pixels: 'AA==' },
      },
    ]
    const clip = copyArtwork(source, source.objects, 'server', 'one')!
    const target = newDesign(t, 'b')
    target.layers[0].id = layer.id
    target.layers[0].engrave.power = 90
    target.layers[0].visible = false
    target.objects.push(makeShape('rect', 'reserved', layer.id, 5, 5))
    target.unit = 'in'
    const result = pasteArtwork(target, clip, 'two', area, t)
    if (typeof result === 'string') throw Error(result)
    const { added, project } = result
    const box = bounds(added)
    expect(box.minX >= 86 || box.minY >= 56).toBe(true)
    expect(box.maxX).toBeLessThanOrEqual(195)
    expect(box.maxY).toBeLessThanOrEqual(195)
    expect(box.width).toBeCloseTo(bounds(source.objects).width, 7)
    expect(added[0]).toMatchObject({ width: 80, rotation: 35, mirrorX: true, override: null })
    expect(added[0].group).toBe(added[1].group)
    expect(added[0].group).not.toBe('both')
    expect(added[1].x - added[0].x).toBeCloseTo(21)
    expect(added[2].image).toEqual(source.objects[2].image)
    expect(project.layers[0]).toBe(target.layers[0])
    expect(project.layers.slice(1).map((l) => l[l.process].operation)).toEqual([
      'line',
      'raster',
      'cut',
    ])
    for (const l of project.layers.slice(1)) {
      expect(l[l.process]).toMatchObject({
        power: 0,
        passes: 1,
        preset: '',
        air: false,
        profileId: '',
      })
    }
    expect(source.objects[0].override).toBe(override)
    expect(source.objects[0].x).toBe(251)
  })
  it('keeps cuts in place, finds space near the edge, refuses hidden sources and never scales', () => {
    const p = newDesign(t, 'a')
    const o = makeShape('rect', 'edge', p.layers[0].id, 115, 145)
    const cut = copyArtwork(p, [o], 'server', 'one', true)!
    const restored = pasteArtwork(p, cut, 'one', area, t)
    if (typeof restored === 'string') throw Error(restored)
    expect(restored.added[0]).toMatchObject({ x: 115, y: 145, layer: o.layer })
    const duplicate = pasteArtwork(restored.project, { ...cut, step: 1 }, 'one', area, t)
    if (typeof duplicate === 'string') throw Error(duplicate)
    expect(duplicate.added[0].y <= 94 || duplicate.added[0].x <= 34).toBe(true)
    expect(pasteArtwork(p, cut, 'two', sheetArea({ width: 79, height: 50, margin: 0 }), t)).toBe(
      'artworkNoRoom',
    )
    p.layers[0].visible = false
    expect(pasteArtwork(p, cut, 'one', area, t)).toBe('studioPasteRemoved')
    expect(copyArtwork(p, [o], 'server', 'one')).toBeUndefined()
  })
})
