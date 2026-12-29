import { useReviewWindow } from '../features/useReviewWindow'
import { useEffect, useState, useRef } from 'react'
import {
  ArrowRight,
  Copy,
  Download,
  FileCode2,
  FolderPlus,
  Image,
  PenLine,
  Trash2,
  Upload,
} from 'lucide-react'
import type { Asset, Job, Library, Preview } from '../api/types'
import { api, post, ApiError } from '../api/http'
import { libraryTypes, libraryRoute, uploadFile, useFileDrop } from '../features/openFile'
import { prepareJob } from '../features/preparation'
import { readyForWork } from '../features/usb/review'
import { useApp } from '../components/context'
import { ProgramSource } from '../features/path/ProgramSource'
import { ProgramInfo } from '../features/ProgramInfo'
import { ExportCheck } from '../features/ExportCheck'
import { emptyChecks, expectations, type Checks } from '../features/exchange'
import {
  Button,
  Field,
  FileButton,
  Header,
  IconButton,
  KeyValue,
  Modal,
  Notice,
  Panel,
} from '../components/ui'
import { Toolpath, PreviewSummary } from '../components/Toolpath'
import { useLang, describe } from '../locales'
import { stamp } from '../utils/format'

type FileReport = Preview & { epoch: number; revision: number; instance: string }

