import { useEffect, useState } from 'react'
import { BookmarkPlus, ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from '../api/http'
import type { JobDetails } from '../api/types'
import { useApp } from '../components/context'
import { Button, IconButton, Notice, Panel } from '../components/ui'
import { describe, useLang } from '../locales'
import { stockNumber } from './studio/materials'
import { appliedLabel, newRecipe, operationName, type Process, type Recipe } from './studio/model'
import { RecipeEditor } from './studio/RecipeEditor'

interface Summary {
  items: { layer: string; object: string | null; count: number; settings: Process; pwm: number }[]
  total: number
  offset: number
  limit: number
  ceiling: number
}

export function JobProcesses({ job }: { job: JobDetails }) {
  const { t, language } = useLang()
  const { canOperate, online } = useApp()
  const [offset, move] = useState(0)
  const [page, show] = useState<Summary>()
  const [error, warn] = useState<unknown>()
  const [retry, again] = useState(0)
  const [copy, setCopy] = useState<Recipe>()
  useEffect(() => {
    const request = new AbortController()
    void api<Summary>(
      '/jobs/' + job.id + '/processes?offset=' + offset,
      'GET',
      undefined,
      request.signal,
    )
      .then((data) => {
        if (!request.signal.aborted) show(data)
      })
      .catch((e) => {
        if (!request.signal.aborted) warn(e)
      })
    return () => request.abort()
  }, [job.id, offset, retry])
  function duplicate(row: Summary['items'][number]) {
    const p = row.settings
    setCopy({
      ...newRecipe(p, job.profile.id, job.profile.revision),
      name:
        Array.from(appliedLabel(p, t) || row.object || row.layer)
          .slice(0, 90)
          .join('') + ' (2)',
      source: t('jobProcessOrigin', { hash: job.id.slice(0, 12) }),
    })
  }
  const visible = page?.offset === offset ? page : undefined
  const fmt = (n: number) => stockNumber(n, language)
  return (
    <>
      <Panel title={t('jobProcessTitle')}>
        <small>{t('jobProcessHint')}</small>
        {error ? (
          <>
            <Notice tone="error">{describe(error, t)}</Notice>
            <Button
              onClick={() => {
                warn(undefined)
                again((n) => n + 1)
              }}
            >
              {t('retry')}
            </Button>
          </>
        ) : !visible ? (
          <p role="status">{t('loading')}</p>
        ) : (
          <>
            {visible.items.map((row, i) => {
              const p = row.settings
              const label = row.object
                ? t('jobProcessOverride', { layer: row.layer, name: row.object })
                : t(row.count === 1 ? 'jobProcessOne' : 'jobProcessMany', {
                    count: row.count,
                    layer: row.layer,
                  })
              return (
                <div className="job-process" key={offset + i}>
                  <div className="row between">
                    <div>
                      <small>{label}</small>
                      <div>
                        <b className={p.operation === 'cut' ? 'cut-text' : 'engrave-text'}>
                          {t(operationName(p.operation))}
                        </b>
                        {p.preset && ' · ' + appliedLabel(p, t)}
                      </div>
                    </div>
                    {canOperate && (
                      <IconButton
                        label={t('jobProcessCopy') + ' · ' + label}
                        disabled={!online}
                        onClick={() => duplicate(row)}
                      >
                        <BookmarkPlus />
                      </IconButton>
                    )}
                  </div>
                  <div className="job-values">
                    <span>
                      {fmt(p.speed)} {p.unit}
                    </span>
                    <span>{fmt(p.power)} %</span>
                    <span>
                      {p.passes === 1
                        ? t('jobProcessSingle')
                        : t('jobProcessPasses', { count: p.passes })}
                    </span>
                    {p.air && <span>{t('air')}</span>}
                    {(p.operation === 'fill' || p.operation === 'raster') && (
                      <span>
                        {t('interval')} {fmt(p.interval)} mm
                      </span>
                    )}
                  </div>
                  <small>
                    {[
                      t('jobProcessPower') + ' ' + row.pwm + ' / ' + visible.ceiling,
                      t('processRevision', { number: job.profile.revision }),
                      p.stock && t('jobProcessRev', { number: p.stock.revision }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
              )
            })}
            {visible.total > visible.limit && (
              <div className="row between">
                <IconButton
                  label={t('jobProcessBack')}
                  disabled={!offset}
                  onClick={() => move(Math.max(0, offset - visible.limit))}
                >
                  <ChevronLeft />
                </IconButton>
                <span aria-live="polite">
                  {t('jobProcessPage', {
                    start: offset + 1,
                    end: offset + visible.items.length,
                    total: visible.total,
                  })}
                </span>
                <IconButton
                  label={t('jobProcessNext')}
                  disabled={offset + visible.limit >= visible.total}
                  onClick={() => move(offset + visible.limit)}
                >
                  <ChevronRight />
                </IconButton>
              </div>
            )}
          </>
        )}
      </Panel>
      {copy && <RecipeEditor initial={copy} close={() => setCopy(undefined)} />}
    </>
  )
}
