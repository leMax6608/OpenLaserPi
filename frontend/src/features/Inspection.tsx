import { useState, useCallback, useEffect } from 'react'
import { RefreshCw, PlugZap } from 'lucide-react'
import { api, post } from '../api/http'
import { useApp } from '../components/context'
import { Panel, Notice, Button, KeyValue } from '../components/ui'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import type { Port } from '../api/types'

interface Report {
  protocol: string
  identity: string[]
  captured: number
  units: 'mm' | 'in' | null
  status: { machine?: number[]; work?: number[] }
  settings: Record<string, number>
}
interface Discovery {
  ports: Port[]
  enabled: boolean
  ticket: string | null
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
      <Notice>{t('setupProbeWarning')}</Notice>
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
  const [devices, setDevices] = useState<Discovery>()
  const [result, setResult] = useState<Report>()
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const search = useCallback(async () => {
    setDevices(undefined)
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
      try {
        setResult(await post<Report>('/machine/inspect', { isolated, ticket: devices.ticket }))
      } finally {
        setLoading(false)
      }
    })
  return (
    <Panel title={t('diagnostics')}>
      <Notice>{t('diagnosticsOnly')}</Notice>
      <KeyValue
        items={[
          [t('profile'), m.profile.name],
          [t('port'), m.profile.port || '—'],
          [t('baud'), m.profile.baud],
          [t('serialNumber'), match?.serial || '—'],
        ]}
      />
      {admin && (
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
            {t(loading ? 'loading' : 'inspection')}
          </Button>
        </>
      )}
      {result && <Snapshot result={result} />}
    </Panel>
  )
}