function FilePreview({ file, close }: { file: Asset; close: () => void }) {
  const { t, language, bytes } = useLang()
  const {
    canOperate,
    action,
    navigate,
    online,
    status: { machine: m, instance },
  } = useApp()
  const ready = online && readyForWork(m)
  const key = [file.id, file.revision, instance, m.epoch, ready].join('.')
  const [result, display] = useState<{ key: string; preview?: FileReport; error?: unknown }>()
  const [noThumbnail, hide] = useState(false)
  const [busy, queueing] = useState(false)
  const beginReview = useReviewWindow()
  const [entry, replace] = useState<{ key: string; value: Checks }>()
  const changed = !!entry && entry.key !== key
  const checks = entry?.value ?? emptyChecks
  const expected = expectations(checks, m.profile.maxPower)
  const preview = result?.key === key ? result.preview : undefined
  const error = result?.key === key ? result.error : undefined
  useEffect(() => {
    if (!ready || file.kind !== 'gcode') return
    const request = new AbortController()
    void api<FileReport>(
      '/files/' + file.id + '/preview',
      'GET',
      undefined,
      AbortSignal.any([request.signal, AbortSignal.timeout(60000)]),
    )
      .then((report) => {
        if (request.signal.aborted) return
        if (report.revision !== file.revision) throw new ApiError('conflict')
        if (report.epoch !== m.epoch || report.instance !== instance) throw new ApiError('expired')
        display({ key, preview: report })
      })
      .catch((e) => {
        if (!request.signal.aborted) display({ key, error: e })
      })
    return () => request.abort()
  }, [key, file.kind, file.revision, file.id, ready, instance, m.epoch])
  async function enqueue(inspect: boolean) {
    if (!preview || busy || !ready || !expected.valid || changed) return
    const current = beginReview()
    if (!current()) return
    queueing(true)
    const { epoch, revision, instance: server } = preview
    const success = await action(async () => {
      const job = await post<Job>('/jobs', {
        file: file.id,
        review: expected.review,
        material: checks.material.trim(),
        project: checks.project.trim(),
        reuse: inspect,
        preview: { epoch, revision, instance: server },
      })
      if (!current()) return
      const prepared = inspect
        ? await prepareJob(job, { epoch, instance: server }, preview)
        : undefined
      if (!current()) return
      close()
      navigate('jobs/' + job.id, prepared)
    })
    if (!success || !current()) queueing(false)
  }
  const metadata = (
    <KeyValue
      items={[
        [t('created'), stamp(file.created, language)],
        [t('size'), bytes(file.size)],
        [t('lastUse'), file.used ? stamp(file.used, language) : '—'],
        ['SHA-256', <code>{file.hash}</code>],
      ]}
    />
  )
  return (
    <Modal title={file.name} close={close} requireAction={busy} wide>
      {file.kind === 'gcode' &&
        (!ready ? (
          <Notice>{t(m.simulation ? 'previewIdle' : 'usbPrepare')}</Notice>
        ) : preview ? (
          <div className="job-review">
            <div className="stack job-drawing">
              <Toolpath
                report={preview}
                profile={m.profile}
                source={{ kind: 'files', record: file }}
              />
            </div>
            <div className="stack job-options">
              <PreviewSummary report={preview} profile={m.profile} concise />
              {changed ? (
                <Notice>
                  {t('error.exportPreview')}{' '}
                  <Button onClick={() => replace(undefined)}>{t('refresh')}</Button>
                </Notice>
              ) : (
                <ProgramInfo report={preview} profile={m.profile} hash={file.hash}>
                  <ExportCheck
                    report={preview}
                    value={checks}
                    change={(value) => replace({ key, value })}
                  />
                </ProgramInfo>
              )}
              <details>
                <summary>{t('fileInfoMore')}</summary>
                {metadata}
              </details>
              {canOperate && (
                <small>
                  {t(!m.simulation && !m.usb?.owned ? 'usbOtherOwner' : 'prepareFileHint')}
                </small>
              )}
            </div>
          </div>
        ) : error ? (
          <Notice tone="error" alert>
            {describe(error, t)}
          </Notice>
        ) : (
          <p>{t('loading')}</p>
        ))}
      {file.kind === 'design' &&
        (noThumbnail ? (
          <Notice>{t('noImagePreview')}</Notice>
        ) : (
          <img
            onError={() => hide(true)}
            className="asset-preview"
            src={'/api/files/' + file.id + '/thumbnail'}
            alt={file.name}
          />
        ))}
      {!preview && metadata}
      {preview && !changed && !expected.valid && (
        <small className="invalid-export">{t('error.exportScale')}</small>
      )}
      <div className="row job-actions">
        {file.kind === 'gcode' && (
          <ProgramSource
            source={{ kind: 'files', record: file }}
            line={error instanceof ApiError ? error.line : undefined}
          />
        )}
        <a className="btn" href={'/api/files/' + file.id + '/download'} download>
          <Download />
          {t('download')}
        </a>
        {canOperate && file.kind === 'design' && (
          <Button
            variant="primary"
            onClick={() => {
              close()
              navigate(libraryRoute(file))
            }}
          >
            {t('openStudio')}
            <ArrowRight />
          </Button>
        )}
        {canOperate && file.kind === 'gcode' && (
          <>
            <Button
              disabled={!ready || !preview || busy || !expected.valid || changed}
              onClick={() => void enqueue(false)}
            >
              {t('addQueue')}
            </Button>
            <Button
              variant="primary"
              title={t('prepareFileHint')}
              disabled={
                !ready ||
                !preview ||
                busy ||
                !expected.valid ||
                changed ||
                (!m.simulation && !m.usb?.owned)
              }
              onClick={() => void enqueue(true)}
            >
              {t(busy ? 'loading' : 'prepareJob')}
              <ArrowRight />
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}

const PAGE_SIZE = 25
export default function Files() {
  const { t, language, bytes } = useLang()
  const {
    action,
    canOperate,
    notify,
    path,
    status: { catalogRevision, instance },
  } = useApp()
  const [library, setLibrary] = useState<Library>()
  const [folder, setFolder] = useState('*')
  const [search, find] = useState('')
  const [sort, order] = useState('created')
  const [kind, filter] = useState('')
  const [page, show] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  function turn(value: number) {
    show(value)
    panel.current?.scrollIntoView({ block: 'center' })
    panel.current?.focus({ preventScroll: true })
  }
  const [draft, setDraft] = useState<{
    action: string
    file?: Asset
    name: string
    folder: string
  }>()
  const [file, select] = useState<Asset>()
  const [selectedId, open] = useState<string | undefined>(path.split('/')[1])
  const [busy, uploading] = useState(false)
  const [version, refresh] = useState(0)
  const reload = () => refresh((n) => n + 1)
  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(page * PAGE_SIZE),
    sort,
  })
  if (folder !== '*') params.set('folder', folder)
  if (search) params.set('search', search)
  if (kind) params.set('kind', kind)
  const query = '/files?' + params.toString()
  const [problem, failed] = useState<{ query: string; error: unknown }>()
  const [loaded, updated] = useState('')
  const list = loaded === query && problem?.query !== query ? library?.files : undefined
  const pages = Math.ceil((library?.total ?? 0) / PAGE_SIZE)
  useEffect(() => {
    if (!selectedId) return
    let current = true
    void action(async () => {
      if (!/^[a-f0-9]{32}$/.test(selectedId)) throw new ApiError('notFound')
      const row = await api<Asset>('/files/' + selectedId)
      if (current) select(row)
    }).then((ok) => {
      if (current && !ok) {
        select(undefined)
        open(undefined)
      }
    })
    return () => {
      current = false
    }
  }, [selectedId, action, catalogRevision, instance])
  useEffect(() => {
    if (busy) return
    const request = new AbortController()
    const timer = setTimeout(
      () => {
        void api<Library>(
          query,
          'GET',
          undefined,
          AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
        )
          .then((data) => {
            if (request.signal.aborted) return
            if (folder && folder !== '*' && !data.folders.includes(folder)) {
              setLibrary(data)
              setFolder('*')
              show(0)
              return
            }
            if (page && data.total <= data.offset)
              show(Math.max(0, Math.ceil(data.total / PAGE_SIZE) - 1))
            failed(undefined)
            setLibrary(data)
            updated(query)
          })
          .catch((e) => {
            if (!request.signal.aborted) failed({ query, error: e })
          })
      },
      search ? 175 : 0,
    )
    return () => {
      clearTimeout(timer)
      request.abort()
    }
  }, [query, version, catalogRevision, instance, busy, search, page, folder])
  async function upload(files: File[]) {
    if (!canOperate || busy) return
    uploading(true)
    const errors: string[] = []
    let single: Asset | undefined
    try {
      for (const f of files) {
        try {
          const saved = await uploadFile(f, folder === '*' ? '' : folder)
          if (files.length === 1 && saved.kind === 'gcode') single = saved
        } catch (err) {
          errors.push(f.name + ' · ' + describe(err, t))
        }
      }
      show(0)
      reload()
      if (single) {
        select(single)
        return
      }
      const message =
        errors.length > 3
          ? [t('filesUploadFailed', { count: errors.length }), ...errors.slice(0, 3)]
          : errors
      notify(errors.length ? message.join(' / ') : t('saved'), !!errors.length)
    } finally {
      uploading(false)
    }
  }
  const drop = useFileDrop(canOperate && !busy, (files) => void action(() => upload(files)))
  async function save() {
    if (!draft) return
    if (draft.file)
      await api('/files/' + draft.file.id, 'PUT', {
        name: draft.name,
        folder: draft.folder,
        revision: draft.file.revision,
        duplicate: draft.action === 'duplicate',
      })
    else {
      const name = draft.name.trim()
      if (draft.action === 'renameFolder')
        await api('/folders', 'PUT', { name, previous: draft.folder })
      else await post('/folders', { name })
      setFolder(name)
      show(0)
    }
    setDraft(undefined)
    reload()
  }
  return (
    <>
      <Header title={t('files')} subtitle={t('filesInfo')}>
        {canOperate && (
          <>
            <Button onClick={() => setDraft({ name: '', folder: '', action: 'newFolder' })}>
              <FolderPlus />
              {t('newFolder')}
            </Button>
            <FileButton
              disabled={busy}
              label={
                <>
                  <Upload />
                  {t(busy ? 'loading' : 'upload')}
                </>
              }
              accept={libraryTypes}
              multiple
              choose={(files) => void action(() => upload(files))}
            />
          </>
        )}
      </Header>
      <Panel>
        {canOperate && (
          <div className={'drop' + (drop.over ? ' over' : '')} {...drop.handlers}>
            <Upload />
            <b>{t('drop')}</b>
            <small>
              {t('supportedFiles')} · {bytes(library?.maxFile)}
            </small>
          </div>
        )}
        <div className="row file-filters" ref={panel} tabIndex={-1}>
          <select
            value={folder}
            aria-label={t('folder')}
            onChange={(e) => {
              setFolder(e.target.value)
              show(0)
            }}
          >
            <option value="*">{t('allFolders')}</option>
            <option value="">{t('rootFolder')}</option>
            {library?.folders.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          {canOperate && folder && folder !== '*' && (
            <div className="row small-gap">
              <IconButton
                label={t('renameFolder')}
                onClick={() => setDraft({ name: folder, folder, action: 'renameFolder' })}
              >
                <PenLine />
              </IconButton>
              <IconButton
                label={t('delete')}
                onClick={() => {
                  if (confirm(t('confirmDelete', { name: folder })))
                    void action(async () => {
                      await api('/folders?name=' + encodeURIComponent(folder), 'DELETE')
                      setFolder('*')
                      show(0)
                      reload()
                    })
                }}
              >
                <Trash2 />
              </IconButton>
            </div>
          )}
          <input
            maxLength={150}
            type="search"
            value={search}
            aria-label={t('search')}
            placeholder={t('search')}
            onChange={(e) => {
              find(e.target.value)
              show(0)
            }}
          />
          <select
            aria-label={t('fileType')}
            value={kind}
            onChange={(e) => {
              filter(e.target.value)
              show(0)
            }}
          >
            <option value="">{t('fileTypes')}</option>
            <option value="design">{t('design')}</option>
            <option value="gcode">{t('gcode')}</option>
          </select>
          <select
            aria-label={t('sort')}
            value={sort}
            onChange={(e) => {
              order(e.target.value)
              show(0)
            }}
          >
            {['created', 'name', 'size', 'used'].map((v) => (
              <option key={v} value={v}>
                {t(v === 'used' ? 'lastUse' : v)}
              </option>
            ))}
          </select>
        </div>
        {list && library && (
          <div className="row between">
            <small role="status">{t('fileCount', { total: library.total })}</small>
            {pages > 1 && (
              <div className="row">
                <Button disabled={!page} onClick={() => turn(page - 1)}>
                  {t('prevPage')}
                </Button>
                <small>{t('historyPage', { page: page + 1, total: pages })}</small>
                <Button disabled={page + 1 >= pages} onClick={() => turn(page + 1)}>
                  {t('nextPage')}
                </Button>
              </div>
            )}
          </div>
        )}
        {problem?.query === query ? (
          <div className="row">
            <Notice tone="error" alert>
              {describe(problem.error, t)}
            </Notice>
            <Button
              onClick={() => {
                failed(undefined)
                reload()
              }}
            >
              {t('retry')}
            </Button>
          </div>
        ) : (
          !list?.length && <p>{t(list ? 'empty' : 'loading')}</p>
        )}
        {list?.map((item) => (
          <div key={item.id} className="list-item wrap">
            <Thumbnail item={item} />
            <div className="grow">
              <button className="link" onClick={() => open(item.id)}>
                {item.name}
              </button>
              <small>
                {item.folder || t('rootFolder')} · {t(item.kind)} · {bytes(item.size)} ·{' '}
                {stamp(item.created, language)}
              </small>
            </div>
            <div className="row small-gap">
              <a
                aria-label={t('download')}
                title={t('download')}
                className="btn ghost icon"
                href={'/api/files/' + item.id + '/download'}
                download
              >
                <Download />
              </a>
              {canOperate && (
                <>
                  <IconButton
                    label={t('move')}
                    onClick={() =>
                      setDraft({ file: item, action: 'move', name: item.name, folder: item.folder })
                    }
                  >
                    <PenLine />
                  </IconButton>
                  <IconButton
                    label={t('duplicate')}
                    onClick={() =>
                      setDraft({
                        file: item,
                        action: 'duplicate',
                        name: item.name.replace(/(\.[^.]+)$/, ' 2$1'),
                        folder: item.folder,
                      })
                    }
                  >
                    <Copy />
                  </IconButton>
                  <IconButton
                    label={t('delete')}
                    onClick={() => {
                      if (confirm(t('confirmDelete', { name: item.name })))
                        void action(async () => {
                          await api('/files/' + item.id + '?revision=' + item.revision, 'DELETE')
                          reload()
                        })
                    }}
                  >
                    <Trash2 />
                  </IconButton>
                </>
              )}
              <Button onClick={() => open(item.id)}>
                {t(item.kind === 'gcode' ? 'preview' : 'details')}
              </Button>
            </div>
          </div>
        ))}
        {list && list.length > 8 && pages > 1 && (
          <div className="row between">
            <Button disabled={!page} onClick={() => turn(page - 1)}>
              {t('prevPage')}
            </Button>
            <Button disabled={page + 1 >= pages} onClick={() => turn(page + 1)}>
              {t('nextPage')}
            </Button>
          </div>
        )}
        {!!library && (
          <small>
            {t('contentQuota')} · {bytes(library.usage)} / {bytes(library.quota)}
          </small>
        )}
      </Panel>
      {file && (
        <FilePreview
          file={file}
          close={() => {
            select(undefined)
            open(undefined)
          }}
        />
      )}
      {draft && (
        <Modal title={t(draft.action)} close={() => setDraft(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void action(save)
            }}
          >
            {draft.action === 'renameFolder' && <Notice>{t('renameFolderHint')}</Notice>}
            <Field label={t('name')}>
              <input
                maxLength={150}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            {draft.file && (
              <Field label={t('folder')}>
                <select
                  value={draft.folder}
                  onChange={(e) => setDraft({ ...draft, folder: e.target.value })}
                >
                  <option value="">{t('rootFolder')}</option>
                  {library?.folders.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </Field>
            )}
            <Button type="submit" variant="primary">
              {t('save')}
            </Button>
          </form>
        </Modal>
      )}
    </>
  )
}

function Thumbnail({ item }: { item: Asset }) {
  const [failed, set] = useState(false)
  if (failed) return item.kind === 'gcode' ? <FileCode2 /> : <Image />
  return (
    <img
      className="thumbnail"
      loading="lazy"
      src={'/api/files/' + item.id + '/thumbnail'}
      width={65}
      height={47}
      alt=""
      onError={() => set(true)}
    />
  )
}
