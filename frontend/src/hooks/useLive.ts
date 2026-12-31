import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/http'
import type { Snapshot } from '../api/types'

export function newer(current: Snapshot | undefined, incoming: Snapshot, socket: boolean) {
  if (
    !incoming ||
    typeof incoming.instance !== 'string' ||
    !Number.isSafeInteger(incoming.sequence) ||
    !incoming.machine ||
    !incoming.host
  )
    return false
  if (!current) return true
  if (current.instance !== incoming.instance) return socket
  return current.sequence < incoming.sequence
}

const grace = 4500
const retry = 1800

// Retry the first loss quickly. Spread subsequent attempts across browsers,
// even at the ceiling. Only an accepted live frame resets this sequence.
export function reconnectDelay(attempt: number, random = Math.random()) {
  if (attempt <= 0) return retry
  const cap = Math.min(20_000, retry * 2 ** Math.min(attempt, 4))
  return Math.round(cap * (0.75 + 0.25 * random))
}

export function useLive(account: string) {
  const [status, setStatus] = useState<Snapshot>()
  const latest = useRef<Snapshot | undefined>(undefined)
  const [interrupted, setInterrupted] = useState<number>()
  const [online, setOnline] = useState(false)
  const [pending, connecting] = useState(true)
  const apply = useCallback((packet: Snapshot, socket: boolean) => {
    if (!newer(latest.current, packet, socket)) return false
    latest.current = packet
    setStatus(packet)
    return true
  }, [])
  const refresh = useCallback(async () => {
    apply(await api<Snapshot>('/status', 'GET', undefined, AbortSignal.timeout(grace)), false)
  }, [apply])
  useEffect(() => {
    let stopped = false,
      socket: WebSocket | undefined,
      timer: number,
      timeout: number
    let lastFrame = 0,
      attempt = 0
    function reconnect(old: WebSocket) {
      if (stopped || old !== socket) return
      socket = undefined
      if (lastFrame) setInterrupted(lastFrame)
      lastFrame = 0
      connecting(false)
      setOnline(false)
      clearTimeout(timeout)
      old.close()
      timer = window.setTimeout(() => {
        void refresh().catch(() => {})
        connect()
      }, reconnectDelay(attempt++))
    }
    function connect() {
      if (stopped) return
      const ws = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/events',
      )
      socket = ws
      timeout = window.setTimeout(() => reconnect(ws), grace)
      ws.onmessage = (e) => {
        if (stopped || ws !== socket) return
        try {
          const packet = JSON.parse(e.data)
          // A login in another tab can replace the cookie during reconnect.
          if (packet.viewerId !== undefined && packet.viewerId !== account) {
            setOnline(false)
            window.dispatchEvent(new Event('sessionexpired'))
            return
          }
          // An overlapping HTTP refresh may already have supplied newer data.
          if (!apply(packet, true)) return
        } catch {
          return reconnect(ws)
        }
        attempt = 0
        lastFrame = Date.now()
        connecting(false)
        setOnline(true)
        clearTimeout(timeout)
        timeout = window.setTimeout(() => reconnect(ws), grace)
      }
      ws.onclose = () => reconnect(ws)
      ws.onerror = () => reconnect(ws)
    }
    const offline = () => {
      if (socket) reconnect(socket)
    }
    const visible = () => {
      if (document.visibilityState === 'visible' && lastFrame && Date.now() - lastFrame > grace)
        offline()
    }
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', visible)
    connect()
    const initial = window.setTimeout(() => {
      if (!latest.current) void refresh().catch(() => {})
    }, retry)
    return () => {
      stopped = true
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', visible)
      socket?.close()
      clearTimeout(initial)
      clearTimeout(timer)
      clearTimeout(timeout)
    }
  }, [apply, refresh, account])
  return {
    status,
    online,
    refresh,
    pending,
    interrupted,
    dismissInterruption: () => setInterrupted(undefined),
  }
}
