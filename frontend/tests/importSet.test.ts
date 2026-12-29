import { describe, expect, it } from 'vitest'
import {
  batchIssue,
  insertFiles,
  positionImport,
  isArtwork,
} from '../src/features/studio/importSet'
import { arrangeFiles } from '../src/features/studio/arrangeFiles'
import {
  artworkName,
  makeShape,
  newLayer,
  newDesign,
  newProcess,
  importShape,
  bounds,
} from '../src/features/studio/model'
import { translator } from '../src/locales'

const area = { minX: -20, minY: -10, maxX: 180, maxY: 90 }
const mark = makeShape('rect', 'Vector', 'draft', 0, 0)
const image = {
  ...makeShape('image', 'Bitmap', 'draft', 0, 0),
  image: { cols: 1, rows: 1, pixels: 'AA==' },
}
const parts = [mark, image]
const layout = arrangeFiles(area, [], parts, 2, 2, false)!

describe('Multiple artwork imports', () => {
  it('limits counts, total bytes and extensions before starting the first upload', () => {
    const file = { name: 'Label.DXF', size: 1024 * 1024 }
    expect(batchIssue([file, { name: 'pine.JpEg', size: 31 * 1024 * 1024 }])).toBeUndefined()
    expect(batchIssue([file, { name: 'icon.svg', size: 31 * 1024 * 1024 + 1 }])).toBe('batchBytes')
    for (const name of ['part.GCODE', 'front.svg.nc', 'laser.pdf', 'file', 'logo.svgz'])
      expect(batchIssue([file, { ...file, name }])).toBe('batchTypes')
    expect(batchIssue(Array(13).fill(file))).toBe('batchLimit')
    expect(batchIssue([])).toBe('batchLimit')
  })
  it('places a single photo before the first cut and preserves hidden or customized layers', () => {
    const t = translator('en')
    const project = newDesign(t, 'simulator')
    const cut = project.layers[0]
    cut.process = 'cut'
    cut.cut.power = 12
    cut.visible = false
    const name = 'x'.repeat(95) + '🌳' + 'y'.repeat(63) + '🚀.png'
    const result = importShape(
      project,
      cut,
      { ...parts[1], kind: 'image', width: 10, height: 10 },
      name,
      t,
    )
    expect(result.project.layers.map((l) => l[l.process].power)).toEqual([0, 12])
    expect(result.project.layers[1]).toBe(cut)
    expect(result.project.layers[1].visible).toBe(false)
    expect(result.object.layer).toBe(result.project.layers[0].id)
    expect(result.object.name.endsWith('🌳')).toBe(true)
    expect(result.object.source.endsWith('🚀')).toBe(true)
    expect(artworkName('a/b.png')).toBe('a_b.png')
  })
  it('keeps new layers independent unless the vector destination was selected explicitly', () => {
    const project = newDesign(translator('en'), 'simulator')
    const selected = project.layers[0]
    selected.process = 'cut'
    selected.cut.power = 32
    selected.engrave = { ...newProcess('raster'), power: 21 }
    const result = insertFiles(project, parts, layout, 'New')!
    expect(result.project.layers).toHaveLength(3)
    expect(result.project.layers.map((l) => l[l.process].power)).toEqual([0, 0, 32])
    expect(result.project.layers[0].engrave.operation).toBe('raster')
    expect(result.project.objects[1].layer).toBe(result.project.layers[0].id)
    const reuse = insertFiles(project, parts, layout, 'New', selected)!
    expect(reuse.project.layers).toHaveLength(2)
    expect(reuse.project.objects[0].layer).toBe(selected.id)
    expect(reuse.project.objects[1].layer).not.toBe(selected.id)
    expect(reuse.project.layers[0].engrave.power).toBe(0)
    expect(reuse.selected).toEqual(parts.map((item) => item.id))
    expect(project.layers).toEqual([selected])
    expect(project.objects).toEqual([])
    expect(parts[0].layer).toBe('draft')
    expect(image.x).toBe(0)
  })
  it('rejects a stale, hidden or incompatible vector target and never returns a partial result', () => {
    const project = newDesign(translator('en'), 'simulator')
    const layer = project.layers[0]
    expect(insertFiles(project, parts, layout, 'New', { ...layer })).toBeUndefined()
    layer.visible = false
    expect(insertFiles(project, parts, layout, 'New', layer)).toBeUndefined()
    layer.visible = true
    layer.engrave = newProcess('raster')
    expect(insertFiles(project, parts, layout, 'New', layer)).toBeUndefined()
    project.layers = Array.from({ length: 63 }, (_, i) => newLayer('Layer ' + i))
    expect(insertFiles(project, parts, layout, 'New')).toBeUndefined()
    expect(project.objects).toHaveLength(0)
  })
})

describe('Inserting one drawing at a time', () => {
  const canvas = { ...area, w: 200, h: 100, known: true }
  const t = translator('en')
  const incoming = { kind: 'path' as const, width: 34, height: 25, paths: mark.paths }
  it('keeps the first origin, reserves rotated hidden parts and avoids invisible or previously powered layers', () => {
    const project = newDesign(t, 'simulator')
    const l = project.layers[0]
    l.engrave.power = 19
    const first = importShape(project, l, incoming, 'first.svg', t)
    expect(positionImport(first.project, first.object, canvas).project).toBe(first.project)
    project.objects.push({
      ...makeShape('rect', 'reserved', l.id, 41, 20),
      rotation: 24,
      width: 80,
      height: 20,
    })
    l.visible = false
    const inserted = importShape(project, l, incoming, 'second.svg', t)
    expect(inserted.project.layers.at(-1)).toMatchObject({ visible: true, engrave: { power: 0 } })
    expect(inserted.object.layer).not.toBe(l.id)
    const result = positionImport(inserted.project, inserted.object, canvas)
    expect(result.crowded).toBe(false)
    const [old, added] = result.project.objects
    expect(old).toBe(project.objects[0])
    const b = bounds([old])
    const separated = Math.max(
      added.x - b.maxX,
      b.minX - added.x - added.width,
      added.y - b.maxY,
      b.minY - added.y - added.height,
    )
    expect(separated).toBeGreaterThanOrEqual(1 - 1e-8)
    expect(added).toMatchObject({ width: 34, height: 25 })
    expect(inserted.object).toMatchObject({ x: 0, y: 0 })
  })
  it('does not silently shrink crowded work and never invents an unknown bed origin', () => {
    const project = newDesign(t, 'simulator')
    project.objects.push({ ...mark, x: -20, y: -10, width: 200, height: 100 })
    const imported = importShape(project, project.layers[0], incoming, 'second.svg', t)
    const result = positionImport(imported.project, imported.object, canvas)
    expect(result.crowded).toBe(true)
    expect(result.project.objects.at(-1)).toMatchObject({ width: 34, height: 25 })
    expect(
      positionImport(imported.project, imported.object, { ...canvas, known: false }).project,
    ).toBe(imported.project)
  })
  it('keeps program files, HTML, shortcuts and unknown names out of clipboard imports', () => {
    expect(
      ['Icon.PNG', 'test.SVG', 'part.DXF', 'sample.jpeg'].every((name) => isArtwork({ name })),
    ).toBe(true)
    expect(
      ['photo.png.NC', 'test.gcode', 'cmd.GC', 'file.pdf', 'a.svgz', 'png', 'x.html', 'y.URL'].some(
        (name) => isArtwork({ name }),
      ),
    ).toBe(false)
  })
})
