import { Cable, PlugZap, RefreshCw, SlidersHorizontal, Unplug } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, post } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Field, IconButton, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { canRevise } from '../machine/profileActions'
import { useReviewWindow } from '../useReviewWindow'
import { KeyRecovery } from './LocalInstallation'
import { type SetupInfo, needsKey, useUsbSetup } from './useUsbSetup'
import { savedDevice } from './savedDevice'
import { ReadIssue } from './ReadIssue'
import './connection.css'

export function portIssue(config: SetupInfo) {
  switch (config.portState) {
    case 'missing':
      return 'usbPathMissing'
    case 'ambiguous':
      return 'usbPathDuplicate'
    case 'unsupported':
      return 'usbPathUnsupported'
    case 'unselected':
      return 'usbPathSelect'
    case 'detected':
      return config.issue === 'serialReview' ? 'usbDeviceChanged' : null
    default:
      return 'usbPathUnknown'
  }
}

export function PortSummary({ config }: { config: SetupInfo }) {
  const {
    status: {
      machine: { profile },
    },
  } = useApp()
  const { t } = useLang()
  const issue = portIssue(config)
  const Icon = issue ? Unplug : Cable
  return (
    <div className="usb-port-summary" role="status">
      <Icon aria-hidden />
      <div>
        <strong>{t(issue ?? 'usbPathFound')}</strong>
        {profile.port && (
          <small>
            <span>{profile.port}</span> ·{' '}
            <span className="usb-speed">
              {profile.baud} {t('usbBaudUnit')}
            </span>
          </small>
        )}
      </div>
    </div>
  )
}

// The server rechecks the inventory and changes only the saved port. Never
// preselect a replacement, even if a single USB adapter is present.
export function PortRepair({ config, reload }: { config: SetupInfo; reload: () => void }) {
  const {
    status: { machine: m, instance },
    admin,
    online,
    action,
  } = useApp()
  const { t } = useLang()
  const [path, choose] = useState('')
  const [busy, working] = useState(false)
  const hint = useId()
  const { alternatives, generation } = config
  if (!admin || !alternatives || !generation || !canRevise(m))
    return <small>{t('usbPathHelp')}</small>
  if (!alternatives.ports.length)
    return (
      <div className="usb-repair">
        <p role="status">{t(alternatives.found ? 'usbNoVerifiedPort' : 'usbNoSerialDevice')}</p>
        <Button onClick={reload} disabled={!online || m.inspection}>
          <RefreshCw /> {t('setupGetPorts')}
        </Button>
      </div>
    )
  const ready =
    online &&
    !busy &&
    !m.inspection &&
    config.instance === instance &&
    config.epoch === m.epoch &&
    config.profileId === m.profileId &&
    alternatives.ports.some((port) => port.path === path)
  async function save() {
    if (!ready) return
    working(true)
    const saved = await action(
      () =>
        api('/profiles/' + m.profileId + '/selected?revision=' + m.revision, 'PUT', {
          instance,
          epoch: m.epoch,
          generation,
          port: path,
        }),
      t('usbPortSaved'),
    )
    if (!saved) {
      choose('')
      working(false)
      reload()
    }
  }
  return (
    <div className="usb-repair">
      <Field label={t('usbChooseReplacement')}>
        <select
          value={path}
          disabled={busy || m.inspection || !online}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">{t('surveyChoose')}</option>
          {alternatives.ports.map((p) => (
            <option key={p.path} value={p.path}>
              {p.description ? p.description + ' · ' : ''}
              {p.path}
            </option>
          ))}
        </select>
      </Field>
      {path && <code>{path}</code>}
      {path && !path.startsWith('/dev/serial/by-id/') && <small>{t('usbPortTemporary')}</small>}
      <small id={hint}>{t('usbReplaceHint')}</small>
      <Button
        variant="primary"
        aria-describedby={hint}
        disabled={!ready}
        onClick={() => void save()}
      >
        <Cable /> {t(busy ? 'loading' : 'usbReplacePort')}
      </Button>
    </div>
  )
}

function MonitorIssue({ code, usb }: { code: string; usb?: unknown }) {
  const { t } = useLang()
  const [issue] = useState(() => new ApiError(code, 409, undefined, usb))
  return (
    <div>
      <strong>{t('usbMonitorEnded')}</strong>
      <ReadIssue error={issue} />
    </div>
  )
}

