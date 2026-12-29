import { describe, it, expect } from 'vitest'
import type { Machine, Entry } from '../src/api/types'
import { translator } from '../src/locales'
import {
  newDesign,
  makeShape,
  newLayer,
  newProcess,
  newRecipe,
  type Recipe,
} from '../src/features/studio/model'
import {
  activeProfile,
  copyToTarget,
  destinations,
  fitsMachine,
  fitsSummary,
  matchingPresets,
  recipeKey,
  selectedBinding,
} from '../src/features/studio/target'

const machine = {
  profileId: 'measured',
  revision: 4,
  profileDigest: '4'.repeat(64),
  profile: {
    maxPower: 1000,
    maxFeed: 6000,
    capabilities: { air: true },
    module: 'A',
    protocol: 'grbl',
  },
  simulation: false,
  usb: { active: true, feedLimit: 3500 },
} as Machine
const project = newDesign(translator('en'), 'simulator')
const first = project.layers[0]
const second = { ...newLayer('Image'), visible: false }
project.layers.push(second)
first.process = 'cut'
first.cut = { ...first.cut, power: 84, air: true, speed: 720, passes: 3 }
first.engrave = { ...newProcess('line'), power: 39 }
second.engrave = { ...newProcess('raster'), power: 37, mode: 'dither', invert: true }
const original = makeShape('rect', 'frame', first.id, 21, 72)
project.objects = [
  original,
  { ...makeShape('ellipse', 'slot', first.id, 10, 15), override: first.cut },
  {
    ...makeShape('image', 'photo', second.id, 9, 38),
    image: { cols: 1, rows: 1, pixels: 'AA==' },
    override: second.engrave,
  },
]
const cut = {
  id: 'cut',
  revision: 2,
  data: newRecipe({ ...newProcess('cut'), power: 22, speed: 760 }, 'measured', 4),
} as Entry<Recipe>
const other = {
  id: 'other',
  revision: 1,
  data: newRecipe(newProcess('raster'), 'measured', 4),
} as Entry<Recipe>
const recipe = recipeKey(cut)
const map = new Map([[destinations(project)[0].key, recipe]])

describe('target transfer', () => {
  it('binds exact revision and profile digest while supporting older virtual projects', () => {
    expect(fitsMachine(project, machine)).toBe(false)
    expect(fitsMachine({ ...project, machineId: machine.profileId }, machine)).toBe(false)
    expect(fitsMachine(project, { ...machine, profileId: 'simulator', simulation: true })).toBe(
      true,
    )
    const p = { machineId: machine.profileId, machineBinding: selectedBinding(machine) }
    expect(fitsMachine(p, machine)).toBe(true)
    expect(fitsMachine(p, { ...machine, revision: 9 })).toBe(false)
    expect(fitsMachine(p, { ...machine, profileDigest: '3'.repeat(64) })).toBe(false)
    expect(
      fitsSummary(
        {
          id: 'c',
          name: 'test',
          machineId: machine.profileId,
          machineRevision: 4,
          profileDigest: machine.profileDigest,
          revision: 1,
          objects: 0,
          layers: 1,
          updated: 1,
        },
        machine,
      ),
    ).toBe(true)
  })
  it('resets both families and preserves separate zero overrides, even on hidden layers', () => {
    const result = copyToTarget(project, 'Target', machine, map, [cut])!
    expect(result.layers[0].cut).toMatchObject({
      power: 22,
      passes: 1,
      air: false,
      stock: { id: 'cut', revision: 2 },
    })
    expect(result.layers[0].engrave).toMatchObject({
      power: 0,
      passes: 1,
      air: false,
      operation: 'line',
    })
    expect(result.layers[1].visible).toBe(false)
    expect(result.layers[1].engrave).toMatchObject({ power: 0, operation: 'raster', invert: false })
    expect(result.objects[0]).toEqual(original)
    expect(result.objects[1].override).toMatchObject({
      operation: 'cut',
      power: 0,
      passes: 1,
      air: false,
    })
    expect(result.objects[2].override?.power).toBe(0)
    expect(result.objects[2].image?.pixels).toBe('AA==')
    expect(project.layers[0].cut.power).toBe(84)
    expect(project.objects[1].override?.power).toBe(84)
    expect(project.layers[1].engrave.power).toBe(37)
  })
  it('refuses missing, changed and wrong-operation replacements', () => {
    for (const entries of [[], [{ ...cut, revision: 3 }], [{ ...cut, data: other.data }]]) {
      expect(copyToTarget(project, 'Target', machine, map, entries)).toBeUndefined()
    }
  })
  it('filters by measured feed, power scale, target and source', () => {
    const settings = cut.data.settings
    const altered = (patch: Partial<typeof settings>) => ({
      ...cut,
      data: { ...cut.data, settings: { ...settings, ...patch } },
    })
    expect(activeProfile(machine).maxFeed).toBe(3500)
    expect(activeProfile({ ...machine, simulation: true }).maxFeed).toBe(6000)
    expect(
      matchingPresets(machine, [
        altered({ profileId: '' }),
        altered({ profileRevision: 2 }),
        altered({ profileId: 'simulator' }),
        altered({ speed: 60, unit: 'mm/s' }),
        altered({ power: 0.0001 }),
        { ...cut, data: { ...cut.data, status: 'illustrative' } },
        cut,
      ]),
    ).toEqual([cut])
  })
})
