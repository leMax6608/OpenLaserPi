export type AccessInfo = {
  mode: 'loopback' | 'proxy' | 'container' | 'lan' | 'unknown'
  addresses: string[]
  filtered: boolean
  managed: boolean
}

// A QR payload is a canonical, local root address. No routes, account data or fragments.
function privateRoot(value: string, current = false): string | undefined {
  const match =
    /^https?:\/\/(openlaserpi\.local|\d{1,3}(?:\.\d{1,3}){3})(?::[1-9]\d{0,4})?\/?$/.exec(value)
  if (!match) return
  try {
    const url = new URL(value)
    if (url.hostname !== match[1]) return
    const [a, b] = url.hostname.split('.').map(Number)
    if (
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (current && url.hostname === 'openlaserpi.local')
    )
      return url.href
  } catch {
    return
  }
}

export function accessLinks(info: AccessInfo, origin: string): string[] {
  const current = privateRoot(origin, true)
  if (info.mode === 'proxy' || info.mode === 'container') return current ? [current] : []
  if (info.mode !== 'lan' || !Array.isArray(info.addresses)) return []
  const addresses = new Set<string>()
  for (const address of info.addresses.slice(0, 8)) {
    const safe = privateRoot(address)
    if (safe) addresses.add(safe)
  }
  if (current && addresses.delete(current)) return [current, ...addresses]
  if (
    current &&
    current.startsWith('http://openlaserpi.local:') &&
    [...addresses].some((item) => new URL(item).port === new URL(current).port)
  )
    addresses.add(current)
  return [...addresses]
}
