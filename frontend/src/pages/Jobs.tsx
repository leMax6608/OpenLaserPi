import { ErrorHelp } from '../components/ErrorHelp'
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
  Search,
  Copy,
  Repeat,
  Trash2,
} from 'lucide-react'
import { ProgramSource } from '../features/path/ProgramSource'
import { ControllerIncident } from '../features/usb/ControllerIncident'
import { HistoryHint, JobActions, MiniRoute, RepeatHint } from '../features/JobReviewInfo'
import { calendarDay, useJobBoard, type ListedJob } from '../features/useJobBoard'
import { useJobReview, canRepeat } from '../features/useJobReview'
import { readyForWork } from '../features/usb/review'
import { inspectJob, traceFrame, type Checked } from '../features/preparation'
import { useFrameReview } from '../features/useFrameReview'
import { JobProcesses } from '../features/JobProcesses'
import { PinnedReview, ProgramInfo } from '../features/ProgramInfo'
import { copiedName } from '../features/studio/projectList'
import type { Design, Summary } from '../features/studio/model'
import type { Entry, Job, JobDetails, Preview } from '../api/types'
import { api, post, jsonFile, ApiError } from '../api/http'
import { useApp } from '../components/context'
import { Button, Header, KeyValue, Modal, Notice, Panel } from '../components/ui'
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
    setReviewSummary,
    studio,
  } = useApp()
  const initial = prepared?.id === id ? prepared : undefined
  const [item, show] = useState<JobDetails>()
  const [error, setError] = useState<unknown>(initial?.error)
  const [proof, approve] = useState<Checked | undefined>(initial?.proof)
  const [archived, render] = useState<Preview>()
  const [present, agree] = useState(false)
  const [reload, retry] = useState(0)
  const [readError, failed] = useState<unknown>()
  const [removing, ask] = useState(false)
  const [deleting, deletingNow] = useState(false)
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
  const busy = saving || !!pending || framing || deleting
  const route = '/jobs/' + id
  const active = m.job?.id === id
  const stale = !online && (active || ['running', 'paused', 'aborting'].includes(item?.state ?? ''))
  const queued = item?.state === 'queued'
  const removable = queued && canOperate && !active && !framing && m.job?.kind !== 'frame'
  const allowReview = ready && !readError
  const valid =
    proof &&
    (!initial || initial.hash === item?.hash) &&
    proof.epoch === m.epoch &&
    proof.instance === instance &&
    proof.expires > time &&
    online &&
    queued &&
    allowReview
  useEffect(() => {
    if (valid && proof && item) {
      setReviewSummary({
        id,
        hash: item.hash,
        epoch: proof.epoch,
        instance: proof.instance,
        expires: proof.expires,
        travel: !proof.preview.markBounds,
      })
    }
  }, [valid, proof, item, id, setReviewSummary])
  const preview = queued ? (valid ? proof.preview : undefined) : archived
  useEffect(() => {
    if (!online) {
      approve(undefined)
      agree(false)
      ask(false)
    }
  }, [online])
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    const { signal } = controller
    async function read() {
      let loaded = false
      try {
        const data = await api<JobDetails>(route + '?includeDesign=false', 'GET', undefined, signal)
        if (signal.aborted) return
        loaded = true
        show(data)
        failed(undefined)
        if (data.state !== 'queued') {
          ask(false)
          const preview = await api<Preview>(route + '/preview', 'GET', undefined, signal)
          if (!signal.aborted) render(preview)
        }
      } catch (problem) {
        if (signal.aborted) return
        failed(problem)
        render(undefined)
        if (!loaded) {
          show(undefined)
          approve(undefined)
          agree(false)
          ask(false)
        }
      }
    }
    void read()
    return () => controller.abort()
  }, [route, m.epoch, instance, catalogRevision, online, reload])
  async function remove() {
    const current = beginReview()
    if (!online || busy || !removable || !removing || !current()) return
    deletingNow(true)
    try {
      const deleted = await action(() => api(route, 'DELETE'))
      if (deleted) {
        approve(undefined)
        show(undefined)
        if (current()) {
          navigate('jobs')
          return
        }
      }
      retry((n) => n + 1)
    } finally {
      ask(false)
      deletingNow(false)
    }
  }
  async function send(command: 'preflight' | 'frame' | 'start') {
    const current = beginReview()
    if (busy || removing || !current()) return
    working(true)
    setReviewSummary(undefined)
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
          <JobActions>
            <ProgramSource
              source={{ kind: 'jobs', record: item }}
              line={error instanceof ApiError ? error.line : undefined}
            />

            <a className="btn" href={'/api' + route + '/download'} download>
              <Download />
              {t('jobDownload')}
            </a>
          </JobActions>
        )}
      </Header>
      {!!readError && online && (
        <Notice tone="error" alert>
          <div className="row between">
            {describe(readError, t)}
            <Button onClick={() => retry((n) => n + 1)}>{t('retry')}</Button>
          </div>
        </Notice>
      )}
      {!item && !readError && <p role="status">{t(online ? 'loading' : 'offline')}</p>}
      {removing && item && removable && (
        <Modal title={t('removeQueue')} close={() => ask(false)} requireAction={deleting}>
          <div className="stack">
            <strong>{item.name}</strong>
            <p>{t('removeIntent')}</p>
            <div className="row">
              <a className="btn" href={'/api' + route + '/download'} download>
                <Download />
                {t('gcode')}
              </a>
              {item.design_hash && (
                <a className="btn" href={'/api' + route + '/design'} download>
                  <Download />
                  {t('archiveDesign')}
                </a>
              )}
            </div>
            <div className="row end">
              <Button disabled={deleting} onClick={() => ask(false)}>
                {t('cancel')}
              </Button>
              <Button variant="danger" disabled={busy || !online} onClick={() => void remove()}>
                <Trash2 />
                {t('confirmDequeue')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {!!error && !readError && (
        <Notice tone="error" alert>
          {describe(error, t)}
          <ErrorHelp error={error} fallback="guideOrigins" />
        </Notice>
      )}
      {item && (
        <div className="two-col">
          <div className="stack">
            {canOperate && !active && canRepeat(item) && (
              <div className="row repeat-actions">
                <RepeatHint job={item} />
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
                      <span>
                        <span>{t(proof.afterFrame ? 'frameRechecked' : 'approved')}</span>
                        {!proof.preview.markBounds && <strong> · {t('motionOnlyReview')}</strong>}
                      </span>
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
                    <div className="job-brief">
                      <MiniRoute report={proof.preview} />
                      <JobFacts report={proof.preview} profile={item.profile.data} />
                    </div>
                    {!proof.preview.markBounds && <Notice>{t('jobTravelOnly')}</Notice>}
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
                                ? proof
                                  ? 'error.expired'
                                  : 'jobInfo'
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
              <HistoryHint job={item} />
              {item.metadata.review && (
                <PinnedReview review={item.metadata.review} profile={item.profile.data} />
              )}
              {item.error && !valid && !error && (
                <Notice tone="error">
                  {t('error.' + item.error)}
                  <ErrorHelp error={item.error} fallback="guideOrigins" />
                </Notice>
              )}
              {item.metadata.incident && (
                <>
                  <ControllerIncident info={item.metadata.incident} />
                  {!!item.metadata.incident.line && (
                    <ProgramSource
                      source={{ kind: 'jobs', record: item }}
                      line={item.metadata.incident.line}
                    />
                  )}
                </>
              )}
              <KeyValue
                items={[
                  [t('profile'), item.profile.data.name],
                  [t('created'), stamp(item.created, language)],
                  [t('material'), item.metadata.material || '—'],
                  [t('project'), item.metadata.project || '—'],
                  [
                    item.metadata.simulationRate
                      ? t('jobElapsedSimulation', { rate: item.metadata.simulationRate })
                      : t('jobElapsed'),
                    stale
                      ? '—'
                      : queued
                        ? t('jobNotStarted')
                        : duration(active ? m.job?.elapsed : item.duration),
                  ],
                  [
                    t('executed'),
                    stale ? '—' : (active ? m.job?.executed : item.executed) + ' / ' + item.total,
                  ],
                ]}
              />
              {item.currentFile && (
                <div className="library-link">
                  <button className="link" onClick={() => navigate('files/' + item.file_id)}>
                    {item.currentFile.name} ·{' '}
                    {t('fileRevision', { revision: item.currentFile.revision })}
                  </button>
                  <small>
                    {item.metadata.fileRevision
                      ? t('usedFileVersion', { revision: item.metadata.fileRevision })
                      : t('fileUnknownRevision')}
                  </small>
                </div>
              )}
              {item.metadata.source?.projectRevision && (
                <div className="library-link">
                  {item.currentProject && (
                    <button
                      className="link"
                      onClick={() => navigate('workspace/' + item.currentProject!.id)}
                    >
                      {item.currentProject.name} ·{' '}
                      {t('currentDesign', { revision: item.currentProject.revision })}
                    </button>
                  )}
                  <small>
                    {t('savedSource', { revision: item.metadata.source.projectRevision })}
                  </small>
                </div>
              )}
              {removable && (
                <Button
                  variant="ghost"
                  className="queue-remove"
                  disabled={busy || !online}
                  onClick={() => {
                    agree(false)
                    ask(true)
                  }}
                >
                  <Trash2 />
                  {t('removeQueue')}
                </Button>
              )}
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
                            const current = beginReview()
                            const [design, projects] = await Promise.all([
                              api<Design>(route + '/design'),
                              api<Summary[]>('/projects'),
                            ])
                            if (!current()) return
                            const copy = await post<Entry<Design>>('/projects', {
                              ...design,
                              name: copiedName(design.name, projects),
                            })
                            if (current()) navigate('workspace/' + copy.id)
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
    reviewSummary,
    status: { machine: m, time, instance },
    online,
    navigate,
  } = useApp()
  const { prepare, pending, ready } = useJobReview()
  const id = path.split('/')[1]
  const board = useJobBoard(!id)
  const { list, pages, page, show } = board
  if (id) return <JobView key={id} id={id} />
  function state(j: Job) {
    if (['running', 'paused', 'aborting'].includes(j.state)) {
      if (!online) return 'unknown'
      if (m.job?.id === j.id) return m.state
    }
    return j.state
  }
  function rows(items: ListedJob[]) {
    return items.length === 0 ? (
      <p>{t('empty')}</p>
    ) : (
      items.map((j) => (
        <div key={j.id} className="list-item wrap job-row" role="group" aria-label={j.name}>
          <div className="grow">
            <button className="link" onClick={() => navigate('jobs/' + j.id)}>
              {j.name}
            </button>
            {(j.project || j.material || j.machine) && (
              <small className="job-description">
                {[j.project, j.material, j.machine].filter(Boolean).join(' · ')}
              </small>
            )}
            <small>
              {stamp(j.created, language)}
              {j.state !== 'queued' && (
                <>
                  {' '}
                  ·{' '}
                  {state(j) === 'unknown'
                    ? '—'
                    : duration(m.job?.id === j.id && online ? m.job.elapsed : j.duration)}
                </>
              )}
            </small>
          </div>
          {j.state === 'queued' &&
            reviewSummary?.id === j.id &&
            reviewSummary.hash === j.hash &&
            online &&
            reviewSummary.epoch === m.epoch &&
            reviewSummary.instance === instance &&
            reviewSummary.expires > time && (
              <small className="job-checked">
                {t('jobPassedHere')}
                {reviewSummary.travel ? ' · ' + t('motionOnlyReview') : ''}
              </small>
            )}
          {j.state === 'completed' && ready && <RepeatHint job={j} />}
          {j.predecessor && (
            <button className="link" onClick={() => navigate('jobs/' + j.predecessor)}>
              {t('repeatSource')}
            </button>
          )}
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
              {t('jobDetailsAction')}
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
                      ? 'jobPreflightAction'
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
        <Button disabled={!online} onClick={board.refresh}>
          <RefreshCw />
          {t('refresh')}
        </Button>
        <Button onClick={() => navigate('files')}>
          <FilePlus2 />
          {t('files')}
        </Button>
      </Header>
      <div className="job-filters" role="search" aria-label={t('jobLookup')}>
        <label>
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            maxLength={120}
            aria-label={t('jobLookup')}
            placeholder={t('jobLookupHint')}
            value={board.text}
            onChange={(e) => board.search(e.target.value)}
          />
        </label>
        <select
          aria-label={t('jobFilterState')}
          value={board.filter}
          onChange={(e) => board.select(e.target.value)}
        >
          {['all', 'queued', 'completed', 'aborted', 'failed', 'interrupted'].map((state) => (
            <option key={state} value={state}>
              {t(state === 'all' ? 'jobAllStates' : state)}
            </option>
          ))}
        </select>
        <select
          aria-label={t('jobProfile')}
          value={board.profileId}
          onChange={(e) => board.update({ profileId: e.target.value })}
        >
          <option value="">{t('jobEveryProfile')}</option>
          {board.profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {board.profiles.some((x) => x.name === p.name && x.id !== p.id)
                ? ' · ' + p.id.slice(0, 8)
                : ''}
            </option>
          ))}
        </select>
        <div className="job-dates">
          <label>
            {t('jobCreatedFrom')}
            <input
              type="date"
              min="1970-01-02"
              max="9999-12-30"
              value={board.from}
              aria-invalid={board.invalid}
              onChange={(e) => board.update({ from: e.target.value })}
            />
          </label>
          <label>
            {t('jobCreatedUntil')}
            <input
              type="date"
              min="1970-01-02"
              max="9999-12-30"
              value={board.until}
              aria-invalid={board.invalid}
              onChange={(e) => board.update({ until: e.target.value })}
            />
          </label>
          <Button
            onClick={() => {
              const date = calendarDay()
              board.update({ from: date, until: date })
            }}
          >
            {t('jobToday')}
          </Button>
        </div>
        {board.active && (
          <Button variant="ghost" onClick={board.clear}>
            {t('resetJobFilters')}
          </Button>
        )}
      </div>
      {!online && <Notice>{t('offline')}</Notice>}
      {online && !!board.error && (
        <Notice alert tone="warning">
          {describe(board.error, t)} <Button onClick={board.refresh}>{t('retry')}</Button>
        </Notice>
      )}
      {board.invalid && (
        <Notice tone="error" alert>
          {t('jobDateOrder')}
        </Notice>
      )}
      {online && !board.invalid && !list && !board.error && <p role="status">{t('loading')}</p>}
      {list && board.active && (
        <small role="status">{t('jobMatches', { count: list.stats.total })}</small>
      )}
      {list && (
        <>
          {(!board.active || list.queue.length > 0) && (
            <Panel
              title={t('queue')}
              action={
                <small>
                  {list.stats.queued} {t('queued')}
                </small>
              }
            >
              {rows(list.queue)}
            </Panel>
          )}
          {(!board.active || list.stats.history > 0) && (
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
          )}
        </>
      )}
    </>
  )
}
