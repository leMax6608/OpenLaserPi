// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { translator, LocaleContext } from '../src/locales'
import { Decimal } from '../src/components/Decimal'
import {
  align,
  applyPreset,
  bounds,
  compatible,
  duplicate,
  effective,
  importShape,
  localizePath,
  makeShape,
  members,
  moveSelection,
  newDesign,
  newLayer,
  newProcess,
  newRecipe,
  reorder,
  snap,
  snapshot,
  toggleGroup,
} from '../src/features/studio/model'
import type { Preview, Profile } from '../src/api/types'
import { JobFacts } from '../src/components/JobFacts'

afterEach(cleanup)

it('keeps low commanded PWM distinct from zero next to the confirmation', () => {
  const profile = { maxPower: 65535 } as Profile
  const report = { frameBounds: [0, 0, 10, 15], maxPower: 1, seconds: 10 } as Preview
  const view = render(<JobFacts report={report} profile={profile} />)
  expect(screen.getByText('< 0.1 %')).toBeTruthy()
  view.rerender(<JobFacts report={{ ...report, maxPower: 0 }} profile={profile} />)
  expect(screen.getByText('0.0 %')).toBeTruthy()
  view.rerender(<JobFacts report={report} profile={{ ...profile, maxPower: null }} />)
  expect(screen.getByText('—')).toBeTruthy()
})

