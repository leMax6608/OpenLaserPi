export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 400,
    public line?: number,
    public usb?: unknown,
  ) {
    super(code)
  }
}

export async function request(
  url: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const upload = body instanceof FormData || body instanceof Blob
  let response: Response
  try {
    response = await fetch('/api' + url, {
      method,
      signal: signal ?? AbortSignal.timeout(url.startsWith('/system/') ? 660000 : 60000),
      credentials: 'same-origin',
      headers: {
        'X-OpenLaserPi': '1',
        ...(!upload && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : upload ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('offline', 0)
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({ code: 'internal' }))
    if (response.status === 401 && url != '/login' && url != '/me')
      window.dispatchEvent(new Event('sessionexpired'))
    throw new ApiError(detail.code ?? 'internal', response.status, detail.line, detail.usb)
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
