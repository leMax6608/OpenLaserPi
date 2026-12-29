// @vitest-environment jsdom
import { beforeEach, describe, it, expect } from 'vitest'
import { localKey, localDrafts, readDraft } from '../src/features/studio/drafts'
import { newDesign } from '../src/features/studio/model'
import { translator } from '../src/locales'

const design = newDesign(translator('de'), 'simulator')
beforeEach(() => sessionStorage.clear())
describe('Tab drafts', () => {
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
