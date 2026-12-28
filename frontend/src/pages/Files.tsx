import { useCallback, useEffect, useState } from 'react'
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
import { api, post } from '../api/http'
import { useApp } from '../components/context'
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
import { bytes, stamp } from '../utils/format'

export function FilePreview({ file, close }: { file: Asset; close: () => void }) {
  const { t, language } = useLang()
  const {
    canOperate,
    action,
    navigate,
    status: { machine: m },
  } = useApp()
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState<unknown>()
  useEffect(() => {
    if (file.kind === 'gcode')
      void api<Preview>('/files/' + file.id + '/preview')
        .then(setPreview)
        .catch(setError)
  }, [file])
  return (
    <Modal title={file.name} close={close} wide>
      {file.kind === 'gcode' &&
        (preview ? (
          <>
            <Toolpath report={preview} profile={m.profile} />
            <PreviewSummary report={preview} profile={m.profile} />
          </>
        ) : error ? (
          <Notice tone="error" alert>
            {describe(error, t)}
          </Notice>
        ) : (
          <p>{t('loading')}</p>
        ))}
      {file.kind === 'design' && (
        <img
          className="asset-preview"
          src={'/api/files/' + file.id + '/thumbnail'}
          alt={file.name}
        />
      )}
      <KeyValue
        items={[
          [t('created'), stamp(file.created, language)],
          [t('size'), bytes(file.size)],
          [t('lastUse'), file.used ? stamp(file.used, language) : '—'],
          ['SHA-256', <code>{file.hash}</code>],
        ]}
      />
      <div className="row end">
        <a className="btn" href={'/api/files/' + file.id + '/download'} download>
          <Download />
          {t('download')}
        </a>
        {canOperate && file.kind === 'design' && (
          <Button
            variant="primary"
            onClick={() => {
              close()
              navigate('workspace/asset/' + file.id)
            }}
          >
            {t('openStudio')}
            <ArrowRight />
          </Button>
        )}
        {canOperate && file.kind === 'gcode' && (
          <Button
            variant="primary"
            disabled={!m.simulation}
            onClick={() =>
              void action(async () => {
                const job = await post<Job>('/jobs', { file: file.id })
                close()
                navigate('jobs/' + job.id)
              })
            }
          >
            {t('addQueue')}
            <ArrowRight />
          </Button>
        )}
      </div>
    </Modal>
  )
}

export default function Files() {
  const { t, language } = useLang()
  const {
    action,
    canOperate,
    notify,
    status: { catalogRevision },
  } = useApp()
  const [library, setLibrary] = useState<Library>()
  const [folder, setFolder] = useState('*')
  const [search, find] = useState('')
  const [sort, order] = useState('created')
  const [draft, setDraft] = useState<{
    action: string
    file?: Asset
    name: string
    folder: string
  }>()
  const [file, select] = useState<Asset>()
  const selectedId = location.hash.split('/')[2]
  useEffect(() => {
    if (selectedId && library) select(library.files.find((f) => f.id === selectedId))
  }, [library, selectedId])
  const [busy, uploading] = useState(false)
  const reload = useCallback(async () => setLibrary(await api('/files')), [])
  useEffect(() => {
    void action(reload)
  }, [action, reload, catalogRevision])
  const list = library?.files
    .filter(
      (f) =>
        (folder === '*' || f.folder === folder) &&
        f.name.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'size'
          ? b.size - a.size
          : b.created - a.created,
    )
  async function upload(files: File[]) {
    if (!canOperate || busy) return
    uploading(true)
    const errors: string[] = []
    try {
      for (const f of files) {
        const data = new FormData()
        data.append('file', f)
        data.append('folder', folder === '*' ? '' : folder)
        try {
          await post('/files', data)
        } catch (err) {
          errors.push(f.name + ' · ' + describe(err, t))
        }
      }
      await reload()
      notify(errors.length ? errors.join(' / ') : t('saved'), !!errors.length)
    } finally {
      uploading(false)
    }
  }
  async function save() {
    if (!draft) return
    if (draft.file)
      await api('/files/' + draft.file.id, 'PUT', {
        name: draft.name,
        folder: draft.folder,
        duplicate: draft.action === 'duplicate',
      })
    else {
      await post('/folders', { name: draft.name })
      setFolder(draft.name)
    }
    setDraft(undefined)
    await reload()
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
              accept=".gc,.gcode,.nc,.svg,.dxf,.bmp,.png,.jpg,.jpeg"
              multiple
              choose={(files) => void action(() => upload(files))}
            />
          </>
        )}
      </Header>
      <Panel>
        {canOperate && (
          <div
            className="drop"
            onDragOver={(e) => {
              e.preventDefault()
              e.currentTarget.classList.add('over')
            }}
            onDragLeave={(e) => e.currentTarget.classList.remove('over')}
            onDrop={(e) => {
              e.preventDefault()
              e.currentTarget.classList.remove('over')
              const items = Array.from(e.dataTransfer.files)
              void action(() => upload(items))
            }}
          >
            <Upload />
            <b>{t('drop')}</b>
            <small>
              {t('supportedFiles')} · {bytes(library?.maxFile)}
            </small>
          </div>
        )}
        <div className="row">
          <select
            value={folder}
            aria-label={t('folder')}
            onChange={(e) => setFolder(e.target.value)}
          >
            <option value="*">{t('allFolders')}</option>
            <option value="">{t('rootFolder')}</option>
            {library?.folders.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          {canOperate && folder && folder !== '*' && (
            <IconButton
              label={t('delete')}
              onClick={() => {
                if (confirm(t('confirmDelete', { name: folder })))
                  void action(async () => {
                    await api('/folders?name=' + encodeURIComponent(folder), 'DELETE')
                    setFolder('*')
                    await reload()
                  })
              }}
            >
              <Trash2 />
            </IconButton>
          )}
          <input
            type="search"
            value={search}
            aria-label={t('search')}
            placeholder={t('search')}
            onChange={(e) => find(e.target.value)}
          />
          <select aria-label={t('sort')} value={sort} onChange={(e) => order(e.target.value)}>
            {['created', 'name', 'size'].map((v) => (
              <option key={v} value={v}>
                {t(v)}
              </option>
            ))}
          </select>
        </div>
        {!list?.length && <p>{t(library ? 'empty' : 'loading')}</p>}
        {list?.map((item) => (
          <div key={item.id} className="list-item wrap">
            <Thumbnail item={item} />
            <div className="grow">
              <button className="link" onClick={() => select(item)}>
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
                          await api('/files/' + item.id, 'DELETE')
                          await reload()
                        })
                    }}
                  >
                    <Trash2 />
                  </IconButton>
                </>
              )}
              <Button onClick={() => select(item)}>
                {t(item.kind === 'gcode' ? 'preview' : 'details')}
              </Button>
            </div>
          </div>
        ))}
        {!!library && (
          <small>
            {t('disk')} · {bytes(library.usage)} / {bytes(library.quota)}
          </small>
        )}
      </Panel>
      {file && <FilePreview file={file} close={() => select(undefined)} />}
      {draft && (
        <Modal title={t(draft.action)} close={() => setDraft(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void action(save)
            }}
          >
            <Field label={t('name')}>
              <input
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
