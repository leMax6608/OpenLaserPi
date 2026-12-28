import { describe, expect, it } from 'vitest'
import {
  counts,
  distance,
  editNotes,
  groups,
  parseNotes,
  statuses,
  type Draft,
} from '../src/features/hardware/model'
import { translations } from '../src/locales'

const empty: Draft = {
  variant: '',
  module: '',
  frame: '',
  board: '',
  width: '',
  height: '',
  source: '',
  observations: '',
  checks: Object.fromEntries(
    Object.values(groups)
      .flat()
      .map((x) => [x, 'notRun']),
  ) as Draft['checks'],
}

describe('hardware observations', () => {
  it('keeps unspecified dimensions unknown and never invents measurements', () => {
    expect(distance('')).toBeNull()
    expect(parseNotes(empty)).toMatchObject({ width: null, height: null })
    for (const text of ['0', '5e2', '5000.001', '-1', '1,2.3', '2 mm', 'NaN', '0.00001', '12.']) {
      expect(parseNotes({ ...empty, width: text })).toBeUndefined()
    }
  })
  it('preserves local decimal marks through an explicit save', () => {
    const values = parseNotes({ ...empty, width: '381,125', height: '370.125' })!
    expect(values).toMatchObject({ width: 381.125, height: 370.125 })
    expect(editNotes(values, 'en').width).toBe('381.125')
    expect(editNotes(values, 'de').height).toBe('370,125')
    expect(empty.width).toBe('')
  })
  it('counts attention separately and translates each status, section and observation', () => {
    expect(counts(empty.checks)).toEqual({ count: 16, attention: 0 })
    expect(counts({ ...empty.checks, identity: 'recorded', isolation: 'attention' })).toEqual({
      count: 14,
      attention: 1,
    })
    for (const labels of Object.values(translations)) {
      for (const field of Object.keys(empty.checks)) expect(labels['hwCheck.' + field]).toBeTruthy()
      for (const section of Object.keys(groups)) expect(labels['hwSection.' + section]).toBeTruthy()
      for (const label of Object.values(statuses)) expect(labels[label]).toBeTruthy()
    }
  })
})
