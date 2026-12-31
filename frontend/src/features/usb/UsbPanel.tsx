import { QuickCheck } from './QuickCheck'
import { useState, useEffect, useCallback } from 'react'
import { Cable, Check, Home, PowerOff, RefreshCw, SlidersHorizontal, Unplug } from 'lucide-react'
import { post } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, IconButton, KeyValue, Modal, Notice, Panel } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { useUsbSetup, type SetupInfo } from './useUsbSetup'
import { UsbStart, PortRepair, PortSummary, portIssue } from './UsbStart'
import { Enrollment, utility } from './Enrollment'
import { SettingIssues } from './SettingIssues'
import { FailedRequest } from './ReadIssue'
import { ControllerFindings } from './ControllerFindings'
import { ControllerIncident } from './ControllerIncident'
import { UsbTrace } from './UsbTrace'
import { ConnectionReport } from './ConnectionReport'
import { localInputHint } from './survey'
import { useReviewWindow } from '../useReviewWindow'
import { ProfileSurvey } from './ProfileSurvey'
import './usb.css'

function recoveryText(phase?: string) {
  return phase === 'opening' ? 'usbOpenRecovery' : 'usbRecoverHint'
}

function Begin({
  recover,
  close,
  config,
  installed,
}: {
  recover: boolean
  close: () => void
  config?: SetupInfo
  installed?: boolean
}) {
  const {
    status: { machine: m, instance },
    action,
    online,
  } = useApp()
  const { t } = useLang()
  const [stamp] = useState({ epoch: m.epoch, instance })
  const [installation] = useState(config?.installation)
  const [isolated, isolate] = useState(false)
  const visit = useReviewWindow(isolate)
  const [busy, working] = useState(false)
  const fresh =
    online &&
    !m.inspection &&
    m.epoch === stamp.epoch &&
    stamp.instance === instance &&
    (recover || (!!installation && installation === config?.installation))
  const send = async () => {
    const current = visit()
    if (!fresh || busy || !isolated || !current()) return
    isolate(false)
    working(true)
    if (
      await action(() =>
        post('/machine/usb/' + (recover ? 'recover' : 'open'), {
          ...stamp,
          ...(!recover && { installation }),
          isolated,
          present: true,
        }),
      )
    )
      close()
    else working(false)
  }
  const content = (
    <div className="stack">
      {installed && fresh && <Notice tone="ok">{t('usbLocalConfirmed')}</Notice>}
      <KeyValue
        items={[
          [t('profile'), m.profile.name],
          [t('port'), m.profile.port],
          [t('firmware'), m.profile.firmware],
        ]}
      />
      {config?.stage && <strong>{t(config.stage === 'motion' ? 'usbMotion' : 'usbLaser')}</strong>}
      <Notice>{t(recover ? recoveryText(m.usb?.incident?.phase) : 'usbOpenHint')}</Notice>
      {!fresh && (
        <Notice tone="error" alert>
          {t('error.changedState')}
        </Notice>
      )}
      <label className="check">
        <input
          type="checkbox"
          disabled={busy || !fresh}
          checked={isolated}
          onChange={(e) => isolate(e.target.checked)}
        />
        {t('usbSetupIsolated')}
      </label>
      <div className="row between">
        <Button onClick={close} disabled={busy}>
          {t('cancel')}
        </Button>
        <Button
          variant="primary"
          disabled={!fresh || !isolated || busy}
          onClick={() => void send()}
        >
          {t(recover ? 'usbAcknowledge' : 'usbReadAndOpen')}
        </Button>
      </div>
    </div>
  )
  return (
    <Modal
      title={t(recover ? 'usbRecover' : 'usbOpen')}
      close={() => {
        if (!busy) close()
      }}
    >
      {content}
    </Modal>
  )
}

