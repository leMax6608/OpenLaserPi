import { useState, useCallback, useEffect, useRef } from 'react'
import { RefreshCw, PlugZap } from 'lucide-react'
import { api } from '../api/http'
import { ReadIssue, ReadStatus } from './usb/ReadIssue'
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
  const keys = ['20', '21', '22', '30', '31', '32', '110', '111', '130', '131'].filter(
    (k) => k in result.settings,
  )
  const position = (v?: number[]) =>
    v?.map((n) => n.toLocaleString(language, { maximumFractionDigits: 5 })).join(' · ')
  return (
    <section className="stack" aria-label={t('setupProbe')}>
      <h3>{t('setupProbe')}</h3>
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

export function Inspection() {
  const { t } = useLang()
  const {
    status: { machine: m },
  } = useApp()
  const [open, toggle] = useState(false)
  if (m.profile.protocol !== 'grbl' || !m.usb?.enabled) return <Reader />
  return (
    <details
      className="usb-extra"
      open={open || !!m.observation}
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>{t('usbMoreTests')}</summary>
      {(open || m.observation) && <Reader />}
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
  const [isolated, setIsolated] = useState(false)
  const [watch, setWatch] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      active.current?.abort()
    },
    [],
  )
  const [devices, setDevices] = useState<Discovery>()
  const [reply, received] = useState<string>()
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
  useEffect(() => {
    if (!devices?.ticket) return
    const id = setTimeout(() => {
      setDevices({ ...devices, ticket: null })
      setIsolated(false)
    }, 115000)
    return () => clearTimeout(id)
  }, [devices])
  const match = devices?.ports.find((p) => p.path === m.profile.port || p.device === m.profile.port)
  const ready =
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
      if (!ready || !isolated || (statusOnly && (watch || m.profile.protocol !== 'grbl'))) return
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
          const check = await api<{ state: string }>(
            '/machine/inspect',
            'POST',
            { ...request, statusOnly },
            signal,
          )
          received(check.state)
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
        // Refresh only the inventory after a one-shot status request. A new
        // inspection still requires an unchecked, explicit isolation review.
        if (statusOnly && !ctrl.signal.aborted) await search(true)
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
      {admin && !m.observation && (
        <>
          {scanning && <small role="status">{t('loading')}</small>}
          {devices && (
            <>
              {!match && (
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
              {devices.ticket &&
                (devices.queries?.length ? (
                  <div>
                    <small>{t('diagnosticRequestPlan')}</small>
                    <code>{devices.queries.join(' → ')}</code>
                    {watch && <small>{t('diagnosticWatchPlan')}</small>}
                  </div>
                ) : (
                  <Notice>{t('diagnosticReviewNew')}</Notice>
                ))}
              {devices.enabled && (!match || m.inspection || loading || !devices.ticket) && (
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
          {m.profile.protocol === 'grbl' && devices?.enabled && match && (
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
              onChange={(e) => setIsolated(e.target.checked)}
            />
            {t('isolate')}
          </label>
          {m.profile.protocol === 'grbl' && devices?.ticket && !watch && (
            <small>{t('usbCheckOnce')}</small>
          )}
          <div className="row">
            {m.profile.protocol === 'grbl' && devices?.enabled && !watch && (
              <Button
                onClick={() => inspect(true)}
                disabled={!isolated || !ready}
                variant="primary"
              >
                {t('usbTest')}
              </Button>
            )}
            <Button onClick={() => inspect()} disabled={!isolated || !ready}>
              <PlugZap />
              {t(loading ? 'loading' : watch ? 'watchAction' : 'inspection')}
            </Button>
          </div>
          {failure != null && <ReadIssue error={failure} />}
          {reply && <ReadStatus state={reply} />}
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
