import { describe, expect, it } from 'vitest'
import { translator } from '../src/locales'
import { bounds, makeShape, newDesign, newLayer } from '../src/features/studio/model'
import { alignmentFor, movement } from '../src/features/studio/alignment'
import { applyTransform, frame, translated, visibleShapes } from '../src/features/studio/selection'

const area = { minX: -80, minY: -50, maxX: 320, maxY: 350 }
function example() {
  const p = newDesign(translator('de'), 'simulator')
  const id = p.layers[0].id
  const a = { ...makeShape('rect', 'Reference', id, 11, 91), width: 63, height: 85 }
  const b = { ...makeShape('rect', 'Moving', id, 101, 25), width: 40, height: 20 }
  p.objects = [a, b]
  const ids = new Set([b.id])
  return {
    p,
    a,
    b,
    ids,
    targets: (region = area) => alignmentFor(visibleShapes(p), ids, region),
  }
}

describe('Live placement guides', () => {
  it('aligns the center on one axis and the matching edge on the other', () => {
    const { p, b, targets } = example()
    const result = movement(p, b, [-77, 67], 1, false, targets())
    expect(result.delta).toEqual([-78.5, 66])
    expect(result.x).toMatchObject({ line: 42.5, side: 'center' })
    expect(result.y).toMatchObject({ line: 91, side: 'start' })
    expect(b.x).toBe(101)
  })

  it('bounds attraction by screen and work units, preserves grid and ignores opposite edges', () => {
    const { p, b, targets } = example()
    const by = movement(p, b, [-90.8, 70], 0.1, false, targets())
    expect(by.x).toBeUndefined()
    expect(by.y).toBeUndefined()
    expect(by.delta).toEqual([-91, 70])
    expect(movement(p, b, [-27.2, 70], 1, false, targets()).x).toBeUndefined()
    expect(movement(p, b, [-85, 70], 2, false, targets()).x).toBeUndefined()
  })

  it('uses the work origin or inset material and rounds a rotated lower edge inward', () => {
    const { p, b, ids, targets } = example()
    const centered = movement(p, b, [-1.3, 114], 1, false, targets())
    expect(centered.delta).toEqual([-1, 115])
    expect(centered.x?.line).toBe(120)
    b.rotation = 17
    b.mirrorY = true
    const box = bounds([b])
    const material = { minX: 3.2, minY: 3.2, maxX: 248, maxY: 196 }
    const next = movement(p, b, [4 - box.minX, 3 - box.minY], 1, false, targets(material))
    const result = applyTransform(p, ids, translated(frame([b]), next.delta))!
    const placed = bounds([result.objects[1]])
    expect(placed.minX).toBeGreaterThanOrEqual(3.2 - 1e-8)
    expect(placed.minX).toBeLessThan(3.2001)
    expect(placed.minY).toBeGreaterThanOrEqual(3.2 - 1e-8)
    expect(placed.minY).toBeLessThan(3.2001)
  })

  it('ignores hidden layers, invalid regions and targets that would pull an edge out of bounds', () => {
    const { p, a, b, targets } = example()
    const small = { minX: 0, minY: 0, maxX: 42, maxY: 18 }
    expect(movement(p, b, [-77, 67], 1, false, targets(small)).x).toBeUndefined()
    expect(movement(p, b, [-77, 67], 1, false, targets(small)).y).toBeUndefined()
    const hidden = { ...newLayer('Hidden'), visible: false }
    p.layers.push(hidden)
    a.layer = hidden.id
    expect(targets().targets).toEqual([area])
    expect(movement(p, b, [-77, 67], 1, false, targets()).x).toBeUndefined()
  })

  it('matches the group envelope only and translates mixed layers together', () => {
    const { p, a, b, ids, targets } = example()
    a.group = 'g1'
    p.objects.push({ ...a, id: 'sibling', x: 101, width: 10 })
    const extra = newLayer('Other')
    p.layers.push(extra)
    const c = { ...b, id: 'extra', x: 161, width: 4, layer: extra.id, mirrorX: true }
    p.objects.push(c)
    ids.add(c.id)
    const refs = targets()
    expect(refs.targets).toHaveLength(2)
    expect(refs.targets[1].maxX).toBe(111)
    const next = movement(p, c, [-73, 66], 1, false, refs)
    expect(next.x).toMatchObject({ line: 61, side: 'center' })
    const result = applyTransform(p, ids, translated(frame([b, c]), next.delta))!
    expect(result.objects[3].x - result.objects[1].x).toBe(60)
    expect(result.objects[3].mirrorX).toBe(true)
  })

  it('keeps explicit guides, the local opt-out, free movement and the main snap switch independent', () => {
    const { p, b, targets } = example()
    expect(movement(p, b, [-77, 67], 1, false).delta).toEqual([-76, 65])
    p.guides = [{ axis: 'X', position: 26 }]
    expect(movement(p, b, [-77, 67], 1, false, targets()).delta).toEqual([-75, 66])
    expect(movement(p, b, [-77, 67], 1, true, targets())).toEqual({ delta: [-77, 67] })
    p.snap = false
    expect(movement(p, b, [-77, 67], 1, false, targets()).delta).toEqual([-77, 67])
  })
})
