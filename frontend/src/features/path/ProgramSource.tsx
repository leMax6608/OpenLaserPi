import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  FileSearch,
  Search,
} from 'lucide-react'
import { api, ApiError } from '../../api/http'
import { Button, IconButton, Modal, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import './source.css'

export interface SourceRecord {
  kind: 'files' | 'jobs'
  record: { id: string; name: string; hash: string }
}
interface Window {
  hash: string
  first: number
  line: number
  total: number
  lines: string[]
  hits: number
  match: number
  wrapped: boolean
}
interface Query {
  line: number
  mode: 'seek' | 'find' | 'next' | 'previous'
  text: string
}

export function ProgramSource({ source, line }: { source: SourceRecord; line?: number | null }) {
  const [start, open] = useState(0)
  const { t } = useLang()
  return (
    <>
      <Button onClick={() => open(line ?? 1)}>
        <FileSearch />
        {line ? t('pathToggleSource', { n: line }) : t('sourceOpen')}
      </Button>
      {!!start &&
        createPortal(
          <Browser
            key={source.record.hash}
            source={source}
            initial={start}
            close={() => open(0)}
          />,
          document.body,
        )}
    </>
  )
}

function Highlight({ text, needle }: { text: string; needle: string }) {
  const at = needle ? text.toUpperCase().indexOf(needle.toUpperCase()) : -1
  if (at < 0) return <>{text || '\u00a0'}</>
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  )
}

function Browser({
  source,
  initial,
  close,
}: {
  source: SourceRecord
  initial: number
  close: () => void
}) {
  const { t } = useLang()
  const {
    kind,
    record: { id, hash, name },
  } = source
  const [query, send] = useState<Query>({ line: initial, mode: 'seek', text: '' })
  const [search, edit] = useState('')
  const [target, enter] = useState(String(initial))
  const [loaded, set] = useState<{ query: Query; view?: Window; error?: unknown }>()
  const [wrap, soft] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const view = loaded?.query === query ? loaded.view : undefined
  const error = loaded?.query === query ? loaded.error : undefined
  const ready = !!view
  const searching = !!query.text
  const valid = /^[\x20-\x7E\t]{1,80}$/.test(search) && !!search.trim()
  const line = /^\d{1,6}$/.test(target) ? Number(target) : 0
  useEffect(() => {
    const request = new AbortController()
    void api<Window>(
      '/source/' + kind + '/' + id,
      'POST',
      { hash, ...query },
      AbortSignal.any([request.signal, AbortSignal.timeout(60000)]),
    )
      .then((data) => {
        if (request.signal.aborted) return
        if (data.hash !== hash) throw new ApiError('conflict')
        enter(String(data.line))
        set({ query, view: data })
      })
      .catch((e) => {
        if (!request.signal.aborted) set({ query, error: e })
      })
    return () => request.abort()
  }, [kind, id, hash, query])
  useEffect(() => {
    if (!view || !panel.current) return
    const focus = panel.current.querySelector<HTMLElement>('[aria-current="true"]')
    panel.current.scrollLeft = 0
    const hit = focus?.querySelector('mark') ?? focus
    hit?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [view, wrap])

  const seek = (number: number) => send({ line: number, mode: 'seek', text: '' })
  const find = (mode: 'find' | 'next' | 'previous') => {
    if (!view || !valid) return
    send({ mode: search === query.text ? mode : 'find', line: view.line, text: search })
  }
  return (
    <Modal title={t('sourceTitle', { name })} wide close={close}>
      <small>{t('sourceContext')}</small>
      <div className="source-tools">
        <form
          className="source-search"
          onSubmit={(event) => {
            event.preventDefault()
            find('next')
          }}
        >
          <input
            aria-label={t('sourceSearch')}
            type="search"
            maxLength={80}
            placeholder={t('search')}
            title={t('sourcePlain')}
            spellCheck={false}
            autoComplete="off"
            value={search}
            onChange={(event) => edit(event.currentTarget.value)}
          />
          <IconButton
            label={t('sourceFind')}
            disabled={!ready || !valid}
            onClick={() => find('find')}
          >
            <Search />
          </IconButton>
          <IconButton
            label={t('sourcePrev')}
            onClick={() => find('previous')}
            disabled={!ready || !valid || query.text !== search || !view?.hits}
          >
            <ArrowUp />
          </IconButton>
          <IconButton
            label={t('sourceNext')}
            onClick={() => find('next')}
            disabled={!ready || !valid || query.text !== search || !view?.hits}
          >
            <ArrowDown />
          </IconButton>
        </form>
        <form
          className="source-go"
          onSubmit={(event) => {
            event.preventDefault()
            if (view && line > 0 && line <= view.total) seek(line)
          }}
        >
          <label className="source-target">
            <span>{t('sourceField')}</span>
            <input
              aria-label={t('sourceField')}
              inputMode="numeric"
              maxLength={6}
              value={target}
              onChange={(e) => enter(e.currentTarget.value)}
            />
          </label>
          <IconButton
            label={t('sourceGo')}
            type="submit"
            disabled={!view || line < 1 || line > view.total}
          >
            <CornerDownLeft />
          </IconButton>
        </form>
      </div>
      {!!search && !valid && <small role="alert">{t('sourcePlain')}</small>}
      {view && target !== '' && (line < 1 || line > view.total) && (
        <small role="alert">{t('error.sourceLine')}</small>
      )}
      {error ? (
        <Notice tone="error" alert>
          {describe(error, t)} <Button onClick={() => seek(1)}>{t('retry')}</Button>
        </Notice>
      ) : !view ? (
        <p role="status">{t('loading')}</p>
      ) : (
        <>
          <div className="row between small-gap" role="status">
            <b>{t('sourceFocus', { n: view.line, total: view.total })}</b>
            {searching && search === query.text && (
              <small>
                {view.hits
                  ? t('sourceHits', { i: view.match, total: view.hits })
                  : t('sourceNoHits')}
                {view.wrapped ? ' · ' + t('sourceWrap') : ''}
              </small>
            )}
          </div>
          <div
            ref={panel}
            tabIndex={0}
            role="region"
            aria-label={t('sourceBody')}
            className={'source-code' + (wrap ? ' source-wrap' : '')}
          >
            {view.lines.map((value, i) => {
              const n = i + view.first
              return (
                <div key={n} aria-current={n === view.line ? 'true' : undefined}>
                  <span>{n}</span>
                  <code>
                    <Highlight text={value} needle={query.text} />
                  </code>
                </div>
              )
            })}
          </div>
          <div className="row between small-gap">
            <label className="check">
              <input
                type="checkbox"
                checked={wrap}
                onChange={(e) => soft(e.currentTarget.checked)}
              />
              {t('sourceBreak')}
            </label>
            <div className="row small-gap">
              <IconButton
                label={t('sourceBack')}
                disabled={view.first === 1}
                onClick={() =>
                  seek(Math.max(1, view.first - 1 - Math.floor(view.lines.length / 2)))
                }
              >
                <ChevronLeft />
              </IconButton>
              <IconButton
                label={t('sourceMore')}
                disabled={view.first + view.lines.length > view.total}
                onClick={() =>
                  seek(
                    Math.min(
                      view.total,
                      view.first + view.lines.length + Math.floor(view.lines.length / 2),
                    ),
                  )
                }
              >
                <ChevronRight />
              </IconButton>
            </div>
          </div>
          <small className="source-hash">SHA-256 · {hash}</small>
        </>
      )}
    </Modal>
  )
}
