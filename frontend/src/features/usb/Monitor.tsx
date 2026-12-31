import { Activity, Unplug, ListChecks, FilePenLine, SlidersHorizontal } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, post, ApiError } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, KeyValue, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { PanelIssue } from './ControlMethod'
import { Findings } from './Findings'
import { useInputCheck, type SetupInfo } from './useUsbSetup'
import { Enrollment } from './Enrollment'
import { SettingIssues } from './SettingIssues'
import { ReadIssue } from './ReadIssue'
import { canCompleteFromRead, needsProfile, type Survey } from './survey'
import { useReviewWindow } from '../useReviewWindow'
import { ProfileSurvey, type CompletedSurvey } from './ProfileSurvey'
import './connection.css'

type Proposal = CompletedSurvey & { instance: string; epoch: number }

// Keep the review in the parent across the disconnect transition. It must
// never follow a different session, profile or machine epoch.
export function useMonitor(onInstalled?: (info: SetupInfo) => void) {
  const {
    status: { machine: m, instance },
    action,
    admin,
  } = useApp()
  const visit = useReviewWindow()
  const [proposal, set] = useState<Proposal>()
  const [setup, change] = useState<SetupInfo>()
  const installed = useCallback(
    (info: SetupInfo) => {
      change(undefined)
      onInstalled?.(info)
    },
    [onInstalled],
  )
  async function prepare(panel = false) {
    const current = visit()
    if (!current() || !m.monitor || !admin) return
    const path = '/machine/usb/monitor/' + m.monitor.id + '/prepare'
    const result = await api<SetupInfo>(
      path,
      'POST',
      { instance, epoch: m.epoch, ...(panel ? { panel: true } : {}) },
      current.signal,
    )
    if (
      current() &&
      result.prepared &&
      result.profileId === m.profileId &&
      result.epoch === m.epoch + 1 &&
      result.instance === instance
    )
      change(result)
  }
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
  if (m.monitor) return <MonitorSession key={m.monitor.id} review={review} prepare={prepare} />
  if (
    admin &&
    setup?.instance === instance &&
    setup.epoch === m.epoch &&
    setup.profileId === m.profileId &&
    !m.fault &&
    !m.inspection &&
    !m.usb?.active
  ) {
    return <Enrollment config={setup} close={() => change(undefined)} installed={installed} />
  }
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

function MonitorSession({
  review,
  prepare,
}: {
  review: () => Promise<void>
  prepare: (panel?: boolean) => Promise<void>
}) {
  const {
    status: { machine: m, instance },
    online,
    navigate,
    studio,
    admin,
    action,
  } = useApp()
  const { t, number } = useLang()
  const [busy, working] = useState(false)
  const [details, display] = useState<Survey>()
  const [issue, fail] = useState<unknown>()
  const link = m.monitor
  const [methods, showMethods] = useState<SetupInfo>()
  const inspectMethods = !!(admin && online && link?.owner && link.recent && !link.enrolled)
  useEffect(() => {
    if (!inspectMethods) return
    const controller = new AbortController()
    const signal = controller.signal
    void api<SetupInfo>('/machine/usb/configuration', 'GET', undefined, signal)
      .then((info) => {
        if (
          !signal.aborted &&
          info.epoch === m.epoch &&
          info.instance === instance &&
          info.profileId === m.profileId
        )
          showMethods(info)
      })
      .catch(() => {
        if (!signal.aborted) showMethods(undefined)
      })
    return () => controller.abort()
  }, [inspectMethods, instance, m.epoch, m.profileId])

  const waitingForKey = issue instanceof ApiError && issue.code === 'usbLocalInput'
  useInputCheck(
    waitingForKey && !!link?.recent && !!link.owner && online && m.connected && !link.stopping,
    (info) => {
      showMethods(info)
      if (info.keys.length) fail(undefined)
    },
    fail,
  )
  if (!link) return null
  const path = '/machine/usb/monitor/' + link.id
  const live =
    online && m.connected && !link.stopping && (m.state === 'monitoring' || m.state === 'alarm')
  const mismatch = !!(live && m.profile.firmware && link.firmware !== m.profile.firmware)
  const complete = !m.profileBuiltin && canCompleteFromRead(m.profile)
  const checks = link.checks?.map((check) => t('usbReview.' + check))
  const eligible =
    !link.enrolled &&
    admin &&
    !m.profileBuiltin &&
    !needsProfile(m.profile) &&
    !mismatch &&
    !checks?.length &&
    (link.state === 'Idle' || link.homingLock)
  const canPrepare = eligible && link.owner && link.recent
  async function configure(panel = false) {
    if (!live || busy || !canPrepare) return
    working(true)
    fail(undefined)
    await action(async () => {
      try {
        await prepare(panel)
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.controllerCheck || error.settingIssues || error.code === 'usbLocalInput')
        )
          fail(error)
        else throw error
      }
    })
    working(false)
  }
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
              {t(link.homingLock ? 'usbMonitorHoming' : 'error.alarm')}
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
          <small>{t(canPrepare ? 'usbMonitorSetupHint' : 'usbMonitorHelp')}</small>
          {admin && link.enrolled && <small>{t('usbReadEnrolled')}</small>}
          {eligible && !canPrepare && (
            <small>{t(link.owner ? 'usbMonitorExpired' : 'error.usbOwner')}</small>
          )}
          {canPrepare &&
            (waitingForKey ? (
              <div className="usb-checks" role="status">
                <strong>{t('usbSwitchOnly')}</strong>
                <p>{t('usbWaitForKey')}</p>
                <small>{t('usbKeySafety')}</small>
              </div>
            ) : (
              issue != null && (
                <>
                  <ReadIssue error={issue} />
                  {issue instanceof ApiError && <SettingIssues issues={issue.settingIssues} />}
                </>
              )
            ))}
          {canPrepare && <PanelIssue config={methods} />}
          {admin && (
            <div className="row wrap usb-monitor-actions">
              {canPrepare && methods?.panelAvailable && (
                <Button disabled={busy} onClick={() => void configure(true)}>
                  {t('usbPanel')}
                </Button>
              )}
              {(waitingForKey || link.enrolled) && (
                <Button onClick={() => navigate(studio.path)}>{t('usbOpenStudio')}</Button>
              )}
              {canPrepare && (
                <Button
                  variant="primary"
                  disabled={busy || waitingForKey}
                  onClick={() => void configure()}
                >
                  <SlidersHorizontal />
                  {t('usbMonitorSetup')}
                </Button>
              )}
              {complete && !mismatch && !details && (
                <Button disabled={busy} onClick={() => void finish()}>
                  <FilePenLine />
                  {t('usbFinishProfile')}
                </Button>
              )}
              <Button
                className="usb-monitor-details"
                disabled={busy}
                onClick={() => void inspect()}
              >
                <ListChecks />
                {t('usbMonitorDetails')}
              </Button>
            </div>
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
