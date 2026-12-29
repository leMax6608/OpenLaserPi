import { useEffect, useEffectEvent } from 'react'
import { api } from '../../api/http'

// These endpoints only enumerate USB devices. Existing review tickets must
// never be refreshed by a background poll. Consumers holding a ticket stop
// watching as soon as the first device appears.
export function usePortWatch<T extends { ports: unknown[] }>(
  url: '/machine/ports' | `/machine/ports?epoch=${number}` | `/machine/usb/inventory?${string}`,
  active: boolean,
  receive: (result: T) => void,
  failure: (error: unknown) => void,
  inDialog = false,
) {
  const update = useEffectEvent(receive)
  const report = useEffectEvent(failure)
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      timer = setTimeout(check, 6500)
    }
    const visible = () => !document.hidden && (inDialog || !document.querySelector('dialog[open]'))
    async function check() {
      if (visible()) {
        try {
          const value = await api<T>(url, 'GET', undefined, signal)
          if (!signal.aborted && visible()) update(value)
        } catch (error) {
          if (!signal.aborted && visible()) report(error)
          return // A failed request needs an explicit retry.
        }
      }
      if (!signal.aborted) schedule()
    }
    schedule()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [active, url, inDialog])
}
