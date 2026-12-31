import { Activity, Unplug, ListChecks, FilePenLine } from 'lucide-react'
import { useState } from 'react'
import { api, post } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, KeyValue, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { Findings } from './Findings'
import { canCompleteFromRead, type Survey } from './survey'
import { useReviewWindow } from '../useReviewWindow'
import { ProfileSurvey, type CompletedSurvey } from './ProfileSurvey'
import './connection.css'

type Proposal = CompletedSurvey & { instance: string; epoch: number }

// Keep the review in the parent across the disconnect transition. It must
// never follow a different session, profile or machine epoch.
export function useMonitor() {
  const {
    status: { machine: m, instance },
    action,
    admin,
  } = useApp()
  const visit = useReviewWindow()
  const [proposal, set] = useState<Proposal>()
  async function review() {
    const current = visit()
    if (!current() || !m.monitor || !admin) return
    const path = '/machine/usb/monitor/' + m.monitor.id + '/review'
    await action(async () => {
      const result = await post<CompletedSurvey & { epoch: number }>(path, {
        instance,
        epoch: m.epoch,
      })
      if (current()) set({ ...result, instance })
    })
  }
  if (m.monitor) return <MonitorSession key={m.monitor.id} review={review} />
  if (
    admin &&
    proposal?.instance === instance &&
    proposal.epoch === m.epoch &&
    !m.fault &&
    !m.inspection
  )
    return <ProfileSurvey completed={proposal} close={() => set(undefined)} />
  return null
}

function MonitorSession({ review }: { review: () => Promise<void> }) {
  const {
    status: { machine: m },
    online,
    admin,
    action,
  } = useApp()
  const { t, number } = useLang()
  const [busy, working] = useState(false)
  const [details, display] = useState<Survey>()
  const link = m.monitor
  if (!link) return null
  const path = '/machine/usb/monitor/' + link.id
  const live =
    online && m.connected && !link.stopping && (m.state === 'monitoring' || m.state === 'alarm')
  const mismatch = !!(live && m.profile.firmware && link.firmware !== m.profile.firmware)
  const complete = !m.profileBuiltin && canCompleteFromRead(m.profile)
  const checks = link.checks?.map((check) => t('usbReview.' + check))
  async function finish() {
    if (!live || busy) return
    working(true)
    await review()
    working(false)
  }
  async function close() {
    if (!online || busy) return
    working(true)
    if (!(await action(() => api(path, 'DELETE')))) working(false)
  }
  async function inspect() {
    if (!live || busy) return
    working(true)
    await action(async () => display(await api<Survey>(path)))
    working(false)
  }
  return (
    <div className="usb-monitor">
      <div className="row between">
        <strong className="usb-monitor-title">
          <Activity size={18} aria-hidden />
          {t('usbLivePosition')}
        </strong>
        {admin && (
          <Button disabled={!online || busy || link.stopping} onClick={() => void close()}>
            <Unplug />
            {t('disconnect')}
          </Button>
        )}
      </div>
      {!live ? (
        <p role="status">
          {t(
            !online || m.state === 'unknown'
              ? 'watchStale'
              : link.stopping
                ? 'watchClosing'
                : 'connecting',
          )}
        </p>
      ) : (
        <>
          {link.state === 'Alarm' && (
            <Notice tone="error" alert>
              {t('error.alarm')}
            </Notice>
          )}
          {mismatch && (
            <Notice tone="error" alert>
              {t('error.firmware')}
            </Notice>
          )}
          <div className="usb-live-coordinates" aria-label={t('machinePosition')} role="group">
            {link.machine?.slice(0, 2).map((value, i) => (
              <div key={i}>
                <span>{'XY'[i]}</span>
                <b>{number(value, '', 3)}</b>
                <small>{link.units}</small>
              </div>
            ))}
          </div>
          <small>
            {t('machinePosition')} · {t('usbMonitorOrigin')}
          </small>
          <KeyValue
            items={[
              [t('watchState'), t(link.state === 'Alarm' ? 'alarm' : 'usbIdleReply')],
              [t('firmware'), link.firmware || t('unknown')],
              [t('protocol'), 'GRBL · ' + m.profile.baud + ' ' + t('usbBaudUnit')],
            ]}
          />
          {!!checks?.length && (
            <div className="usb-checks" role="status">
              {t('usbMonitorChecks')} · {checks.join(' / ')}
            </div>
          )}
          <small>{t('usbMonitorHelp')}</small>
          {admin && (
            <Button className="usb-monitor-details" disabled={busy} onClick={() => void inspect()}>
              <ListChecks />
              {t('usbMonitorDetails')}
            </Button>
          )}
          {details && (
            <Modal title={t('usbMonitorDetails')} close={() => display(undefined)} wide>
              <div className="usb-setup survey-result">
                <div className="survey-content stack small-gap">
                  <small>
                    {t('usbMonitorReadAtOpen')} · {t('watchCount')} {link.samples}
                  </small>
                  <Findings report={details} />
                </div>
                <div className="survey-footer">
                  <div className="row survey-buttons">
                    {!details.issue && (
                      <Button disabled={busy} onClick={() => void finish()}>
                        <FilePenLine />
                        {t(complete ? 'usbMonitorComplete' : 'usbMonitorCopy')}
                      </Button>
                    )}
                    <Button variant="primary" onClick={() => display(undefined)}>
                      {t('close')}
                    </Button>
                  </div>
                </div>
              </div>
            </Modal>
          )}
        </>
      )}
    </div>
  )
}
