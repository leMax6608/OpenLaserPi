import { useEffect, useRef, useCallback } from 'react'

type Visit = { route: string; scope: AbortController }
export type ReviewWindow = { (): boolean; signal: AbortSignal }

// A visit ends when the operator changes the view or leaves the tab. Returning
// to the same URL cannot restore an old review, even across a slow response.
// Saved files, queued work and commands already submitted stay on the server.
export function useReviewWindow(clearPresence?: (present: false) => void) {
  const visit = useRef<Visit | null>(null)
  useEffect(() => {
    const invalidate = () => {
      const current = visit.current
      visit.current = null
      current?.scope.abort()
    }
    const leave = () => {
      invalidate()
      clearPresence?.(false)
    }
    const move = (event: HashChangeEvent) => {
      const current = visit.current
      // Studio can navigate to the job and begin reviewing it in the same
      // task. Its own queued hashchange is the arrival, not a departure.
      if (
        current &&
        (current.route !== location.hash ||
          new URL(event.newURL || location.href).hash !== current.route)
      )
        leave()
    }
    document.addEventListener('visibilitychange', leave)
    window.addEventListener('pagehide', leave)
    window.addEventListener('hashchange', move)
    return () => {
      invalidate()
      document.removeEventListener('visibilitychange', leave)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('hashchange', move)
    }
  }, [clearPresence])
  return useCallback((): ReviewWindow => {
    const route = location.hash
    if (visit.current?.route !== route) {
      visit.current?.scope.abort()
      visit.current = { route, scope: new AbortController() }
    }
    const { signal } = visit.current.scope
    const active = () =>
      document.visibilityState === 'visible' && !signal.aborted && location.hash === route
    return Object.assign(active, { signal })
  }, [])
}
