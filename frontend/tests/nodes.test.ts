import { describe, it, expect } from 'vitest'
import { makeShape, newProcess, type Shape, type Point } from '../src/features/studio/model'
import { localToWork } from '../src/features/studio/plane'
import {
  asPath,
  contour,
  detach,
  firstNode,
  markers,
  MAX_MARKS,
  moveNode,
  nearNode,
  nodeAction,
  refit,
  updateNode,
} from '../src/features/studio/nodes'

const base = asPath(makeShape('rect', 'Cut', 'L1', 11, 17))!
const inner: Point[] = [
  [0.3, 0.3],
  [0.6, 0.3],
  [0.6, 0.6],
  [0.3, 0.3],
]
const path: Shape = { ...base, paths: [base.paths[0], inner], override: newProcess('cut') }
function checkPoint(a: Point, b: Point) {
  expect(a[0]).toBeCloseTo(b[0], 8)
  expect(a[1]).toBeCloseTo(b[1], 8)
}

describe('Work-plane node edits', () => {
  for (const angle of [0, 90, -37, 184.72])
    for (const x of [true, false])
      for (const y of [true, false])
        it(
          'extends one linked endpoint without moving neighboring contours at ' +
            [angle, x, y].join(', '),
          () => {
            const o = { ...path, rotation: angle, mirrorX: x, mirrorY: y }
            const target: Point = [217.1234, -92.3345]
            const edited = moveNode(o, firstNode, target)!.shape
            expect(edited.override).toEqual(path.override)
            for (const [k, p] of edited.paths.entries())
              for (const [i, n] of p.entries()) {
                expect(n.every((f) => f >= 0 && f <= 1)).toBe(true)
                checkPoint(
                  localToWork(edited, n),
                  k === 0 && (i === 0 || i === 4) ? target : localToWork(o, o.paths[k][i]),
                )
              }
            expect(edited.paths[0][0]).toEqual(edited.paths[0].at(-1))
            expect(nearNode(edited, target, 0.3)).toEqual(firstNode)
          },
        )

  it('updates one point in a fixed local frame without editing the project snapshot', () => {
    const result = updateNode(path, firstNode, [0.25, 0.25])!.shape
    expect(result.width).toBe(path.width)
    expect(result.x).toBe(path.x)
    expect(result.paths[0][4]).toEqual([0.25, 0.25])
    expect(path.paths[0][4]).toEqual([0, 0])
    expect(nearNode(result, [200, 200], 1)).toBeUndefined()
    expect(updateNode(path, firstNode, [1.1, 0])).toBeUndefined()
    expect(moveNode(path, firstNode, [NaN, 0])).toBeUndefined()
  })
  it('refits a zero-height segment under rotation without inventing motion', () => {
    const o = { ...path, rotation: 55, mirrorY: true }
    const line: Point[] = [
      [0.1, 0.4],
      [0.9, 0.4],
    ]
    const target = refit(o, [line])
    expect(target.height).toBe(0.001)
    for (const [i, pt] of line.entries())
      checkPoint(localToWork(o, pt), localToWork(target, target.paths[0][i]))
  })
  it('keeps processing settings when separating an inner contour', () => {
    const [main, hole] = detach(path, { path: 1, index: 0 }, 'new')!
    expect(main.id).toBe(path.id)
    expect(main.paths.length).toBe(1)
    expect(hole.id).toBe('new')
    expect(hole.layer).toBe(main.layer)
    expect(hole.override).toEqual(main.override)
    for (const [i, p] of inner.entries())
      checkPoint(localToWork(hole, hole.paths[0][i]), localToWork(path, p))
    expect(detach(main, firstNode, 'no')).toBeUndefined()
  })
  it('handles the closing segment, cyclic start and reverse in design order', () => {
    const edit = nodeAction(base, { path: 0, index: 3 }, 'insert')!
    expect(edit.cursor.index).toBe(4)
    expect(edit.shape.paths[0][4]).toEqual([0, 0.5])
    const start = nodeAction(edit.shape, edit.cursor, 'start')!
    expect(start.cursor.index).toBe(0)
    const reversed = nodeAction(start.shape, start.cursor, 'reverse')!
    expect(reversed.shape.paths[0]).toEqual([
      [0, 0.5],
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
      [0, 0.5],
    ])
    const opened = nodeAction(reversed.shape, reversed.cursor, 'toggle')!
    expect(contour(opened.shape, opened.cursor).closed).toBe(false)
    expect(nodeAction(opened.shape, { path: 0, index: 4 }, 'insert')).toBeUndefined()
    const again = nodeAction(opened.shape, opened.cursor, 'toggle')!
    expect(again.shape.paths).toEqual(reversed.shape.paths)
    const triangle = nodeAction(base, firstNode, 'delete')!
    expect(nodeAction(triangle.shape, triangle.cursor, 'delete')).toBeUndefined()
  })
  it('blocks collapsed sides and degenerate open or closed shapes', () => {
    expect(moveNode(base, firstNode, localToWork(base, [0, 1]))).toBeUndefined()
    const line = asPath(makeShape('line', 'Line', '0', 0, 0))!
    expect(nodeAction(line, firstNode, 'toggle')).toBeUndefined()
    expect(nodeAction(line, firstNode, 'delete')).toBeUndefined()
    const next = nodeAction(line, firstNode, 'insert')!
    expect(updateNode(next.shape, firstNode, [1, 1])).toBeUndefined()
    expect(nodeAction(next.shape, next.cursor, 'reverse')!.shape.paths[0][0]).toEqual([1, 1])
  })
  it('converts an ellipse at compiler resolution, preserves glyph geometry and excludes images', () => {
    const arc = asPath(makeShape('ellipse', 'Edge', '0', 0, 0))!
    expect(arc.paths[0].length).toBe(81)
    expect(arc.paths[0][0]).toEqual(arc.paths[0].at(-1))
    expect(asPath({ ...arc, kind: 'polygon', sides: 5 })!.paths[0]).toHaveLength(6)
    expect(asPath({ ...arc, kind: 'text', text: 'Hi' })).toMatchObject({
      kind: 'path',
      paths: arc.paths,
      text: '',
    })
    expect(asPath({ ...arc, kind: 'image' })).toBeUndefined()
  })
  it('decimates visible handles independently of stored coordinates and selects by distance', () => {
    const dense: Shape = {
      ...base,
      paths: [Array.from({ length: 80000 }, (_, i): Point => [i / 80000, 0.2])],
    }
    const cursor = { path: 0, index: 67033 }
    const marks = markers(dense, cursor, { x: 0, y: 0, width: 400, height: 400 }, 0.5)
    expect(marks.length).toBeLessThanOrEqual(MAX_MARKS)
    expect(marks.at(-1)?.i).toBe(cursor.index)
    expect(nearNode(dense, localToWork(dense, dense.paths[0][6215]), 0.025)).toEqual({
      path: 0,
      index: 6215,
    })
  })
})
