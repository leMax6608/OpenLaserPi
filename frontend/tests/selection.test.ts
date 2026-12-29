import { describe, it, expect } from 'vitest'
import { translator } from '../src/locales'
import {
  makeShape,
  newDesign,
  newLayer,
  newProcess,
  bounds,
  arrange,
  withinProjectLimits,
  type Point,
  type Shape,
} from '../src/features/studio/model'
import { add, localToWork, workToLocal, rotate, subtract } from '../src/features/studio/plane'
import {
  applyTransform,
  batchTransform,
  deform,
  enclosed,
  frame,
  mirrorSelection,
  resizePoint,
  transformed,
  translated,
  visibleShapes,
} from '../src/features/studio/selection'

const design = newDesign(translator('en'), 'machine')
design.snap = false
const create = (changes: Partial<Shape> = {}) => ({
  ...makeShape('rect', 'A', design.layers[0].id, 30, 50),
  ...changes,
})
function near(actual: Point, expected: Point) {
  expect(actual[0]).toBeCloseTo(expected[0], 3)
  expect(actual[1]).toBeCloseTo(expected[1], 3)
}

describe('direct manipulation in the work plane', () => {
  it.each([0, 31, -115, 90, 180, 359.9])(
    'preserves the opposite corner when scaling at %d degrees',
    (rotation) => {
      const shape = create({
        rotation,
        mirrorX: true,
        override: { ...newProcess('line'), power: 19 },
      })
      const initial = frame([shape])
      const anchor = resizePoint(initial, 'sw')
      const at = add(resizePoint(initial, 'ne'), [0.01, 0.07])
      const changed = transformed(
        shape,
        deform(initial, 'ne', at, add(at, rotate([40, 25], rotation)), design, 3, false),
      )
      expect(changed.width).toBeCloseTo(120, 3)
      expect(changed.height).toBeCloseTo(75, 3)
      near(resizePoint(frame([changed]), 'sw'), anchor)
      near(localToWork(changed, [1, 0]), anchor)
      near(workToLocal(changed, localToWork(changed, [0.438, 0.593])), [0.438, 0.593])
      expect(changed.override).toEqual(shape.override)
      expect(shape.width).toBe(80)
    },
  )
  it('resizes one axis, snap to a guide and clamp instead of flipping', () => {
    const shape = create({ rotation: 90 })
    const f = frame([shape])
    const at = resizePoint(f, 'w')
    const a = transformed(
      shape,
      deform(
        f,
        'w',
        at,
        add(at, [39, 9]),
        { ...design, snap: true, guides: [{ axis: 'Y', position: 43 }] },
        3,
        false,
      ),
    )
    expect(a.width).toBeCloseTo(72)
    expect(a.height).toBe(50)
    near(resizePoint(frame([a]), 'e'), resizePoint(f, 'e'))
    const b = transformed(shape, deform(f, 'w', at, add(at, [0, 300]), design, 3, false))
    expect(b.width).toBeCloseTo(0.001)
    expect(b.mirrorX).toBe(false)
  })
  it('rotates through north, with and without angular snapping', () => {
    const o = create({ rotation: 350 })
    const f = frame([o])
    const from = add(f.center, rotate([20, 0], 350))
    const to = add(f.center, rotate([20, 0], 11))
    const turn = (shift: boolean) => transformed(o, deform(f, 'rotate', from, to, design, 2, shift))
    expect(turn(false).rotation).toBe(371)
    expect(turn(true).rotation).toBe(375)
    near(frame([turn(true)]).center, f.center)
  })
  it('uses the transformed contour for rotated polygons, paths, lines and ellipses', () => {
    const triangle = create({ kind: 'polygon', sides: 3, mirrorX: true })
    expect(bounds([triangle]).width).toBeCloseTo(60)
    const ellipse = create({ kind: 'ellipse', rotation: 45 })
    expect(bounds([ellipse]).height).toBeCloseTo(Math.hypot(80, 50) / Math.sqrt(2))
    const line = create({ kind: 'line', rotation: 45, mirrorY: true, width: 50, height: 50 })
    expect(bounds([line]).height).toBeCloseTo(0)
    const path = create({
      kind: 'path',
      rotation: 45,
      paths: [
        [
          [0.5, 0.5],
          [1, 1],
        ],
      ],
    })
    expect(bounds([path]).minX).toBeCloseTo(70)
    expect(bounds([path]).minY).toBeCloseTo(75)
    expect(bounds([]).width).toBe(0)
  })
  it('transforms multiple mirrored and rotated shapes as a rigid unit', () => {
    const a = create({ rotation: -42, mirrorX: true })
    const b = create({ rotation: 72, mirrorY: true, x: 166, y: 5 })
    const group = [a, b]
    const f = frame(group)
    const pt: Point = [0.9, 0.05]
    const angle = batchTransform(group, 'angle', 90)
    const flipX = mirrorSelection(group, 'X')
    const flipY = mirrorSelection(group, 'Y')
    const scaled = batchTransform(group, 'width', f.width * 1.25)
    for (const [i, o] of group.entries()) {
      const point = localToWork(o, pt)
      const [x, y] = subtract(point, f.center)
      near(localToWork(angle[i], pt), add(f.center, [-y, x]))
      near(localToWork(flipX[i], pt), add(f.center, [-x, y]))
      near(localToWork(flipY[i], pt), add(f.center, [x, -y]))
      near(
        localToWork(scaled[i], pt),
        add(point, [(x + f.width / 2) * 0.25, (y + f.height / 2) * 0.25]),
      )
    }
    expect(bounds(batchTransform(group, 'y', -3.5)).minY).toBeCloseTo(-3.5, 3)
  })
  it('uses a reversible marquee and never includes hidden members of a group', () => {
    const hidden = { ...newLayer('hidden'), visible: false }
    const a = create({ group: 'item' })
    const b = create({ group: 'item', x: 300 })
    const c = create({ x: 42 })
    const visible = visibleShapes({
      ...design,
      layers: [...design.layers, hidden],
      objects: [a, b, c, create({ layer: hidden.id, group: 'item' })],
    })
    expect(enclosed(visible, [110, 100], [30, 50])).toEqual([a.id, b.id])
    expect(enclosed(visible, [30, 50], [110, 100], [c.id])).toEqual([c.id, a.id, b.id])
    expect(enclosed(visible, [29, 49], [109, 115])).toEqual([])
  })
  it('preserves group offsets when aligning and distributing unequal parts', () => {
    const shapes = [
      create({ group: 'a', width: 10 }),
      create({ group: 'a', x: 50, width: 10 }),
      create({ width: 8, x: 95 }),
      create({ width: 12, x: 170 }),
    ]
    const row = arrange(shapes, 'studioArrangeX')!
    expect(row.map((o) => o.x)).toEqual([30, 50, 111, 170])
    const aligned = arrange(shapes, 'alignRight')!
    expect(aligned.map((o) => o.x)).toEqual([152, 172, 174, 170])
    expect(arrange(shapes, 'studioArrangeY')).toBeUndefined()
    expect(shapes.map((o) => o.x)).toEqual([30, 50, 95, 170])
  })
  it('rejects transformations and duplicates beyond project limits', () => {
    const a = create()
    const project = { ...design, objects: [a] }
    expect(
      applyTransform(project, new Set([a.id]), translated(frame([a]), [10000, 0])),
    ).toBeUndefined()
    expect(
      applyTransform(project, new Set([a.id]), translated(frame([a]), [10, -1]))?.objects[0].x,
    ).toBe(40)
    expect(project.objects[0].x).toBe(30)
    expect(withinProjectLimits({ ...project, objects: Array(1001).fill(a) })).toBe(false)
    expect(
      withinProjectLimits({
        ...project,
        objects: [create({ paths: [Array(80001).fill([0, 0])] })],
      }),
    ).toBe(false)
    const tile = create({ image: { cols: 1000, rows: 1000, pixels: 'A'.repeat(1_333_336) } })
    expect(withinProjectLimits({ ...project, objects: [tile, tile] })).toBe(false)
  })
})
