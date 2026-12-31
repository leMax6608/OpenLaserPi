import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/http'
import type { Job, JobsList } from '../api/types'
import { useApp, type JobFilters } from '../components/context'

export type ListedJob = Job & {
  project: string
  material: string
  machine: string
  profileId: string
  profileRevision: number
  position: number[] | null
  origin: number[] | null
  predecessor: string | null
}
type ProfileChoice = { id: string; name: string }
type Board = Omit<JobsList, 'items'> & {
  queue: ListedJob[]
  items: ListedJob[]
  profiles: ProfileChoice[]
}
const size = 50

export function calendarDay(now = new Date()) {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}
// The end day is inclusive. Local midnights can be 23 or 25 hours apart.
export function midnight(day: string, next = false) {
  if (!day) return undefined
  const date = new Date(day + 'T00:00:00')
  if (next) date.setDate(date.getDate() + 1)
  return Math.floor(date.getTime() / 1000)
}

export function useJobBoard(open: boolean) {
  const {
    online,
    jobFilters,
    setJobFilters,
    status: { instance, catalogRevision, machine },
  } = useApp()
  const {
    text = '',
    filter = 'all',
    page = 0,
    from = '',
    until = '',
    profileId = '',
  } = jobFilters ?? {}
  const invalid = !!from && !!until && from > until
  const [profiles, chooseProfiles] = useState<ProfileChoice[]>([])
  const update = (patch: Partial<JobFilters>) =>
    setJobFilters({ text, filter, from, until, profileId, page: 0, ...patch })
  const show = useCallback(
    (next: number) => setJobFilters({ text, filter, from, until, profileId, page: next }),
    [text, filter, from, until, profileId, setJobFilters],
  )
  const [refresh, reload] = useState(0)
  const [snapshot, set] = useState<{ key: string; data?: Board; error?: unknown }>()
  const key = JSON.stringify([
    instance,
    text.trim(),
    filter,
    page,
    from,
    until,
    profileId,
    catalogRevision,
    refresh,
  ])
  const active = text.trim() !== '' || filter !== 'all' || !!from || !!until || !!profileId
  const result = snapshot?.key === key ? snapshot : undefined

  useEffect(() => {
    if (!online || !open || invalid) return
    const controller = new AbortController()
    const { signal } = controller
    const offset = page * size
    const timer = setTimeout(
      async () => {
        try {
          const data = active
            ? await api<Board>(
                '/jobs/search',
                'POST',
                {
                  text: text.trim(),
                  state: filter,
                  limit: size,
                  offset,
                  profileId,
                  createdFrom: midnight(from),
                  createdBefore: midnight(until, true),
                },
                signal,
              )
            : await api<Board>(
                '/jobs?view=board&limit=' + size + '&offset=' + offset,
                'GET',
                undefined,
                signal,
              )
          if (signal.aborted) return
          if (page && offset >= data.stats.history) {
            show(Math.max(0, Math.ceil(data.stats.history / size) - 1))
            return
          }
          chooseProfiles(data.profiles)
          set({ key, data })
        } catch (error) {
          if (!signal.aborted) set({ key, error })
        }
      },
      text.trim() ? 250 : 0,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    active,
    online,
    open,
    key,
    page,
    text,
    filter,
    from,
    until,
    profileId,
    invalid,
    show,
    machine.epoch,
  ])
  return {
    list: result?.data,
    profiles,
    from,
    until,
    profileId,
    update,
    invalid,
    error: result?.error,
    page,
    show,
    pages: Math.max(1, Math.ceil((result?.data?.stats.history ?? 0) / size)),
    active,
    text,
    filter,
    refresh: () => reload((n) => n + 1),
    search: (next: string) => update({ text: next }),
    select: (next: string) => update({ filter: next }),
    clear: () => setJobFilters(),
  }
}
