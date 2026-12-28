import { useEffect, useRef, useState } from 'react'
import { Download, RefreshCw, Save, Trash2 } from 'lucide-react'
import { api, jsonFile } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, IconButton, Notice, Modal } from '../../components/ui'
import { useLang } from '../../locales'
import { stamp } from '../../utils/format'
import { editNotes, parseNotes, type Observation } from './model'
import { Checklist, Equipment } from './Notes'
import { Measurements } from './Measurements'
import './hardware.css'

const pages = ['hwModel', 'hwTests', 'hwReadings', 'hwSharing'] as const
type Page = (typeof pages)[number]

export function HardwareLog({
  id,
  start,
  revision,
  close,
}: {
  id: string
  start: Observation
  revision?: number
  close: () => void
}) {
  const { t, language } = useLang()
  const { action } = useApp()
  const path = '/profiles/' + id + '/validation'
  const [entry, display] = useState(start)
  const [page, show] = useState<Page>('hwModel')
  const [draft, update] = useState(() => editNotes(start.data.notes, language))
  const [busy, working] = useState('')
  const [text, edit] = useState('')
  const [summary, preview] = useState<object>()
  const pending = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      pending.current?.abort()
    },
    [],
  )
  const values = parseNotes(draft)
  const changed = JSON.stringify(draft) !== JSON.stringify(editNotes(entry.data.notes, language))
  const dirty = changed || !!text
  const match = { revision: entry.revision, profileRevision: entry.profileRevision }
  const parameters = '?profileRevision=' + match.profileRevision + '&revision=' + match.revision
  const historical = entry.profileRevision !== entry.current
  const stale = entry.current !== revision
  const locked = historical || stale || !!busy
  const discard = () => !dirty || window.confirm(t('discard'))
  function receive(next: Observation) {
    display(next)
    update(editNotes(next.data.notes, language))
    edit('')
    preview(undefined)
  }
  function run(kind: string, work: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    working(kind)
    void action(async () => {
      try {
        await work(controller.signal)
      } catch (error) {
        if (!controller.signal.aborted) throw error
      }
    }).finally(() => {
      pending.current = null
      if (!controller.signal.aborted) working('')
    })
  }
  function reload(version?: number) {
    if (!discard()) return
    run('read', async (signal) => {
      const next = await api<Observation>(
        path + (version ? '?profileRevision=' + version : ''),
        'GET',
        undefined,
        signal,
      )
      receive(next)
    })
  }
  function change(kind: 'edit' | 'host' | 'report') {
    if (locked) return
    const body =
      kind === 'edit' ? { ...match, notes: values } : kind === 'report' ? { ...match, text } : match
    run(kind, async (signal) => {
      const next = await api<Observation>(
        kind === 'edit' ? path : path + '/' + kind,
        kind === 'edit' ? 'PUT' : 'POST',
        body,
        signal,
      )
      receive(next)
    })
  }
  const status = dirty
    ? t('hwEdited')
    : entry.updated
      ? stamp(entry.updated, language)
      : t('hwEmpty')
  return (
    <Modal
      title={t('hwLog') + ' · ' + entry.profile.name}
      wide
      close={() => {
        if (discard()) {
          pending.current?.abort()
          close()
        }
      }}
    >
      <div className="hardware-log stack">
        <div className="row">
          <select
            aria-label={t('hwHistory')}
            value={entry.profileRevision}
            disabled={!!busy}
            onChange={(e) => reload(+e.currentTarget.value)}
          >
            <option value={entry.current}>
              {t('profileRevision', { number: entry.current })} · {t('hwNow')}
            </option>
            {entry.previous.map((n) => (
              <option key={n} value={n}>
                {t('profileRevision', { number: n })}
              </option>
            ))}
          </select>
          <IconButton label={t('refresh')} disabled={!!busy} onClick={() => reload()}>
            <RefreshCw />
          </IconButton>
        </div>
        <p className="hardware-local">{t('hwLocal')}</p>
        {stale ? (
          <Notice>{t('hwStale')}</Notice>
        ) : (
          historical && <Notice tone="info">{t('hwArchived')}</Notice>
        )}
        <div className="switch hardware-nav" role="group" aria-label={t('hwLog')}>
          {pages.map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={page === k}
              onClick={() => {
                if (k !== page && text && !window.confirm(t('discard'))) return
                if (k !== page) edit('')
                show(k)
                preview(undefined)
              }}
            >
              {t(k)}
            </button>
          ))}
        </div>
        {page === 'hwModel' && (
          <Equipment frames={entry.frames} draft={draft} update={update} locked={locked} />
        )}
        {page === 'hwTests' && <Checklist draft={draft} update={update} locked={locked} />}
        {page === 'hwReadings' && (
          <>
            {changed && <Notice>{t('hwSaveFirst')}</Notice>}
            <Measurements
              entry={entry}
              text={text}
              edit={edit}
              readOnly={historical}
              measure={() => change('host')}
              save={() => change('report')}
              busy={busy}
              disabled={!!busy || changed || stale}
            />
          </>
        )}
        {page === 'hwSharing' && (
          <>
            <p>{t('hwShareHelp')}</p>
            {dirty ? (
              <Notice>{t('hwSaveFirst')}</Notice>
            ) : !entry.updated ? (
              <p>{t('hwNoData')}</p>
            ) : (
              <div className="stack">
                <div className="row">
                  <Button
                    disabled={!!busy || stale}
                    onClick={() =>
                      run('summary', async (signal) => {
                        preview(
                          await api<object>(
                            path + '/summary' + parameters,
                            'GET',
                            undefined,
                            signal,
                          ),
                        )
                      })
                    }
                  >
                    {t('hwPreview')}
                  </Button>
                  {summary && (
                    <Button
                      variant="primary"
                      disabled={!!busy || stale}
                      onClick={() => jsonFile(summary, 'openlaserpi-hardware')}
                    >
                      <Download />
                      {t('hwExport')}
                    </Button>
                  )}
                </div>
                {summary && (
                  <pre tabIndex={0} role="region" aria-label={t('hwReady')}>
                    {JSON.stringify(summary, null, 2)}
                  </pre>
                )}
              </div>
            )}
            <p>{t('hwRetained')}</p>
            {entry.updated && (
              <div className="row">
                <Button
                  variant="danger"
                  disabled={!!busy || stale || dirty}
                  onClick={() => {
                    if (!window.confirm(t('hwClearAsk', { n: entry.profileRevision }))) return
                    run('clear', async (signal) => {
                      await api(path + parameters, 'DELETE', undefined, signal)
                      receive(await api<Observation>(path, 'GET', undefined, signal))
                      show('hwModel')
                    })
                  }}
                >
                  <Trash2 />
                  {t('hwClear')}
                </Button>
              </div>
            )}
          </>
        )}
        <div className="row between hardware-footer">
          <small role="status">{status}</small>
          {!historical && (
            <Button
              variant="primary"
              disabled={locked || !changed || !values}
              onClick={() => change('edit')}
            >
              <Save />
              {t('hwKeep')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
