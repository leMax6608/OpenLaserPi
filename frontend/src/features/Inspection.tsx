import { usePortWatch } from './usb/usePortWatch'
import { useReviewWindow } from './useReviewWindow'
import { useState, useCallback, useEffect, useRef } from 'react'
import { RefreshCw, PlugZap } from 'lucide-react'
import { api, ApiError } from '../api/http'
import { PortSetup } from './usb/PortSetup'
import { onTicketExpiry } from './usb/serialOptions'
import { canRevise } from './machine/profileActions'
import { ReadIssue, ReadStatus, type StatusReply } from './usb/ReadIssue'
import { useApp } from '../components/context'
import { Panel, Notice, Button, IconButton, KeyValue } from '../components/ui'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import type { Port, Observation } from '../api/types'

interface Report {
  protocol: string
  identity: string[]
  captured: number
  units: 'mm' | 'in' | null
  status: { machine?: number[]; work?: number[] }
  settings: Record<string, number>
  samples?: number
  stopped?: boolean
}
interface Discovery {
  generation: string
  ports: Port[]
  enabled: boolean
  ticket: string | null
  queries?: string[]
}

function StatusSample({ data }: { data: Observation }) {
  const { t, language } = useLang()
  const { action, admin, online } = useApp()
  const position = (v: number[] | null) =>
    v?.map((n) => n.toLocaleString(language, { maximumFractionDigits: 5 })).join(' · ') || '—'
  const status = data.status
  return (
    <section className="stack" aria-label={t('watchActive')}>
      <div className="row between">
        <h3>{t('watchActive')}</h3>
        {admin && (
          <Button
            disabled={data.stopping}
            onClick={() => void action(() => api('/machine/observation/' + data.id, 'DELETE'))}
          >
            {t('watchStop')}
          </Button>
        )}
      </div>
      {data.stopping ? (
        <p role="status">{t('watchClosing')}</p>
      ) : !online || (!status && data.samples > 0) ? (
        <Notice alert tone="error">
          {t('watchStale')}
        </Notice>
      ) : status ? (
        <KeyValue
          items={[
            [t('watchState'), t('idle')],
            [t('watchCount'), data.samples],
            [
              t('watchAge'),
              (data.age ?? 0).toLocaleString(language, { maximumFractionDigits: 2 }) + ' s',
            ],
            [t('setupUnits'), data.units || t('unknown')],
            [t('machinePosition'), position(status.machine)],
            [t('workPosition'), position(status.work)],
          ]}
        />
      ) : (
        <p role="status">{t('watchPending')}</p>
      )}
    </section>
  )
}

function Snapshot({ result }: { result: Report }) {
  const { t, language } = useLang()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.scrollIntoView({ block: 'nearest' })
  }, [result])
  const keys = ['20', '21', '22', '30', '31', '32', '110', '111', '130', '131'].filter(
    (k) => k in result.settings,
  )
  const position = (v?: number[]) =>
    v?.map((n) => n.toLocaleString(language, { maximumFractionDigits: 5 })).join(' · ')
  return (
    <section className="stack" aria-label={t('setupProbe')}>
      <h3 ref={heading}>{t('setupProbe')}</h3>
      <Notice>
        {result.stopped && t('watchEnd') + ' '}
        {t('setupProbeWarning')}
      </Notice>
      {result.samples && (
        <p>
          {t('watchCount')} · {result.samples}
        </p>
      )}
      <KeyValue
        items={[
          [t('setupCaptured'), stamp(result.captured, language)],
          [t('protocol'), result.protocol],
          [t('setupUnits'), result.units || t('unknown')],
          [t('machinePosition'), position(result.status.machine)],
          [t('workPosition'), position(result.status.work)],
        ]}
      />
      <h3>{t('setupFirmwareID')}</h3>
      <pre>{result.identity.join('\n')}</pre>
      {result.protocol === 'grbl' && keys.length > 0 && (
        <>
          <h3>{t('setupReported')}</h3>
          <KeyValue
            items={keys.map((k) => ['$' + k + ' · ' + t('setting.' + k), result.settings[k]])}
          />
        </>
      )}
      <details>
        <summary>{t('serialReports')}</summary>
        <pre>{JSON.stringify(result, null, 2)}</pre>
      </details>
    </section>
  )
}

