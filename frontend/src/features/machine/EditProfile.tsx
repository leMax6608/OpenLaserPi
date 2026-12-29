import { baudRates } from '../usb/serialOptions'
import { useState, useEffect, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { api, post } from '../../api/http'
import type { Port, Profile } from '../../api/types'
import { useLang } from '../../locales'
import { useApp } from '../../components/context'
import { Button, Field, Notice, Modal } from '../../components/ui'
import { namedLaser } from '../newLaser'
import { reviseLaser, canRevise } from './profileActions'
import { ProfileIdentity } from './ProfileIdentity'
import { canSelect, dimensions, profileNumbers, validateProfile } from './profileDraft'
import './profile.css'

export function EditProfile({
  draft,
  mode,
  save,
  close,
  goToMachine = false,
  selected,
}: {
  draft: Profile
  mode: 'add' | 'copy' | 'manage'
  selected?: { id: string; revision: number }
  save?: (data: Profile) => Promise<boolean>
  close: () => void
  goToMachine?: boolean
}) {
  const { t, language } = useLang()
  const {
    action,
    online,
    status: { machine: m, instance },
    navigate,
  } = useApp()
  const [stamp] = useState({ epoch: m.epoch, instance })
  const [p, update] = useState(draft)
  const [text, enter] = useState(() => profileNumbers(draft, language))
  const [ports, found] = useState<Port[]>([])
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [expanded, setExpanded] = useState(mode !== 'add')
  const form = useRef<HTMLFormElement>(null)
  const sim = p.protocol === 'simulator'
  const adding = mode === 'add'
  const switching = mode !== 'manage' || !!selected
  const change = (key: keyof Profile, v: unknown) => update({ ...p, [key]: v })
  const { profile, errors } = validateProfile(adding ? namedLaser(p) : p, text, t)
  const issue = !online
    ? 'offline'
    : stamp.instance !== instance ||
        stamp.epoch !== m.epoch ||
        (selected &&
          (selected.id !== m.profileId || selected.revision !== m.revision || !canRevise(m)))
      ? 'error.changedState'
      : !canSelect(m)
        ? 'profileSwitchBusy'
        : null
  const known = !!p.port && ports.some((v) => v.path === p.port)
  useEffect(() => {
    if (sim) return
    let current = true
    void action(async () => {
      const result = await api<{ ports: Port[] }>('/machine/ports')
      if (current) found(result.ports)
    })
    return () => {
      current = false
    }
  }, [sim, action])
  async function submit(select: boolean) {
    if (busy || (select && issue)) return
    setAttempted(true)
    const field = Object.keys(errors)[0]
    if (field) {
      if (dimensions.some((k) => k === field)) setExpanded(true)
      requestAnimationFrame(() =>
        form.current?.querySelector<HTMLInputElement>('[name="' + field + '"]')?.focus(),
      )
      return
    }
    setBusy(true)
    const ok = selected
      ? await action(
          () => reviseLaser(selected.id, selected.revision, stamp, profile),
          t('profileRevisionSaved'),
        )
      : select
        ? await action(() => post('/profiles/select-new', { ...stamp, profile }))
        : await save?.(profile)
    if (ok) {
      close()
      if (!selected && select && goToMachine) navigate('machine')
    } else setBusy(false)
  }
  const advanced = (
    <div className="stack">
      <p>{t('profileHelp')}</p>
      <div className="form-grid">
        {(['variant', 'firmware', 'module'] as const).map((k) => (
          <Field key={k} label={t(k)}>
            <input
              value={p[k]}
              maxLength={k === 'module' ? 96 : 100}
              onChange={(e) => change(k, e.target.value)}
            />
          </Field>
        ))}
        {!sim && (
          <>
            <Field label={t('protocol')}>
              <select value={p.protocol} onChange={(e) => change('protocol', e.target.value)}>
                {['grbl', 'grblhal', 'fluidnc'].map((v) => (
                  <option key={v} value={v}>
                    {v.toUpperCase()}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('baud')}>
              <select value={p.baud} onChange={(e) => change('baud', +e.target.value)}>
                {baudRates.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
            <Field label={t('originLabel')}>
              <select value={p.origin} onChange={(e) => change('origin', e.target.value)}>
                {['unknown', 'bottom-left', 'top-left', 'bottom-right', 'top-right'].map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </Field>
            {(['xDirection', 'yDirection'] as const).map((k) => (
              <Field label={t(k)} key={k}>
                <select value={p[k]} onChange={(e) => change(k, +e.target.value)}>
                  <option value={1}>+1</option>
                  <option value={-1}>−1</option>
                </select>
              </Field>
            ))}
          </>
        )}
        <Field label={t('axes')}>
          <select
            value={p.axes}
            onChange={(e) =>
              update({
                ...p,
                axes: e.target.value as Profile['axes'],
                capabilities: { ...p.capabilities, rotary: e.target.value === 'XYA' },
              })
            }
          >
            {['XY', 'XYZ', 'XYA'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>

        {dimensions
          .filter((k) => k !== 'zTravel' || p.axes === 'XYZ')
          .map((k) => {
            const label =
              t(k) +
              (['width', 'height', 'zTravel'].includes(k)
                ? ' (mm)'
                : k === 'maxFeed'
                  ? ' (mm/min)'
                  : '')
            const error = attempted && errors[k]
            return (
              <Field key={k} label={label}>
                <input
                  name={k}
                  inputMode={k === 'maxPower' ? 'numeric' : 'decimal'}
                  aria-label={label}
                  aria-invalid={!!error}
                  aria-describedby={error ? 'profile-error-' + k : undefined}
                  placeholder={t('unknown')}
                  value={text[k]}
                  onChange={(e) => enter({ ...text, [k]: e.target.value })}
                />
                {error && (
                  <small id={'profile-error-' + k} className="profile-error">
                    {error}
                  </small>
                )}
              </Field>
            )
          })}
      </div>
      <h3>{t('capabilities')}</h3>
      <div className="form-grid">
        {(Object.keys(p.capabilities) as (keyof Profile['capabilities'])[]).map((k) => (
          <label key={k} className="check">
            <input
              type="checkbox"
              disabled={k === 'rotary'}
              checked={p.capabilities[k]}
              onChange={(e) => change('capabilities', { ...p.capabilities, [k]: e.target.checked })}
            />
            {t(k === 'homing' ? 'setupHoming' : k === 'door' ? 'setupPinDoor' : k)}
          </label>
        ))}
      </div>
      <Field label={t('notes')}>
        <textarea
          maxLength={1000}
          value={p.notes}
          onChange={(e) => change('notes', e.target.value)}
        />
      </Field>
    </div>
  )
  return (
    <Modal
      title={t(adding ? 'addLaser' : selected ? 'profileRevise' : 'profile')}
      close={close}
      requireAction={busy}
      wide
    >
      <form
        className="stack laser-form"
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void submit(switching)
        }}
      >
        {adding && <p>{t('profileSelectHelp')}</p>}
        {selected && <Notice>{t('profileRecheck')}</Notice>}
        <ProfileIdentity
          data={p}
          update={update}
          errors={attempted ? errors : undefined}
          suggest={adding}
        />
        {!sim && (
          <div className="form-grid">
            {(ports.length > 0 || adding) && (
              <Field label={t(adding ? 'profileSerial' : 'setupPortChoice')}>
                <select
                  value={known ? p.port : manual || p.port ? 'manual' : ''}
                  onChange={(e) => {
                    setManual(e.target.value === 'manual')
                    change('port', e.target.value === 'manual' ? '' : e.target.value)
                  }}
                >
                  <option value="">{t('profilePortLater')}</option>
                  {ports.map((port) => (
                    <option key={port.path} value={port.path}>
                      {port.description} · {port.path}
                    </option>
                  ))}
                  <option value="manual">{t('setupManual')}</option>
                </select>
              </Field>
            )}
            {(!adding || manual || (!known && p.port)) && (
              <Field label={t('port')}>
                <input
                  maxLength={250}
                  spellCheck={false}
                  value={p.port}
                  onChange={(e) => change('port', e.target.value)}
                />
              </Field>
            )}
          </div>
        )}
        {adding ? (
          <details
            className="profile-details"
            open={expanded}
            onToggle={(e) => setExpanded(e.currentTarget.open)}
          >
            <summary>
              {t('profileAdvanced')}{' '}
              <small className="connection-summary">
                {' '}
                · {p.protocol.toUpperCase()} · {p.baud}
              </small>
            </summary>
            {advanced}
          </details>
        ) : (
          advanced
        )}
        {issue && switching && <Notice tone="warning">{t(issue)}</Notice>}
        <div className="row wrap profile-actions">
          {adding && save && (
            <>
              <small>{t('profileOnlyHelp')}</small>
              <Button disabled={busy || !online} onClick={() => void submit(false)}>
                {t('save')}
              </Button>
            </>
          )}
          <Button
            variant="primary"
            disabled={busy || !online || !!(switching && issue)}
            type="submit"
          >
            {t(
              busy
                ? 'loading'
                : mode === 'copy'
                  ? 'activateCopy'
                  : adding
                    ? 'profileSelectNext'
                    : 'save',
            )}
            {adding && <ArrowRight />}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
