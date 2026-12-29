import { describe, expect, it } from 'vitest'
import { editableLetter } from '../src/features/studio/lettering'
import { translator } from '../src/locales'
import {
  makeShape,
  newDesign,
  newLayer,
  newProcess,
  bounds,
  moveSelection,
} from '../src/features/studio/model'
import {
  insertSigns,
  signPlan,
  readNames,
  type Letter,
  type SignPlan,
  type SignSpec,
} from '../src/features/studio/signs'

const t = translator('en')
const area = { minX: -30, minY: -18, maxX: 180, maxY: 120 }
const first: Letter = {
  value: 'Ada',
  paths: [
    [
      [0, 0],
      [1, 1],
    ],
  ],
  ratio: 2,
}
const lines = [first, { ...first, value: 'Müller', ratio: 5 }]
const options: SignSpec = {
  width: 80,
  height: 30,
  columns: 0,
  holes: 2,
  kind: 'rect',
  gap: 2.5,
  inset: 3,
  diameter: 4,
}
const neutral = { engrave: newProcess('line'), cut: newProcess('cut') }
function ready(spec: Partial<SignSpec> = {}, labels = lines, obstacles: (typeof area)[] = []) {
  const plan = signPlan({ ...options, ...spec }, area, obstacles, labels)
  if (typeof plan === 'string') throw new Error(plan)
  return plan
}
describe('sign lettering and production order', () => {
  it('resolves a covered label only when the visible group contains one text', () => {
    const [label, hole, ...others] = insertSigns(newDesign(t, 'sim'), ready(), neutral, t)!.project
      .objects
    expect(editableLetter([label, hole], hole.id)).toBe(label)
    expect(editableLetter([hole], hole.id)).toBeUndefined()
    const another = { ...label, id: 'another' }
    expect(editableLetter([label, hole, another], hole.id)).toBeUndefined()
    expect(editableLetter([label, hole, another], another.id)).toBe(another)
    expect(editableLetter([label, hole, ...others], 'missing')).toBeUndefined()
  })
  it('accepts pasted Unicode names with CRLF and rejects hidden omissions and excessive lettering', () => {
    expect(readNames('  Éva\r\n Müller \r\n')).toEqual(['Éva', 'Müller'])
    expect(readNames('Ada\n \nMax')).toBeUndefined()
    expect(readNames('')).toBeUndefined()
    expect(readNames('X'.repeat(121))).toBeUndefined()
    expect(readNames('Ada\n'.repeat(13))).toBeUndefined()
    expect(readNames(('A'.repeat(120) + '\n').repeat(5))).toBeUndefined()
    expect(readNames(('A'.repeat(120) + '\n').repeat(4))).toHaveLength(4)
  })
  it('centers a single sign in work space and preserves letter proportions and a shared text height', () => {
    expect(ready({ holes: 0 }, [first]).signs[0].frame).toEqual({
      x: 35,
      y: 36,
      width: 80,
      height: 30,
    })
    const { signs } = ready({ columns: 1 })
    expect(signs[0].frame.y - signs[1].frame.y).toBe(32.5)
    expect(signs[0].label.height).toBeCloseTo(12)
    expect(signs[1].label.height).toBeCloseTo(12)
    expect(signs[0].label.width).toBeCloseTo(24)
    expect(signs[1].label.width).toBeCloseTo(60)
  })
  it('keeps every corner and mounting hole inside the actual contour and clear of all lettering', () => {
    for (const kind of ['rect', 'ellipse'] as const)
      for (const holes of [0, 1, 2] as const)
        for (const width of [44, 70, 100, 197.1234]) {
          const { signs } = ready({ kind, holes, width, columns: 1 })
          for (const { frame, label, holes: circles } of signs) {
            expect(circles).toHaveLength(holes)
            for (const part of [...circles, label]) {
              for (const x of [part.x, part.x + part.width])
                for (const y of [part.y, part.y + part.height]) {
                  const u = (2 * (x - frame.x)) / frame.width - 1,
                    v = (2 * (y - frame.y)) / frame.height - 1
                  expect(
                    kind === 'rect' ? Math.max(Math.abs(u), Math.abs(v)) : Math.hypot(u, v),
                  ).toBeLessThan(1)
                }
            }
            if (holes) expect(label.x - (circles[0].x + circles[0].width)).toBeGreaterThan(2.9999)
            if (holes === 2) expect(circles[1].x - (label.x + label.width)).toBeGreaterThan(2.9999)
          }
        }
  })
  it('reserves hidden artwork, returns concrete failures and never resizes an oversized panel', () => {
    const object = { ...makeShape('rect', 'Keep', 'before', 12, 20), rotation: 18 }
    const obstacle = bounds([object])
    const plan = ready({ width: 44, columns: 1 }, lines, [obstacle])
    for (const { frame } of plan.signs) {
      expect(frame.width).toBe(44)
      expect(
        Math.max(
          frame.x - obstacle.maxX,
          obstacle.minX - frame.x - frame.width,
          frame.y - obstacle.maxY,
          obstacle.minY - frame.y - frame.height,
        ),
      ).toBeGreaterThanOrEqual(2.4999)
    }
    const error = (patch: Partial<SignSpec>) => signPlan({ ...options, ...patch }, area, [], lines)
    expect(error({ width: 211 })).toBe('signNoSpace')
    expect(error({ inset: 15 })).toBe('signInset')
    expect(error({ diameter: 25 })).toBe('signHolesFit')
    for (const patch of [
      { width: NaN },
      { inset: 0 },
      { gap: 0 },
      { gap: Infinity },
      { columns: 3 },
    ])
      expect(error(patch)).toBe('signDimensions')
    expect(signPlan(options, area, [area], lines)).toBe('signNoSpace')
    expect(signPlan(options, area, [], [{ ...first, ratio: 1e10 }])).toBe('signTextFit')
  })
  it('inserts one editable group per sign and a single inside-first cut layer, without copying existing power', () => {
    const project = newDesign(t, 'sim')
    const plan = ready()
    const result = insertSigns(project, plan, neutral, t)!
    const { layers, objects } = result.project
    expect(project.objects).toHaveLength(0)
    expect(project.layers).toHaveLength(1)
    expect(layers.map((l) => l.process)).toEqual(['engrave', 'cut'])
    expect(layers[1].insideFirst).toBe(true)
    expect(layers.every((l) => l[l.process].power === 0)).toBe(true)
    expect(result.selected).toHaveLength(8)
    expect(objects.filter((o) => o.kind === 'text').map((o) => o.text)).toEqual(['Ada', 'Müller'])
    expect(new Set(objects.map((o) => o.group)).size).toBe(2)
    const ids = objects.filter((o) => o.group === objects[0].group).map((o) => o.id)
    const moved = moveSelection(result.project, ids, 3, 7)
    moved.objects.forEach((o, i) => expect(o.x - objects[i].x).toBeCloseTo(i < 4 ? 3 : 0))
    const custom = {
      ...project.layers[0],
      name: 'Existing',
      process: 'cut' as const,
      visible: false,
      cut: { ...neutral.cut, power: 74 },
    }
    const keep = insertSigns({ ...project, layers: [custom] }, plan, neutral, t)!.project.layers
    expect(keep.map((l) => l.process)).toEqual(['engrave', 'cut', 'cut'])
    expect(keep[1]).toBe(custom)
    expect(keep[2].cut.power).toBe(0)
  })
  it('accepts fill lettering and fails without a partial insertion on layer or operation conflicts', () => {
    const project = newDesign(t, 'sim')
    const plan: SignPlan = ready({ holes: 0 })
    const chosen = {
      engrave: { ...newProcess('fill'), power: 7 },
      cut: { ...neutral.cut, power: 11, passes: 2 },
    }
    const next = insertSigns(project, plan, chosen, t)!.project
    expect(next.layers[0].engrave).toEqual(chosen.engrave)
    expect(next.layers[1].cut).toEqual(chosen.cut)
    expect(next.layers[1].cut).not.toBe(chosen.cut)
    expect(
      insertSigns(project, plan, { ...chosen, engrave: newProcess('raster') }, t),
    ).toBeUndefined()
    expect(
      insertSigns(
        { ...project, layers: Array.from({ length: 63 }, () => newLayer('Keep')) },
        plan,
        chosen,
        t,
      ),
    ).toBeUndefined()
    expect(project.objects).toHaveLength(0)
  })
})
