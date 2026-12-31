export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 400,
    public line?: number,
    public usb?: unknown,
    public settingIssues?: unknown,
    public controllerCheck?: unknown,
  ) {
    super(code)
  }
}

// Changing to device sign-in renews the HttpOnly cookie. A request still
// using the previous session can fail after the server has replaced it.
// Reject such requests without expiring the new login or replaying a write.
export class PreviousSession extends ApiError {
  constructor() {
    super('unauthorized', 401)
  }
}

let generation = 0
let account: string | undefined
// This is an account precondition, never an authentication token.
export function bindAccount(id?: string) {
  account = id
  generation++
}
let renewal: Promise<void> | undefined

export async function changeSignIn<T>(data: {
  password: string
  replacement: string
  passwordless: boolean
  nameOnly?: boolean
}) {
  if (renewal) throw new ApiError('conflict', 409)
  if (!data.passwordless && !data.nameOnly) return post<T>('/me/password', data)
  let release!: () => void
  renewal = new Promise<void>((resolve) => {
    release = resolve
  })
  try {
    const updated = await post<T>('/me/password', data)
    generation++
    return updated
  } finally {
    renewal = undefined
    release()
  }
}

export async function request(
  url: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const started = generation
  const upload = body instanceof FormData || body instanceof Blob
  let response: Response
  try {
    response = await fetch('/api' + url, {
      method,
      signal: signal ?? AbortSignal.timeout(url.startsWith('/system/') ? 660000 : 60000),
      credentials: 'same-origin',
      headers: {
        'X-OpenLaserPi': '1',
        ...(account ? { 'X-OpenLaserPi-Account': account } : {}),
        ...(!upload && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : upload ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('offline', 0)
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({ code: 'internal' }))
    if (response.status === 401 && url !== '/login' && (url !== '/me' || !!account)) {
      // The renewal cannot wait on itself. Its own failure and any 401
      // issued under the current credential still end the session.
      if (url !== '/me/password' && renewal) await renewal
      if (started !== generation) throw new PreviousSession()
      window.dispatchEvent(new Event('sessionexpired'))
    }
    throw new ApiError(
      detail.code ?? 'internal',
      response.status,
      detail.line,
      detail.usb,
      detail.settingIssues,
      detail.controllerCheck,
    )
  }
  return response
}
export async function api<T>(
  url: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return (await request(url, method, body, signal)).json()
}
export const post = <T>(url: string, data?: unknown) => api<T>(url, 'POST', data)
export function download(data: BlobPart, name: string, type = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
export function jsonFile<T>(data: T, name: string) {
  download(JSON.stringify(data, null, 2), name + '.json')
}
export async function loadJson<T>(file: File): Promise<T> {
  if (file.size > 5_000_000) throw new ApiError('tooLarge')
  try {
    return JSON.parse(await file.text()) as T
  } catch {
    throw new ApiError('invalid')
  }
}