// A single explicit click confirms isolation for one diagnostic session.
// No stored consent, automatic reconnect or fallback to another serial device.
export function QuickConnect() {
  const { t } = useLang()
  const {
    status: { machine: m },
    online,
    action,
  } = useApp()
  const begin = useReviewWindow()
  const [pending, setPending] = useState(false)
  const [failure, fail] = useState<unknown>()
  const [finished, finish] = useState(false)
  const lock = useRef(false)
  const disabled = pending || m.inspection || !online || m.state !== 'disconnected'
  function connect(isolated: boolean) {
    if (!isolated || disabled || lock.current) return
    const visit = begin()
    if (!visit()) return
    lock.current = true
    setPending(true)
    fail(undefined)
    finish(false)
    void action(async () => {
      try {
        const signal = AbortSignal.any([visit.signal, AbortSignal.timeout(45000)])
        const review = await api<Discovery>(
          '/machine/ports?epoch=' + m.epoch,
          'GET',
          undefined,
          signal,
        )
        if (!visit()) return
        const matches = review.ports.filter(
          (p) => p.path === m.profile.port || p.device === m.profile.port,
        )
        if (!review.enabled || !review.ticket || !review.queries?.length || matches.length !== 1) {
          fail('missing')
          return
        }
        await api<Report>(
          '/machine/inspect',
          'POST',
          { ticket: review.ticket, watch: true, isolated },
          signal,
        )
        if (visit()) finish(true)
      } catch (error) {
        if (visit()) {
          if (error instanceof ApiError && error.code === 'inspectionEnded') finish(true)
          else fail(error)
        }
      } finally {
        lock.current = false
        setPending(false)
      }
    })
  }
  if (m.observation) return null
  return (
    <div className="stack small-gap">
      <strong>
        {m.profile.name} · {m.profile.baud} Baud
      </strong>
      <small style={{ overflowWrap: 'anywhere' }}>{m.profile.port}</small>
      <p id="quick-confirm">{t('quickConfirm')}</p>
      <div className="row">
        <Button
          variant="primary"
          aria-describedby="quick-confirm"
          disabled={disabled}
          value="confirm-isolated"
          onClick={(e) => connect(e.currentTarget.value === 'confirm-isolated')}
        >
          <PlugZap />
          {t(pending ? 'connecting' : 'connect')}
        </Button>
        <small>{t('usbQuickScope')}</small>
      </div>
      {finished && <small role="status">{t('quickEnded')}</small>}
      {failure === 'missing' ? (
        <Notice alert>{t('quickMissing')}</Notice>
      ) : (
        failure != null && <ReadIssue error={failure} />
      )}
    </div>
  )
}

export function Inspection() {
  const { t } = useLang()
  const {
    status: { machine: m, instance },
  } = useApp()
  const identity = [instance, m.profileId, m.epoch].join('.')
  const [open, toggle] = useState(false)
  if (m.profile.protocol !== 'grbl' || !m.usb?.enabled) return <Reader key={identity} />
  if (!open && m.observation) return <StatusSample data={m.observation} />
  return (
    <details
      className="usb-extra"
      open={open || !!m.observation}
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>{t('usbMoreTests')}</summary>
      {(open || m.observation) && <Reader key={identity} />}
    </details>
  )
}

