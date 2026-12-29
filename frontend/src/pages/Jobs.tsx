import { useReviewWindow } from '../features/useReviewWindow'
import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  CheckCheck,
  Download,
  FilePlus2,
  PenTool,
  Frame,
  Play,
  RefreshCw,
  Copy,
  Repeat,
  Trash2,
} from 'lucide-react'
import { ProgramSource } from '../features/path/ProgramSource'
import { ControllerIncident } from '../features/usb/ControllerIncident'
import { useJobReview, canRepeat } from '../features/useJobReview'
import { readyForWork } from '../features/usb/review'
import { inspectJob, traceFrame, type Checked } from '../features/preparation'
import { useFrameReview } from '../features/useFrameReview'
import { JobProcesses } from '../features/JobProcesses'
import { PinnedReview, ProgramInfo } from '../features/ProgramInfo'
import type { Design } from '../features/studio/model'
import type { Entry, Job, JobDetails, JobsList, Preview } from '../api/types'
import { api, post, jsonFile, ApiError } from '../api/http'
import { useApp } from '../components/context'
import { Button, Header, KeyValue, Notice, Panel } from '../components/ui'
import { JobReadout } from '../components/Status'
import { JobFacts } from '../components/JobFacts'
import { Toolpath, PreviewSummary } from '../components/Toolpath'
import { describe, useLang } from '../locales'
import { duration, stamp } from '../utils/format'

