import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { api, post } from '../../api/http'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Field, IconButton, Modal, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { stamp } from '../../utils/format'
import type { Capture } from '../cameras/model'
import { recipeLabel, compatible, type Recipe } from './model'
import { activeProfile } from './target'

type Result = {
  id: string
  revision: number
  profileName: string
  profileRevision: number
  simulation: number
  cell: string
  note: string
  capture: string | null
  hasPhoto: number
  job: string | null
  created: number
}
type Journal = {
  revision: number
  items: Result[]
  more: boolean
  jobs: { id: string; name: string; finished: number }[]
}

export function MaterialTests({ row, close }: { row: Entry<Recipe>; close: () => void }) {
  const { t, language } = useLang()
  const {
    online,
    action,
    canOperate,
    navigate,
    status: { instance, machine: m, materialsRevision, camerasRevision, catalogRevision },
  } = useApp()
  const [origin] = useState({ instance, id: m.profileId, revision: m.revision })
  const path = '/materials/' + row.id + '/tests'
  const [page, go] = useState(0)
  const [count, retry] = useState(0)
  const [result, set] = useState<{ key: string; data?: Journal; error?: unknown }>()
  const [images, show] = useState<Capture[]>()
  const [loading, wait] = useState(false)
  const [cell, field] = useState('')
  const [note, write] = useState('')
  const [camera, pick] = useState('')
  const [job, link] = useState('')
  const [photoError, unavailable] = useState(false)
  const key = [
    path,
    page,
    instance,
    m.profileId,
    m.revision,
    materialsRevision,
    catalogRevision,
    count,
  ].join('/')
  const data = result?.key === key ? result.data : undefined
  const error = result?.key === key ? result.error : undefined
  const stale =
    origin.instance !== instance ||
    origin.id !== m.profileId ||
    origin.revision !== m.revision ||
    (!!data && data.revision !== row.revision)
  const matches = compatible(row.data.settings, activeProfile(m), m.profileId, m.revision)
  useEffect(() => {
    if (!online) return
    const c = new AbortController()
    void api<Journal>(
      path + '?offset=' + 25 * page,
      'GET',
      undefined,
      AbortSignal.any([c.signal, AbortSignal.timeout(15000)]),
    )
      .then((data) => {
        if (c.signal.aborted) return
        if (!data.items.length && page) go(page - 1)
        else set({ key, data })
      })
      .catch((error) => {
        if (!c.signal.aborted) set({ key, error })
      })
    return () => c.abort()
  }, [online, path, page, key])
  useEffect(() => {
    if (!online || !canOperate) return
    const c = new AbortController()
    unavailable(false)
    void api<Capture[]>(
      '/captures',
      'GET',
      undefined,
      AbortSignal.any([c.signal, AbortSignal.timeout(15000)]),
    )
      .then((items) => {
        if (!c.signal.aborted) show(items)
      })
      .catch(() => {
        if (!c.signal.aborted) unavailable(true)
      })
    return () => c.abort()
  }, [online, instance, camerasRevision, canOperate, count])
  const pictures = images?.filter((photo) => !photo.job || photo.job === job)
  const okCell = /^(?:[A-J](?:10|[1-9])|[1-9][0-9]?|100)?$/.test(cell)
  const allowed =
    online &&
    canOperate &&
    !loading &&
    !!data &&
    !stale &&
    matches &&
    okCell &&
    !!(cell || note.trim() || camera) &&
    (!job || data.jobs.some((item) => item.id === job)) &&
    (!camera || pictures?.some((photo) => photo.id === camera))
  async function save() {
    if (!allowed) return
    wait(true)
    const ok = await action(async () => {
      await post(path, {
        revision: row.revision,
        profile: origin.id,
        profileRevision: origin.revision,
        note,
        cell,
        capture: camera || null,
        job: job || null,
      })
    }, t('saved'))
    wait(false)
    if (ok) {
      field('')
      write('')
      pick('')
      link('')
      go(0)
      retry((n) => n + 1)
    }
  }
  async function forget(item: Result) {
    if (!confirm(t('testForget'))) return
    wait(true)
    await action(async () => {
      await api(path + '/' + item.id, 'DELETE')
      retry((n) => n + 1)
    })
    wait(false)
  }
  return (
    <Modal
      title={t('testResults') + ' · ' + recipeLabel(row.data, t)}
      close={close}
      requireAction={loading}
      wide
    >
      <small>{t('testIndependent')}</small>
      {!online ? (
        <Notice>{t('offline')}</Notice>
      ) : error ? (
        <div className="row">
          <Notice tone="error" alert>
            {describe(error, t)}
          </Notice>
          <Button onClick={() => retry((n) => n + 1)}>{t('retry')}</Button>
        </div>
      ) : stale ? (
        <Notice>{t('testOutdated')}</Notice>
      ) : (
        canOperate &&
        (matches ? (
          <form
            className="stack result-form"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <strong>
              {m.profile.name} · {t('profileRevision', { number: m.revision })} ·{' '}
              {t('testPresetRevision', { revision: row.revision })}
              {m.simulation && ' · ' + t('simulation')}
            </strong>
            <div className="form-grid">
              <Field label={t('testCell')} help={t('testCellHint')}>
                <input
                  maxLength={3}
                  value={cell}
                  onChange={(event) => field(event.target.value.trim().toUpperCase())}
                  aria-invalid={!okCell}
                />
              </Field>
              <Field label={t('testRelatedJob')}>
                <select
                  value={job}
                  onChange={(event) => {
                    link(event.target.value)
                    pick('')
                  }}
                >
                  <option value="">{t('testManual')}</option>
                  {data?.jobs.map((item) => (
                    <option key={item.id} value={item.id}>
                      {stamp(item.finished, language)} · {item.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('testPhoto')}>
                <select value={camera} onChange={(event) => pick(event.target.value)}>
                  <option value="">{t('testNoPhoto')}</option>
                  {pictures?.map((photo) => (
                    <option key={photo.id} value={photo.id}>
                      {stamp(photo.created, language)} · {t('capture.' + photo.kind)} ·{' '}
                      {photo.id.slice(0, 6)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {photoError && (
              <small>
                {t('testPhotoError')}{' '}
                <button type="button" className="link" onClick={() => retry((n) => n + 1)}>
                  {t('retry')}
                </button>
              </small>
            )}
            {camera && (
              <img
                className="test-photo"
                src={'/api/captures/' + camera}
                alt={t('cameraSnapshot')}
              />
            )}
            <Field label={t('testNote')}>
              <textarea
                rows={2}
                maxLength={1000}
                value={note}
                onChange={(event) => write(event.target.value)}
              />
            </Field>
            <div className="row between">
              <small>{t('testRequired')}</small>
              <Button type="submit" variant="primary" disabled={!allowed}>
                {t('testAdd')}
              </Button>
            </div>
          </form>
        ) : (
          <Notice>{t('incompatible')}</Notice>
        ))
      )}
      {data ? (
        <div className="stack">
          {!data.items.length && <small>{t('testNoResults')}</small>}
          {data.items.map((item) => (
            <article key={item.id} className="test-note">
              <div className="row between">
                <strong>
                  {stamp(item.created, language)} ·{' '}
                  {t('testPresetRevision', { revision: item.revision })}
                  {item.cell && ' · ' + t('patternCell', { id: item.cell })}
                </strong>
                {canOperate && (
                  <IconButton
                    label={t('delete')}
                    disabled={loading || !online || stale}
                    onClick={() => void forget(item)}
                  >
                    <Trash2 />
                  </IconButton>
                )}
              </div>
              <small>
                {item.profileName} · {t('profileRevision', { number: item.profileRevision })}
                {!!item.simulation && ' · ' + t('simulation')}
              </small>
              {item.note && <p>{item.note}</p>}
              {item.capture ? (
                <a href={'/api/captures/' + item.capture} target="_blank" rel="noreferrer">
                  <img
                    loading="lazy"
                    className="test-photo"
                    src={'/api/captures/' + item.capture}
                    alt={t('cameraSnapshot')}
                  />
                </a>
              ) : (
                !!item.hasPhoto && <small>{t('testPhotoGone')}</small>
              )}
              {item.job && (
                <button className="link" onClick={() => navigate('jobs/' + item.job)}>
                  {t('testRelatedJob')} · {item.job.slice(0, 8)}
                </button>
              )}
            </article>
          ))}
          {(page > 0 || data.more) && (
            <div className="row">
              <Button disabled={!page} onClick={() => go(page - 1)}>
                {t('prevPage')}
              </Button>
              <Button disabled={!data.more} onClick={() => go(page + 1)}>
                {t('nextPage')}
              </Button>
            </div>
          )}
        </div>
      ) : (
        !error && online && <small role="status">{t('loading')}</small>
      )}
    </Modal>
  )
}
