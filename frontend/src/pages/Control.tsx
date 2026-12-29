import { useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Crosshair,
  Plus,
  Pencil,
  Home,
  LocateFixed,
  RefreshCw,
  Terminal,
} from 'lucide-react'
import { api, post } from '../api/http'
import { useApp } from '../components/context'
import { Field, Header, Panel, Button } from '../components/ui'
import { Position, Metrics } from '../components/Position'
import { JobReadout } from '../components/Status'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import { UsbPanel } from '../features/usb/UsbPanel'
import { EditProfile } from '../features/machine/EditProfile'
import { newLaser } from '../features/newLaser'
import { canRevise } from '../features/machine/profileActions'
import { canSelect } from '../features/machine/profileDraft'
import { Inspection } from '../features/Inspection'
import { jogIssue } from '../features/machine/travel'
import { TravelPicker } from '../features/machine/TravelPicker'

export default function Control() {
  const { t, language, number, decimal } = useLang()
  const {
    admin,
    online,
    canOperate,
    action,
    control,
    status: { machine: m },
    navigate,
  } = useApp()
  const [adding, add] = useState(false)
  const [editing, edit] = useState<{ id: string; revision: number }>()
  const [delta, increment] = useState(1)
  const [speed, feed] = useState(Math.min(600, m.profile.maxFeed ?? 600))
  const [unit, setUnit] = useState('mm/min')
  const [angle, setAngle] = useState(5)
  const [angularSpeed, setAngularSpeed] = useState(180)
  const inches = unit === 'in/min'
  const rotary = m.profile.axes === 'XYA'
  const length = inches ? 25.4 : 1
  const factor = unit === 'mm/s' ? 60 : length
  const maximum = m.usb?.feedLimit ?? m.profile.maxFeed ?? 0
  const validLinear = speed >= 1 && speed <= maximum
  const validAngle = !rotary || (angularSpeed >= 1 && angularSpeed <= 3600)
  const ready = validLinear && validAngle
  const steps = inches
    ? [0.001, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2]
    : [0.01, 0.1, 1, 5, 10, 25, 50, 100]
  const choices = [...new Set([delta, ...steps.map((n) => +(n * length).toFixed(6))])].sort(
    (a, b) => a - b,
  )
  const motion = { speed, angularSpeed: rotary ? angularSpeed : 180 }
  const [query, choose] = useState('?')
  const [log, display] = useState<{ time: number; command: string; reply: string }[]>([])
  const [failure, setFailure] = useState('alarm')
  const free =
    online && m.state === 'idle' && canOperate && m.connected && (m.simulation || !!m.usb?.owned)
  const idle = free && (m.simulation || !m.air)
  const smallStep = !!m.usb?.steps?.some((steps) => steps * delta < 1)
  const jog = (axis: string, sign: number) =>
    control('jog', { axis, delta: sign * (axis === 'A' ? angle : delta), ...motion })
  const refresh = async () => display(await api('/machine/log'))
  return (
    <>
      <Header title={t('machine')} subtitle={m.profile.name}>
        {admin && <Button onClick={() => navigate('profiles')}>{t('profiles')}</Button>}
        {admin && canRevise(m) && (
          <Button
            disabled={!online}
            onClick={() => edit({ id: m.profileId, revision: m.revision })}
          >
            <Pencil />
            {t('profileRevise')}
          </Button>
        )}
        {admin && m.simulation && (
          <Button
            variant="primary"
            disabled={!online || !canSelect(m)}
            title={!online ? t('offline') : !canSelect(m) ? t('profileSwitchBusy') : undefined}
            onClick={() => add(true)}
          >
            <Plus />
            {t('addLaser')}
          </Button>
        )}
      </Header>
      {admin && adding && <EditProfile mode="add" draft={newLaser()} close={() => add(false)} />}
      {admin && editing && (
        <EditProfile
          mode="manage"
          draft={m.profile}
          selected={editing}
          close={() => edit(undefined)}
        />
      )}
      {!m.simulation && <UsbPanel />}
      {!m.simulation
        ? !m.usb?.active &&
          !m.fault && <Inspection key={m.profileId + '-' + m.epoch + '-' + online} />
        : null}
      {(m.simulation || (m.usb?.active && m.connected && m.state !== 'unreferenced')) && (
        <div className="two-col control-layout">
          <div className="stack">
            <Panel
              title={t('manual')}
              action={
                m.simulation &&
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
              {!idle && (
                <p>
                  {t(
                    !canOperate
                      ? 'readOnly'
                      : m.usb?.active && !m.usb.owned
                        ? 'error.usbOwner'
                        : m.air
                          ? 'error.airActive'
                          : 'needIdle',
                  )}
                </p>
              )}
              <div className="jog-position" aria-label={t('workPosition')} role="group">
                <small>{t('workPosition')}</small>
                <div className="row between">
                  {m.profile.axes.split('').map((axis, i) => {
                    const inch = inches && axis !== 'A'
                    return (
                      <span key={axis}>
                        <b>{axis}</b>{' '}
                        {online && m.work
                          ? number(m.work[i] / (inch ? 25.4 : 1), '', inch ? 4 : 2)
                          : '—'}{' '}
                        <small>{axis === 'A' ? '°' : inch ? 'in' : 'mm'}</small>
                      </span>
                    )
                  })}
                </div>
              </div>
              <fieldset className="manual" disabled={!idle}>
                <div className="jog">
                  {(
                    [
                      ['Y', 1, ArrowUp, 'up'],
                      ['X', -1, ArrowLeft, 'left'],
                      ['X', 1, ArrowRight, 'right'],
                      ['Y', -1, ArrowDown, 'down'],
                    ] as const
                  ).map(([axis, sign, Icon, where]) => {
                    const issue = idle ? jogIssue(m, axis, sign * delta) : ''
                    return (
                      <Button
                        key={where}
                        className={where}
                        disabled={!ready || !!issue}
                        title={issue ? t(issue) : undefined}
                        onClick={() => jog(axis, sign)}
                      >
                        <Icon />
                        {axis}
                        {sign === 1 ? '+' : '−'}
                      </Button>
                    )
                  })}
                  <Button
                    className="center"
                    title={t(m.profile.capabilities.homing ? 'home' : 'unsupportedHome')}
                    aria-label={t('home')}
                    disabled={!m.profile.capabilities.homing || !ready}
                    onClick={() => control('home', motion)}
                  >
                    <Home />
                  </Button>
                </div>
                <div className="stack">
                  <Field label={t('jogUnits')}>
                    <select value={unit} onChange={(e) => setUnit(e.target.value)}>
                      {['mm/min', 'mm/s', 'in/min'].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('increment') + (inches ? ' (in)' : ' (mm)')}>
                    <select value={delta} onChange={(e) => increment(+e.target.value)}>
                      {choices.map((mm) => (
                        <option key={mm} value={mm}>
                          {decimal(+(mm / length).toFixed(6))}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('speed') + ' (' + unit + ')'}>
                    <input
                      type="number"
                      step="any"
                      min={Math.floor(1e6 / factor) / 1e6}
                      max={Math.ceil((1e6 * maximum) / factor) / 1e6}
                      aria-invalid={!validLinear}
                      value={speed ? +(speed / factor).toFixed(6) : ''}
                      onChange={(e) => feed(+(+e.target.value * factor).toFixed(7))}
                    />
                    {!validLinear && (
                      <small role="alert">
                        {t('rangeMotion', {
                          min: Math.ceil(1e6 / factor) / 1e6,
                          max: Math.floor((1e6 * maximum) / factor) / 1e6,
                          unit,
                        })}
                      </small>
                    )}
                  </Field>
                  {rotary && (
                    <>
                      <Field label={t('angleStep') + ' (°)'}>
                        <select value={angle} onChange={(e) => setAngle(+e.target.value)}>
                          {[0.1, 1, 5, 10, 15, 30, 45, 90].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label={t('angularSpeed') + ' (°/min)'}>
                        <input
                          type="number"
                          step="any"
                          min={1}
                          max={3600}
                          aria-invalid={!validAngle}
                          value={angularSpeed || ''}
                          onChange={(e) => setAngularSpeed(+e.target.value)}
                        />
                        {!validAngle && (
                          <small role="alert">
                            {t('rangeMotion', { min: 1, max: 3600, unit: '°/min' })}
                          </small>
                        )}
                      </Field>
                    </>
                  )}
                  {m.profile.axes.length === 3 && (
                    <div className="row">
                      {[-1, 1].map((n) => (
                        <Button key={n} disabled={!ready} onClick={() => jog(m.profile.axes[2], n)}>
                          {m.profile.axes[2]} {n < 0 ? '−' : '+'}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </fieldset>
              {rotary && <small>{t('rotaryLimit')}</small>}
              {smallStep && idle && <small role="status">{t('jogShort')}</small>}
              <div className="row">
                <TravelPicker
                  enabled={idle && validLinear}
                  speed={speed}
                  unit={unit}
                  step={delta}
                />
                <Button disabled={!idle} onClick={() => control('origin')}>
                  <Crosshair />
                  {t('origin')}
                </Button>
                <Button disabled={!idle || !ready} onClick={() => control('return', motion)}>
                  <LocateFixed />
                  {t('return')}
                </Button>
                {m.profile.capabilities.air && (
                  <Button
                    disabled={!free}
                    aria-pressed={!!m.air}
                    onClick={() => control('air', { enabled: !m.air })}
                  >
                    {t('air')} · {t(m.air ? 'on' : 'off')}
                  </Button>
                )}
              </div>
            </Panel>
            {canOperate && m.simulation && (
              <Panel
                className="console-panel"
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
            <Panel title={t('coordinates')} className="coordinates">
              <Position inches={inches} />
              <Metrics />
              <JobReadout />
            </Panel>
            {admin && m.simulation && (
              <Panel title={t('inject')} className="inject-panel">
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
