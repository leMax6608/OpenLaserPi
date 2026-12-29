import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, CheckCheck, Compass, FileCode2, PenTool, Repeat, Shapes } from 'lucide-react'
import { api, post } from '../api/http'
import type { Asset, Entry, Job } from '../api/types'
import { useApp } from '../components/context'
import { Button, Notice, Panel } from '../components/ui'
import { describe, useLang } from '../locales'
import { stamp } from '../utils/format'
import { libraryRoute } from './openFile'
import { exampleDesign } from './studio/example'
import { draftShelf } from './studio/drafts'
import type { Design, Summary } from './studio/model'
import { useJobReview } from './useJobReview'

interface Activity {
  jobs: Pick<Job, 'id' | 'name' | 'hash' | 'state' | 'created'>[]
  files: Pick<Asset, 'id' | 'kind' | 'name' | 'size' | 'created'>[]
  projects: Pick<Summary, 'id' | 'name' | 'updated'>[]
}

export function useRecent(enabled: boolean) {
  const {
    online,
    status: { machine, catalogRevision, instance },
  } = useApp()
  const [data, set] = useState<Activity>()
  const [error, fail] = useState<unknown>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!online || !enabled) return
    let current = true
    void api<Activity>('/me/recent').then(
      (result) => {
        if (current) {
          set(result)
          fail(undefined)
        }
      },
      (e) => {
        if (current) {
          set(undefined)
          fail(e)
        }
      },
    )
    return () => {
      current = false
    }
  }, [enabled, online, instance, machine.epoch, catalogRevision, attempt])
  return {
    items: enabled && online ? data : undefined,
    error: enabled && online && error,
    retry: () => retry((n) => n + 1),
  }
}

function PracticeShortcut() {
  const { action, navigate } = useApp()
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  function create() {
    if (busy) return
    setBusy(true)
    void action(async () => {
      const sample = await api<Design>('/studio/example')
      if (!mounted.current) return
      const result = await post<Entry<Design>>('/projects', exampleDesign(sample, t))
      if (mounted.current) navigate('workspace/' + result.id)
    }).finally(() => setBusy(false))
  }
  return (
    <div className="practice-start">
      <Compass />
      <div>
        <button className="link" disabled={busy} onClick={create}>
          {t('guideOpen')}
        </button>
        <small>{t('tryCompass')}</small>
      </div>
    </div>
  )
}

export function ContinueWork({ data }: { data?: Activity }) {
  const { t, language } = useLang()
  const {
    user,
    studio,
    navigate,
    status: { machine },
  } = useApp()
  const [{ items: drafts, blocked }] = useState(() => draftShelf(user.id, studio.last.current))
  // A local edit of a saved project opens the same Studio route. List it
  // once and signal that the tab still holds an unsaved change.
  const paths = new Set(drafts.map((draft) => draft.path))
  const projects = [
    ...drafts.map(({ name, path, penPoints, volatile }) => ({
      volatile,
      name,
      path,
      penPoints,
      updated: null,
    })),
    ...(data?.projects ?? [])
      .map(({ name, id, updated }) => ({
        name,
        path: 'workspace/' + id,
        penPoints: undefined,
        volatile: false,
        updated,
      }))
      .filter(({ path }) => !paths.has(path)),
  ].slice(0, 3)
  if (!projects.length)
    return data && machine.profileId === 'simulator' && machine.simulation ? (
      <PracticeShortcut />
    ) : null
  return (
    <section className="continue-work" aria-label={t('continueDesign')}>
      <div className="row between">
        <h3>{t('continueDesign')}</h3>
        <button className="link" onClick={() => navigate('projects')}>
          {t('projects')} <ArrowUpRight />
        </button>
      </div>
      {blocked && !drafts.some((item) => item.volatile) && <Notice>{t('tabDraftFail')}</Notice>}
      {projects.map(({ name, path, penPoints, updated, volatile }) => (
        <button key={path} className="design-return" onClick={() => navigate(path)}>
          {updated == null ? <PenTool /> : <Shapes />}
          <span>{name || t('untitled')}</span>
          <small className={volatile ? 'unsaved-draft' : undefined}>
            {volatile
              ? t('draftAtRisk')
              : penPoints
                ? t('penInProgress', { count: penPoints })
                : updated == null
                  ? t('localWork')
                  : stamp(updated, language)}
          </small>
        </button>
      ))}
    </section>
  )
}

export function Recent({ items, error, retry }: ReturnType<typeof useRecent>) {
  const { t, language, bytes } = useLang()
  const { navigate, canOperate } = useApp()
  const { ready, prepare, pending } = useJobReview()
  if (error)
    return (
      <Notice tone="error" alert>
        {describe(error, t)}{' '}
        <button className="link" onClick={retry}>
          {t('retry')}
        </button>
      </Notice>
    )
  if (!items || (!items.jobs.length && !items.files.length)) return null
  return (
    <div className="form-grid recent">
      <Panel
        title={t('recentJobs')}
        action={
          <Button variant="ghost" onClick={() => navigate('jobs')}>
            {t('jobs')}
            <ArrowUpRight />
          </Button>
        }
      >
        {items.jobs.map((j) => (
          <div className="list-item" key={j.id}>
            <div className="grow">
              <button className="link" onClick={() => navigate('jobs/' + j.id)}>
                {j.name}
              </button>
              <div className="row recent-state">
                <span className={'state ' + j.state}>
                  <i />
                  {t(j.state)}
                </span>
                <small>{stamp(j.created, language)}</small>
              </div>
            </div>
            {ready && (j.state === 'queued' || j.state === 'completed') && (
              <Button
                className="recent-review"
                title={t(j.state === 'queued' ? 'jobInfo' : 'prepareAgainHint')}
                aria-label={
                  t(j.state === 'queued' ? 'reviewQueued' : 'prepareAgain') + ' · ' + j.name
                }
                disabled={!!pending}
                onClick={() => prepare(j)}
              >
                {j.state === 'queued' ? <CheckCheck /> : <Repeat />}
                {t(
                  pending === j.id
                    ? 'loading'
                    : j.state === 'queued'
                      ? 'reviewQueued'
                      : 'prepareAgain',
                )}
              </Button>
            )}
          </div>
        ))}
        {!items.jobs.length && <p>{t('overviewEmptyJobs')}</p>}
      </Panel>
      <Panel
        title={t('recentFiles')}
        action={
          <Button variant="ghost" onClick={() => navigate('files')}>
            {t('files')}
            <ArrowUpRight />
          </Button>
        }
      >
        {items.files.map((file) => (
          <div className="list-item" key={file.id}>
            {file.kind === 'design' ? <Shapes /> : <FileCode2 />}
            <div className="grow">
              <button
                className="link"
                onClick={() => navigate(canOperate ? libraryRoute(file) : 'files/' + file.id)}
              >
                {file.name}
              </button>
              <small>
                {canOperate &&
                  t(file.kind === 'design' ? 'overviewDesign' : 'overviewCode') + ' · '}
                {stamp(file.created, language)}
              </small>
            </div>
            <small>{bytes(file.size)}</small>
          </div>
        ))}
        {!items.files.length && <p>{t('overviewEmptyFiles')}</p>}
      </Panel>
    </div>
  )
}
