import { activeProfile } from './target'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button, Field, Notice } from '../../components/ui'
import { Decimal } from '../../components/Decimal'
import type { Process, Operation } from './model'
import { convertSpeed } from './materials'
import { operationName, compatible, profileChanged, pwmTarget } from './model'
import { useLang } from '../../locales'
import { useApp } from '../../components/context'
import type { Profile } from '../../api/types'

export function ProcessValues({
  settings: p,
  profile,
  change,
  showPower,
  compact = false,
}: {
  settings: Process
  profile: Profile
  change: (patch: Partial<Process>) => void
  showPower?: (power: number | undefined) => void
  compact?: boolean
}) {
  const { t } = useLang()
  return (
    <div className={compact ? 'quick-values' : 'form-grid'}>
      <Decimal
        label={compact ? t('quickSpeed') + ' (' + p.unit + ')' : t('speed')}
        min={p.unit === 'mm/s' ? 0.01 / 60 : 0.01}
        max={(profile.maxFeed || 100000) / (p.unit === 'mm/s' ? 60 : 1)}
        value={p.speed}
        change={(speed) => change({ speed })}
      />
      {!compact && (
        <Field label={t('units')}>
          <select
            value={p.unit}
            onChange={(e) => {
              const unit = e.target.value as Process['unit']
              change({ unit, speed: convertSpeed(p.speed, unit) })
            }}
          >
            <option>mm/min</option>
            <option>mm/s</option>
          </select>
        </Field>
      )}
      <Decimal
        label={t('power') + ' (%)'}
        min={0}
        max={100}
        value={p.power}
        change={(power) => change({ power })}
        preview={showPower}
      />
      <Decimal
        label={t('passes')}
        min={1}
        max={20}
        step={1}
        value={p.passes}
        change={(passes) => change({ passes })}
      />
    </div>
  )
}