// The action is fixed before the click. Failure never retries, changes
// connection mode, or chooses a different device.
export function UsbStart({
  config,
  reload,
  monitor = false,
  children,
}: {
  config: SetupInfo
  reload: () => void
  monitor?: boolean
  children?: ReactNode
}) {
  const {
    status: { machine: m, instance },
    action,
    online,
    admin,
    canOperate,
  } = useApp()
  const { t } = useLang()
  const [busy, working] = useState(false)
  const pending = useRef(false)
  const review = useReviewWindow()
  const label = useId()
  const ready =
    online &&
    canOperate &&
    !m.job &&
    !m.fault &&
    !m.inspection &&
    !m.usb?.active &&
    m.state === 'disconnected' &&
    !portIssue(config) &&
    config.instance === instance &&
    config.profileId === m.profileId &&
    config.epoch === m.epoch &&
    (monitor
      ? admin && !config.stage && !!config.generation
      : !!config.stage &&
        !config.issue &&
        !!config.installation &&
        /^[a-f0-9]{64}$/.test(config.installation))
  async function connect(confirmation: string) {
    const confirmed = confirmation === 'present-and-isolated'
    const current = review()
    if (!confirmed || !ready || pending.current || !current()) return
    pending.current = true
    working(true)
    const stamp = { instance, epoch: m.epoch }
    const consent = { ...stamp, present: confirmed, isolated: confirmed }
    const opened = await action(async () => {
      if (!monitor)
        return post('/machine/usb/open', { ...consent, installation: config.installation })
      const signal = AbortSignal.any([current.signal, AbortSignal.timeout(10000)])
      const { ticket } = await savedDevice(stamp, config.generation, signal)
      if (!current() || signal.aborted) return
      return post('/machine/usb/monitor', { ...consent, ticket })
    })
    if (!opened && current()) reload()
    pending.current = false
    working(false)
  }
  return (
    <div className="usb-start">
      {m.monitorError && <MonitorIssue key={m.epoch} {...m.monitorError} />}
      <div id={label} className="usb-start-message">
        <strong>
          {t(monitor ? 'usbReadMode' : config.stage === 'motion' ? 'usbMotion' : 'usbLaser')}
        </strong>
        <small>{t(monitor ? 'usbMonitorConsent' : 'usbConnectConsent')}</small>
        {!monitor && m.profile.firmware === '1.1h.20220925' && <small>{t('usbRadioStop')}</small>}
      </div>
      <div className="row">
        <Button
          variant="primary"
          aria-describedby={label}
          disabled={!ready || busy}
          value="present-and-isolated"
          onClick={(event) => void connect(event.currentTarget.value)}
        >
          <PlugZap aria-hidden />
          {t(busy ? 'connecting' : monitor ? 'usbConnectRead' : 'connect')}
        </Button>
        {children}
      </div>
    </div>
  )
}

function nextStep(config: SetupInfo, admin: boolean, incomplete: boolean) {
  const issue = portIssue(config)
  if (issue === 'usbPathSelect') return admin ? 'usbReadFirst' : 'usbAskAdmin'
  if (issue) return 'usbPathHelp'
  if (config.issue && config.issue !== 'physicalLocked') return 'error.' + config.issue
  if (!admin) return 'usbAskAdmin'
  return incomplete ? 'usbReadFirst' : 'usbSetupPending'
}

export function UsbOverview() {
  const {
    status: { machine: m },
    admin,
    chooseLaser,
    navigate,
  } = useApp()
  const { t } = useLang()
  const { config, loading, failure, reload, incomplete } = useUsbSetup(false, true)
  const issue = config && portIssue(config)
  const editable = issue && admin && canRevise(m) && !incomplete
  return (
    <div className="usb-overview-start">
      {failure ? (
        <>
          <Notice tone="error" alert>
            {t('usbConfigFailed')} {describe(failure, t)}
          </Notice>
          <Button onClick={reload}>
            <RefreshCw />
            {t('retry')}
          </Button>
        </>
      ) : !config ? (
        <p role="status">{t('loading')}</p>
      ) : (
        <>
          <div className="usb-overview-line">
            <PortSummary config={config} />
            {(!editable || config.alternatives?.ports.length !== 0) && (
              <IconButton
                label={t('usbReload')}
                disabled={loading || m.inspection}
                onClick={reload}
              >
                <RefreshCw />
              </IconButton>
            )}
          </div>
          {m.inspection ? (
            <p role="status">{t(m.observation ? 'usbQuickScope' : 'serialPending')}</p>
          ) : editable && config.alternatives && issue === 'usbPathMissing' ? (
            <PortRepair key={config.generation} config={config} reload={reload} />
          ) : needsKey(config) ? (
            <>
              {admin && config.custom && !issue && config.generation && (
                <UsbStart config={config} reload={reload} monitor />
              )}
              <KeyRecovery config={config} admin={admin} />
            </>
          ) : config.stage && !issue && !config.issue ? (
            <UsbStart config={config} reload={reload} />
          ) : admin && config.custom && !config.stage && !issue && config.generation ? (
            <UsbStart config={config} reload={reload} monitor />
          ) : (
            <>
              <p>{t(nextStep(config, admin, incomplete))}</p>
              <Button onClick={editable ? chooseLaser : () => navigate('machine')}>
                <SlidersHorizontal />
                {t(editable ? 'usbReviewPort' : 'usbShowMachine')}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  )
}

export function UsbDisconnect() {
  const {
    status: { machine: m, instance },
    online,
    canOperate,
    action,
  } = useApp()
  const { t } = useLang()
  const [busy, working] = useState(false)
  if (!canOperate || !m.usb?.active) return null
  const idle =
    online &&
    m.connected &&
    !m.job &&
    !m.air &&
    !m.usb.uncertain &&
    (m.state === 'idle' || m.state === 'unreferenced')
  async function disconnect() {
    if (!idle || busy) return
    working(true)
    await action(() => post('/machine/usb/close', { instance, epoch: m.epoch }))
    working(false)
  }
  return (
    <Button disabled={!idle || busy} onClick={() => void disconnect()}>
      <Unplug />
      {t('disconnect')}
    </Button>
  )
}