function Active() {
  const {
    status: { machine: m, instance },
    action,
    control,
    admin,
    canOperate,
    online,
  } = useApp()
  const { t, number } = useLang()
  const usb = m.usb!
  const reference = m.state === 'unreferenced'
  const fixture = usb.reference === 'fixture'
  const levels = usb.levels
  const closing = m.state === 'aborting'
  const idle = online && !m.job && !m.air && (m.state === 'idle' || reference) && m.connected
  return (
    <Panel
      className="usb-setup usb-live"
      title={t('usbMode')}
      action={
        canOperate && (
          <div className="row">
            <UsbTrace />
            {admin && <ConnectionReport />}
            <Button
              disabled={!idle}
              onClick={() =>
                void action(() => post('/machine/usb/close', { instance, epoch: m.epoch }))
              }
            >
              <Unplug />
              {t('disconnect')}
            </Button>
          </div>
        )
      }
    >
      <div className="stack small-gap">
        {!online || usb.uncertain ? (
          <Notice tone="error" alert>
            {t('usbUncertain')}
          </Notice>
        ) : closing || m.state === 'connecting' ? (
          <Notice tone="info">{t(m.state)}</Notice>
        ) : (
          <>
            <KeyValue
              items={[
                [t('mode'), t(usb.stage === 'laser' ? 'usbLaser' : 'usbMotion')],
                [t('usbController'), usb.controller || '—'],
                [
                  t('machinePosition'),
                  usb.raw ? usb.raw.map((n) => number(n, '', 3)).join(' · ') + ' mm' : '—',
                ],
                [t('usbInput'), t(usb.method === 'gpio' ? 'usbGpio' : 'usbKey')],
              ]}
            />
            {levels ? (
              <div className="row">
                {(
                  [
                    'protection',
                    'enable',
                    'isolated',
                    'armed',
                    ...(fixture ? ['datum'] : []),
                  ] as (keyof typeof levels)[]
                ).map((k) => (
                  <span className="usb-signal" key={k}>
                    <i className={levels[k] ? 'high' : ''} />
                    {t('usbSignal.' + k)} · {t(levels[k] ? 'on' : 'off')}
                  </span>
                ))}
              </div>
            ) : (
              <small>{t('usbNoSensing')}</small>
            )}
            {!usb.owned && canOperate && <Notice tone="info">{t('usbOtherOwner')}</Notice>}
            {reference && usb.owned && (
              <>
                <Notice>{t(fixture ? 'usbFixtureHint' : 'usbHomeHint')}</Notice>
                {canOperate && (
                  <div className="row">
                    <Button variant="primary" disabled={!idle} onClick={() => control('home')}>
                      <Home />
                      {t(fixture ? 'usbDatum' : 'home')}
                    </Button>
                  </div>
                )}
              </>
            )}
            {m.air && !m.job && <Notice>{t('error.airActive')}</Notice>}
            {usb.phase && ['holding', 'resuming', 'validating', 'draining'].includes(usb.phase) && (
              <small role="status">{t('usbPhase.' + usb.phase)}</small>
            )}
            <small>{t('usbStopHint')}</small>
          </>
        )}
      </div>
    </Panel>
  )
}

