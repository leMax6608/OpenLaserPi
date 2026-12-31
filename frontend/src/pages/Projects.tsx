import { useState } from 'react'
import { Tags, Copy, Download, Plus, Trash2, Upload, Pencil, PenTool } from 'lucide-react'
import { api, ApiError, post, download } from '../api/http'
import { ProjectLinks } from '../features/LibraryLinks'
import { importProject } from '../features/projectFile'
import type { Entry } from '../api/types'
import { useApp } from '../components/context'
import { useLang } from '../locales'
import {
  Button,
  Field,
  FileButton,
  Header,
  IconButton,
  Modal,
  Notice,
  Panel,
} from '../components/ui'
import { stamp } from '../utils/format'
import { ProjectShelf, useProjectList } from '../features/studio/ProjectShelf'
import { copiedName } from '../features/studio/projectList'
import { validStockText } from '../features/studio/materials'
import { draftShelf, localKey, type LocalInfo } from '../features/studio/drafts'
import { id } from '../features/studio/model'
import type { Design, Summary } from '../features/studio/model'
export default function Projects() {
  const { t, language } = useLang()
  const { action, canOperate, studio, user, notify, navigate } = useApp()
  const [shelf] = useState(() =>
    canOperate ? draftShelf(user.id, studio.last.current) : { items: [], blocked: false },
  )
  const [drafts, setDrafts] = useState(shelf.items)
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
      setDrafts((previous) => previous.filter((r) => r !== item))
      ask(undefined)
    } catch {
      notify(t('tabDraftFail'), true)
    }
  }
  const listing = useProjectList()
  const { rows, reload } = listing
  const [details, info] = useState<Summary>()
  const [editing, rename] = useState<{ row: Summary; name: string }>()
  const [saving, wait] = useState(false)
  const changed =
    !!editing &&
    !!rows &&
    rows.find((row) => row.id === editing.row.id)?.revision !== editing.row.revision
  async function get(row: Summary) {
    const value = await api<Entry<Design>>('/projects/' + row.id)
    if (value.revision !== row.revision) {
      reload()
      throw new ApiError('projectOlder', 409)
    }
    return value.data
  }
  async function updateName() {
    if (!editing || changed || saving || !validStockText(editing.name)) return
    const { row, name } = editing
    wait(true)
    const done = await action(async () => {
      const project = await get(row)
      await api('/projects/' + row.id + '?revision=' + row.revision, 'PUT', {
        ...project,
        name: name.trim(),
      })
      reload()
    }, t('saved'))
    wait(false)
    if (done) rename(undefined)
  }
  async function duplicate(row: Summary) {
    if (saving || !rows) return
    wait(true)
    await action(async () => {
      const project = await get(row)
      await post('/projects', { ...project, name: copiedName(row.name, rows) })
      reload()
    }, t('saved'))
    wait(false)
  }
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
                  await importProject(files[0])
                  reload()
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
      {shelf.blocked && !drafts.some((item) => item.volatile) && (
        <Notice>{t('tabDraftFail')}</Notice>
      )}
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
                  {item.volatile && (
                    <strong className="unsaved-draft">{t('draftAtRisk')} · </strong>
                  )}
                  {item.count === 1 ? t('quickScopeOne') : item.count + ' ' + t('objects')}
                  {item.penPoints && ' · ' + t('penInProgress', { count: item.penPoints })}
                  {item.updated ? ' · ' + stamp(item.updated, language) : ''}
                </small>
              </div>
              <div className="row">
                {!item.volatile && (
                  <IconButton
                    label={t('draftRemove') + ' · ' + (item.name || t('untitled'))}
                    onClick={() => ask(item)}
                  >
                    <Trash2 />
                  </IconButton>
                )}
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
          <ProjectShelf
            listing={listing}
            drafts={drafts}
            pick={navigate}
            controls={(r) => (
              <div className="project-actions">
                <IconButton label={t('projectLinks') + ' · ' + r.name} onClick={() => info(r)}>
                  <Tags />
                </IconButton>
                <IconButton
                  label={t('download') + ' · ' + r.name}
                  onClick={() =>
                    void action(async () =>
                      download(JSON.stringify(await get(r)), r.name + '.openlaserpi.json'),
                    )
                  }
                >
                  <Download />
                </IconButton>
                {canOperate && (
                  <>
                    <IconButton
                      label={t('projectRename') + ' · ' + r.name}
                      disabled={saving}
                      onClick={() => rename({ row: r, name: r.name })}
                    >
                      <Pencil />
                    </IconButton>
                    <IconButton
                      label={t('duplicate') + ' · ' + r.name}
                      disabled={saving}
                      onClick={() => void duplicate(r)}
                    >
                      <Copy />
                    </IconButton>
                    <IconButton
                      label={t('delete') + ' · ' + r.name}
                      disabled={saving}
                      onClick={() => {
                        if (confirm(t('confirmDelete', { name: r.name })))
                          void action(async () => {
                            await api(
                              '/studio/projects/' + r.id + '?revision=' + r.revision,
                              'DELETE',
                            )
                            if (!studio.last.current?.dirty) forget(localKey(user.id, r.id))
                            reload()
                          })
                      }}
                    >
                      <Trash2 />
                    </IconButton>
                  </>
                )}
              </div>
            )}
          />
        </Panel>
      )}
      {details && <ProjectLinks row={details} close={() => info(undefined)} reload={reload} />}
      {editing && (
        <Modal
          title={t('projectRename')}
          close={() => {
            if (!saving) rename(undefined)
          }}
        >
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault()
              void updateName()
            }}
          >
            <Field label={t('projectName')}>
              <input
                maxLength={96}
                data-dialog-focus="always"
                onFocus={(event) => event.currentTarget.select()}
                value={editing.name}
                disabled={saving || changed}
                aria-invalid={!validStockText(editing.name)}
                onChange={(event) => rename({ ...editing, name: event.target.value })}
              />
            </Field>
            {changed ? (
              <Notice tone="error" alert>
                {t('error.projectOlder')}
              </Notice>
            ) : (
              !validStockText(editing.name) && <Notice tone="error">{t('invalidName')}</Notice>
            )}
            <div className="row end">
              <Button disabled={saving} onClick={() => rename(undefined)}>
                {t('cancel')}
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={
                  saving ||
                  !rows ||
                  changed ||
                  !validStockText(editing.name) ||
                  editing.name.trim() === editing.row.name
                }
              >
                {t('save')}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
