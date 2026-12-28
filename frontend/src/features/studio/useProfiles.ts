import { useState, useEffect } from 'react'
import { api } from '../../api/http'
import type { Entry, Profile } from '../../api/types'
import { useApp } from '../../components/context'

export function useProfiles() {
  const {
    action,
    online,
    status: { instance, profilesRevision },
  } = useApp()
  const [results, store] = useState<{
    rows: Entry<Profile>[]
    instance: string
    revision: number | undefined
  }>()
  useEffect(() => {
    let current = true
    if (online)
      void action(async () => {
        const rows = await api<Entry<Profile>[]>('/profiles')
        if (current) store({ rows, instance, revision: profilesRevision })
      })
    return () => {
      current = false
    }
  }, [online, instance, profilesRevision, action])
  return results?.instance === instance && results.revision === profilesRevision
    ? results.rows
    : undefined
}
