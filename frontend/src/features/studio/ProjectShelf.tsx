import { searchKey } from '../../utils/search'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  ImageOff,
  Pin,
  Image,
  PenLine,
  Plus,
  Search,
  Shapes,
} from 'lucide-react'
import { api } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, IconButton, Modal, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { stamp } from '../../utils/format'
import { localDrafts, localKey, type LocalInfo } from './drafts'
import { id, type Summary } from './model'
import { fitsSummary } from './target'
import { projectPage } from './projectList'
import './projects.css'

export function useProjectList() {
  const {
    online,
    status: { instance, catalogRevision },
  } = useApp()
  const [records, set] = useState<{ rows: Summary[]; instance: string }>()
  const [error, fail] = useState<unknown>()
  const [attempt, request] = useState(0)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    void api<Summary[]>('/projects', 'GET', undefined, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        set({ rows, instance })
        fail(undefined)
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e)
      })
    return () => controller.abort()
  }, [online, instance, catalogRevision, attempt])
  return {
    rows: online && !error && records?.instance === instance ? records.rows : undefined,
    error,
    reload: () => {
      fail(undefined)
      request((n) => n + 1)
    },
  }
}

function ProjectThumbnail({ row }: { row: Summary }) {
  const { t } = useLang()
  const [failed, set] = useState(false)
  const [loaded, ready] = useState(false)
  if (!row.objects || failed)
    return (
      <span className="project-empty-art">
        {failed ? <ImageOff /> : <Shapes />}
        {t(failed ? 'projectNoArt' : 'projectEmptyArt')}
      </span>
    )
  return (
    <>
      {!loaded && (
        <span className="project-empty-art project-art-loading">
          <Image aria-hidden />
          {t('projectLoading')}
        </span>
      )}
      <img
        alt=""
        onLoad={() => ready(true)}
        width={216}
        height={144}
        loading="lazy"
        decoding="async"
        src={'/api/projects/' + encodeURIComponent(row.id) + '/thumbnail?revision=' + row.revision}
        onError={() => set(true)}
      />
    </>
  )
}

type Props = {
  listing: ReturnType<typeof useProjectList>
  drafts?: LocalInfo[]
  active?: string
  controls?: (row: Summary) => ReactNode
  pick: (path: string) => void
}

