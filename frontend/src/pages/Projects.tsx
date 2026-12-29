import { useState, useCallback, useEffect } from 'react'
import { Copy, Download, Plus, Trash2, Upload, Shapes, PenTool } from 'lucide-react'
import { api, post, jsonFile, loadJson } from '../api/http'
import type { Entry } from '../api/types'
import { useApp } from '../components/context'
import { useLang } from '../locales'
import { Button, FileButton, Header, IconButton, Modal, Notice, Panel } from '../components/ui'
import { stamp } from '../utils/format'
import { fitsSummary } from '../features/studio/target'
import { localDrafts, localKey, type LocalInfo } from '../features/studio/drafts'
import { id } from '../features/studio/model'
import type { Design, Summary } from '../features/studio/model'
export default function Projects() {
  const { t, language } = useLang()
  const {
    action,
    canOperate,
    studio,
    user,
    notify,
    navigate,
    status: { machine: m },
  } = useApp()
  const [drafts, setDrafts] = useState<LocalInfo[] | undefined>(() => {
    if (!canOperate) return []
    try {
      return localDrafts(sessionStorage, user.id)
    } catch {
      return
    }
  })
  const [discard, ask] = useState<LocalInfo>()
  function forget(stored: string) {
    if (studio.last.current?.stored === stored) {
      studio.last.current = null
      studio.remember('workspace')
    }
  }
  function removeDraft(item: LocalInfo) {
    try {
      sessionStorage.removeItem(item.stored)
      forget(item.stored)
      setDrafts((previous) => previous?.filter((r) => r !== item))
      ask(undefined)
    } catch {
      notify(t('tabDraftFail'), true)
    }
  }
  const [rows, list] = useState<Summary[]>()
  const [search, find] = useState('')
  const reload = useCallback(async () => list(await api('/projects')), [])
  useEffect(() => {
    void action(reload)
  }, [action, reload])
  const shown = rows?.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()))
  const get = async (id: string) => (await api<Entry<Design>>('/projects/' + id)).data
  return (
    <>
      <Header title={t('projects')} subtitle={t('projectHint')}>
        {canOperate && (
          <>
            <FileButton
              label={
                <>
                  <Upload />
                  {t('import')}
                </>
              }
              accept=".json"
              choose={(files) =>
                void action(async () => {
                  await post('/projects', await loadJson(files[0]))
                  await reload()
                }, t('saved'))
              }
            />
            <Button variant="primary" onClick={() => navigate('workspace/new/' + id())}>
              <Plus />
              {t('newProject')}
            </Button>
          </>
        )}
      </Header>
      {canOperate && !drafts && <Notice>{t('tabDraftFail')}</Notice>}
      {canOperate && !!drafts?.length && (
        <Panel title={t('tabDrafts')}>
          <small>{t('tabDraftHelp')}</small>
          {drafts.map((item) => (
            <div key={item.stored} className="row between">
              <div className="grow">
                <button type="button" className="link" onClick={() => navigate(item.path)}>
                  {item.name || t('untitled')}
                </button>
                <small>
                  {item.count === 1 ? t('quickScopeOne') : item.count + ' ' + t('objects')}
                  {item.updated ? ' · ' + stamp(item.updated, language) : ''}
                </small>
              </div>
              <div className="row">
                <IconButton
                  label={t('draftRemove') + ' · ' + (item.name || t('untitled'))}
                  onClick={() => ask(item)}
                >
                  <Trash2 />
                </IconButton>
                <Button onClick={() => navigate(item.path)}>
                  <PenTool />
                  {t('draftContinue')}
                </Button>
              </div>
            </div>
          ))}
        </Panel>
      )}
      {discard && (
        <Modal title={t('draftRemove')} close={() => ask(undefined)}>
          <p>{t('draftAsk', { name: discard.name || t('untitled') })}</p>
          <div className="row end">
            <Button onClick={() => ask(undefined)}>{t('cancel')}</Button>
            <Button variant="danger" onClick={() => removeDraft(discard)}>
              {t('draftRemove')}
            </Button>
          </div>
        </Modal>
      )}
      {(!drafts?.length || rows?.length !== 0) && (
        <Panel title={drafts?.length ? t('savedProjects') : undefined}>
          <input
            type="search"
            value={search}
            aria-label={t('search')}
            placeholder={t('search')}
            onChange={(e) => find(e.target.value)}
          />
          {!shown ? (
            <p>{t('loading')}</p>
          ) : !shown.length ? (
            <div className="blank">
              <Shapes />
              {t('empty')}
            </div>
          ) : (
            shown.map((r) => (
              <div key={r.id} className="library-line">
                <div className="row">
                  <Shapes />
                  <div className="grow">
                    <button className="link" onClick={() => navigate('workspace/' + r.id)}>
                      {r.name}
                    </button>
                    <small>{stamp(r.updated, language)}</small>
                  </div>
                </div>
                <div>
                  {r.objects} {t(r.objects === 1 ? 'object' : 'objects')} · {r.layers}{' '}
                  {t(r.layers === 1 ? 'layer' : 'layers')}
                  <small className={!fitsSummary(r, m) ? 'caution' : ''}>
                    {fitsSummary(r, m)
                      ? m.profile.name
                      : r.machineId === m.profileId
                        ? t('transferOld')
                        : t('incompatible')}
                  </small>
                </div>
                <div className="row">
                  <IconButton
                    label={t('download')}
                    onClick={() =>
                      void action(async () => jsonFile(await get(r.id), r.name + '.openlaserpi'))
                    }
                  >
                    <Download />
                  </IconButton>
                  {canOperate && (
                    <>
                      <IconButton
                        label={t('duplicate')}
                        onClick={() =>
                          void action(async () => {
                            await post('/projects', {
                              ...(await get(r.id)),
                              name: r.name.slice(0, 90) + ' (2)',
                            })
                            await reload()
                          }, t('saved'))
                        }
                      >
                        <Copy />
                      </IconButton>
                      <IconButton
                        label={t('delete')}
                        onClick={() => {
                          if (confirm(t('confirmDelete', { name: r.name })))
                            void action(async () => {
                              await api(
                                '/studio/projects/' + r.id + '?revision=' + r.revision,
                                'DELETE',
                              )
                              if (!studio.last.current?.dirty) forget(localKey(user.id, r.id))
                              await reload()
                            })
                        }}
                      >
                        <Trash2 />
                      </IconButton>
                    </>
                  )}
                  <Button onClick={() => navigate('workspace/' + r.id)}>{t('open')}</Button>
                </div>
              </div>
            ))
          )}
        </Panel>
      )}
    </>
  )
}
