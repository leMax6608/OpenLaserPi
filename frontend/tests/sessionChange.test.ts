import { afterEach, describe, expect, it, vi } from 'vitest'
import { changeSignIn, post, PreviousSession } from '../src/api/http'

const change = { password: 'fixture', replacement: '', passwordless: true }
const unauthorized = () => Response.json({ code: 'unauthorized' }, { status: 401 })

function begin() {
  const events = new EventTarget()
  const expired = vi.fn()
  events.addEventListener('sessionexpired', expired)
  vi.stubGlobal('window', events)
  let reply!: (response: Response) => void
  const deferred = new Promise<Response>((resolve) => {
    reply = resolve
  })
  const request = vi.fn((url: string) =>
    url === '/api/me/password' ? deferred : Promise.resolve(unauthorized()),
  )
  vi.stubGlobal('fetch', request)
  return { expired, request, reply }
}

afterEach(() => vi.unstubAllGlobals())

describe('device sign-in session renewal', () => {
  it('ignores a concurrent stale 401 only if renewal succeeds and never replays requests', async () => {
    const { expired, request, reply } = begin()
    const result = changeSignIn(change)
    const stale = expect(post('/example')).rejects.toBeInstanceOf(PreviousSession)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(expired).not.toHaveBeenCalled()
    reply(Response.json({ passwordless: true }))
    await result
    await stale
    expect(request).toHaveBeenCalledTimes(2)
    expect(expired).not.toHaveBeenCalled()
    await expect(post('/other')).rejects.toMatchObject({ status: 401 })
    expect(expired).toHaveBeenCalledTimes(1)
  })
  it('ends an invalid session when the change itself is rejected', async () => {
    const { expired, reply } = begin()
    const result = changeSignIn(change)
    reply(unauthorized())
    await expect(result).rejects.toMatchObject({ status: 401 })
    expect(expired).toHaveBeenCalledTimes(1)
  })
  it('does not suppress the old 401 after an unsuccessful confirmation', async () => {
    const { expired, reply } = begin()
    const result = changeSignIn(change)
    const other = expect(post('/example')).rejects.toMatchObject({ status: 401 })
    reply(Response.json({ code: 'badLogin' }, { status: 403 }))
    await expect(result).rejects.toMatchObject({ code: 'badLogin' })
    await other
    expect(expired).toHaveBeenCalledTimes(1)
  })
  it('refuses another change until the first finishes', async () => {
    const { request, reply } = begin()
    const result = changeSignIn(change)
    await expect(changeSignIn(change)).rejects.toMatchObject({ status: 409 })
    expect(request).toHaveBeenCalledTimes(1)
    reply(Response.json({ passwordless: true }))
    await result
  })
})
