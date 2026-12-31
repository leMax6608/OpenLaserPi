import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { api } from '../api/http'
import { useApp } from '../components/context'
import { Button, Field, Modal, Notice } from '../components/ui'
import { describe, useLang } from '../locales'
import { stamp } from '../utils/format'
import { searchKey } from '../utils/search'
import type { Summary } from './studio/model'

type LinkPage = {
  items: { id: string; name: string; revision: number | null; created: number }[]
  more: boolean
}
type Programs = {
  items: {
    id: string
    name: string
    folder: string
    revision: number
    projectRevision: number
    created: number
  }[]
  more: boolean
}
type Uses = {
  items: (LinkPage['items'][number] & { state: string })[]
  more: boolean
  archive: boolean
  name: string | null
  revision: number | null
  saved: { id: string; name: string; revision: number; same: boolean } | null
}

function useLinks<T extends LinkPage>(path: string) {
  const { t } = useLang()
  const {
    online,
    status: { catalogRevision, instance },
  } = useApp()
  const [page, go] = useState(0)
  const [attempt, retry] = useState(0)
  const key = [path, page, attempt, instance, catalogRevision].join('/')
  const [result, set] = useState<{ key: string; data?: T; error?: unknown }>()
  useEffect(() => {
    if (!online) return
    const c = new AbortController()
    void api<T>(
      path + '?offset=' + 25 * page,
      'GET',
      undefined,
      AbortSignal.any([c.signal, AbortSignal.timeout(15000)]),
    )
      .then((data) => {
        if (c.signal.aborted) return
        if (!data.items.length && page > 0) go((n) => Math.max(0, n - 1))
        else set({ key, data })
      })
      .catch((error) => {
        if (!c.signal.aborted) set({ key, error })
      })
    return () => c.abort()
  }, [online, path, page, key])
  const data = online && key === result?.key ? result.data : undefined
  const error = result?.key === key ? result.error : undefined
  const footer = !online ? (
    <small>{t('offline')}</small>
  ) : error ? (
    <div className="row">
      <small>{describe(error, t)}</small>
      <Button onClick={() => retry((n) => n + 1)}>{t('retry')}</Button>
    </div>
  ) : !data ? (
    <small role="status">{t('loading')}</small>
  ) : page > 0 || data.more ? (
    <div className="row">
      <Button disabled={!page} onClick={() => go(page - 1)}>
        {t('prevPage')}
      </Button>
      <Button disabled={!data.more} onClick={() => go(page + 1)}>
        {t('nextPage')}
      </Button>
    </div>
  ) : null
  return { data, footer }
}

export function ProjectLinks({
  row,
  close,
  reload,
}: {
  row: Summary
  close: () => void
  reload: () => void
}) {
  const { t, language } = useLang()
  const { canOperate, online, navigate, action } = useApp()
  const [value, edit] = useState((row.tags ?? []).join(', '))
  const [pinned, pin] = useState(!!row.pinned)
  const [busy, wait] = useState(false)
  const { data, footer } = useLinks<Programs>('/projects/' + row.id + '/programs')
  const tags = value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
  const valid =
    tags.length <= 12 &&
    tags.every((tag) => Array.from(tag).length <= 48) &&
    new Set(tags.map(searchKey)).size === tags.length
  const dirty = pinned !== !!row.pinned || JSON.stringify(tags) !== JSON.stringify(row.tags ?? [])
  async function save() {
    if (!valid || !dirty || busy || !canOperate || !online) return
    wait(true)
    const ok = await action(async () => {
      await api('/projects/' + row.id + '/labels', 'PUT', {
        revision: row.revision,
        version: row.labelVersion ?? 0,
        tags,
        pinned,
      })
      reload()
    }, t('saved'))
    wait(false)
    if (ok) close()
  }
  return (
    <Modal title={t('projectLinks') + ' · ' + row.name} close={close} requireAction={busy}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label={t('projectTags')} help={t('projectTagsHelp')}>
          <input
            disabled={!canOperate || busy}
            value={value}
            aria-invalid={!valid}
            maxLength={1200}
            onChange={(event) => edit(event.target.value)}
          />
        </Field>
        {!valid && (
          <Notice tone="error" alert>
            {t('error.projectTags')}
          </Notice>
        )}
        <div className="row between">
          <label className="row">
            <input
              type="checkbox"
              disabled={!canOperate || busy}
              checked={pinned}
              onChange={(event) => pin(event.target.checked)}
            />
            {t('projectPin')}
          </label>
          {canOperate && (
            <Button variant="primary" type="submit" disabled={!dirty || !online || !valid || busy}>
              {t('save')}
            </Button>
          )}
        </div>
      </form>
      <strong>{t('projectPrograms')}</strong>
      {data && !data.items.length && <small>{t('projectProgramsNone')}</small>}
      {data?.items.map((file) => (
        <div key={file.id} className="library-link">
          <button
            className="link"
            disabled={busy || dirty}
            onClick={() => navigate('files/' + file.id)}
          >
            {file.folder && file.folder + '/'}
            {file.name}
          </button>
          <small>
            {t('savedSource', { revision: file.projectRevision })} ·{' '}
            {t('fileRevision', { revision: file.revision })} · {stamp(file.created, language)}
          </small>
        </div>
      ))}
      {dirty && <small>{t('saveTagsFirst')}</small>}
      {footer}
    </Modal>
  )
}

export function FileUses({ id }: { id: string }) {
  const { t, language } = useLang()
  const { navigate } = useApp()
  const { data, footer } = useLinks<Uses>('/files/' + id + '/uses')
  return (
    <div className="stack library-uses">
      {data?.archive && (
        <div className="stack">
          <strong>
            {data.name} ·{' '}
            {data.revision ? t('savedSource', { revision: data.revision }) : t('unversionedDesign')}
          </strong>
          {data.saved && !data.saved.same && <small>{t('currentDesignDiff')}</small>}
          <div className="row">
            {data.saved && (
              <Button onClick={() => navigate('workspace/' + data.saved!.id)}>
                {t('currentDesign', { revision: data.saved.revision })} · {data.saved.name}
              </Button>
            )}
            <a className="btn" href={'/api/files/' + id + '/design'} download>
              <Download />
              {t('frozenSource')}
            </a>
          </div>
        </div>
      )}
      <strong>{t('libraryUses')}</strong>
      {data && !data.items.length && <small>{t('usesNone')}</small>}
      {data?.items.map((job) => (
        <div className="library-link" key={job.id}>
          <button className="link" onClick={() => navigate('jobs/' + job.id)}>
            {job.name}
          </button>
          <small>
            {job.revision
              ? t('fileRevision', { revision: job.revision })
              : t('fileUnknownRevision')}{' '}
            · {t(job.state)} · {stamp(job.created, language)}
          </small>
        </div>
      ))}
      {footer}
    </div>
  )
}