export function ProcessEditor({
  settings: p,
  update,
  operations = ['cut', 'line', 'fill', 'raster'],
  machine,
  machineId,
  revision,
}: {
  settings: Process
  update: (p: Process) => void
  operations?: Operation[]
  machine?: Profile
  machineId?: string
  revision?: number
}) {
  const { t, decimal } = useLang()
  const {
    status: { machine: m },
  } = useApp()
  const applies = !machine || (machineId === m.profileId && revision === m.revision)
  const profile = applies ? activeProfile(m) : (machine ?? m.profile)
  const version = revision ?? m.revision
  const [draftPower, showPower] = useState<number>()
  // One drag is one edit. Keep intermediate values out of the undo stack,
  // session storage and any concurrent save or job review.
  const pointer = useRef<number | null>(null)
  const [slider, slide] = useState<{ source: Process; value: number }>()
  const pending = slider?.source === p ? slider.value : undefined
  const power = draftPower ?? pending ?? p.power
  const release = useEffectEvent((event: Event) => {
    if (pointer.current === null || ('pointerId' in event && event.pointerId !== pointer.current))
      return
    pointer.current = null
    slide(undefined)
    if (event.type === 'pointerup' && pending !== undefined && pending !== p.power)
      change({ power: pending })
  })
  useEffect(() => {
    // Release outside the slider must also finish the gesture.
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
      window.removeEventListener('blur', release)
    }
  }, [])
  const targetPower = pwmTarget(power, profile.maxPower)
  const target = machineId ?? m.profileId
  const stale = profileChanged(p, target, version)
  function change(patch: Partial<Process>) {
    update({ ...p, ...patch })
  }
  return (
    <div className="process-editor stack">
      {applies && profile.maxFeed && profile.maxFeed !== m.profile.maxFeed && (
        <small>{t('transferFeed', { value: decimal(profile.maxFeed) })}</small>
      )}
      {stale && (
        <>
          <Notice>
            {t('processCheckNote', { older: p.profileRevision ?? 1, current: version })}
          </Notice>
          <div>
            <b>{profile.name}</b>
            <small>
              {t('module')} · {profile.module || t('unknown')} ·{' '}
              {t('processProfileFeed', {
                speed: profile.maxFeed == null ? t('unknown') : decimal(profile.maxFeed),
              })}{' '}
              ·{' '}
              {profile.maxPower == null
                ? t('unknown')
                : t('processProfileScale', { max: profile.maxPower })}{' '}
              · {t('air')} {t(profile.capabilities.air ? 'yes' : 'no')}
            </small>
          </div>
          <Button onClick={() => change({ profileRevision: version })}>
            {t('processBind', { number: version })}
          </Button>
        </>
      )}
      {!stale && !compatible(p, profile, target, version) && (
        <Notice tone="error">{t('incompatible')}</Notice>
      )}
      {operations.length > 1 && (
        <Field label={t('process')}>
          <select
            value={p.operation}
            onChange={(e) => change({ operation: e.target.value as Operation })}
          >
            {operations.map((key) => (
              <option key={key} value={key}>
                {t(operationName(key))}
              </option>
            ))}
          </select>
        </Field>
      )}
      <ProcessValues
        settings={pending === undefined ? p : { ...p, power: pending }}
        profile={profile}
        change={change}
        showPower={showPower}
      />
      <input
        aria-label={t('pwm')}
        type="range"
        min={0}
        max={100}
        step="any"
        disabled={!Number.isFinite(power)}
        value={Number.isFinite(power) ? power : p.power}
        aria-valuetext={Number.isFinite(power) ? decimal(power) + ' %' : t('unavailable')}
        onPointerDown={(e) => {
          if (e.isPrimary && e.button === 0) pointer.current = e.pointerId
        }}
        onChange={(e) => {
          const value = Math.round(e.target.valueAsNumber * 10) / 10
          if (pointer.current !== null) slide({ source: p, value })
          else if (value !== p.power) change({ power: value })
        }}
      />
      <small>
        {t('pwm')} · {targetPower !== undefined ? targetPower + ' / ' + profile.maxPower : '—'}
      </small>
      {power > 0 && targetPower === 0 && <Notice tone="error">{t('error.powerResolution')}</Notice>}
      {power === 0 && <small className="caution">{t('outputZero')}</small>}
      <label className="check">
        <input
          type="checkbox"
          checked={p.air}
          disabled={!profile.capabilities.air && !p.air}
          onChange={(e) => change({ air: e.target.checked })}
        />
        {t('air')} {!profile.capabilities.air && ' · ' + t('unavailable')}
      </label>
      {['fill', 'raster'].includes(p.operation) && (
        <Decimal
          label={t('interval') + ' (mm)'}
          min={0.025}
          max={10}
          value={p.interval}
          change={(interval) => change({ interval })}
        />
      )}
      {p.operation === 'raster' && (
        <>
          <Field label={t('modeImage')}>
            <select
              value={p.mode}
              onChange={(e) => change({ mode: e.target.value as Process['mode'] })}
            >
              {['gray', 'threshold', 'dither'].map((v) => (
                <option key={v} value={v}>
                  {t(v)}
                </option>
              ))}
            </select>
          </Field>
          {p.mode === 'threshold' && (
            <Decimal
              label={t('threshold')}
              min={0}
              max={255}
              step={1}
              value={p.threshold}
              change={(threshold) => change({ threshold })}
            />
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={p.invert}
              onChange={(e) => change({ invert: e.target.checked })}
            />
            {t('invert')}
          </label>
        </>
      )}
      <details className="process-options">
        <summary>
          {t('pathOptions')}{' '}
          <small>
            {' '}
            · {t(p.direction)}
            {p.optimize && p.operation !== 'raster' ? ' · ' + t('optimize') : ''}
          </small>
        </summary>
        <div className="stack">
          <Field label={t('direction')}>
            <select
              value={p.direction}
              onChange={(e) => change({ direction: e.target.value as Process['direction'] })}
            >
              {['forward', 'reverse', 'alternate'].map((v) => (
                <option key={v} value={v}>
                  {t(v)}
                </option>
              ))}
            </select>
          </Field>
          {p.operation !== 'raster' && (
            <label className="check">
              <input
                type="checkbox"
                checked={p.optimize}
                onChange={(e) => change({ optimize: e.target.checked })}
              />
              {t('optimize')}
            </label>
          )}
        </div>
      </details>
    </div>
  )
}
