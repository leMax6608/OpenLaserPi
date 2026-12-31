import { Cable, PlugZap, RefreshCw, SlidersHorizontal, Unplug } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { api, post } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Field, IconButton, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { canRevise } from '../machine/profileActions'
import { useReviewWindow } from '../useReviewWindow'
import { type SetupInfo, useUsbSetup } from './useUsbSetup'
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
            {profile.port} · {profile.baud} {t('usbBaudUnit')}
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

// An explicit on-site acknowledgment opens only the reviewed installation.
// Control intents (including homing) require their own local authorization.
export function UsbStart({ config, reload }: { config: SetupInfo; reload: () => void }) {
  const {
    status: { machine: m, instance },
    action,
    online,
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
    config.stage &&
    !config.issue &&
    config.instance === instance &&
    config.profileId === m.profileId &&
    config.epoch === m.epoch &&
    config.installation &&
    /^[a-f0-9]{64}$/.test(config.installation)
  async function confirmAndConnect(confirmation: string) {
    const confirmed = confirmation === 'present-and-isolated'
    const current = review()
    if (!confirmed || !ready || pending.current || !current()) return
    pending.current = true
    working(true)
    const opened = await action(() =>
      post('/machine/usb/open', {
        instance,
        epoch: m.epoch,
        installation: config.installation,
        present: confirmed,
        isolated: confirmed,
      }),
    )
    if (!opened && current()) reload()
    pending.current = false
    working(false)
  }
  return (
    <div className="usb-start">
      <p id={label}>{t('usbConnectConsent')}</p>
      <Button
        variant="primary"
        aria-describedby={label}
        disabled={!ready || busy}
        value="present-and-isolated"
        onClick={(event) => void confirmAndConnect(event.currentTarget.value)}
      >
        <PlugZap aria-hidden />
        {t(busy ? 'connecting' : 'usbConfirmConnect')}
      </Button>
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
          ) : config.stage && !issue && !config.issue ? (
            <>
              <strong>{t(config.stage === 'motion' ? 'usbMotion' : 'usbLaser')}</strong>
              <UsbStart config={config} reload={reload} />
            </>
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
