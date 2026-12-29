import { useEffect, useEffectEvent } from 'react'
import { api } from '../../api/http'
import type { Port } from '../../api/types'

// The endpoint without an epoch lists devices without issuing review tickets.
// The setup panel and optional diagnostics share one scan per visible tab.
type Listing = { ports: Port[]; generation: string }
type Subscription = {
  inDialog: boolean
  receive: (list: Listing) => void
  failure: (error: unknown) => void
}
const listeners = new Set<Subscription>()
let timer: ReturnType<typeof setTimeout> | undefined
let pending: AbortController | undefined

function visible(s: Subscription) {
  return !document.hidden && (s.inDialog || !document.querySelector('dialog[open]'))
}

function schedule() {
  if (listeners.size && !pending && !timer) timer = setTimeout(scan, 6500)
}

async function scan() {
  timer = undefined
  const targets = [...listeners].filter(visible)
  if (!targets.length) return schedule()
  const controller = new AbortController()
  pending = controller
  try {
    const list = await api<Listing>('/machine/ports', 'GET', undefined, controller.signal)
    for (const target of targets) {
      if (listeners.has(target) && visible(target)) target.receive(list)
    }
  } catch (error) {
    for (const target of targets) {
      if (visible(target) && listeners.delete(target)) target.failure(error)
    }
  } finally {
    if (pending === controller) pending = undefined
    schedule()
  }
}

export function usePortWatch(
  active: boolean,
  receive: Subscription['receive'],
  failure: Subscription['failure'],
  inDialog = false,
) {
  const update = useEffectEvent(receive)
  const report = useEffectEvent(failure)
  useEffect(() => {
    if (!active) return
    const subscription: Subscription = {
      inDialog,
      receive: (list) => update(list),
      failure: (error) => report(error),
    }
    listeners.add(subscription)
    schedule()
    return () => {
      listeners.delete(subscription)
      if (!listeners.size) {
        clearTimeout(timer)
        timer = undefined
        pending?.abort()
        pending = undefined
      }
    }
  }, [active, inDialog])
}
