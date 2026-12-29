import { describe, expect, it } from 'vitest'
import { batchIssue, insertFiles } from '../src/features/studio/importSet'
import { arrangeFiles } from '../src/features/studio/arrangeFiles'
import { makeShape, newLayer, newDesign, newProcess } from '../src/features/studio/model'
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