export function UsbPanel() {
  const {
    status: { machine: m, instance },
    online,
    admin,
    canOperate,
    navigate,
  } = useApp()
  const { t, language } = useLang()
  const usb = m.usb
  const [dialog, open] = useState<'recover' | 'setup' | 'survey' | 'installed'>()
  const { config, loading, failure, check, incomplete, enabled, active, display, reload } =
    useUsbSetup(!!dialog)
  const step = config?.stage ? 2 : incomplete ? 0 : 1
  useEffect(() => open(undefined), [m.profileId, m.epoch, instance, check])
  // Live status updates must not keep restarting the local receipt timer.
  const installed = useCallback(
    (info: SetupInfo) => {
      display(info)
      open('installed')
    },
    [display],
  )
  const close = () => open(undefined)
  if (active) return <Active />
  if (m.fault)
    return (
      <Panel
        title={t(usb?.incident?.phase === 'opening' ? 'usbOpenFailed' : 'usbRecover')}
        className="usb-setup"
        action={canOperate && usb?.incident && <UsbTrace />}
      >
        {!online && <Notice tone="error">{t('usbUncertain')}</Notice>}
        {canOperate && <SettingIssues issues={usb?.settingIssues} />}
        {canOperate && <FailedRequest value={usb?.readback} />}
        {usb?.incident && <ControllerIncident info={usb.incident} />}
        <p>{t(recoveryText(usb?.incident?.phase))}</p>
        {admin ? (
          <Button onClick={() => open('recover')} disabled={!online}>
            <PowerOff />
            {t('usbRecover')}
          </Button>
        ) : (
          <p>{t('usbAskAdmin')}</p>
        )}
        {canOperate && usb?.controllerCheck != null && (
          <ControllerFindings report={usb.controllerCheck} />
        )}
        {dialog === 'recover' && <Begin recover close={close} />}
      </Panel>
    )
  if (!enabled) return null
  const quick = admin && config?.custom && !config.stage && !incomplete
  const portProblem = config && portIssue(config)
  const missing = quick && portProblem === 'usbPathMissing'
  const inputHint =
    quick && !incomplete && localInputHint(m.profile.capabilities, config.keys.length)
  const inline =
    !quick && admin && check && step === 0 && config?.custom && m.state === 'disconnected'
  const surveyButton = admin && config && !config.stage && (
    <Button
      variant={!quick && step === 0 ? 'primary' : 'secondary'}
      disabled={!check || m.inspection || loading}
      onClick={() => open('survey')}
    >
      <Cable />
      {t('surveyTitle')}
    </Button>
  )
  return (
    <Panel
      className="usb-setup"
      title={
        <span className="usb-heading">
          <Cable />
          {t('usbMode')}
        </span>
      }
      action={
        check &&
        !inline &&
        !(missing && config?.alternatives?.ports.length === 0) &&
        !failure && (
          <IconButton
            label={t('usbReload')}
            disabled={loading || m.inspection}
            onClick={() => reload()}
          >
            <RefreshCw />
          </IconButton>
        )
      }
    >
      <div className="stack small-gap">
        {!canOperate ? (
          <p>{t('readOnly')}</p>
        ) : config ? (
          <>
            {quick ? (
              <>
                <PortSummary config={config} />
                {!portProblem && (
                  <Notice>
                    {config.issue && config.issue !== 'physicalLocked'
                      ? t('error.' + config.issue)
                      : t('usbControlMissing')}
                  </Notice>
                )}
                {missing ? (
                  <PortRepair key={config.generation} config={config} reload={reload} />
                ) : portProblem ? (
                  <small>{t('usbPathHelp')}</small>
                ) : (
                  inputHint && <small>{t(inputHint)}</small>
                )}
                {!portProblem && (
                  <QuickCheck
                    generation={config.generation}
                    key={[instance, m.profileId, m.epoch, config.generation].join(':')}
                  />
                )}
              </>
            ) : (
              <ol className="usb-progress" aria-live="polite" aria-label={t('usbCheckSteps')}>
                {['usbStepRead', 'usbStepReview', 'usbStepConnect'].map((key, i) => (
                  <li key={key} aria-current={i === step ? 'step' : undefined}>
                    <span>{i + 1}</span>
                    {t(key)}
                  </li>
                ))}
              </ol>
            )}
            {inline ? (
              <ProfileSurvey
                key={[instance, m.epoch, m.profileId, m.revision].join(':')}
                inline
                close={close}
              />
            ) : missing ? null : (
              <>
                {!quick && (
                  <div className="usb-overview">
                    <KeyValue
                      items={[
                        [t('profile'), m.profile.name],
                        [
                          t('mode'),
                          config.stage
                            ? t(config.stage === 'laser' ? 'usbLaser' : 'usbMotion')
                            : t('usbNotSet'),
                        ],
                        [t('port'), m.profile.port || '—'],
                      ]}
                    />
                  </div>
                )}
                {config.stage ? (
                  <Notice tone="info">
                    {t(
                      config.stage === 'laser'
                        ? 'usbLaserReview'
                        : config.tested
                          ? 'usbReviewed'
                          : 'usbCheckMotion',
                    )}
                  </Notice>
                ) : (
                  !quick && (
                    <p>
                      {t(
                        !config.custom
                          ? 'usbNeedCopy'
                          : config.issue && config.issue !== 'physicalLocked'
                            ? 'error.' + config.issue
                            : incomplete
                              ? 'usbReadFirst'
                              : 'usbPrepareNext',
                      )}
                    </p>
                  )
                )}
                {config.stage && !dialog && (
                  <UsbStart key={config.installation} config={config} reload={reload} />
                )}
                <div className="row">
                  {step === 0 && surveyButton}
                  {admin &&
                    (config.custom ? (
                      <Button
                        variant={step === 1 && !portProblem ? 'primary' : 'secondary'}
                        title={
                          portProblem
                            ? t(portProblem)
                            : incomplete
                              ? t('usbReadFirst')
                              : t('usbSetupHelp')
                        }
                        disabled={!check || m.inspection || loading || incomplete || !!portProblem}
                        onClick={() => open('setup')}
                      >
                        <SlidersHorizontal />
                        {t('usbEnroll')}
                      </Button>
                    ) : (
                      <Button onClick={() => navigate('connections')}>
                        <SlidersHorizontal />
                        {t('configureCopy')}
                      </Button>
                    ))}
                  {step !== 0 && (!quick || portProblem) && surveyButton}
                  {!admin && !config.stage && <small>{t('usbAskAdmin')}</small>}
                </div>
              </>
            )}
            {config.method === 'key' && admin && (
              <details open={config.issue === 'keyAccess' || undefined}>
                <summary>{t('usbRestoreKey')}</summary>
                <p>{t('usbAclHelp')}</p>
                <pre>
                  {utility}
                  {language === 'de' ? ' --de' : ''} key
                </pre>
              </details>
            )}
            {!inline && dialog === 'survey' && <ProfileSurvey close={close} />}
            {dialog === 'setup' && (
              <Enrollment config={config} close={close} installed={installed} />
            )}
            {dialog === 'installed' && (
              <Begin config={config} recover={false} installed close={close} />
            )}
            {config.stage && (
              <small className="usb-heading">
                <Check size={16} />
                {t('usbNotConnected')}
              </small>
            )}
          </>
        ) : failure && online ? (
          <Notice tone="warning" alert>
            <div className="row wrap">
              {t('usbConfigFailed')} {describe(failure, t)}
              <Button disabled={!check || m.inspection} onClick={() => reload()}>
                <RefreshCw /> {t('retry')}
              </Button>
            </div>
          </Notice>
        ) : (
          <p role="status">{t(online ? 'loading' : 'offline')}</p>
        )}
      </div>
    </Panel>
  )
}
