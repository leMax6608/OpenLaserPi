import { useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Crosshair,
  Home,
  LocateFixed,
  RefreshCw,
  Terminal,
  PlugZap,
} from 'lucide-react'
import { api, post } from '../api/http'
import { useApp } from '../components/context'
import { Field, Header, Panel, Notice, Button, KeyValue } from '../components/ui'
import { Position, Metrics } from '../components/Position'
import { JobReadout, MachineState } from '../components/Status'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import type { Port } from '../api/types'

export function Inspection() {
  const { t } = useLang()
  const {
    admin,
    action,
    status: { machine: m },
    navigate,
  } = useApp()
  const [isolated, setIsolated] = useState(false)
  const [devices, setDevices] = useState<{ ports: Port[]; enabled: boolean }>()
  const [result, setResult] = useState<unknown>()
  const [loading, setLoading] = useState(false)
  const inspect = () =>
    void action(async () => {
      setLoading(true)
      try {
        setResult(await post('/machine/inspect', { isolated }))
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
        ]}
      />
      {admin && (
        <>
          <div className="row">
            <Button
              onClick={() => void action(async () => setDevices(await api('/machine/ports')))}
            >
              <RefreshCw />
              {t('port')}
            </Button>
            <Button onClick={() => navigate('profiles')}>{t('profiles')}</Button>
          </div>
          {devices && (
            <>
              <p>{devices.ports.map((p) => p.path).join(', ') || t('unavailable')}</p>
              {!devices.enabled && <Notice>{t('diagnosticOff')}</Notice>}
            </>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={isolated}
              onChange={(e) => setIsolated(e.target.checked)}
            />
            {t('isolate')}
          </label>
          <Button
            onClick={inspect}
            disabled={!isolated || loading || !m.profile.port || devices?.enabled === false}
          >
            <PlugZap />
            {t(loading ? 'loading' : 'inspection')}
          </Button>
        </>
      )}
      {!!result && <pre>{JSON.stringify(result, null, 2)}</pre>}
    </Panel>
  )
}

export default function Control() {
  const { t, language } = useLang()
  const {
    admin,
    online,
    canOperate,
    action,
    control,
    status: { machine: m },
    navigate,
  } = useApp()
  const [delta, increment] = useState(1)
  const [speed, feed] = useState(600)
  const [query, choose] = useState('?')
  const [log, display] = useState<{ time: number; command: string; reply: string }[]>([])
  const [failure, setFailure] = useState('alarm')
  const idle = online && m.state === 'idle' && canOperate
  const jog = (axis: string, sign: number) => control('jog', { axis, delta: sign * delta, speed })
  const refresh = async () => display(await api('/machine/log'))
  return (
    <>
      <Header title={t('machine')} subtitle={m.profile.name}>
        <MachineState />
        {admin && <Button onClick={() => navigate('profiles')}>{t('profiles')}</Button>}
      </Header>
      {!m.simulation ? (
        <Inspection />
      ) : (
        <div className="two-col">
          <div className="stack">
            <Panel
              title={t('manual')}
              action={
                canOperate &&
                online &&
                !m.fault && (
                  <Button
                    disabled={!!m.job}
                    onClick={() => control(m.connected ? 'disconnect' : 'connect')}
                  >
                    {t(m.connected ? 'disconnect' : 'connect')}
                  </Button>
                )
              }
            >
              {!idle && <p>{t(!canOperate ? 'readOnly' : 'needIdle')}</p>}
              <fieldset className="manual" disabled={!idle}>
                <div className="jog">
                  {(
                    [
                      ['Y', 1, ArrowUp, 'up'],
                      ['X', -1, ArrowLeft, 'left'],
                      ['X', 1, ArrowRight, 'right'],
                      ['Y', -1, ArrowDown, 'down'],
                    ] as const
                  ).map(([axis, sign, Icon, where]) => (
                    <Button key={where} className={where} onClick={() => jog(axis, sign)}>
                      <Icon />
                      {axis}
                      {sign === 1 ? '+' : '−'}
                    </Button>
                  ))}
                  <Button
                    className="center"
                    title={t('home')}
                    aria-label={t('home')}
                    disabled={!m.profile.capabilities.homing}
                    onClick={() => control('home', { speed })}
                  >
                    <Home />
                  </Button>
                </div>
                <div className="stack">
                  <Field label={t('increment') + ' (mm)'}>
                    <select value={delta} onChange={(e) => increment(+e.target.value)}>
                      {[0.1, 1, 5, 10, 25, 50].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('speed') + ' (mm/min)'}>
                    <input
                      type="number"
                      min={1}
                      max={m.profile.maxFeed ?? 6000}
                      value={speed || ''}
                      onChange={(e) => feed(+e.target.value)}
                    />
                  </Field>
                  {m.profile.axes.length === 3 && (
                    <div className="row">
                      {[-1, 1].map((n) => (
                        <Button key={n} onClick={() => jog(m.profile.axes[2], n)}>
                          {m.profile.axes[2]} {n < 0 ? '−' : '+'}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </fieldset>
              <div className="row">
                <Button disabled={!idle} onClick={() => control('origin')}>
                  <Crosshair />
                  {t('origin')}
                </Button>
                <Button disabled={!idle} onClick={() => control('return', { speed })}>
                  <LocateFixed />
                  {t('return')}
                </Button>
                {m.profile.capabilities.air && (
                  <Button
                    disabled={!idle}
                    aria-pressed={!!m.air}
                    onClick={() => control('air', { enabled: !m.air })}
                  >
                    {t('air')} · {t(m.air ? 'on' : 'off')}
                  </Button>
                )}
              </div>
            </Panel>
            {canOperate && (
              <Panel
                title={
                  <>
                    <Terminal />
                    {t('console')}
                  </>
                }
                action={
                  <Button onClick={() => void action(refresh)}>
                    <RefreshCw />
                    {t('log')}
                  </Button>
                }
              >
                <p>{t('consoleInfo')}</p>
                <div className="row">
                  <select
                    aria-label={t('query')}
                    value={query}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {['?', '$I', '$$', '$G', '$#'].map((q) => (
                      <option key={q}>{q}</option>
                    ))}
                  </select>
                  <Button
                    disabled={!idle}
                    onClick={() =>
                      void action(async () => {
                        await post('/machine/console', { command: query })
                        await refresh()
                      })
                    }
                  >
                    {t('query')}
                  </Button>
                </div>
                {log.length > 0 && (
                  <pre>
                    {log
                      .map((l) => stamp(l.time, language) + '  › ' + l.command + '\n' + l.reply)
                      .join('\n')}
                  </pre>
                )}
              </Panel>
            )}
          </div>
          <div className="stack">
            <Panel title={t('coordinates')}>
              <Position />
              <Metrics />
              <JobReadout />
            </Panel>
            {admin && (
              <Panel title={t('inject')}>
                <div className="row">
                  <select
                    aria-label={t('fault')}
                    value={failure}
                    onChange={(e) => setFailure(e.target.value)}
                  >
                    {[
                      'alarm',
                      'reset',
                      'door',
                      'linkLost',
                      'timeout',
                      'badFrame',
                      'controllerError',
                      'stall',
                    ].map((k) => (
                      <option key={k} value={k}>
                        {t(k)}
                      </option>
                    ))}
                  </select>
                  <Button
                    disabled={
                      !online || !m.connected || !!m.fault || (failure === 'stall' && !m.job)
                    }
                    onClick={() => void action(() => post('/machine/inject', { kind: failure }))}
                  >
                    {t('inject')}
                  </Button>
                </div>
              </Panel>
            )}
          </div>
        </div>
      )}
    </>
  )
}
