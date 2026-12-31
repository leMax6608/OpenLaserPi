import { useState, useEffect } from 'react'
import { FileCode2, Image } from 'lucide-react'
import { api } from '../api/http'
import { useLang } from '../locales'
import type { Asset, Library } from '../api/types'
import { useApp } from '../components/context'

// The manager and the Studio picker share pagination, catalog invalidation
// and debounced search. A changed filter never displays the previous page.
export function useFilePage(size: number, busy = false, onlyDesigns = false) {
  const {
    status: { catalogRevision, instance },
  } = useApp()
  const [library, setLibrary] = useState<Library>()
  const [folder, setFolder] = useState('*')
  const [search, find] = useState('')
  const [sort, order] = useState('created')
  const [kind, filter] = useState(onlyDesigns ? 'design' : '')
  const [page, show] = useState(0)
  const [version, refresh] = useState(0)
  const reload = () => {
    failed(undefined)
    refresh((n) => n + 1)
  }
  const params = new URLSearchParams({
    limit: String(size),
    offset: String(page * size),
    sort,
  })
  if (folder !== '*') params.set('folder', folder)
  if (search) params.set('search', search)
  if (onlyDesigns || kind) params.set('kind', onlyDesigns ? 'design' : kind)
  const query = '/files?' + params.toString()
  const [problem, failed] = useState<{ query: string; error: unknown }>()
  const [loaded, updated] = useState('')
  const list = loaded === query && problem?.query !== query ? library?.files : undefined
  const pages = Math.ceil((library?.total ?? 0) / size)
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
              show(Math.max(0, Math.ceil(data.total / size) - 1))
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
  }, [query, version, catalogRevision, instance, busy, search, page, folder, size])
  return {
    library,
    list,
    page,
    show,
    pages,
    search,
    find,
    sort,
    order,
    folder,
    setFolder,
    kind,
    filter,
    error: problem?.query === query ? problem.error : undefined,
    reload,
  }
}

export function UploadSpace({ library }: { library: Library }) {
  const { t, bytes } = useLang()
  const {
    admin,
    navigate,
    online,
    status: { host },
  } = useApp()
  const quota = Math.max(0, library.quota - library.usage)
  const reserve = library.uploadReserve
  const disk =
    host.free == null || reserve == null ? undefined : Math.max(0, host.free - reserve - 1)
  const remaining = disk == null ? quota : Math.min(disk, quota)
  const limit = disk == null ? 'spaceHostMissing' : disk < quota ? 'spaceHost' : 'spaceContent'
  if (!online) return null
  return (
    <div className="upload-space">
      <div className="row between">
        <strong>{t(limit, { size: bytes(remaining) })}</strong>
        <button className="link" onClick={() => navigate(admin ? 'system/storage' : 'projects')}>
          {t(admin ? 'storageOverview' : 'projects')}
        </button>
      </div>
      <small>
        {t('spaceFigures', {
          size: bytes(library.maxFile),
          quota: bytes(quota),
          disk: bytes(disk),
        })}
      </small>
      <small>{t('spaceDetails', { reserve: bytes(reserve) })}</small>
    </div>
  )
}

export function Thumbnail({ item }: { item: Asset }) {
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
