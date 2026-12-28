import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  CheckCheck,
  Download,
  FilePlus2,
  Frame,
  Play,
  RefreshCw,
  Repeat,
  Trash2,
} from 'lucide-react'
import type { Job, JobDetails, JobsList, Proof, Preview } from '../api/types'
import { api, post, jsonFile } from '../api/http'
import { useApp } from '../components/context'
import { Button, Header, KeyValue, Notice, Panel } from '../components/ui'
import { JobReadout } from '../components/Status'
import { Toolpath, PreviewSummary } from '../components/Toolpath'
import { describe, useLang } from '../locales'
import { duration, stamp } from '../utils/format'

function JobView({ id }: { id: string }) {
  const { t, language } = useLang()
  const {
    online,
    status: { machine: m, time },
    action,
    navigate,
    canOperate,
  } = useApp()
  const [item, show] = useState<JobDetails>()
  const [error, setError] = useState<unknown>()
  const [proof, approve] = useState<Proof & { epoch: number }>()
  const [preview, render] = useState<Preview>()
  const [present, agree] = useState(false)
  const [busy, working] = useState(false)
  const route = '/jobs/' + id
  const active = m.job?.id === id
  const queued = item?.state === 'queued'
  const valid =
    proof &&
    proof.epoch === m.epoch &&
    proof.expires > time &&
    online &&
    queued &&
    m.state === 'idle'
  useEffect(() => {
    let alive = true
    void api<JobDetails>(route)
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
  }, [route, m.epoch])
  async function send(command: 'preflight' | 'frame' | 'start') {
    working(true)
    setError(undefined)
    try {
      if (command === 'preflight') {
        agree(false)
        approve(undefined)
        render(undefined)
        const result = await post<Proof>(route + '/preflight')
        approve({ ...result, epoch: m.epoch })
        render(result.preview)
        show((prev) => (prev ? { ...prev, total: result.preview.total, error: null } : prev))
      } else if (valid && present) {
        await post(route + '/' + command, { approval: proof.approval, present })
        approve(undefined)
        agree(false)
      }
    } catch (e) {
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
            {queued && canOperate && (
              <Panel title={t('preflight')}>
                {valid ? (
                  <>
                    <Notice tone="ok">
                      {t('approved')} · {t('expires')} {stamp(proof.expires, language)}
                    </Notice>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={present}
                        onChange={(e) => agree(e.target.checked)}
                      />
                      {t('approveInfo')}
                    </label>
                    <div className="row">
                      <Button
                        variant="primary"
                        disabled={!present || busy}
                        onClick={() => void action(() => send('start'))}
                      >
                        <Play />
                        {t('startSimulation')}
                      </Button>
                      <Button
                        disabled={!present || busy}
                        title={t('frameInfo')}
                        onClick={() => void action(() => send('frame'))}
                      >
                        <Frame />
                        {t('frame')}
                      </Button>
                    </div>
                    <small>{t('revalidate')}</small>
                  </>
                ) : (
                  <>
                    <p>{t(online && m.state === 'idle' ? 'jobInfo' : 'needIdle')}</p>
                    <div className="row">
                      <Button
                        variant="primary"
                        disabled={busy || !online || m.state !== 'idle'}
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
            {active && (
              <Panel title={t('activeJob')}>
                <JobReadout />
              </Panel>
            )}
            {preview && (
              <Panel title={t('preview')}>
                <Toolpath
                  key={id}
                  report={preview}
                  profile={item.profile.data}
                  live={active || queued}
                  completed={active ? m.job?.executed : item.executed}
                />
              </Panel>
            )}
          </div>
          <div className="stack">
            <Panel
              title={t('record')}
              action={
                <span className={'state ' + item.state}>
                  <i />
                  {t(active ? m.state : item.state)}
                </span>
              }
            >
              {item.error && !valid && <Notice tone="error">{t('error.' + item.error)}</Notice>}
              <KeyValue
                items={[
                  [t('profile'), item.profile.data.name],
                  [t('created'), stamp(item.created, language)],
                  [t('material'), item.metadata.material || '—'],
                  [t('project'), item.metadata.project || '—'],
                  [t('duration'), duration(active ? m.job?.elapsed : item.duration)],
                  [t('executed'), (active ? m.job?.executed : item.executed) + ' / ' + item.total],
                ]}
              />
              <details>
                <summary>{t('details')}</summary>
                <code>SHA-256 {item.hash}</code>
                <div className="row">
                  <Button onClick={() => jsonFile(item, item.name + '-record')}>
                    {t('export')}
                  </Button>
                </div>
              </details>
              {canOperate && !queued && !active && (
                <Button
                  onClick={() =>
                    void action(async () => {
                      const job = await post<Job>(route + '/repeat')
                      navigate('jobs/' + job.id)
                    })
                  }
                >
                  <Repeat />
                  {t('repeat')}
                </Button>
              )}
            </Panel>
            {preview && (
              <Panel title={t('bounds')}>
                <PreviewSummary report={preview} profile={item.profile.data} />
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
    status: { machine: m },
    navigate,
    action,
  } = useApp()
  const [list, set] = useState<JobsList>()
  const [limit, more] = useState(100)
  const [refresh, rerun] = useState(0)
  const id = location.hash.split('/')[2]
  useEffect(() => {
    if (!id) void action(async () => set(await api('/jobs?limit=' + limit)))
  }, [action, id, m.epoch, limit, refresh])
  if (id) return <JobView key={id} id={id} />
  function rows(items: Job[]) {
    return items.length === 0 ? (
      <p>{t('empty')}</p>
    ) : (
      items.map((j) => (
        <div key={j.id} className="list-item wrap">
          <div className="grow">
            <button className="link" onClick={() => navigate('jobs/' + j.id)}>
              {j.name}
            </button>
            <small>
              {stamp(j.created, language)} · {duration(j.duration)}
            </small>
          </div>
          <span className={'state ' + j.state}>
            <i />
            {t(j.state)}
          </span>
          <Button onClick={() => navigate('jobs/' + j.id)}>{t('open')}</Button>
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
            {rows(
              list.items.filter((j) =>
                ['queued', 'running', 'paused', 'aborting'].includes(j.state),
              ),
            )}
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
            {rows(
              list.items.filter(
                (j) => !['queued', 'running', 'paused', 'aborting'].includes(j.state),
              ),
            )}
            {list.stats.total > limit && limit < 500 && (
              <Button onClick={() => more(limit + 100)}>{t('showMore')}</Button>
            )}
          </Panel>
        </>
      )}
    </>
  )
}
