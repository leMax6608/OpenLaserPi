// @vitest-environment jsdom
import { beforeEach, describe, it, expect, vi } from 'vitest'
import {
  beginDraft,
  draftShelf,
  needsSave,
  localKey,
  localDrafts,
  readDraft,
  type StudioMemory,
} from '../src/features/studio/drafts'
import { newDesign } from '../src/features/studio/model'
import { translator } from '../src/locales'

const design = newDesign(translator('de'), 'simulator')
beforeEach(() => sessionStorage.clear())
describe('Tab drafts', () => {
  it('detects an evicted or changed copy at the point of leaving', () => {
    const stored = localKey('operator', 'new')
    const last = { stored, dirty: true, instance: 'live', project: design }
    expect(needsSave(null)).toBe(false)
    expect(needsSave(last)).toBe(true)
    sessionStorage.setItem(stored, JSON.stringify({ project: design }))
    expect(needsSave(last)).toBe(false)
    expect(needsSave({ ...last, volatile: true })).toBe(true)
    expect(needsSave({ ...last, project: { ...design, name: 'New' } })).toBe(true)
    sessionStorage.clear()
    expect(needsSave(last)).toBe(true)
    expect(needsSave({ ...last, dirty: false })).toBe(false)
  })
  it('prefers the open editor to a stale backup and isolates account keys', () => {
    const stored = localKey('operator', 'new')
    const last = {
      stored,
      dirty: true,
      instance: 'live',
      volatile: true,
      project: { ...design, name: 'Latest' },
    }
    sessionStorage.setItem(stored, JSON.stringify({ project: design }))
    expect(draftShelf('operator', last).items).toMatchObject([
      { name: 'Latest', path: 'workspace/new', volatile: true },
    ])
    expect(draftShelf('op', last).items).toEqual([])
    expect(draftShelf('operator', { ...last, dirty: false }).items[0].name).toBe(design.name)
  })
  it('keeps the existing storage keys and scopes new untitled work to separate routes', () => {
    const asset = 'a'.repeat(32)
    const separate = '1'.repeat(16)
    expect(localKey('admin')).toBe('studio.admin.new')
    expect(localKey('admin', 'asset', asset)).toBe('studio.admin.asset.' + asset)
    expect(localKey('admin', 'new', separate)).toBe('studio.admin.new.' + separate)
    const keys = [
      localKey('admin', 'new'),
      localKey('admin', 'asset', asset),
      localKey('admin', 'new', separate),
      localKey('admin', 'project1'),
    ]
    keys.forEach((key, i) =>
      sessionStorage.setItem(
        key,
        JSON.stringify({ project: { ...design, name: 'Draft ' + i }, updated: i }),
      ),
    )
    sessionStorage.setItem(localKey('admin2', 'new'), JSON.stringify({ project: design }))
    sessionStorage.setItem('studio.admin.new.bad/route', JSON.stringify({ project: design }))
    sessionStorage.setItem('studio.admin.broken', 'bad JSON')
    sessionStorage.setItem(
      'studio.admin.nolayers',
      JSON.stringify({ project: { ...design, layers: [] } }),
    )
    sessionStorage.setItem('unknown', 'invalid')
    const rows = localDrafts(sessionStorage, 'admin')
    expect(rows.map((r) => r.path)).toEqual([
      'workspace/project1',
      'workspace/new/' + separate,
      'workspace/asset/' + asset,
      'workspace/new',
    ])
    expect(rows.map((r) => r.name)).toEqual(['Draft 3', 'Draft 2', 'Draft 1', 'Draft 0'])
    expect(localDrafts(sessionStorage, 'monitor')).toEqual([])
    expect(readDraft(sessionStorage, keys[0])?.project.name).toBe('Draft 0')
    expect(sessionStorage.getItem('studio.admin.broken')).toBe('bad JSON')
  })
  it('can read pre-upgrade drafts without a timestamp', () => {
    sessionStorage.setItem(localKey('operator'), JSON.stringify({ project: design }))
    expect(localDrafts(sessionStorage, 'operator')[0]).toMatchObject({
      name: design.name,
      path: 'workspace/new',
      count: 0,
    })
  })
})

describe('Starting from the material library', () => {
  const stored = localKey('maker', 'new')
  const before = { project: design, dirty: true, instance: 'one', stored }
  const memory = (): StudioMemory => ({
    path: 'workspace/new',
    remember: vi.fn(),
    last: { current: before },
    entering: { current: null },
    clipboard: { current: null },
  })
  const next = { ...design, name: 'Birch 4 mm' }

  it('refuses to evict a newer dirty edit when the stored copy is missing or stale', () => {
    const studio = memory()
    expect(() => beginDraft(sessionStorage, studio, 'maker', 'one', next)).toThrow(
      'Unsaved drawing',
    )
    sessionStorage.setItem(stored, JSON.stringify({ project: next }))
    expect(() => beginDraft(sessionStorage, studio, 'maker', 'one', next)).toThrow(
      'Unsaved drawing',
    )
    expect(studio.last.current).toBe(before)
    expect(sessionStorage.length).toBe(1)
  })
  it('retains the current draft when there is no quota for a second one', () => {
    const studio = memory()
    sessionStorage.setItem(stored, JSON.stringify({ project: design }))
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage full', 'QuotaExceededError')
    })
    try {
      expect(() => beginDraft(sessionStorage, studio, 'maker', 'one', next)).toThrow('Storage full')
      expect(studio.last.current).toBe(before)
    } finally {
      full.mockRestore()
    }
    expect(localDrafts(sessionStorage, 'maker')).toHaveLength(1)
    expect(readDraft(sessionStorage, stored)?.project).toEqual(design)
  })
  it('opens a unique route with independent account-local copies', () => {
    const studio = memory()
    sessionStorage.setItem(stored, JSON.stringify({ project: design }))
    const first = beginDraft(sessionStorage, studio, 'maker', 'one', next)
    const second = beginDraft(sessionStorage, studio, 'maker', 'one', next)
    expect(first).not.toEqual(second)
    expect(
      localDrafts(sessionStorage, 'maker')
        .map((item) => item.path)
        .sort(),
    ).toEqual(['workspace/new', first, second].sort())
    expect(localDrafts(sessionStorage, 'other')).toEqual([])
    expect(readDraft(sessionStorage, stored)?.project).toEqual(design)
    expect(studio.last.current?.project).toEqual(next)
  })
})
