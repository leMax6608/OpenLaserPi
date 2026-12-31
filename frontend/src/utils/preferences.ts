// Browser preferences are optional. Never use this fallback for credentials,
// machine state or project drafts, whose persistence must be verifiable.
type Key =
  | 'start-page'
  | 'sidebar'
  | 'theme'
  | 'language'
  | 'studio-alignment'
  | 'release-channel'
  | 'framePreview'
const temporary = new Map<Key, string>()

export function preference(key: Key) {
  const local = temporary.get(key)
  if (local !== undefined) return local
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function remember(key: Key, value: string) {
  try {
    window.localStorage.setItem(key, value)
    temporary.delete(key)
  } catch {
    temporary.set(key, value)
  }
}

export function frameBrightness() {
  const level = Number(preference('framePreview'))
  return Number.isFinite(level) ? Math.min(100, Math.max(0, Math.round(level))) : 0
}

export function startPage(studioAllowed: boolean) {
  const page = preference('start-page')
  return page === 'machine' || (studioAllowed && page === 'workspace') ? page : 'dashboard'
}
