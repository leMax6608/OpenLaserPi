import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/http'
import type { Job, JobsList } from '../api/types'
import { useApp } from '../components/context'

export type ListedJob = Job & { project: string; material: string; machine: string }
type Board = Omit<JobsList, 'items'> & { queue: ListedJob[]; items: ListedJob[] }
const size = 50

export function useJobBoard(open: boolean) {
  const {
    online,
    jobFilters,
    setJobFilters,
    status: { instance, catalogRevision, machine },
  } = useApp()
  const { text, filter, page } = jobFilters ?? { text: '', filter: 'all', page: 0 }
  const show = useCallback(
    (next: number) => setJobFilters({ text, filter, page: next }),
    [text, filter, setJobFilters],
  )
  const [refresh, reload] = useState(0)
  const [snapshot, set] = useState<{ key: string; data?: Board; error?: unknown }>()
  const key = JSON.stringify([instance, text.trim(), filter, page, catalogRevision, refresh])
  const active = text.trim() !== '' || filter !== 'all'
  const result = snapshot?.key === key ? snapshot : undefined

  useEffect(() => {
    if (!online || !open) return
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
                { text: text.trim(), state: filter, limit: size, offset },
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
  }, [active, online, open, key, page, text, filter, show, machine.epoch])
  return {
    list: result?.data,
    error: result?.error,
    page,
    show,
    pages: Math.max(1, Math.ceil((result?.data?.stats.history ?? 0) / size)),
    active,
    text,
    filter,
    refresh: () => reload((n) => n + 1),
    search: (next: string) => setJobFilters({ text: next, filter, page: 0 }),
    select: (next: string) => setJobFilters({ text, filter: next, page: 0 }),
    clear: () => setJobFilters(),
  }
}
