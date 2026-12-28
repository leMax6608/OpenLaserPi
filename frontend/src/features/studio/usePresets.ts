import { useState, useCallback, useEffect, useRef } from 'react'
import { api } from '../../api/http'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import type { Recipe } from './model'

export function usePresets() {
  const {
    action,
    online,
    status: { instance, materialsRevision },
  } = useApp()
  const [rows, list] = useState<Entry<Recipe>[]>()
  const pending = useRef({ version: 0 })
  const reload = useCallback(async () => {
    const version = ++pending.current.version
    const entries = await api<Entry<Recipe>[]>('/materials')
    if (pending.current.version === version) list(entries)
  }, [])
  useEffect(() => {
    const counter = pending.current
    if (online) void action(reload)
    return () => {
      counter.version++
    }
  }, [action, online, instance, materialsRevision, reload])
  return { rows, reload }
}
