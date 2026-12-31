import { useId, useState, type KeyboardEvent } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Crosshair,
  LocateFixed,
  Home,
} from 'lucide-react'
import { Button, Field } from '../../components/ui'
import { useApp } from '../../components/context'
import { useLang } from '../../locales'
import { plainNumber, readNumber } from '../../utils/numbers'
import { useReviewWindow } from '../useReviewWindow'
import { jogIssue } from './travel'
import { TravelPicker } from './TravelPicker'
import './jog.css'

interface Props {
  free: boolean
  idle: boolean
  unit: string
  setUnit: (unit: string) => void
}

// A focused motion button must not interpret a Studio shortcut or an
// auto-repeated Enter key as another separate movement request.
function guardActivation(e: KeyboardEvent) {
  if (
    e.target instanceof HTMLButtonElement &&
    (e.key === 'Enter' || e.key === ' ') &&
    (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey)
  )
    e.preventDefault()
}

export function Manual({ free, idle, unit, setUnit }: Props) {
  const { t, number, decimal, language } = useLang()
  const {
    status: { machine: m },
    online,
    control: send,
  } = useApp()
  const begin = useReviewWindow()
  const control = (action: string, extra?: Record<string, unknown>) => {
    send(action, extra, m.simulation ? undefined : begin())
  }
  const description = useId()
  const [delta, increment] = useState(1)
  const maximum = m.usb?.feedLimit ?? m.profile.maxFeed ?? 0
  const [speed, feed] = useState(Math.min(600, maximum))
  const [input, typeSpeed] = useState<string>()

  const [angle, setAngle] = useState(5)
  const [angular, setAngular] = useState('180')
  const angularSpeed = readNumber(angular)
  const inches = unit === 'in/min'
  const rotary = m.profile.axes === 'XYA'
  const length = inches ? 25.4 : 1
  const factor = unit === 'mm/s' ? 60 : length
  const validLinear = speed >= 1 && speed <= maximum
  const validAngle = !rotary || (angularSpeed >= 1 && angularSpeed <= 3600)
  const ready = validLinear && validAngle
  const steps = inches
    ? [0.001, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2]
    : [0.01, 0.1, 1, 5, 10, 25, 50, 100]
  const choices = [...new Set([delta, ...steps.map((n) => +(n * length).toFixed(6))])].sort(
    (a, b) => a - b,
  )
  const distances = inches ? [0.01, 0.1, 0.5, 1] : [0.1, 1, 5, 10]
  const rates = (inches ? [2, 10, 20] : [60, 300, 600])
    .map((n) => +(n * length).toFixed(6))
    .filter((n) => n <= maximum)
  const distanceUnit = inches ? 'in' : 'mm'
  const step = plainNumber(+(delta / length).toFixed(6), language)
  const motion = { speed, angularSpeed: rotary ? angularSpeed : 180 }
  const smallStep = !!m.usb?.steps?.some((steps) => steps * delta < 1)
  const jog = (axis: string, sign: number) => {
    if (!idle || !ready || jogIssue(m, axis, sign * (axis === 'A' ? angle : delta))) return
    control('jog', { axis, delta: sign * (axis === 'A' ? angle : delta), ...motion })
  }

  return (
    <>
      <div className="jog-position" aria-label={t('workPosition')} role="group">
        <small>{t('workPosition')}</small>
        <div className="row between">
          {m.profile.axes.split('').map((axis, i) => {
            const inch = inches && axis !== 'A'
            return (
              <span key={axis}>
                <b>{axis}</b>{' '}
                {online && m.work ? number(m.work[i] / (inch ? 25.4 : 1), '', inch ? 4 : 2) : '—'}{' '}
                <small>{axis === 'A' ? '°' : inch ? 'in' : 'mm'}</small>
              </span>
            )
          })}
        </div>
      </div>
      <fieldset className="manual" disabled={!idle} onKeyDownCapture={guardActivation}>
        <div className="jog-pad">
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
                  aria-describedby={description}
                  aria-details={idle ? description + axis + sign : undefined}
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
            <div className="center" id={description}>
              <strong className={step.length > 6 ? 'long' : undefined}>{step}</strong>
              <small>{distanceUnit}</small>
            </div>
          </div>
          <strong className="jog-summary">
            {step} {distanceUnit} ·{' '}
            {validLinear ? plainNumber(+(speed / factor).toFixed(6), language) : '—'} {unit}
          </strong>
        </div>
        <div className="jog-settings">
          <label className="jog-step">
            <span>
              {t('increment')} ({distanceUnit})
            </span>
            <select value={delta} onChange={(e) => increment(+e.target.value)}>
              {choices.map((mm) => (
                <option key={mm} value={mm}>
                  {plainNumber(+(mm / length).toFixed(6), language)}
                </option>
              ))}
            </select>
          </label>
          <div className="jog-distances" role="group" aria-label={t('quickSteps')}>
            {distances.map((size) => {
              const mm = +(size * length).toFixed(6)
              return (
                <Button key={size} aria-pressed={delta === mm} onClick={() => increment(mm)}>
                  {decimal(size)} <span className="visually-hidden">{distanceUnit}</span>
                </Button>
              )
            })}
          </div>
          <div className="jog-rates">
            <Field label={t('speed') + ' (' + unit + ')'}>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={!validLinear}
                value={input ?? plainNumber(+(speed / factor).toFixed(6), language)}
                onChange={(e) => {
                  typeSpeed(e.target.value)
                  feed(+(readNumber(e.target.value) * factor).toFixed(7))
                }}
              />
            </Field>
            <Field label={t('jogUnits')}>
              <select
                value={unit}
                disabled={!validLinear}
                onChange={(e) => {
                  typeSpeed(undefined)
                  setUnit(e.target.value)
                }}
              >
                {['mm/min', 'mm/s', 'in/min'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </Field>
          </div>
          {rates.length > 0 && (
            <>
              <small>
                {t('jogRateTitle')} · {unit}
              </small>
              <div className="jog-distances jog-speeds" role="group" aria-label={t('quickSpeeds')}>
                {rates.map((rate) => (
                  <Button
                    key={rate}
                    aria-pressed={speed === rate}
                    onClick={() => {
                      typeSpeed(undefined)
                      feed(rate)
                    }}
                  >
                    {plainNumber(+(rate / factor).toFixed(6), language)}{' '}
                    <span className="visually-hidden">{unit}</span>
                  </Button>
                ))}
              </div>
            </>
          )}
          {!validLinear && (
            <small role="alert">
              {t('rangeMotion', {
                min: plainNumber(Math.ceil(1e6 / factor) / 1e6, language),
                max: plainNumber(Math.floor((1e6 * maximum) / factor) / 1e6, language),
                unit,
              })}
            </small>
          )}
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
                  type="text"
                  autoComplete="off"
                  inputMode="decimal"
                  aria-invalid={!validAngle}
                  value={angular}
                  onChange={(e) => setAngular(e.target.value)}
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
                <Button
                  key={n}
                  disabled={
                    !ready || !!jogIssue(m, m.profile.axes[2], n * (rotary ? angle : delta))
                  }
                  aria-details={idle ? description + m.profile.axes[2] + n : undefined}
                  onClick={() => jog(m.profile.axes[2], n)}
                >
                  {m.profile.axes[2]} {n < 0 ? '−' : '+'}
                </Button>
              ))}
            </div>
          )}
        </div>
        {idle && online && m.work && (
          <div className="jog-targets">
            <small>{t('jogTargets')}</small>
            {m.profile.axes.split('').map((axis, index) => {
              const amount = axis === 'A' ? angle : delta
              const scale = axis === 'A' ? 1 : length
              const start = m.work![index]
              const display = (mm: number) => plainNumber(+(mm / scale).toFixed(6), language)
              return [-1, 1].map((sign) => {
                const issue = jogIssue(m, axis, sign * amount)
                const id = description + axis + sign
                return (
                  <div key={id} id={id} className={issue ? 'jog-blocked' : undefined}>
                    <b>
                      {axis}
                      {sign === 1 ? '+' : '−'}
                    </b>{' '}
                    {Number.isFinite(start) && (
                      <span>
                        {display(start)} → {display(start + sign * amount)}{' '}
                        {axis === 'A' ? '°' : distanceUnit}
                      </span>
                    )}
                    {issue && <small>{t(issue)}</small>}
                  </div>
                )
              })
            })}
          </div>
        )}
      </fieldset>
      {rotary && <small>{t('rotaryLimit')}</small>}
      {smallStep && idle && <small role="status">{t('jogShort')}</small>}
      <div className="jog-actions" onKeyDownCapture={guardActivation}>
        <TravelPicker
          control={control}
          enabled={idle && validLinear}
          speed={speed}
          unit={unit}
          step={delta}
        />
        <Button
          aria-describedby={description + 'home'}
          title={t(m.profile.capabilities.homing ? 'home' : 'unsupportedHome')}
          disabled={!idle || !m.profile.capabilities.homing || !ready}
          onClick={() => control('home', motion)}
        >
          <Home /> {t('home')}
        </Button>
        <small id={description + 'home'} className="jog-explain">
          {t(m.profile.capabilities.homing ? 'jogHomeHint' : 'unsupportedHome')}
        </small>
        <Button
          aria-describedby={description + 'origin'}
          disabled={!idle}
          onClick={() => control('origin')}
        >
          <Crosshair />
          {t('origin')}
        </Button>
        <Button
          aria-describedby={description + 'return'}
          disabled={!idle || !ready}
          onClick={() => control('return', motion)}
        >
          <LocateFixed />
          {t('return')}
        </Button>
        <small id={description + 'origin'}>{t('jogOriginHint')}</small>
        <small id={description + 'return'}>
          {t('jogReturnHint', {
            axes: m.profile.axes
              .split('')
              .map((axis) => axis + '0')
              .join(' '),
          })}
        </small>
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
    </>
  )
}
