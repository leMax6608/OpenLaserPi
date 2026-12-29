import type { Port } from '../../api/types'
import type { PortChoice } from './survey'

export const baudRates = [9600, 19200, 38400, 57600, 115200, 230400, 250000]

// Never choose a different device for a profile whose saved port disappeared.
export function portSuggestion(ports: Port[], saved: string) {
  if (!saved) return ports.length === 1 ? ports[0].path : ''
  const matches = ports.filter((dev) => dev.path === saved || dev.device === saved)
  return matches.length === 1 ? matches[0].path : ''
}

// An inventory refresh invalidates the consent and ticket, even if a single
// stable path matches. Never reuse a transient system device name.
export function surveySelection(ports: PortChoice[], saved: string, previous?: PortChoice) {
  const identity = previous?.path ?? saved
  if (!identity.startsWith('/dev/serial/by-id/')) return ''
  const matches = ports.filter((port) => port.path === identity)
  if (matches.length !== 1 || (previous && matches[0].description !== previous.description))
    return ''
  return matches[0].ticket
}

// Disarm five seconds before the server's two-minute ticket lifetime.
// Expiry never performs an implicit rescan or any serial I/O.
export function onTicketExpiry(disarm: () => void) {
  const timer = setTimeout(disarm, 115000)
  return () => clearTimeout(timer)
}