describe('Studio editing', () => {
  const t = translator('en')
  it('creates independent workspaces with zero initial output', () => {
    const a = newDesign(t, 'a'),
      b = newDesign(t, 'b')
    expect(a.layers[0].id).not.toEqual(b.layers[0].id)
    expect(a.layers[0].cut.power + b.layers[0].engrave.power).toEqual(0)
    expect(a.machineId).toBe('a')
  })
  it('isolates engrave and cut values and does not mutate a saved preset on local changes', () => {
    const cut = newRecipe({ ...newProcess('cut'), power: 21, speed: 360 }, 'simulator')
    cut.name = 'Test stock'
    const engrave = newRecipe({ ...newProcess('line'), power: 8, speed: 950 }, 'simulator')
    const layer = applyPreset(applyPreset(newLayer('Stock'), cut), engrave)
    expect(layer.process).toBe('engrave')
    expect(layer.cut.power).toBe(21)
    layer.engrave.power = 18
    expect(engrave.settings.power).toBe(8)
    const o = makeShape('rect', 'Frame', layer.id, 0, 0)
    expect(effective(o, layer).power).toBe(18)
    o.override = { ...layer.cut, power: 5 }
    expect(effective(o, layer).power).toBe(5)
    expect(layer.cut.power).toBe(21)
  })
  it('checks compatible controller, module, profile, units and optional air', () => {
    const profile = {
      protocol: 'simulator',
      module: 'Lab',
      maxFeed: 1000,
      maxPower: 1000,
      capabilities: { air: false },
    } as Profile
    const settings = {
      ...newProcess('cut'),
      unit: 'mm/s' as const,
      speed: 14,
      profileId: 'a',
      module: 'Lab',
    }
    expect(compatible(settings, profile, 'a')).toBe(true)
    expect(compatible(settings, { ...profile, maxPower: null }, 'a')).toBe(false)
    expect(compatible(settings, profile, 'a', 2)).toBe(false)
    expect(compatible({ ...settings, profileRevision: 2 }, profile, 'a', 2)).toBe(true)
    expect(compatible({ ...settings, profileRevision: 2 }, profile, 'a', 3)).toBe(false)
    expect(compatible({ ...settings, profileId: '' }, profile, 'a', 3)).toBe(true)
    expect(compatible(settings, profile, 'b')).toBe(false)
    for (const p of [
      { speed: 17 },
      { air: true },
      { module: 'Other' },
      { protocol: 'grbl' as const },
    ])
      expect(compatible({ ...settings, ...p }, profile, 'a')).toBe(false)
  })
  it('normalizes and closes a path and applies axis-specific snapping and guides', () => {
    const result = localizePath(
      [
        [1, 2],
        [6, 2],
        [6, 12],
      ],
      true,
    )
    expect(result.paths).toEqual([
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ])
    expect([result.x, result.y, result.width, result.height]).toEqual([1, 2, 5, 10])
    const p = newDesign(t, 'a')
    p.guides = [{ position: 12, axis: 'X' }]
    expect(snap(11, p, 'X', 2)).toBe(12)
    expect(snap(11, p, 'Y', 2)).toBe(10)
    expect(snap(11, { ...p, snap: false }, 'X', 2)).toBe(11)
  })
  it('keeps prior group membership stable after move, duplicate, toggle and reorder', () => {
    const p = newDesign(t, 'a')
    const shapes = [0, 1, 2].map((x, i) => ({
      ...makeShape('ellipse', 'Dot', p.layers[0].id, x, 0),
      group: i < 2 ? 'a' : null,
    }))
    p.objects = shapes
    const selected = members(shapes, shapes[0].id)
    expect(selected).toEqual([shapes[0].id, shapes[1].id])
    const moved = moveSelection(p, selected, 2, 3)
    expect(moved.objects.map((o) => o.x)).toEqual([2, 3, 2])
    expect(shapes.map((o) => o.x)).toEqual([0, 1, 2])
    const cloned = duplicate(shapes, 5)
    expect(cloned[0].id).not.toBe(shapes[0].id)
    expect(cloned[0].group).toEqual(cloned[1].group)
    expect(cloned[0].group).not.toEqual('a')
    expect(toggleGroup(shapes, selected, shapes[1].id, true)).toEqual([])
    expect(reorder(shapes, 1, -1)[0].x).toEqual(1)
    expect(snapshot([1, 2, 3], 4, 3)).toEqual([2, 3, 4])
  })
  it('aligns rotated and mirrored rectangles at their visible boundaries', () => {
    const a = { ...makeShape('rect', 'A', 'layer', 0, 0), rotation: 90, mirrorX: true }
    const b = makeShape('ellipse', 'B', 'layer', 200, 70)
    const [left, right] = align([a, b], 'alignRight')
    expect(bounds([left]).maxX).toBeCloseTo(bounds([right]).maxX, 4)
    expect(bounds([left]).width).toBeCloseTo(a.height)
  })
  it('only reuses a visible empty preset image layer for the first image', () => {
    const project = newDesign(t, 'a')
    const recipe = newRecipe({ ...newProcess('raster'), interval: 0.3, power: 12 }, 'a')
    const layer = applyPreset(project.layers[0], recipe, {
      id: 'my-stock',
      revision: 3,
      data: recipe,
      kind: 'materials',
      owner: 'operator',
      name: 'Image',
      updated: 1,
    })
    project.layers[0] = layer
    const picture = {
      kind: 'image' as const,
      width: 5,
      height: 5,
      image: { cols: 1, rows: 1, pixels: 'AA==' },
    }
    const first = importShape(project, layer, picture, 'image.pdf', t)
    expect(first.object.layer).toBe(layer.id)
    expect(first.project.layers).toHaveLength(1)
    first.project.layers[0].engrave.interval = 0.5
    expect(layer.engrave.interval).toBe(0.3)
    const second = importShape(first.project, first.project.layers[0], picture, 'image2.png', t)
    expect(second.object.layer).not.toBe(layer.id)
    expect(second.project.layers[1].engrave.power).toBe(0)
    const vector = importShape(
      project,
      layer,
      { kind: 'rect', width: 3, height: 3 },
      'outline.svg',
      t,
    )
    expect(vector.object.layer).not.toBe(layer.id)
    expect(vector.project.layers[1].engrave.power).toBe(0)
    const hidden = { ...layer, visible: false }
    const separate = importShape({ ...project, layers: [hidden] }, hidden, picture, 'image3.jpg', t)
    expect(separate.object.layer).not.toBe(layer.id)
    expect(separate.project.layers[1].engrave.power).toBe(0)
  })
  it('imports raster data into a dedicated layer', () => {
    const project = newDesign(t, 'a')
    const result = importShape(
      project,
      project.layers[0],
      { kind: 'image', width: 1, height: 1, image: { cols: 1, rows: 1, pixels: 'AA==' } },
      'photo.bmp',
      t,
    )
    expect(result.project.layers).toHaveLength(1)
    expect(result.project.layers[0].engrave.operation).toBe('raster')
    expect(result.project.layers[0].name).toBe('photo.bmp')
    expect(project.layers).toHaveLength(1)
    expect(project.layers[0].engrave.operation).toBe('line')
    expect(result.object.layer).toBe(result.project.layers[0].id)
  })
})
describe('localized numeric editing', () => {
  it('shows invalid values without applying them, then accepts a valid decimal', () => {
    const change = vi.fn()
    const t = translator('de')
    render(
      <LocaleContext.Provider
        value={{ language: 'de', t, theme: 'system', setTheme: vi.fn(), setLanguage: vi.fn() }}
      >
        <Decimal label={t('power')} min={0} max={100} value={4} change={change} />
      </LocaleContext.Provider>,
    )
    const field = screen.getByRole('textbox', { name: t('power') }) as HTMLInputElement
    expect(field.inputMode).toBe('decimal')
    expect(field.checkValidity()).toBe(true)
    fireEvent.change(field, { target: { value: '101' } })
    expect(screen.getByRole('alert').textContent).toContain(t('error.invalid'))
    expect(field.validity.valid).toBe(false)
    fireEvent.blur(field)
    expect(change).not.toHaveBeenCalled()
    expect(field.value).toBe('4')
    expect(field.checkValidity()).toBe(true)
    fireEvent.change(field, { target: { value: '12,25' } })
    fireEvent.blur(field)
    expect(change).toHaveBeenCalledWith(12.25)
    fireEvent.change(field, { target: { value: '15.25' } })
    fireEvent.blur(field)
    expect(change).toHaveBeenCalledWith(15.25)
  })
})
