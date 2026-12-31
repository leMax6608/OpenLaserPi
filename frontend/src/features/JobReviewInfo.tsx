import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api/http'
import { useApp } from '../components/context'
import { useLang } from '../locales'
import { duration } from '../utils/format'
import type { JobDetails, Preview } from '../api/types'
import type { ListedJob } from './useJobBoard'

interface Previous {
  id: string
  profileId: string
  revision: number
  machine: string
  sameProfile: boolean
  sameMaterial: boolean
  sameProgram: boolean
  position: number[] | null
  offset: number[] | null
}
interface Comparison {
  samples: number
  median: number | null
  simulation: boolean
  rate: number | null
  previous: Previous | null
}

export function JobActions({ children }: { children: ReactNode }) {
  const { t } = useLang()
  const [media] = useState(() => matchMedia('(max-width:620px)'))
  const [compact, change] = useState(media.matches)
  useEffect(() => {
    const resize = () => change(media.matches)
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [media])
  return compact ? (
    <details className="job-menu">
      <summary>{t('jobCodeActions')}</summary>
      <div className="row">{children}</div>
    </details>
  ) : (
    <>{children}</>
  )
}

export function MiniRoute({ report }: { report: Preview }) {
  const { t } = useLang()
  const route = useMemo(() => {
    const paths = [[], []] as string[][]
    const [x, y, a, b] = report.bounds
    const pad = Math.max(1, Math.max(a - x, b - y) * 0.07)
    for (const [x1, y1, x2, y2, power] of report.segments) {
      paths[power ? 1 : 0].push('M' + x1 + ' ' + -y1 + ' L' + x2 + ' ' + -y2)
    }
    return {
      view: [x - pad, -b - pad, a - x + 2 * pad, b - y + 2 * pad].join(' '),
      travel: paths[0].join(' '),
      mark: paths[1].join(' '),
    }
  }, [report])
  return (
    <figure className="job-mini">
      <svg role="img" aria-label={t('jobRoute')} viewBox={route.view}>
        <path
          d={route.travel}
          vectorEffect="non-scaling-stroke"
          stroke="var(--travel)"
          strokeDasharray="4 3"
          fill="none"
          strokeWidth="1.25"
        />
        <path
          d={route.mark}
          vectorEffect="non-scaling-stroke"
          stroke="var(--engrave)"
          fill="none"
          strokeWidth="1.9"
        />
      </svg>
      <figcaption>{t(report.sampled ? 'jobRouteSampled' : 'jobRoute')}</figcaption>
    </figure>
  )
}

function poseChanged(old: number[] | null, now: number[] | null | undefined) {
  if (!old || !now) return undefined
  return old.length !== now.length || old.some((n, i) => Math.abs(n - now[i]) > 1e-6)
}

export function RepeatHint({ job }: { job: ListedJob | JobDetails }) {
  const { t } = useLang()
  const {
    online,
    status: { machine: m },
  } = useApp()
  const id = 'profile' in job ? job.profile.id : job.profileId
  const revision = 'profile' in job ? job.profile.revision : job.profileRevision
  const position = 'metadata' in job ? (job.metadata.position ?? null) : job.position
  const offset = 'metadata' in job ? (job.metadata.offset ?? null) : job.origin
  if (!online) return null
  const pose = poseChanged(position, m.position),
    zero = poseChanged(offset, m.offset)
  const changes = [
    id !== m.profileId || revision !== m.revision
      ? t('compareProfile', { before: revision, after: m.revision, name: m.profile.name })
      : '',
    pose ? t('comparePosition') : '',
    zero ? t('compareOrigin') : '',
    pose == null || zero == null ? t('compareUnknown') : '',
  ].filter(Boolean)
  return (
    <small className="repeat-hint">
      {changes.length ? changes.join(' · ') + ' · ' + t('compareRetained') : t('compareSame')}
    </small>
  )
}

export function HistoryHint({ job }: { job: JobDetails }) {
  const { t, number } = useLang()
  const {
    online,
    navigate,
    status: { machine: m, catalogRevision, instance },
  } = useApp()
  const [summary, set] = useState<Comparison>()
  const [error, fail] = useState(false)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    void api<Comparison>(
      '/jobs/' + job.id + '/comparison',
      'GET',
      undefined,
      controller.signal,
    ).then(
      (result) => {
        if (!controller.signal.aborted) {
          set(result)
          fail(false)
        }
      },
      () => {
        if (!controller.signal.aborted) fail(true)
      },
    )
    return () => controller.abort()
  }, [online, job.id, job.state, instance, catalogRevision])
  if (!online) return null
  const before = summary?.previous
  const changes: string[] = []
  if (before) {
    if (!before.sameProfile)
      changes.push(
        t('compareProfile', {
          before: before.revision,
          after: job.profile.revision,
          name: job.profile.data.name,
        }),
      )
    if (!before.sameMaterial) changes.push(t('compareMaterial'))
    if (!before.sameProgram) changes.push(t('compareProgram'))
    const queued = job.state === 'queued'
    const pose = poseChanged(before.position, queued ? m.position : job.metadata.position)
    const zero = poseChanged(before.offset, queued ? m.offset : job.metadata.offset)
    if (pose) changes.push(t('comparePosition'))
    if (zero) changes.push(t('compareOrigin'))
    if (pose == null || zero == null) changes.push(t('compareUnknown'))
  }
  return (
    <div className="history-hint">
      {job.metadata.repeat && (
        <div>
          <button className="link" onClick={() => navigate('jobs/' + job.metadata.repeat)}>
            {t('repeatSource')}
          </button>
          <small>
            {before
              ? changes.join(' · ') || t('compareSame')
              : t(error || summary ? 'compareUnavailable' : 'loading')}
          </small>
        </div>
      )}
      {error ? (
        <small>{t('historyUnavailableHint')}</small>
      ) : summary?.median != null ? (
        <div>
          <strong>
            {t('jobMedian', {
              time:
                summary.median < 1
                  ? number(summary.median, ' s', 2)
                  : duration(Math.round(summary.median)),
              count: summary.samples,
            })}
          </strong>
          <small>
            {t(summary.simulation ? 'medianSimulation' : 'medianHardware', {
              rate: summary.rate ?? '—',
            })}
          </small>
        </div>
      ) : summary ? (
        <small>{t('jobNoMedian')}</small>
      ) : null}
    </div>
  )
}
