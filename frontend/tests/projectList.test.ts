// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import type { Machine } from '../src/api/types'
import type { Summary } from '../src/features/studio/model'
import { copiedName, pageSize, projectPage } from '../src/features/studio/projectList'
import { assertStored } from '../src/features/studio/drafts'
import { newDesign } from '../src/features/studio/model'
import { translator } from '../src/locales'

const machine = {
  profileId: 'measured',
  revision: 4,
  profileDigest: '4'.repeat(64),
  simulation: false,
} as Machine
const project: Summary = {
  name: 'Hütte 2',
  id: 'second',
  objects: 2,
  layers: 2,
  revision: 1,
  machineId: machine.profileId,
  machineRevision: 4,
  profileDigest: machine.profileDigest,
  updated: 155,
}

describe('Saved drawing navigation', () => {
  it('uses the exact profile revision and digest, not a matching label or an older setup', () => {
    const sameName = [
      project,
      { ...project, id: 'old', machineRevision: 2 },
      { ...project, id: 'other', profileDigest: '5'.repeat(64) },
      { ...project, id: 'unknown', machineId: 'simulator' },
      { ...project, id: 'draft', machineRevision: null },
    ]
    expect(projectPage(sameName, machine, 'de', '  HÜTTE ', true, false, 0).items).toEqual([
      project,
    ])
    expect(projectPage(sameName, machine, 'de', 'Hu\u0308tte', true, false, 0).items).toEqual([
      project,
    ])
    expect(projectPage(sameName, machine, 'en', '', false, false, 0).total).toBe(5)
  })
  it('sorts numerically on a copy and reduces the last page after deletion', () => {
    const rows = Array.from({ length: pageSize + 1 }, (_, i) => ({
      ...project,
      name: 'Hütte ' + (pageSize + 1 - i),
    }))
    const page = projectPage(rows, machine, 'de', '', false, true, 0)
    expect(page.items.slice(0, 2).map((item) => item.name)).toEqual(['Hütte 1', 'Hütte 2'])
    expect(rows[0].name).toBe('Hütte 13')
    expect(page.pages).toBe(2)
    expect(projectPage(rows, machine, 'de', '', false, false, 1).items).toEqual([rows.at(-1)])
    expect(projectPage(rows.slice(1), machine, 'de', '', false, false, 1).page).toBe(0)
    expect(projectPage(rows, machine, 'de', 'no match', false, false, 2)).toEqual({
      items: [],
      pages: 0,
      total: 0,
      page: 0,
    })
  })
  it('preserves numbers in real names and picks an unused numbered copy, including copies of copies', () => {
    const names = [{ name: 'Tray (2)' }, { name: 'TRAY (3)' }]
    expect(copiedName('Tray', names)).toBe('Tray (4)')
    expect(copiedName('Tray (2)', names)).toBe('Tray (4)')
    expect(copiedName('Tray (30 mm)', names)).toBe('Tray (30 mm) (2)')
    expect(copiedName('Tray (30) fine', names)).toBe('Tray (30) fine (2)')
    const long = '☀️💫'.repeat(32)
    const result = copiedName(long, [])
    expect(Array.from(result)).toHaveLength(96)
    expect(result.endsWith(' (2)')).toBe(true)
    expect(result).not.toContain('�')
  })
  it('refuses to leave a newer in-memory edit behind when browser storage still contains an older version', () => {
    const project = newDesign(translator('de'), 'simulator')
    const storage = sessionStorage
    storage.setItem('test-shelf', JSON.stringify({ project }))
    expect(() => assertStored(storage, 'test-shelf', project)).not.toThrow()
    expect(() => assertStored(storage, 'test-shelf', { ...project, name: 'Changed' })).toThrow()
    storage.removeItem('test-shelf')
    expect(() => assertStored(storage, 'test-shelf', project)).toThrow()
  })
})
