import { useState, useCallback, useEffect, useRef } from 'react'
import { RefreshCw, PlugZap } from 'lucide-react'
import { api } from '../api/http'
import { useApp } from '../components/context'
import { Panel, Notice, Button, KeyValue } from '../components/ui'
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
    admin,
    action,
    online,
    status: { machine: m },
    navigate,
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
  const [result, setResult] = useState<Report>()
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const search = useCallback(async () => {
    setDevices(undefined)
    setWatch(false)
    setResult(undefined)
    setIsolated(false)
    setScanning(true)
    await action(async () => setDevices(await api<Discovery>('/machine/ports?epoch=' + m.epoch)))
    setScanning(false)
  }, [action, m.epoch])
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
  const inspect = () =>
    void action(async () => {
      if (!ready || !isolated) return
      setLoading(true)
      setResult(undefined)
      setIsolated(false)
      setDevices({ ...devices, ticket: null })
      const ctrl = new AbortController()
      active.current = ctrl
      try {
        setResult(
          await api<Report>(
            '/machine/inspect',
            'POST',
            { isolated, ticket: devices.ticket, ...(watch ? { watch: true } : {}) },
            AbortSignal.any([ctrl.signal, AbortSignal.timeout(45000)]),
          ),
        )
      } catch (error) {
        if (!ctrl.signal.aborted) throw error
      } finally {
        active.current = null
        setLoading(false)
      }
    })
  return (
    <Panel title={t('diagnostics')}>
      <Notice>{t('diagnosticsOnly')}</Notice>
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
          <div className="row">
            <Button
              disabled={!online || scanning || loading || m.inspection}
              onClick={() => void search()}
            >
              <RefreshCw />
              {t(scanning ? 'loading' : 'setupGetPorts')}
            </Button>
            <Button onClick={() => navigate('profiles')}>{t('profiles')}</Button>
          </div>
          {devices && (
            <>
              <div>
                <h3>{t('setupPortChoice')}</h3>
                {devices.ports.map((p) => (
                  <p key={p.path}>
                    {p.description} · <code>{p.path}</code>
                  </p>
                ))}
                {devices.ports.length === 0 && <p>{t('serialUnknown')}</p>}
              </div>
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
              <p>
                {t(
                  !m.profile.port
                    ? 'setupNoPort'
                    : !match
                      ? 'setupOffPort'
                      : m.inspection || loading
                        ? 'serialPending'
                        : !devices.ticket && devices.enabled
                          ? 'serialExpired'
                          : 'serialCheck',
                )}
              </p>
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
          <Button onClick={inspect} disabled={!isolated || !ready}>
            <PlugZap />
            {t(loading ? 'loading' : watch ? 'watchAction' : 'inspection')}
          </Button>
        </>
      )}
      {result && !m.inspection && <Snapshot result={result} />}
    </Panel>
  )
}
