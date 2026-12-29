import { describe, expect, it, vi, afterEach } from 'vitest'
import type { Machine } from '../src/api/types'
import { importProject, readProject, projectFile } from '../src/features/projectFile'
import { acceptsIntake, type Intake } from '../src/features/studio/intake'
import { translator } from '../src/locales'
import { newDesign } from '../src/features/studio/model'

const machine = { profileId: 'measured', revision: 4, job: null } as Machine
const path = 'workspace/new/0123456789abcdef'
const file = (name: string, body: unknown) => new File([JSON.stringify(body)], name)
const handoff: Intake = {
  instance: 'one',
  path,
  revision: 4,
  profile: 'measured',
  files: [file('A.svg', {}), file('B.bmp', {})],
}
const draft = newDesign(translator('de'), 'simulator')
afterEach(() => vi.unstubAllGlobals())

describe('The desktop or phone file picker', () => {
  it('only carries allowed file sets into one new drawing on the selected installation', () => {
    const accept = (files: File[]) => acceptsIntake({ ...handoff, files }, path, 'one', machine)
    expect(accept(handoff.files)).toBe(true)
    expect(accept([file('Doc.PDF', {})])).toBe(true)
    expect(accept([file('Test.nc', {})])).toBe(false)
    expect(accept([file('Text.pdf', {}), file('Image.jpg', {})])).toBe(false)
    expect(accept(Array(13).fill(file('A.png', {})))).toBe(false)
    expect(accept([])).toBe(false)
    expect(acceptsIntake(handoff, 'workspace/new', 'one', machine)).toBe(false)
    expect(acceptsIntake(handoff, path, 'two', machine)).toBe(false)
    expect(acceptsIntake(handoff, path, 'one', { ...machine, revision: 5 })).toBe(false)
    expect(acceptsIntake(handoff, path, 'one', { ...machine, profileId: 'other' })).toBe(false)
    expect(
      acceptsIntake(handoff, path, 'one', { ...machine, job: {} as NonNullable<Machine['job']> }),
    ).toBe(false)
  })
  it('recognizes exported projects and rejects profiles, malformed JSON and other versions locally', async () => {
    expect(projectFile('Design.OPENLASERPI.JSON')).toBe(true)
    expect(projectFile('Design.json.svg')).toBe(false)
    expect(await readProject(file('Design.json', draft))).toEqual(draft)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    for (const entry of [
      file('Machine.json', { version: 1, protocol: 'grbl' }),
      file('Empty.json', null),
      file('Future.json', { ...draft, version: 2 }),
      new File(['bad json'], 'Bad.json'),
      file('Drawing.svg', draft),
    ]) {
      await expect(importProject(entry)).rejects.toMatchObject({ code: 'projectFile' })
    }
    await expect(
      importProject(new File([new Uint8Array(5000001)], 'Large.json')),
    ).rejects.toMatchObject({ code: 'tooLarge' })
    expect(fetch).not.toHaveBeenCalled()
  })
  it('never sends a pending project after the operator leaves for another page', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const handle = file('Design.json', draft)
    await expect(importProject(handle, () => false)).resolves.toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
    const active = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
    await expect(importProject(handle, active)).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][1].method).toBe('GET')
  })
})