function Reader() {
  const { t } = useLang()
  const {
    admin,
    action,
    online,
    status: { machine: m },
  } = useApp()
  const [editing, edit] = useState(false)
  const [isolated, setIsolated] = useState(false)
  const [watch, setWatch] = useState(false)
  const begin = useReviewWindow(
    useCallback(() => {
      setIsolated(false)
      setWatch(false)
    }, []),
  )
  const active = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      active.current?.abort()
    },
    [],
  )
  const [devices, setDevices] = useState<Discovery>()
  const [changed, markChanged] = useState(false)
  const [reply, received] = useState<StatusReply>()
  const [failure, fail] = useState<unknown>()
  const [result, setResult] = useState<Report>()
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const search = useCallback(
    async (keep = false) => {
      if (!keep) {
        setDevices(undefined)
        received(undefined)
        fail(undefined)
        setResult(undefined)
      }
      setWatch(false)
      setIsolated(false)
      setScanning(true)
      await action(async () => setDevices(await api<Discovery>('/machine/ports?epoch=' + m.epoch)))
      setScanning(false)
    },
    [action, m.epoch],
  )
  useEffect(() => {
    if (admin && online) void search()
  }, [admin, online, search])
  usePortWatch(
    admin &&
      online &&
      !scanning &&
      !loading &&
      !m.inspection &&
      !editing &&
      !m.observation &&
      !!devices?.enabled &&
      !!devices.generation,
    (list) => {
      if (!devices || list.generation === devices.generation) return
      markChanged(devices.ports.length > 0)
      void search()
    },
    (error) => {
      setDevices(undefined)
      setIsolated(false)
      setWatch(false)
      fail(error)
    },
  )
  useEffect(() => {
    if (!devices?.ticket) return
    return onTicketExpiry(() => {
      setDevices({ ...devices, ticket: null })
      setIsolated(false)
      setWatch(false)
    })
  }, [devices])
  const match = devices?.ports.find((p) => p.path === m.profile.port || p.device === m.profile.port)
  const adjustable = !!(admin && devices?.enabled && devices.ports.length && canRevise(m))
  const picking = adjustable && (!match || editing)
  const ready =
    !picking &&
    !!match &&
    !!devices?.ticket &&
    !!devices.queries?.length &&
    online &&
    !!devices.enabled &&
    !m.inspection &&
    !loading &&
    !scanning
  const inspect = (statusOnly = false) =>
    void action(async () => {
      const current = begin()
      if (
        !current() ||
        !ready ||
        !isolated ||
        (statusOnly && (watch || m.profile.protocol !== 'grbl'))
      )
        return
      received(undefined)
      fail(undefined)
      setLoading(true)
      setResult(undefined)
      setIsolated(false)
      setDevices({ ...devices, ticket: null })
      const ctrl = new AbortController()
      active.current = ctrl
      try {
        const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(45000)])
        const request = { isolated, ticket: devices.ticket }
        if (statusOnly) {
          const check = await api<StatusReply>(
            '/machine/inspect',
            'POST',
            { ...request, statusOnly },
            signal,
          )
          received(check)
        } else {
          setResult(
            await api<Report>(
              '/machine/inspect',
              'POST',
              { ...request, ...(watch ? { watch: true } : {}) },
              signal,
            ),
          )
        }
      } catch (error) {
        if (!ctrl.signal.aborted) fail(error)
      } finally {
        // A refresh enumerates ports only. A retry always needs fresh consent.
        if (!ctrl.signal.aborted) await search(true)
        active.current = null
        setLoading(false)
      }
    })
  return (
    <Panel
      className="usb-reader"
      title={t('diagnostics')}
      action={
        admin &&
        !m.observation && (
          <IconButton
            label={t('setupGetPorts')}
            disabled={!online || scanning || loading || m.inspection}
            onClick={() => void search()}
          >
            <RefreshCw />
          </IconButton>
        )
      }
    >
      <p>{t('usbReadOnly')}</p>
      {!picking && (
        <div className={m.observation ? 'usb-sampling' : ''}>
          <KeyValue
            items={[
              [t('profile'), m.profile.name],
              [t('port'), m.profile.port || '—'],
              [t('baud'), m.profile.baud],
              [t('serialNumber'), match?.serial || '—'],
            ]}
          />
          {m.observation && <StatusSample data={m.observation} />}
        </div>
      )}
      {admin && !m.observation && (
        <>
          {scanning && <small role="status">{t('loading')}</small>}
          {changed && devices && !scanning && <Notice>{t('usbListChanged')}</Notice>}
          {devices && (
            <>
              {picking && (
                <PortSetup ports={devices.ports} cancel={match ? () => edit(false) : undefined} />
              )}
              {adjustable && !picking && (
                <Button
                  disabled={!online || scanning || loading}
                  onClick={() => {
                    setIsolated(false)
                    setWatch(false)
                    received(undefined)
                    setResult(undefined)
                    fail(undefined)
                    edit(true)
                  }}
                >
                  {t('usbPortEdit')}
                </Button>
              )}
              {!match && !picking && (
                <div>
                  <h3>{t('setupPortChoice')}</h3>
                  {devices.ports.map((p) => (
                    <p key={p.path}>
                      {p.description} · <code>{p.path}</code>
                    </p>
                  ))}
                  {devices.ports.length === 0 && <p>{t('serialUnknown')}</p>}
                </div>
              )}
              {!devices.enabled && <Notice>{t('diagnosticOff')}</Notice>}
              {!picking &&
                devices.ticket &&
                (devices.queries?.length ? (
                  <div>
                    <small>{t('diagnosticRequestPlan')}</small>
                    <code>{devices.queries.join(' → ')}</code>
                    {watch && <small>{t('diagnosticWatchPlan')}</small>}
                  </div>
                ) : (
                  <Notice>{t('diagnosticReviewNew')}</Notice>
                ))}
              {devices.enabled &&
                !picking &&
                devices.ports.length > 0 &&
                (!match || m.inspection || loading || (!devices.ticket && !scanning)) && (
                  <p>
                    {t(
                      !m.profile.port
                        ? m.profileBuiltin
                          ? 'setupNoPort'
                          : 'usbChoosePort'
                        : !match
                          ? 'setupOffPort'
                          : m.inspection || loading
                            ? 'serialPending'
                            : 'serialExpired',
                    )}
                  </p>
                )}
            </>
          )}
          {!picking && devices?.enabled && match && (
            <>
              {m.profile.protocol === 'grbl' && (
                <>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={watch}
                      disabled={!ready}
                      onChange={(e) => {
                        setWatch(e.target.checked)
                        setIsolated(false)
                      }}
                    />
                    {t('watchOption')}
                  </label>
                  {watch && <Notice>{t('watchHint')}</Notice>}
                </>
              )}
              <label className="check">
                <input
                  type="checkbox"
                  checked={isolated}
                  disabled={!ready}
                  onChange={(e) => {
                    markChanged(false)
                    setIsolated(e.target.checked)
                  }}
                />
                {t('isolate')}
              </label>
              {m.profile.protocol === 'grbl' && devices?.ticket && !watch && (
                <small>{t('usbCheckOnce')}</small>
              )}
              <div className="row">
                {m.profile.protocol === 'grbl' && devices?.enabled && !watch && (
                  <Button onClick={() => inspect(true)} disabled={!isolated || !ready}>
                    {t('usbTest')}
                  </Button>
                )}
                <Button variant="primary" onClick={() => inspect()} disabled={!isolated || !ready}>
                  <PlugZap />
                  {t(loading ? 'loading' : watch ? 'watchAction' : 'inspection')}
                </Button>
              </div>
            </>
          )}
          {failure != null && <ReadIssue error={failure} />}
          {reply && <ReadStatus reply={reply} />}
        </>
      )}
      {result && !m.inspection && <Snapshot result={result} />}
      {admin && !m.observation && m.profile.protocol === 'grbl' && !m.usb?.enabled && (
        <details className="usb-extra">
          <summary>{t('usbActivate')}</summary>
          <p>{t('usbDisabled')}</p>
          <p>{t('usbInstallHelp')}</p>
          <pre>sudo bash install.sh --install-deps --serial-control</pre>
        </details>
      )}
    </Panel>
  )
}