function JobView({ id }: { id: string }) {
  const { t, language } = useLang()
  const {
    online,
    status: { machine: m, time, instance, catalogRevision },
    action,
    navigate,
    canOperate,
    control,
    prepared,
    studio,
  } = useApp()
  const initial = prepared?.id === id ? prepared : undefined
  const [item, show] = useState<JobDetails>()
  const [error, setError] = useState<unknown>(initial?.error)
  const [proof, approve] = useState<Checked | undefined>(initial?.proof)
  const [archived, render] = useState<Preview>()
  const [present, agree] = useState(false)
  const beginReview = useReviewWindow(agree)
  const [saving, working] = useState(false)
  const { prepare, pending, ready } = useJobReview()
  const checked = useCallback((result: Checked) => {
    agree(false)
    approve(result)
    setError(undefined)
    show((prev) => (prev ? { ...prev, total: result.preview.total, error: null } : prev))
  }, [])
  const { track, step } = useFrameReview(id, initial?.frame, item, ready, checked, setError)
  const framing = step === 'running' || step === 'inspect'
  const busy = saving || !!pending || framing
  const route = '/jobs/' + id
  const active = m.job?.id === id
  const stale = !online && (active || ['running', 'paused', 'aborting'].includes(item?.state ?? ''))
  const queued = item?.state === 'queued'
  const allowReview = ready
  const valid =
    proof &&
    (!initial || initial.hash === item?.hash) &&
    proof.epoch === m.epoch &&
    proof.instance === instance &&
    proof.expires > time &&
    online &&
    queued &&
    allowReview
  const preview = queued ? (valid ? proof.preview : undefined) : archived
  useEffect(() => {
    if (!online) {
      approve(undefined)
      agree(false)
    }
  }, [online])
  useEffect(() => {
    let alive = true
    void api<JobDetails>(route + '?includeDesign=false')
      .then((data) => {
        if (!alive) return
        show(data)
        if (data.state !== 'queued')
          void api<Preview>(route + '/preview')
            .then((p) => {
              if (alive) render(p)
            })
            .catch((e) => {
              if (alive) setError(e)
            })
      })
      .catch((e) => {
        if (alive) setError(e)
      })
    return () => {
      alive = false
    }
  }, [route, m.epoch, instance, catalogRevision])
  async function send(command: 'preflight' | 'frame' | 'start') {
    const current = beginReview()
    if (busy || !current()) return
    working(true)
    setError(undefined)
    try {
      if (command === 'preflight') {
        agree(false)
        approve(undefined)
        render(undefined)
        track(undefined)
        const result = await inspectJob(id, { epoch: m.epoch, instance })
        if (current()) checked(result)
      } else if (valid && (m.simulation ? present : !!m.usb?.owned)) {
        agree(false)
        track(command === 'frame' ? traceFrame(proof, item.hash) : undefined)
        if (!m.simulation) {
          control(command, { job: id, hash: item.hash, approval: proof.approval })
          return
        }
        approve(undefined)
        await post(route + '/' + command, { approval: proof.approval, present })
      }
    } catch (e) {
      track(undefined)
      setError(e)
      approve(undefined)
    } finally {
      working(false)
    }
  }
  return (
    <>
      <Header title={item?.name ?? t('jobs')}>
        <Button onClick={() => navigate('jobs')}>
          <ArrowLeft />
          {t('jobs')}
        </Button>
        {initial?.fromStudio && item?.hash === initial.hash && canOperate && (
          <Button onClick={() => navigate(studio.path)}>
            <PenTool />
            {t('studioReturn')}
          </Button>
        )}
        {item && (
          <a className="btn" href={'/api' + route + '/download'} download>
            <Download />
            {t('gcode')}
          </a>
        )}
      </Header>
      {!!error && (
        <Notice tone="error" alert>
          {describe(error, t)}
        </Notice>
      )}
      {item && (
        <div className="two-col">
          <div className="stack">
            {canOperate && !active && canRepeat(item) && (
              <div className="row repeat-actions">
                {ready && (
                  <Button
                    variant="primary"
                    title={t('prepareAgainHint')}
                    disabled={busy}
                    onClick={() => prepare(item)}
                  >
                    <Repeat />
                    {t(pending ? 'loading' : 'prepareAgain')}
                  </Button>
                )}
                <Button disabled={busy || !online} onClick={() => prepare(item, false)}>
                  <FilePlus2 />
                  {t('repeat')}
                </Button>
              </div>
            )}
            {queued && canOperate && (
              <Panel
                className="job-preflight"
                title={
                  valid ? (
                    <span className="review-ok" role="status">
                      <CheckCheck aria-hidden="true" />
                      {t(proof.afterFrame ? 'frameRechecked' : 'approved')}
                    </span>
                  ) : (
                    t('preflight')
                  )
                }
                action={
                  valid && (
                    <small role="timer" title={stamp(proof.expires, language)}>
                      {t('reviewClock', {
                        clock: duration(Math.max(0, proof.expires - time)).slice(3),
                      })}
                    </small>
                  )
                }
              >
                {initial?.reused && initial.hash === item.hash && (
                  <small>{t('queuedAgainChecked')}</small>
                )}
                {item.metadata.repeat && (
                  <div className="row between">
                    <small>{t('repeatStart')}</small>
                    <button
                      className="link"
                      onClick={() => navigate('jobs/' + item.metadata.repeat)}
                    >
                      {t('repeatSource')}
                    </button>
                  </div>
                )}
                {framing ? (
                  <div role="status" className="stack">
                    <div className="row">
                      <Frame aria-hidden="true" />
                      <strong>{t(step === 'inspect' ? 'frameInspecting' : 'frameRunning')}</strong>
                      {step === 'running' && m.job && <span>{duration(m.job.elapsed)}</span>}
                    </div>
                    {step === 'running' && m.simulation && m.job && (
                      <progress
                        aria-label={t(m.simulation ? 'frame' : 'reviewFrame')}
                        value={m.job.executed}
                        max={m.job.total}
                      />
                    )}
                    <small>{t('frameQueued')}</small>
                  </div>
                ) : valid ? (
                  <>
                    <JobFacts report={proof.preview} profile={item.profile.data} />
                    {m.usb?.sessionSeconds != null &&
                      proof.preview.seconds >= m.usb.sessionSeconds && (
                        <Notice tone="error" alert>
                          {t('usbJobTooLong')}
                        </Notice>
                      )}
                    {proof.preview.program?.header && <Notice>{t('programUntrusted')}</Notice>}
                    {proof.preview.program?.startDependent && (
                      <Notice>{t('programDepends')}</Notice>
                    )}
                    {m.simulation ? (
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={present}
                          onChange={(e) => agree(e.target.checked)}
                        />
                        {t('approveInfo')}
                      </label>
                    ) : (
                      <small>{t('reviewLocalNext')}</small>
                    )}
                    <div className="row preflight-actions">
                      <Button
                        variant="primary"
                        disabled={
                          (m.simulation && !present) ||
                          busy ||
                          (m.usb?.stage === 'motion' && !!proof.preview.markBounds)
                        }
                        onClick={() => void action(() => send('start'))}
                      >
                        <Play />
                        {t(m.simulation ? 'startSimulation' : 'reviewStart')}
                      </Button>
                      <Button
                        disabled={(m.simulation && !present) || busy}
                        title={t(m.simulation ? 'frameInfo' : 'reviewLocalNext')}
                        onClick={() => void action(() => send('frame'))}
                      >
                        <Frame />
                        {t(m.simulation ? 'frame' : 'reviewFrame')}
                      </Button>
                    </div>
                    {m.usb?.stage === 'motion' && proof.preview.markBounds && (
                      <Notice>{t('error.motionOnly')}</Notice>
                    )}
                    {!proof.afterFrame && (
                      <small>{t(proof.canRecheck ? 'frameNext' : 'revalidate')}</small>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      {t(
                        !online
                          ? 'offline'
                          : step === 'manual'
                            ? 'frameManual'
                            : m.usb?.active && !m.usb.owned
                              ? 'usbOtherOwner'
                              : readyForWork(m)
                                ? 'jobInfo'
                                : m.simulation
                                  ? 'needIdle'
                                  : 'usbPrepare',
                      )}
                    </p>
                    <div className="row">
                      <Button
                        variant="primary"
                        disabled={busy || !online || !allowReview}
                        onClick={() => void action(() => send('preflight'))}
                      >
                        <CheckCheck />
                        {t(busy ? 'loading' : 'preflight')}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          void action(async () => {
                            await api(route, 'DELETE')
                            navigate('jobs')
                          })
                        }
                      >
                        <Trash2 />
                        {t('removeQueue')}
                      </Button>
                    </div>
                  </>
                )}
              </Panel>
            )}
            {active && online && (
              <Panel title={t('activeJob')}>
                <JobReadout />
              </Panel>
            )}
            {preview && !stale && (
              <Panel title={t('preview')}>
                <Toolpath
                  key={id}
                  report={preview}
                  profile={item.profile.data}
                  live={active || queued}
                  inspectable={!active}
                  source={{ kind: 'jobs', record: item }}
                  completed={active ? m.job?.executed : item.executed}
                />
              </Panel>
            )}
            {item.design_hash && <JobProcesses key={item.id} job={item} />}
          </div>
          <div className="stack">
            <Panel
              title={t('record')}
              action={
                <span className={'state ' + (stale ? 'unknown' : active ? m.state : item.state)}>
                  <i />
                  {t(stale ? 'unknown' : active ? m.state : item.state)}
                </span>
              }
            >
              {item.metadata.review && (
                <PinnedReview review={item.metadata.review} profile={item.profile.data} />
              )}
              {item.error && !valid && !error && (
                <Notice tone="error">{t('error.' + item.error)}</Notice>
              )}
              {item.metadata.incident && <ControllerIncident info={item.metadata.incident} />}
              <div className="row">
                <ProgramSource
                  source={{ kind: 'jobs', record: item }}
                  line={
                    (error instanceof ApiError ? error.line : undefined) ??
                    item.metadata.incident?.line
                  }
                />
              </div>
              <KeyValue
                items={[
                  [t('profile'), item.profile.data.name],
                  [t('created'), stamp(item.created, language)],
                  [t('material'), item.metadata.material || '—'],
                  [t('project'), item.metadata.project || '—'],
                  [
                    item.metadata.simulationRate
                      ? t('jobProcessTime', { rate: item.metadata.simulationRate })
                      : t('duration'),
                    stale ? '—' : duration(active ? m.job?.elapsed : item.duration),
                  ],
                  [
                    t('executed'),
                    stale ? '—' : (active ? m.job?.executed : item.executed) + ' / ' + item.total,
                  ],
                ]}
              />
              {item.design_hash && (
                <div className="row">
                  <a className="btn" href={'/api' + route + '/design'} download>
                    <Download />
                    {t('archiveDesign')}
                  </a>
                  {canOperate && (
                    <Button
                      disabled={busy || !online}
                      onClick={() =>
                        void action(async () => {
                          working(true)
                          try {
                            const design = await api<Design>(route + '/design')
                            const copy = await post<Entry<Design>>('/projects', {
                              ...design,
                              name: Array.from(design.name).slice(0, 90).join('') + ' (2)',
                            })
                            navigate('workspace/' + copy.id)
                          } finally {
                            working(false)
                          }
                        })
                      }
                    >
                      <Copy />
                      {t('editArchivedCopy')}
                    </Button>
                  )}
                </div>
              )}
              <details>
                <summary>{t('details')}</summary>
                <code>
                  {t('gcode')} · SHA-256 {item.hash}
                </code>
                {item.design_hash && (
                  <code>
                    {t('archiveDesign')} · SHA-256 {item.design_hash}
                  </code>
                )}
                <div className="row">
                  <Button onClick={() => jsonFile(item, item.name + '-record')}>
                    {t('export')}
                  </Button>
                </div>
              </details>
            </Panel>
            {preview && !stale && (
              <Panel title={t('bounds')}>
                <PreviewSummary report={preview} profile={item.profile.data} />
                {!item.design_hash && (
                  <ProgramInfo hash={item.hash} profile={item.profile.data} report={preview} />
                )}
              </Panel>
            )}
          </div>
        </div>
      )}
    </>
  )
}
export default function Jobs() {
  const { t, language } = useLang()
  const {
    path,
    status: { machine: m, catalogRevision },
    online,
    navigate,
    action,
  } = useApp()
  const { prepare, pending, ready } = useJobReview()
  const [list, set] = useState<JobsList>()
  const [queue, setQueue] = useState<Job[]>([])
  const [page, show] = useState(0)
  const size = 50
  const [refresh, rerun] = useState(0)
  const id = path.split('/')[1]
  useEffect(() => {
    if (id) return
    let current = true
    void action(async () => {
      const [pending, history] = await Promise.all([
        api<JobsList>('/jobs?view=queue'),
        api<JobsList>('/jobs?view=history&limit=' + size + '&offset=' + page * size),
      ])
      if (current) {
        setQueue(pending.items)
        set(history)
      }
    })
    return () => {
      current = false
    }
  }, [action, id, m.epoch, page, refresh, catalogRevision, online])
  const pages = Math.max(1, Math.ceil((list?.stats.history ?? 0) / size))
  if (id) return <JobView key={id} id={id} />
  function state(j: Job) {
    if (['running', 'paused', 'aborting'].includes(j.state)) {
      if (!online) return 'unknown'
      if (m.job?.id === j.id) return m.state
    }
    return j.state
  }
  function rows(items: Job[]) {
    return items.length === 0 ? (
      <p>{t('empty')}</p>
    ) : (
      items.map((j) => (
        <div key={j.id} className="list-item wrap job-row" role="group" aria-label={j.name}>
          <div className="grow">
            <button className="link" onClick={() => navigate('jobs/' + j.id)}>
              {j.name}
            </button>
            <small>
              {stamp(j.created, language)} ·{' '}
              {state(j) === 'unknown'
                ? '—'
                : duration(m.job?.id === j.id && online ? m.job.elapsed : j.duration)}
            </small>
          </div>
          <span className={'state ' + state(j)}>
            <i />
            {t(state(j))}
          </span>
          <div className="row">
            <Button
              variant="ghost"
              title={t('jobOpenAction', { name: j.name })}
              onClick={() => navigate('jobs/' + j.id)}
            >
              {t('open')}
            </Button>
            {ready && (j.state === 'queued' || j.state === 'completed') && (
              <Button
                disabled={!!pending}
                title={j.state === 'queued' ? t('jobInfo') : t('prepareAgainHint')}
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
        </div>
      ))
    )
  }
  return (
    <>
      <Header title={t('jobs')} subtitle={t('queueInfo')}>
        <Button onClick={() => rerun(refresh + 1)}>
          <RefreshCw />
          {t('refresh')}
        </Button>
        <Button onClick={() => navigate('files')}>
          <FilePlus2 />
          {t('files')}
        </Button>
      </Header>
      {list && (
        <>
          <Panel
            title={t('queue')}
            action={
              <small>
                {list.stats.queued} {t('queued')}
              </small>
            }
          >
            {rows(queue)}
          </Panel>
          <Panel
            title={t('history')}
            action={
              <small>
                {list.stats.completed} {t('completed')} · {list.stats.failed} {t('failed')} ·{' '}
                {duration(list.stats.duration)}
              </small>
            }
          >
            {rows(list.items)}
            {pages > 1 && (
              <div className="row between">
                <Button disabled={page === 0} onClick={() => show(page - 1)}>
                  {t('prevPage')}
                </Button>
                <small>{t('historyPage', { page: page + 1, total: pages })}</small>
                <Button disabled={page + 1 >= pages} onClick={() => show(page + 1)}>
                  {t('nextPage')}
                </Button>
              </div>
            )}
          </Panel>
        </>
      )}
    </>
  )
}
