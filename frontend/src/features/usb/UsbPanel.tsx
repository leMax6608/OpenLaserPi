import { ErrorHelp } from '../../components/ErrorHelp'
import { PanelHint, SetupProgress } from './ControlMethod'
import { useMonitor } from './Monitor'
import { Inspection } from '../Inspection'
import { QuickCheck } from './QuickCheck'
import { useState, useEffect, useCallback } from 'react'
import { Cable, Check, Home, PowerOff, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { post } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, IconButton, KeyValue, Modal, Notice, Panel } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { needsKey, useUsbSetup, type SetupInfo } from './useUsbSetup'
import { UsbDisconnect, UsbStart, PortRepair, PortSummary, portIssue } from './UsbStart'
import { Enrollment } from './Enrollment'
import { KeyRecovery, LocalCommand, utility } from './LocalInstallation'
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

function Recovery({ close }: { close: () => void }) {
  const {
    status: { machine: m, instance },
    action,
    online,
  } = useApp()
  const { t } = useLang()
  const [stamp] = useState({ epoch: m.epoch, instance })
  const [isolated, isolate] = useState(false)
  const visit = useReviewWindow(isolate)
  const [busy, working] = useState(false)
  const fresh = online && !m.inspection && m.epoch === stamp.epoch && stamp.instance === instance
  const send = async () => {
    const current = visit()
    if (!fresh || busy || !isolated || !current()) return
    isolate(false)
    working(true)
    if (
      await action(() =>
        post('/machine/usb/recover', {
          ...stamp,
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
      <KeyValue
        items={[
          [t('profile'), m.profile.name],
          [t('port'), m.profile.port],
          [t('firmware'), m.profile.firmware],
        ]}
      />
      <Notice>{t(recoveryText(m.usb?.incident?.phase))}</Notice>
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
          {t('usbAcknowledge')}
        </Button>
      </div>
    </div>
  )
  return (
    <Modal
      title={t('usbRecover')}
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
    status: { machine: m },
    control,
    admin,
    canOperate,
    online,
  } = useApp()
  const { t, number } = useLang()
  const usb = m.usb!
  const xyz = (values: number[]) =>
    values.map((n, i) => 'XYZ'[i] + ' ' + number(n, '', 3)).join(' · ') + ' mm'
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
            <UsbDisconnect />
          </div>
        )
      }
    >
      <div className="stack small-gap">
        {!online || usb.uncertain ? (
          <Notice tone="error" alert>
            {t('usbUncertain')}
          </Notice>
        ) : closing ? (
          <Notice tone="warning" alert>
            {t('usbStopping')}
          </Notice>
        ) : m.state === 'connecting' ? (
          <Notice tone="info">{t(m.state)}</Notice>
        ) : (
          <>
            <KeyValue
              items={[
                [t('mode'), t(usb.stage === 'laser' ? 'usbLaser' : 'usbMotion')],
                [t('usbController'), usb.controller || '—'],
                [t('machinePosition'), usb.raw ? xyz(usb.raw) : '—'],
                [
                  t('usbInput'),
                  t(
                    usb.method === 'panel'
                      ? 'usbPanelActive'
                      : usb.method === 'gpio'
                        ? 'usbGpio'
                        : 'usbKey',
                  ),
                ],
              ]}
            />
            {usb.raw && !reference && m.position && m.work && (
              <details>
                <summary>{t('usbCoordinateFrames')}</summary>
                <p>{t('usbCoordinateHelp')}</p>
                <KeyValue
                  items={[
                    [t('machinePosition'), xyz(usb.raw)],
                    [t('usbBedPosition'), xyz(m.position)],
                    [t('workPosition'), xyz(m.work)],
                  ]}
                />
              </details>
            )}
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
              <small>
                {usb.method === 'panel' ? (
                  <PanelHint stage={usb.stage} owner={usb.owned} />
                ) : (
                  t('usbNoSensing')
                )}
              </small>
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
  const [dialog, open] = useState<'recover' | 'setup' | 'survey'>()
  const { config, loading, failure, check, incomplete, enabled, active, display, reload } =
    useUsbSetup(!!dialog)
  const [confirmed, markConfirmed] = useState<string | null>(null)
  useEffect(() => {
    open(undefined)
    markConfirmed(null)
  }, [m.profileId, m.epoch, instance, check])
  // Live status updates must not keep restarting the local receipt timer.
  const installed = useCallback(
    (info: SetupInfo) => {
      display(info)
      markConfirmed(info.installation)
      open(undefined)
    },
    [display],
  )
  const reader = useMonitor(installed)
  const close = () => open(undefined)
  if (active) return <Active />
  if (reader)
    return (
      <Panel className="usb-setup" title={t('profileSerial')}>
        {reader}
      </Panel>
    )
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
        {dialog === 'recover' && <Recovery close={close} />}
      </Panel>
    )
  const diagnostics = <Inspection key={m.profileId + '-' + m.epoch + '-' + online} />
  if (!enabled) return diagnostics
  const portProblem = config && portIssue(config)
  const monitor = admin && config?.custom && !config.stage && !portProblem && !!config.generation
  const inline = admin && check && incomplete && config?.custom && !config.stage && !monitor
  const missing = config?.alternatives && portProblem === 'usbPathMissing' && !inline
  const inputHint = monitor && localInputHint(m.profile.capabilities, config.keys.length)
  const setupButton =
    admin &&
    config?.custom &&
    (incomplete ? (
      <Button disabled={!check || m.inspection || loading} onClick={() => open('survey')}>
        <SlidersHorizontal />
        {t('surveyTitle')}
      </Button>
    ) : (
      <Button
        title={portProblem ? t(portProblem) : t('usbSetupHelp')}
        disabled={
          !check ||
          m.inspection ||
          loading ||
          incomplete ||
          !!portProblem ||
          config.issue === 'legacyPanel'
        }
        onClick={() => open('setup')}
      >
        <SlidersHorizontal />
        {t('usbEnroll')}
      </Button>
    ))
  return (
    <>
      <Panel
        className="usb-setup"
        title={t('profileSerial')}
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
              {inline ? (
                <ProfileSurvey
                  key={[instance, m.epoch, m.profileId, m.revision].join(':')}
                  inline
                  close={close}
                />
              ) : (
                <>
                  <PortSummary config={config} />
                  {missing ? (
                    <PortRepair key={config.generation} config={config} reload={reload} />
                  ) : needsKey(config) ? (
                    <>
                      {monitor && <UsbStart config={config} reload={reload} monitor />}
                      <KeyRecovery config={config} admin={admin} />
                      {admin && (
                        <details className="usb-optional">
                          <summary>{t('usbKeyReplace')}</summary>
                          <p>{t('usbAclHelp')}</p>
                          {setupButton}
                        </details>
                      )}
                    </>
                  ) : config.stage || monitor ? (
                    <>
                      {confirmed && confirmed === config.installation && (
                        <div className="usb-heading" role="status">
                          <Check size={16} />
                          {t('usbLocalConfirmed')}
                        </div>
                      )}
                      {config.issue && config.issue !== 'physicalLocked' && (
                        <Notice>
                          {t('error.' + config.issue)}
                          <ErrorHelp fallback="guideUsb" />
                        </Notice>
                      )}
                      {config.issue === 'legacyPanel' && admin && (
                        <LocalCommand
                          value={utility + (language === 'de' ? ' --de remove' : ' remove')}
                        />
                      )}
                      {config.stage && !dialog && <SetupProgress config={config} />}
                      {!dialog && (
                        <UsbStart
                          key={config.installation ?? config.generation}
                          config={config}
                          reload={reload}
                          monitor={!!monitor}
                        >
                          {setupButton}
                        </UsbStart>
                      )}
                      {config.stage && (
                        <small>
                          {config.method === 'panel' && <PanelHint stage={config.stage} />}
                          {config.stage === 'motion' ? (
                            <span> {t(config.tested ? 'usbReviewed' : 'usbCheckMotion')}</span>
                          ) : (
                            config.method !== 'panel' && t('usbLaserReview')
                          )}
                        </small>
                      )}
                      {monitor && (
                        <Inspection
                          key={[instance, m.profileId, m.epoch, config.generation].join(':')}
                        >
                          {inputHint && <p>{t(inputHint)}</p>}
                          <QuickCheck generation={config.generation} />
                        </Inspection>
                      )}
                    </>
                  ) : !admin ? (
                    <small>{t('usbAskAdmin')}</small>
                  ) : !config.custom ? (
                    <>
                      <p>{t('usbNeedCopy')}</p>
                      <Button onClick={() => navigate('connections')}>
                        <SlidersHorizontal />
                        {t('configureCopy')}
                      </Button>
                    </>
                  ) : (
                    <>
                      <p>{t(portProblem ? 'usbPathHelp' : 'usbReadFirst')}</p>
                      <Button
                        disabled={!check || m.inspection || loading}
                        onClick={() => open('survey')}
                      >
                        <Cable />
                        {t('surveyTitle')}
                      </Button>
                    </>
                  )}
                </>
              )}
              {config.method === 'key' && admin && !needsKey(config) && (
                <details>
                  <summary>{t('usbRestoreKey')}</summary>
                  <p>{t('usbAclHelp')}</p>
                  <LocalCommand value={utility + (language === 'de' ? ' --de key' : ' key')} />
                </details>
              )}
              {!inline && dialog === 'survey' && <ProfileSurvey close={close} />}
              {dialog === 'setup' && (
                <Enrollment config={config} close={close} installed={installed} />
              )}
            </>
          ) : failure && online ? (
            <Notice tone="warning" alert>
              <div className="row wrap">
                {t('usbConfigFailed')} {describe(failure, t)}
                <ErrorHelp fallback="guideUsb" />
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
      {!monitor && diagnostics}
    </>
  )
}
