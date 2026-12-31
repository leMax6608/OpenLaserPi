import { expect, it } from 'vitest'
import { diagnosticSummary, lastBackup, versions } from '../src/features/systemSummary'

it('copies a fixed set of version fields without host or runtime extras', () => {
  const host = {
    version: '0.2.0',
    nativeBuild: 'fixture',
    webBuild: 'abcd1234',
    disk: 8,
    device: 'private',
    address: 'private',
  }
  const runtime = {
    platform: 'Linux',
    architecture: 'arm',
    python: '3.12',
    sqlite: '3.47',
    schema: 10,
    token: 'private',
  }
  expect(JSON.parse(versions(host, runtime))).toEqual({
    openlaserpi: '0.2.0',
    nativeBuild: 'fixture',
    webBuild: 'abcd1234',
    platform: 'Linux',
    architecture: 'arm',
    python: '3.12',
    sqlite: '3.47',
    schema: 10,
  })
})

it('counts UTF-8 bytes and handles out-of-order and empty audit windows', () => {
  const data = {
    events: [
      { time: 3, event: 'camera.snapshot', result: 'ok' },
      { time: 5, event: 'profile.save', result: 'ok' },
      { time: 2, event: 'camera.check', result: 'prüfen' },
    ],
  }
  const summary = diagnosticSummary(data)
  expect(summary.size).toBe(new Blob([JSON.stringify(data, null, 2)]).size)
  expect(summary.groups).toEqual([
    ['camera', 2],
    ['profile', 1],
  ])
  expect(summary.since).toBe(2)
  expect(summary.until).toBe(5)
  expect(diagnosticSummary({ events: [] })).toMatchObject({ since: null, until: null, groups: [] })
})

it('prefers the newest archive date over a recent import and never invents old import dates', () => {
  const base = { id: 'b', created: 20, size: 30, sha256: 'test' }
  const unknown = { ...base, id: 'i1', created: 40 }
  const early = { ...unknown, id: 'i2', archiveCreated: 10 }
  expect(lastBackup([unknown, early, base])).toEqual(base)
  expect(lastBackup([unknown])).toBeUndefined()
  expect(lastBackup([early, { ...base, verifiedAt: 24 }, base])?.verifiedAt).toBe(24)
})
