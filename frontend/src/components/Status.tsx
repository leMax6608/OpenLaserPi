import { Pause, Play, Square } from 'lucide-react'
import { useApp } from './context'
import { useLang } from '../locales'
import { Button, KeyValue, Notice } from './ui'
import { duration } from '../utils/format'

export function MachineState() {
  const {
    status: { machine: m },
    online,
  } = useApp()
  const { t } = useLang()
  const state = online ? m.state : 'unknown'
  return (
    <span className={'state ' + state}>
      <i />
      {t(online && m.observation ? 'watchShort' : state)}
    </span>
  )
}

export function JobControls() {
  const {
    status: { machine: m },
    canOperate,
    control,
    online,
  } = useApp()
  const { t } = useLang()
  if (!m.job || !canOperate) return null
  const paused = m.state === 'paused'
  return (
    <div className="row controls">
      {(paused || m.state === 'running') && (
        <Button
          onClick={() => control(paused ? 'resume' : 'pause')}
          disabled={!online || m.job.draining}
          title={t(m.job.draining ? 'draining' : paused ? 'resume' : 'pause')}
        >
          {paused ? <Play /> : <Pause />}
          <span>{t(paused ? 'resume' : 'pause')}</span>
        </Button>
      )}
      <Button
        variant="stop"
        onClick={() => control('abort')}
        title={t(online ? 'safetyStop' : 'attemptStop')}
      >
        <Square fill="currentColor" />
        {t('abort')}
      </Button>
    </div>
  )
}
export function SurfaceStatus() {
  const {
    status: { machine: m },
    online,
  } = useApp()
  const { t } = useLang()
  if (online && !m.job && !m.fault) return null
  return (
    <div className="surface-status">
      <div className="row between">
        <small>{t(m.simulation ? 'simulation' : 'diagnostics')}</small>
        <MachineState />
        <JobControls />
      </div>
      {!online ? (
        <Notice alert tone="error">
          {t('stale')} {t('uncertain')}
        </Notice>
      ) : (
        m.fault && (
          <Notice alert tone="error">
            {t('error.' + m.fault)}
          </Notice>
        )
      )}
    </div>
  )
}

export function JobReadout() {
  const {
    status: { machine: m },
    online,
  } = useApp()
  const { t, number } = useLang()
  const job = m.job
  if (!job || !online) return null
  return (
    <div className="stack small-gap">
      <div className="row between">
        <b>{job.name || t(job.kind)}</b>
        <strong>
          {job.draining ? t('draining') : number(Math.floor(job.progress * 10) / 10, '%')}
        </strong>
      </div>
      <progress aria-label={t('progress')} max={100} value={job.progress} />
      <KeyValue
        items={[
          [t('elapsed'), duration(job.elapsed)],
          [t('eta'), duration(job.eta)],
          [t('sent'), job.sent],
          [t('accepted'), job.accepted],
          [t('executed'), job.executed + ' / ' + job.total],
        ]}
      />
    </div>
  )
}
