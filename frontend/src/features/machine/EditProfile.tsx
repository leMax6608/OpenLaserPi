import { baudRates } from '../usb/serialOptions'
import { useState, useRef } from 'react'
import { ArrowRight, Cable } from 'lucide-react'
import { post } from '../../api/http'
import type { Profile } from '../../api/types'
import { useLang } from '../../locales'
import { useApp } from '../../components/context'
import { Button, Field, Notice, Modal } from '../../components/ui'
import { namedLaser } from '../newLaser'
import { reviseLaser, canRevise } from './profileActions'
import { useLabelChoice } from './LabelChoice'
import { plainNumber, readNumber } from '../../utils/numbers'
import { ProfileIdentity } from './ProfileIdentity'
import { canSelect, type Dimension, profileNumbers, validateProfile } from './profileDraft'
import { canCompleteFromRead } from '../usb/survey'
import { ProfileSurvey } from '../usb/ProfileSurvey'
import { ProfileImpact } from './ProfileImpact'
import { ProfilePort } from './ProfilePort'

export function EditProfile({
  draft,
  mode,
  save,
  close,
  goToMachine = false,
  selected,
  original = selected,
  revised,
}: {
  original?: { id: string; revision: number }
  revised?: (id: string) => void
  draft: Profile
  mode: 'add' | 'copy' | 'manage' | 'duplicate'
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
  const [survey, showSurvey] = useState(false)
  const [stamp] = useState({ epoch: m.epoch, instance })
  const [p, update] = useState(draft)
  const [text, enter] = useState(() => profileNumbers(draft, language))
  const [busy, setBusy] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const sim = p.protocol === 'simulator'
  const adding = mode === 'add'
  const switching = adding || mode === 'copy' || !!selected
  const change = (key: keyof Profile, v: unknown) => update({ ...p, [key]: v })
  const watts = text.watts.trim() ? readNumber(text.watts) : null
  const plate = useLabelChoice({
    data: { ...p, watts },
    enabled: !sim && (adding || (mode === 'manage' && canCompleteFromRead(draft))),
    update: (next) => {
      if (!Object.is(next.watts, watts)) {
        enter({ ...text, watts: next.watts == null ? '' : plainNumber(next.watts, language) })
      }
      update(next)
    },
  })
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
  const unchanged =
    mode === 'manage' &&
    !Object.keys(errors).length &&
    JSON.stringify(profile) === JSON.stringify(draft)
  // Measurements have to pass the controller limits and an explicit review.
  // Never bring capability flags or controller settings across from the draft.
  const proposal = {
    name: profile.name,
    width: profile.width,
    height: profile.height,
    port: profile.port,
    baud: profile.baud,
    notes: profile.notes,
    module: profile.module,
    variant: profile.variant,
    watts: profile.watts,
  }
  const offerSurvey =
    selected &&
    !issue &&
    m.usb?.enabled &&
    canCompleteFromRead(draft) &&
    !Object.keys(errors).length &&
    JSON.stringify(profile) === JSON.stringify({ ...draft, ...proposal })
  async function submit(select: boolean) {
    if (busy || unchanged || (select && issue)) return
    setAttempted(true)
    const field = Object.keys(errors)[0]
    if (field) {
      const input = form.current?.querySelector<HTMLInputElement>('[name="' + field + '"]')
      let parent = input?.closest('details')
      while (parent) {
        parent.open = true
        parent = parent.parentElement?.closest('details')
      }
      requestAnimationFrame(() => input?.focus())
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
      if (original) revised?.(original.id)
      close()
      if (!selected && select && goToMachine) navigate('machine')
    } else setBusy(false)
  }
  const identity = { data: p, update: plate.changeIdentity, errors: attempted ? errors : undefined }
  function numeric(k: Dimension) {
    const label =
      t(k) +
      (['width', 'height', 'zTravel'].includes(k) ? ' (mm)' : k === 'maxFeed' ? ' (mm/min)' : '')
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
  }
  const area = (
    <div className="form-grid laser-area">
      {numeric('width')}
      {numeric('height')}
    </div>
  )
  const equipment = Object.keys(p.capabilities) as (keyof Profile['capabilities'])[]
  const capability = (k: keyof Profile['capabilities']) =>
    t(k === 'homing' ? 'setupHoming' : k === 'door' ? 'setupPinDoor' : k)
  const sections = (
    <div className="laser-sections">
      <details>
        <summary>
          {t('laserIdentity')}
          <small>{[p.manufacturer, p.model, p.module].filter(Boolean).join(' · ')}</small>
        </summary>
        {!adding && <ProfileIdentity {...identity} fields={['manufacturer', 'model']} />}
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

          {numeric('watts')}
        </div>
      </details>
      <details>
        <summary>
          {t('laserController')}
          <small>{sim ? t('simulation') : p.protocol.toUpperCase() + ' · ' + p.baud}</small>
        </summary>
        <div className="form-grid">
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
            </>
          )}
          {numeric('maxFeed')}
          {numeric('maxPower')}
        </div>
        <small>{t('profileHelp')}</small>
      </details>
      <details>
        <summary>
          {t('laserAxes')}
          <small>
            {p.axes}
            {!sim && ' · ' + t(p.origin)}
          </small>
        </summary>
        <div className="form-grid">
          {!sim && (
            <>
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

          {p.axes === 'XYZ' && numeric('zTravel')}
        </div>
      </details>
      <details>
        <summary>
          {t('laserEquipment')}
          <small>
            {equipment
              .filter((k) => p.capabilities[k])
              .map(capability)
              .join(' · ')}
          </small>
        </summary>
        <small>{t('usbHardwareFeedbackHint')}</small>
        <div className="form-grid">
          {equipment.map((k) => (
            <label key={k} className="check">
              <input
                type="checkbox"
                disabled={k === 'rotary'}
                checked={p.capabilities[k]}
                onChange={(e) =>
                  change('capabilities', { ...p.capabilities, [k]: e.target.checked })
                }
              />
              {capability(k)}
            </label>
          ))}
        </div>
      </details>
      <details>
        <summary>
          {t('notes')}
          <small>{p.notes}</small>
        </summary>
        <Field label={t('notes')}>
          <textarea
            maxLength={1000}
            value={p.notes}
            onChange={(e) => change('notes', e.target.value)}
          />
        </Field>
      </details>
    </div>
  )
  if (survey)
    return (
      <ProfileSurvey
        proposal={proposal}
        close={() => showSurvey(false)}
        saved={() => {
          if (original) revised?.(original.id)
          close()
        }}
      />
    )
  return (
    <Modal
      title={t(
        adding
          ? 'addLaser'
          : mode === 'manage'
            ? 'profileRevise'
            : mode === 'duplicate'
              ? 'duplicateLaser'
              : 'profile',
      )}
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
        <ProfileIdentity {...identity} suggest={adding} fields={adding ? undefined : ['name']} />
        {plate.choice}
        {!sim && <ProfilePort value={p.port} adding={adding} choose={(v) => change('port', v)} />}
        {offerSurvey && (
          <div className="row port-suggestion">
            <Button disabled={busy} onClick={() => showSurvey(true)}>
              <Cable />
              {t('surveyTitle')}
            </Button>
            <small>{t(unchanged ? 'laserSurveyHint' : 'usbUseDraft')}</small>
          </div>
        )}
        {adding ? (
          <details className="profile-details">
            <summary>
              {t('profileAdvanced')}
              <small>
                {p.protocol.toUpperCase()} · {p.baud}
              </small>
            </summary>
            {area}
            {sections}
          </details>
        ) : (
          <>
            {area}
            {sections}
          </>
        )}
        {original && mode === 'manage' && (
          <ProfileImpact id={original.id} revision={original.revision} />
        )}
        {issue && switching && <Notice tone="warning">{t(issue)}</Notice>}
        <div className="row wrap profile-actions">
          {selected && !unchanged && <small>{t('profileRecheck')}</small>}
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
            disabled={busy || unchanged || !online || !!(switching && issue)}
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