export function ProjectShelf({ listing, drafts, active, controls, pick }: Props) {
  const { t, language } = useLang()
  const {
    user,
    online,
    status: { machine: m, instance },
  } = useApp()
  const { rows, error, reload } = listing
  const [query, search] = useState('')
  const [tag, tagged] = useState('')
  const [compatible, filter] = useState(false)
  const [alphabetic, order] = useState(false)
  const [requested, choose] = useState(0)
  const viewport = useRef<HTMLDivElement>(null)
  const local = new Set(drafts?.map((item) => item.stored))
  const available = rows ?? []
  const tags = Array.from(
    new Map(
      available.flatMap((row) => row.tags ?? []).map((name) => [searchKey(name), name]),
    ).values(),
  ).sort((a, b) => a.localeCompare(b, language))
  const { page, pages, items } = projectPage(
    available,
    m,
    language,
    query,
    compatible,
    alphabetic,
    requested,
    tag,
  )
  const compact = !controls
  const recent =
    compact && !tag
      ? drafts?.filter(
          (item) =>
            item.stored !== active && searchKey(item.name).includes(searchKey(query.trim())),
        )
      : undefined
  function pageTo(value: number, focus = false) {
    choose(value)
    const panel = viewport.current
    if (!panel) return
    if (compact) panel.scrollTop = 0
    else if (focus) panel.scrollIntoView({ block: 'start' })
    if (focus) panel.focus({ preventScroll: true })
  }
  return (
    <section
      className={'project-shelf' + (compact ? ' compact-shelf' : '')}
      aria-label={t('savedProjects')}
    >
      <div className="project-filters">
        <label className="project-find">
          <Search aria-hidden />
          <input
            type="search"
            data-dialog-focus={compact ? 'keyboard' : undefined}
            onKeyDown={(e) => {
              if (
                e.nativeEvent.isComposing ||
                e.repeat ||
                e.altKey ||
                e.ctrlKey ||
                e.metaKey ||
                e.shiftKey
              )
                return
              if (e.key === 'ArrowDown') {
                const first = viewport.current?.querySelector<HTMLButtonElement>(
                  '.project-recent button, .project-tile button:enabled',
                )
                if (first) {
                  e.preventDefault()
                  first.focus()
                }
              }
              if (e.key === 'Enter' && query.trim()) {
                const target = items[0]
                if (
                  rows &&
                  !recent?.length &&
                  items.length === 1 &&
                  pages === 1 &&
                  localKey(user.id, target.id) !== active
                ) {
                  e.preventDefault()
                  pick('workspace/' + target.id)
                } else if (rows && !items.length && recent?.length === 1) {
                  e.preventDefault()
                  pick(recent[0].path)
                }
              }
            }}
            maxLength={96}
            value={query}
            aria-label={t('search')}
            placeholder={t('projectSearch')}
            onChange={(event) => {
              search(event.target.value)
              pageTo(0)
            }}
          />
        </label>
        <select
          aria-label={t('sort')}
          value={alphabetic ? 'name' : 'updated'}
          onChange={(e) => {
            order(e.target.value === 'name')
            pageTo(0)
          }}
        >
          <option value="updated">{t('projectNewest')}</option>
          <option value="name">{t('projectNames')}</option>
        </select>
        {(tag || !!tags.length) && (
          <select
            value={tag}
            aria-label={t('projectTags')}
            onChange={(event) => {
              tagged(event.target.value)
              pageTo(0)
            }}
          >
            <option value="">{t('projectTagsAll')}</option>
            {tag && !tags.includes(tag) && <option>{tag}</option>}
            {tags.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        )}
        {(compatible || available.some((row) => !fitsSummary(row, m))) && (
          <label className="project-fits">
            <input
              type="checkbox"
              checked={compatible}
              onChange={(e) => {
                filter(e.target.checked)
                pageTo(0)
              }}
            />
            {t('projectFits')}
          </label>
        )}
      </div>
      <div ref={viewport} className="project-picks" tabIndex={-1}>
        {!!recent?.length && (
          <div className="project-recent">
            <strong>{t('tabDrafts')}</strong>
            {recent.map((item) => (
              <Button key={item.stored} onClick={() => pick(item.path)}>
                <PenLine />
                {item.name || t('untitled')}
                {item.penPoints && <small>{t('penInProgress', { count: item.penPoints })}</small>}
              </Button>
            ))}
          </div>
        )}
        {!online ? (
          <Notice alert>{t('error.offline')}</Notice>
        ) : error ? (
          <div className="row">
            <Notice tone="error" alert>
              {describe(error, t)}
            </Notice>
            <Button onClick={reload}>{t('retry')}</Button>
          </div>
        ) : !rows ? (
          <p role="status">{t('loading')}</p>
        ) : !items.length ? (
          <div className="project-empty" role="status">
            <Shapes />
            <span>{t(rows.length ? 'projectNone' : 'projectEmpty')}</span>
            {!!rows.length && (
              <Button
                onClick={() => {
                  search('')
                  filter(false)
                  tagged('')
                  pageTo(0)
                }}
              >
                {t('projectSeeAll')}
              </Button>
            )}
          </div>
        ) : (
          <div className="project-grid">
            {items.map((row) => {
              const stored = localKey(user.id, row.id)
              const open = active === stored
              const draft = local.has(stored)
              const fits = fitsSummary(row, m)
              return (
                <article key={row.id} aria-label={t('projectSavedName', { name: row.name })}>
                  <div className="project-tile">
                    <div className="project-cover">
                      <ProjectThumbnail key={instance + ':' + row.revision} row={row} />
                    </div>
                    <button
                      type="button"
                      disabled={open}
                      aria-current={open ? 'page' : undefined}
                      aria-describedby={'summary-' + row.id}
                      onClick={() => pick('workspace/' + row.id)}
                    >
                      {row.name}
                    </button>
                    <span className="project-meta" id={'summary-' + row.id}>
                      {row.pinned && (
                        <small className="project-current">
                          <Pin size={13} aria-hidden /> {t('projectPinned')}
                        </small>
                      )}
                      {!!row.tags?.length && (
                        <small className="project-tags">{row.tags.join(' · ')}</small>
                      )}
                      {open ? (
                        <small className="project-current">{t('projectHere')}</small>
                      ) : draft ? (
                        <small className="project-current">{t('projectEditedHere')}</small>
                      ) : (
                        <small>{stamp(row.updated, language)}</small>
                      )}
                      {!fits ? (
                        <small className="caution">
                          {t(row.machineId === m.profileId ? 'transferOld' : 'projectProfileOther')}
                        </small>
                      ) : (
                        !compact && (
                          <small>
                            {row.objects} {t(row.objects === 1 ? 'object' : 'objects')} ·{' '}
                            {row.layers} {t(row.layers === 1 ? 'layer' : 'layers')}
                          </small>
                        )
                      )}
                    </span>
                  </div>
                  {controls?.(row)}
                </article>
              )
            })}
          </div>
        )}
      </div>
      {pages > 1 && (
        <div className="row project-turn">
          <IconButton label={t('prevPage')} disabled={!page} onClick={() => pageTo(page - 1, true)}>
            <ChevronLeft />
          </IconButton>
          <small aria-live="polite">{t('historyPage', { page: page + 1, total: pages })}</small>
          <IconButton
            label={t('nextPage')}
            disabled={page + 1 >= pages}
            onClick={() => pageTo(page + 1, true)}
          >
            <ChevronRight />
          </IconButton>
        </div>
      )}
    </section>
  )
}

export function ProjectPicker({
  exportProject,
  active,
  dirty,
  close,
  pick,
}: {
  exportProject?: () => void
  active: string
  dirty: boolean
  close: () => void
  pick: (path: string) => void
}) {
  const { t } = useLang()
  const { user, canOperate } = useApp()
  const listing = useProjectList()
  const [drafts] = useState(() => {
    if (!canOperate) return []
    try {
      return localDrafts(sessionStorage, user.id)
    } catch {
      return undefined
    }
  })
  return (
    <Modal title={t('openProject')} close={close} wide>
      <div className="project-picker">
        {!drafts && <Notice>{t('tabDraftFail')}</Notice>}
        {dirty && (
          <div className="row between">
            <small className="grow">{t('projectSearchHelp')}</small>
            {exportProject && (
              <Button variant="ghost" onClick={exportProject}>
                <Download />
                {t('guideDownload')}
              </Button>
            )}
          </div>
        )}
        <ProjectShelf listing={listing} drafts={drafts} active={active} pick={pick} />
        <div className="row between project-footer">
          <Button onClick={() => pick('projects')}>
            <FolderOpen />
            {t('projectManage')}
          </Button>
          {canOperate && (
            <Button variant="primary" onClick={() => pick('workspace/new/' + id())}>
              <Plus />
              {t('newProject')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
