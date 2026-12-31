import { useEffect, useState, type ReactNode } from 'react'
import { Download, RotateCcw } from 'lucide-react'
import { api, jsonFile, post } from '../api/http'
import type { Entry } from '../api/types'
import { useApp } from './context'
import { Button, Field, IconButton, Modal, Notice } from './ui'
import { describe, useLang } from '../locales'
import { stamp } from '../utils/format'

type Version<T> = Pick<Entry<T>, 'revision' | 'updated' | 'data'>
type Summary<T> = { current: Entry<T>; previous: Version<T>[] }
export type HistoryProps = {
  id: string
  revision?: number
  close: () => void
  refresh: () => Promise<void>
}

export function Changes({
  rows,
  after,
}: {
  after?: string
  rows: { id: string; label: string; current: string; proposed: string }[]
}) {
  const { t } = useLang()
  if (!rows.length) return <p>{t('profileUnchanged')}</p>
  return (
    <section className="version-list" aria-label={t('profileChanges')}>
      <h3>{t('profileChanges')}</h3>
      {rows.map(({ id, label, current, proposed }) => (
        <div key={id} className="version-pair">
          <b>{label}</b>
          <div>
            <small>{t('profileCurrent')}</small>
            {current}
          </div>
          <div>
            <small>{after ?? t('profileProposed')}</small>
            {proposed}
          </div>
        </div>
      ))}
    </section>
  )
}

export function VersionHistory<T extends { name: string }>({
  id,
  revision,
  close,
  refresh,
  kind,
  title,
  note,
  conflict,
  downloadLabel,
  blocked,
  serialize,
  compare,
  extra,
}: HistoryProps & {
  kind: 'materials' | 'profiles'
  title: string
  note: ReactNode
  conflict: string
  downloadLabel: string
  extra?: (value: T) => ReactNode
  blocked?: (value: T) => string | undefined
  serialize: (value: T) => unknown
  compare: (current: T, prior: T) => ReactNode
}) {
  const { t, language } = useLang()
  const {
    status: { instance },
    action,
    online,
  } = useApp()
  const [server] = useState(instance)
  const path = '/' + kind + '/' + id
  const [data, show] = useState<Summary<T>>()
  const [error, warn] = useState<unknown>()
  const [attempt, retry] = useState(0)
  const [index, select] = useState(0)
  const [busy, wait] = useState(false)
  const [approved, allow] = useState(false)
  useEffect(() => {
    const request = new AbortController()
    void api<Summary<T>>(path + '/history', 'GET', undefined, request.signal)
      .then((result) => {
        if (!request.signal.aborted) show(result)
      })
      .catch((e) => {
        if (!request.signal.aborted) warn(e)
      })
    return () => request.abort()
  }, [path, attempt])
  const prior = data?.previous[index]
  const current = data?.current
  const stale = current?.revision !== revision || instance !== server
  const reason = prior ? blocked?.(prior.data) : undefined
  async function restore() {
    if (!prior || !current || !approved || stale || reason || !online || busy) return
    wait(true)
    const ok = await action(async () => {
      await post(path + '/restore', {
        revision: current.revision,
        source: prior.revision,
        confirm: true,
      })
    }, t('profileRestored'))
    wait(false)
    if (ok) {
      close()
      void action(refresh)
    }
  }
  return (
    <Modal title={title} close={close} wide>
      <div className="stack">
        {error ? (
          <>
            <Notice tone="error">{describe(error, t)}</Notice>
            <Button
              onClick={() => {
                warn(undefined)
                retry((n) => n + 1)
              }}
            >
              {t('retry')}
            </Button>
          </>
        ) : !data || !current ? (
          <p role="status">{t('loading')}</p>
        ) : (
          <>
            <div>
              <h3>{current.name}</h3>
              <small>
                {t('profileCurrent')} · {t('profileRevision', { number: current.revision })} ·{' '}
                {stamp(current.updated, language)}
              </small>
            </div>
            <div>{note}</div>
            {stale && <Notice tone="warning">{conflict}</Notice>}
            {!prior ? (
              <Notice>{t('profileNoRecord')}</Notice>
            ) : (
              <>
                <div className="version-picker">
                  <Field label={t('profileOlder')}>
                    <select
                      value={index}
                      disabled={busy}
                      onChange={(e) => {
                        select(+e.target.value)
                        allow(false)
                      }}
                    >
                      {data.previous.map((v, i) => (
                        <option value={i} key={v.revision} title={stamp(v.updated, language)}>
                          {t('profileRevision', { number: v.revision })} ·{' '}
                          {new Date(v.updated * 1000).toLocaleDateString(language, {
                            dateStyle: 'short',
                          })}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <IconButton
                    label={downloadLabel}
                    onClick={() =>
                      jsonFile(serialize(prior.data), prior.data.name + '-v' + prior.revision)
                    }
                  >
                    <Download />
                  </IconButton>
                </div>
                {compare(current.data, prior.data)}
                {extra && !stale && <div className="row">{extra(prior.data)}</div>}
                {reason ? (
                  <Notice>{reason}</Notice>
                ) : (
                  !stale && (
                    <>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={approved}
                          disabled={busy || !online}
                          onChange={(e) => allow(e.target.checked)}
                        />
                        {t('profileApprove', { number: prior.revision })}
                      </label>
                      <div className="row end">
                        <Button
                          onClick={() => void restore()}
                          variant="primary"
                          disabled={!approved || busy || !online}
                        >
                          <RotateCcw />
                          {t('profileRestore')}
                        </Button>
                      </div>
                    </>
                  )
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
