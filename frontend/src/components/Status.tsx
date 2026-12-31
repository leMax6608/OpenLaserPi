import { Pause, Play, Square } from 'lucide-react'
import { useApp } from './context'
import { useLang } from '../locales'
import { Button, KeyValue, Notice } from './ui'
import { faultText, replyCode } from '../features/usb/diagnostic'
import { machineMode } from '../features/usb/review'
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
      {online &&
        m.usb?.active &&
        m.connected &&
        (state === 'unreferenced' || state === 'idle') &&
        !m.usb.uncertain &&
        t('usbConnectedLabel') + ' · '}
      {t(
        online && m.monitor && state === 'alarm'
          ? 'usbMonitorAlarm'
          : online && m.observation
            ? 'watchShort'
            : online && m.inspection && state === 'disconnected'
              ? 'controllerReading'
              : state,
      )}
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
  if ((!m.job && !m.usb?.active) || !canOperate) return null
  const paused = m.state === 'paused'
  const allowHold =
    m.simulation ||
    (m.job?.kind === 'job' &&
      (paused ? m.usb?.resume && !m.usb.requestId : m.usb?.phase === 'running'))
  return (
    <div className="row controls">
      {m.job && allowHold && (paused || m.state === 'running') && (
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
  if (online && !m.job && !m.fault && !m.usb?.active) return null
  return (
    <div className="surface-status">
      <div className="row between">
        <small>{t(machineMode(m))}</small>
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
            {replyCode(m.usb?.incident) && <b>{replyCode(m.usb?.incident)} · </b>}
            {faultText(m.fault, m.usb, t)}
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
