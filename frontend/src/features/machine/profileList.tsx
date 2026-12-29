import { useState, useRef, useEffect, useCallback } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { api } from '../../api/http'
import type { Entry, Profile } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Notice } from '../../components/ui'
import { useLang, describe } from '../../locales'
import { searchKey } from '../../utils/search'
import './profile.css'

interface Result {
  key: string
  items?: Entry<Profile>[]
  error?: unknown
}

// Both views use the same freshness rules. A late response from a previous
// selection, server or profile version cannot replace the visible catalog.
export function useProfileList(enabled = true) {
  const {
    status: { machine, profilesRevision, instance },
    online,
  } = useApp()
  const key = [instance, profilesRevision, machine.profileId].join('/')
  const [result, display] = useState<Result>()
  const pending = useRef<AbortController | null>(null)
  const refresh = useCallback(async () => {
    if (!enabled || !online) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    display((old) => (old?.error ? undefined : old))
    try {
      const items = await api<Entry<Profile>[]>('/profiles', 'GET', undefined, controller.signal)
      if (!controller.signal.aborted) display({ key, items })
    } catch (error) {
      if (!controller.signal.aborted) display({ key, error })
    }
  }, [key, enabled, online])
  useEffect(() => {
    void refresh()
    return () => pending.current?.abort()
  }, [refresh])
  // Keep the same rows mounted so a live revision cannot collapse a menu
  // or move focus. Hold interactions during the read and drop on restart.
  const current = result?.key === key
  const keepRows = enabled && result?.key.startsWith(instance + '/') && result.items
  const items = enabled && current ? result?.items : keepRows || undefined
  return {
    items,
    changing: !!items && !current,
    error: current ? result?.error : undefined,
    refresh,
  }
}

export function matchProfiles(items: Entry<Profile>[], query: string) {
  const terms = searchKey(query.trim()).split(/\s+/).filter(Boolean)
  if (!terms.length) return items
  return items.filter(({ name, data: p }) => {
    const value = searchKey(
      [
        name,
        p.model,
        p.manufacturer,
        p.variant,
        p.module,
        p.protocol,
        p.port,
        p.firmware,
        p.watts != null ? p.watts + 'W' : '',
      ].join(' '),
    )
    return terms.every((part) => value.includes(part))
  })
}
export function ProfileSearch({ value, change }: { value: string; change: (s: string) => void }) {
  const { t } = useLang()
  return (
    <label className="profile-search">
      <Search aria-hidden="true" />
      <input
        type="search"
        aria-label={t('profileSearch')}
        placeholder={t('profileSearch')}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  )
}
export function ProfileReadError({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useLang()
  return (
    <Notice tone="error" alert>
      <div className="row wrap">
        <span>
          {t('profileReadFailed')} {describe(error, t)}
        </span>
        <Button onClick={retry}>
          <RefreshCw />
          {t('retry')}
        </Button>
      </div>
    </Notice>
  )
}
export function DeviceSummary({ profile: p }: { profile: Profile }) {
  const { t, decimal } = useLang()
  if (p.protocol === 'simulator') return null
  const label = [p.manufacturer, p.model].filter(Boolean).join(' ')
  const summary = [
    searchKey(label) === searchKey(p.name) ? '' : label,
    p.watts ? decimal(p.watts) + ' W' : '',
    p.port || t('profileNoPort'),
  ]
    .filter(Boolean)
    .join(' · ')
  return <small className="profile-port">{summary}</small>
}
