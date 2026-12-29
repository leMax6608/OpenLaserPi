import { useState, useCallback, useEffect, useRef, useLayoutEffect } from 'react'
import { api } from '../../api/http'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import type { Recipe } from './model'

interface Library {
  revision?: number
  instance: string
}

export function usePresets() {
  const {
    action,
    online,
    status: { instance, materialsRevision },
  } = useApp()
  const [catalog, list] = useState<Library & { rows: Entry<Recipe>[] }>()
  const [failure, fail] = useState<Library>()
  const pending = useRef<(Library & { version: number }) | null>(null)
  useLayoutEffect(() => {
    pending.current = online ? { version: 0, instance, revision: materialsRevision } : null
    return () => {
      pending.current = null
    }
  }, [online, instance, materialsRevision])
  // A save dialog can finish after a live revision change. Its callback
  // must reload the current library, never re-label it with an old revision.
  const reload = useCallback(async () => {
    const scope = pending.current
    if (!scope) return
    const version = ++scope.version
    const latest = () => scope === pending.current && version === scope.version
    const stamp = { instance: scope.instance, revision: scope.revision }
    try {
      const rows = await api<Entry<Recipe>[]>('/materials')
      if (!latest()) return
      list({ ...stamp, rows })
      fail(undefined)
    } catch (e) {
      if (!latest()) return
      fail(stamp)
      throw e
    }
  }, [])
  useEffect(() => {
    if (online) void action(reload)
  }, [action, online, instance, materialsRevision, reload])
  const failed = online && failure?.instance === instance && failure.revision === materialsRevision
  const current =
    online && !failed && catalog?.instance === instance && catalog.revision === materialsRevision
  return {
    rows: current ? catalog.rows : undefined,
    lastRows: catalog?.instance === instance ? catalog.rows : undefined,
    reload,
    current,
    failed,
  }
}
