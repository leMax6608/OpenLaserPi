import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import type { Asset } from '../../api/types'
import { Button, IconButton, Modal, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { Thumbnail, useFilePage } from '../fileLibrary'
import { maxBatch } from './arrangeFiles'
import { batchIssue } from './importSet'
import './gallery.css'

type Props = {
  available: boolean
  close: () => void
  insert: (files: Asset[]) => void
}

export function ArtworkGallery({ available, close, insert }: Props) {
  const { t, bytes } = useLang()
  const { library, list, page, show, pages, search, find, folder, setFolder, error, reload } =
    useFilePage(12, !available, true)
  const [picked, choose] = useState<Asset[]>([])
  const panel = useRef<HTMLDivElement>(null)
  const filter = search || folder !== '*'
  const changed = picked.some((p) => list?.some((i) => i.id === p.id && i.revision !== p.revision))
  const issue = changed ? 'galleryChanged' : picked.length > 1 ? batchIssue(picked) : null
  const allowed = available && !issue && !error && !!list
  function pageTo(value: number) {
    show(value)
    if (panel.current) panel.current.scrollTop = 0
  }
  function toggle(item: Asset) {
    if (picked.some((p) => p.id === item.id)) choose(picked.filter((p) => p.id !== item.id))
    else if (picked.length < maxBatch) choose([...picked, item])
  }
  return (
    <Modal title={t('studioFiles')} close={close} wide>
      <div className="art-gallery">
        <div className="art-search">
          <label>
            <Search aria-hidden="true" />
            <input
              type="search"
              data-dialog-focus="keyboard"
              maxLength={150}
              value={search}
              placeholder={t('search')}
              aria-label={t('search')}
              onChange={(e) => {
                find(e.target.value)
                pageTo(0)
              }}
            />
          </label>
          <select
            value={folder}
            aria-label={t('folder')}
            onChange={(e) => {
              setFolder(e.target.value)
              pageTo(0)
            }}
          >
            <option value="*">{t('allFolders')}</option>
            <option value="">{t('rootFolder')}</option>
            {library?.folders.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </div>
        {!available ? (
          <Notice alert>{t('galleryUnavailable')}</Notice>
        ) : error ? (
          <div className="row">
            <Notice tone="error" alert>
              {describe(error, t)}
            </Notice>
            <Button onClick={reload}>{t('retry')}</Button>
          </div>
        ) : (
          <>
            <small>{t('galleryHelp')}</small>
            <div className="art-items" ref={panel} aria-busy={!list}>
              {!list ? (
                <p role="status">{t('loading')}</p>
              ) : !list.length ? (
                <div className="stack">
                  <p role="status">{t(filter ? 'galleryNone' : 'galleryEmpty')}</p>
                  {filter && (
                    <Button
                      onClick={() => {
                        find('')
                        setFolder('*')
                        pageTo(0)
                      }}
                    >
                      {t('galleryClear')}
                    </Button>
                  )}
                </div>
              ) : (
                list.map((item) => {
                  const marked = picked.some((p) => p.id === item.id)
                  const unavailable = !marked && picked.length >= maxBatch
                  const location = item.folder || t('rootFolder')
                  return (
                    <div key={item.id} className={'art-tile' + (marked ? ' marked' : '')}>
                      <button
                        type="button"
                        disabled={unavailable}
                        aria-pressed={picked.length ? marked : undefined}
                        onClick={() => (picked.length ? toggle(item) : insert([item]))}
                      >
                        <Thumbnail item={item} />
                        <strong>{item.name}</strong>
                        <small>
                          {location} · {bytes(item.size)}
                        </small>
                      </button>
                      <label>
                        <input
                          type="checkbox"
                          checked={marked}
                          disabled={unavailable}
                          aria-label={t('galleryPick', { name: item.name, folder: location })}
                          onChange={() => toggle(item)}
                        />
                      </label>
                    </div>
                  )
                })
              )}
            </div>
            {list && library && (
              <div className="row art-pages">
                <small role="status" className="grow">
                  {t('fileCount', { total: library.total })}
                </small>
                {pages > 1 && (
                  <>
                    <IconButton
                      label={t('prevPage')}
                      disabled={!page}
                      onClick={() => pageTo(page - 1)}
                    >
                      <ChevronLeft />
                    </IconButton>
                    <small>{t('historyPage', { page: page + 1, total: pages })}</small>
                    <IconButton
                      label={t('nextPage')}
                      disabled={page + 1 >= pages}
                      onClick={() => pageTo(page + 1)}
                    >
                      <ChevronRight />
                    </IconButton>
                  </>
                )}
              </div>
            )}
          </>
        )}
        {!!picked.length && (
          <div className="art-picked" role="group" aria-label={t('gallerySelection')}>
            {picked.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-label={t('galleryRemove', { name: item.name })}
                onClick={() => toggle(item)}
              >
                <span>{item.name}</span>
                <X aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        {issue && (
          <Notice tone="error" alert>
            {t(issue)}
          </Notice>
        )}
        {picked.length === maxBatch && <small>{t('batchLimit')}</small>}
      </div>
      <div className="row art-foot">
        <Button onClick={close}>{t('cancel')}</Button>
        {!!picked.length && (
          <Button variant="primary" onClick={() => insert(picked)} disabled={!allowed}>
            {t(picked.length === 1 ? 'galleryInsertOne' : 'galleryInsert', {
              count: picked.length,
            })}
          </Button>
        )}
      </div>
    </Modal>
  )
}
