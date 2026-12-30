import { plainNumber } from '../../utils/numbers'
import { useId, useState } from 'react'
import { Check, ExternalLink } from 'lucide-react'
import type { Profile } from '../../api/types'
import { useApp } from '../../components/context'
import { useLang } from '../../locales'
import { Button, Field, KeyValue, Notice } from '../../components/ui'
import {
  draftProfile,
  airAvailable,
  canCompleteFromRead,
  connectionOnly,
  labelFor,
  labelFields,
  type Inventory,
  type SurveyProposal,
  type Survey,
  type Measurements,
} from './survey'
import { SettingIssues } from './SettingIssues'
import { ReviewJump } from './ReviewJump'

const blank: Measurements = {
  width: '',
  height: '',
  axes: false,
  limits: false,
  feedback: false,
  air: false,
}

function SurveyInput({
  label,
  help,
  ...props
}: { label: string; help?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input {...props} id={id} aria-describedby={help ? id + '-help' : undefined} />
      {help && <small id={id + '-help'}>{help}</small>}
    </div>
  )
}

function Findings({ report: r }: { report: Survey }) {
  const { t, number, decimal } = useLang()
  const s = r.settings
  const radio = r.named['Radio/Mode']
  const mode =
    radio === 'BT'
      ? 'Bluetooth'
      : radio === 'STA'
        ? t('radioStation')
        : radio === 'AP'
          ? t('radioAccessPoint')
          : null
  const conflicts = (['espScale', 'espFullPower', 'espHoming'] as const).filter(
    (key) => r.controlIssues?.[key]?.length,
  )
  const pair = (a: number, b: number, separator = ' × ') =>
    [a, b].map((n) => (Number.isFinite(s[n]) ? decimal(s[n]) : '—')).join(separator)
  return (
    <>
      <div className="survey-values">
        <KeyValue
          items={[
            [t('firmware'), r.firmware],
            [t('surveyTravel'), pair(130, 131) + ' mm'],
            [t('surveyHoming'), t(s[22] == null ? 'unknown' : s[22] ? 'on' : 'off')],
            [t('surveyScale'), pair(31, 30, ' … ')],
          ]}
        />
      </div>
      <details>
        <summary>{t('usbSettingsLabel')}</summary>
        <KeyValue
          items={[
            ...(r.named['Laser/FullPower'] !== undefined
              ? [[t('surveyFullPower'), r.named['Laser/FullPower']] as [string, string]]
              : []),
            [t('surveyRates'), pair(110, 111, ' / ') + ' mm/min'],
            ...(r.home
              ? [
                  [t('surveyHome'), r.home.map((n) => number(n, '', 3)).join(' · ') + ' mm'] as [
                    string,
                    string,
                  ],
                ]
              : []),
          ]}
        />
        <pre>
          {Object.entries({ ...s, ...r.named })
            .map(([k, v]) => '$' + k + '=' + v)
            .join('\n')}
        </pre>
      </details>
      {(mode || conflicts.length > 0) && (
        <Notice>
          <strong>{t('surveyReadOnly')}</strong>
          {mode && <div>{t('surveyRadioMode', { mode })}</div>}
          {conflicts.map((key) => (
            <div key={key}>
              {t(key === 'espScale' ? 'surveyScaleMismatch' : 'error.' + key)}
              <div>
                {r.controlIssues?.[key]?.map((field) => (
                  <div key={field}>
                    <code>
                      {field} = {r.named[field] || '—'}
                    </code>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </Notice>
      )}
      {r.issue ? (
        <Notice tone="error" alert>
          {t(
            r.settingIssues && (r.issue === 'usbSettings' || r.issue === 'reportIncomplete')
              ? 'usbReviewSettings'
              : 'error.' + r.issue,
          )}
          <SettingIssues issues={r.settingIssues} settings={s} />
        </Notice>
      ) : !s[22] ? (
        <Notice>{t('surveyNoHome')}</Notice>
      ) : null}
    </>
  )
}

export function SurveyResult({
  proposal,
  report,
  inventory,
  port,
  baud,
  busy,
  back,
  save,
  changed,
  unavailable,
  retry,
}: {
  proposal?: SurveyProposal
  report: Survey
  inventory: Inventory
  port: string
  baud: number
  busy: boolean
  back: () => void
  changed: boolean
  unavailable: boolean
  retry: () => void
  save: (profile: Profile, update: boolean) => void
}) {
  const { t, decimal, language } = useLang()
  const {
    status: {
      machine: { profile: stored, profileBuiltin },
    },
  } = useApp()
  const profile = { ...stored, ...proposal }
  const completable = profileBuiltin === false && canCompleteFromRead(stored)
  const connection = completable ? connectionOnly(profile, report, port, baud) : undefined
  const suggested = inventory.frames.filter(
    (frame) =>
      profile.watts === frame.watts &&
      frame.name.toLowerCase() === profile.model.trim().toLowerCase(),
  )
  const match = suggested.length === 1 ? suggested[0].id : undefined
  const workingName = proposal?.name ?? profile.name
  const [id, select] = useState(match ?? (inventory.frames.length ? '' : 'other'))
  const defaults = (value: string) => {
    const initial = labelFor(
      profile,
      inventory.frames.find((f) => f.id === value),
    )
    if (value === match) {
      initial.variant = profile.variant || initial.variant
      initial.module = profile.module || initial.module
    }
    return completable ? { ...initial, name: workingName } : initial
  }
  const [label, edit] = useState(() => defaults(id))
  function measurements(model: string) {
    const source = inventory.frames.find((f) => f.id === model)
    if (
      !completable ||
      (source &&
        (source.name.toLowerCase() !== profile.model.trim().toLowerCase() ||
          (profile.watts != null && profile.watts !== source.watts)))
    )
      return blank
    return {
      ...blank,
      width: profile.width == null ? '' : plainNumber(profile.width, language),
      height: profile.height == null ? '' : plainNumber(profile.height, language),
    }
  }
  const [values, set] = useState(() => measurements(id))
  const initial = measurements(id)
  const frame = inventory.frames.find((f) => f.id === id)
  const draft = draftProfile(report, label, values, port, baud, frame)

  const hint = useId()
  const next = draft.notes[0]
  const missing = !id ? 'frame' : next?.field
  const prompt =
    missing === 'frame'
      ? t('surveyActionModel')
      : missing === 'limits'
        ? t('surveyActionLimit')
        : missing === 'axes'
          ? t('surveyActionAxes')
          : missing
            ? t(next.reason === 'missing' ? 'surveyActionInput' : 'surveyActionInvalid', {
                field: t(missing),
              })
            : ''
  const copyName =
    completable && label.name === workingName
      ? labelFor({ ...profile, name: workingName }, frame).name
      : label.name
  const enabled = !!id && draft.valid && !busy && !changed && !unavailable
  const invalid = (key: string) =>
    draft.notes.some((n) => n.field === key && n.reason === 'invalid')

  function submit(update: boolean) {
    if (!enabled || (update && !completable)) return
    save(
      update
        ? { ...draft.profile, notes: proposal?.notes ?? profile.notes }
        : { ...draft.profile, name: copyName },
      update,
    )
  }

  return (
    <div className="survey-result">
      <div className="survey-content stack" inert={busy}>
        <section className="stack small-gap" aria-label={t('surveyStatus')}>
          <div className="row wrap survey-info">
            <h3>{t('surveyStatus')}</h3>
            <small className="survey-path">
              {inventory.ports.find((dev) => dev.path === port)?.description} · {port} · {baud}
            </small>
          </div>
          {connection && (
            <div className="stack small-gap">
              <Button
                variant="primary"
                disabled={busy || changed || unavailable}
                onClick={() => save(connection, true)}
              >
                <Check /> {t('surveySaveLink')}
              </Button>
              <small>{t('surveyLinkHelp')}</small>
            </div>
          )}
          <Findings report={report} />
        </section>
        {!report.issue && (
          <>
            {inventory.frames.length > 0 && (
              <div className="survey-device">
                <Field label={t('surveyChooseVariant')}>
                  <select
                    data-survey="frame"
                    required
                    value={id}
                    onChange={(e) => {
                      const value = e.target.value
                      select(value)
                      edit(defaults(value))
                      set(measurements(value))
                    }}
                  >
                    <option value="">{t('select')}</option>
                    {inventory.frames.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} · {decimal(f.watts)} W
                      </option>
                    ))}
                    <option value="other">{t('surveyOther')}</option>
                  </select>
                </Field>
                {frame && (
                  <div className="survey-frame">
                    <div>
                      <small>{t('surveyFrame')}</small>
                      <strong>
                        {decimal(frame.width)} × {decimal(frame.height)} mm
                      </strong>
                    </div>
                    <a target="_blank" rel="noopener noreferrer" href={frame.url}>
                      {t('surveyModelRef')} <ExternalLink size={14} />
                    </a>
                  </div>
                )}
                {match && id === match && (
                  <small className="nameplate-match">{t('usbNameplateHint')}</small>
                )}
              </div>
            )}
            {id && (
              <>
                <section className="stack small-gap">
                  <h3>{t('surveySize')}</h3>
                  {(initial.width || initial.height) && (
                    <small className="nameplate-match">{t('surveyOwnMeasurements')}</small>
                  )}
                  <small>{t(frame ? 'surveyGuide' : 'surveyOwn')}</small>
                  <div className="survey-measures">
                    {(['width', 'height'] as const).map((k) => (
                      <SurveyInput
                        key={k}
                        label={t(k) + ' (mm)'}
                        help={t('surveyMaximum', { value: decimal(draft.area[k]) })}

                        required
                        data-survey={k}
                        inputMode="decimal"
                        maxLength={14}
                        aria-invalid={invalid(k)}
                        value={values[k]}
                        onChange={(e) => set({ ...values, [k]: e.target.value, axes: false })}
                      />
                    ))}
                  </div>
                  {draft.error && (
                    <Notice tone="error" alert>
                      {t(draft.error)}
                    </Notice>
                  )}
                  <details open={!frame}>
                    <summary>
                      {t('surveyEdit')}
                      {proposal && label.name && (
                        <span className="survey-edit-name"> · {label.name}</span>
                      )}
                    </summary>
                    <div className="form-grid">
                      {labelFields.map((k) => (
                        <SurveyInput
                          key={k}
                          label={t(k)}
                          help={
                            invalid(k)
                              ? t(k === 'watts' ? 'surveyWattsInvalid' : 'surveyLabelInvalid')
                              : k === 'watts' && !frame
                                ? t('surveyRated')
                                : undefined
                          }

                          value={label[k]}
                          inputMode={k === 'watts' ? 'decimal' : 'text'}
                          data-survey={k}
                          maxLength={96}
                          required={k !== 'watts'}
                          aria-invalid={invalid(k)}
                          readOnly={!!frame && k !== 'name' && k !== 'module'}
                          onChange={(e) => {
                            edit({ ...label, [k]: e.target.value })
                            set({ ...values, axes: false })
                          }}
                        />
                      ))}
                    </div>
                  </details>
                </section>
                <section className="stack small-gap">
                  <h3>{t('surveyReview')}</h3>
                  <small>{t('surveyLimitReason')}</small>
                  {(
                    [
                      ['limits', report.settings[22] ? 'surveyVerifyHome' : 'surveyVerifyLimits'],
                      ['axes', 'surveyVerifyAxes'],
                      ['air', 'surveyAir'],
                      ['feedback', 'surveyFeedback'],
                    ] as const
                  ).map(([field, text]) => {
                    if (field === 'air' && !airAvailable(report))
                      return (
                        <Notice key={field}>
                          {t(report.named.Air === undefined ? 'surveyAirMissing' : 'error.espAir')}
                        </Notice>
                      )
                    const required = field === 'axes' || (field === 'limits' && draft.needsLimits)
                    return (
                      <label className="check" key={field}>
                        <input
                          type="checkbox"
                          data-survey={field}
                          checked={values[field]}
                          required={required}
                          onChange={(e) => set({ ...values, [field]: e.target.checked })}
                        />
                        <span>
                          {t(text)}{' '}
                          {required ? (
                            '*'
                          ) : field === 'air' ? (
                            <small>({t('optional')})</small>
                          ) : null}
                        </span>
                      </label>
                    )
                  })}
                </section>
              </>
            )}
          </>
        )}
      </div>
      <div className="survey-footer">
        {!report.issue && (
          <div role="status" id={hint}>
            {changed ? (
              <Notice alert tone="error">
                {t('surveyListStale')}
              </Notice>
            ) : unavailable ? (
              <Notice alert>
                {t('usbListFailed')}{' '}
                <Button disabled={busy} onClick={retry}>
                  {t('retry')}
                </Button>
              </Notice>
            ) : missing ? (
              <ReviewJump field={missing} label={prompt} disabled={busy} />
            ) : (
              <div className="survey-ready">
                <strong>
                  {completable
                    ? t('surveyUpdateName', { name: label.name })
                    : t('surveyCopyName', { name: copyName })}
                </strong>
                <small>{t(completable ? 'surveyUpdateHelp' : 'surveyNext')}</small>
              </div>
            )}
          </div>
        )}
        <div className="row survey-buttons">
          <Button disabled={busy} onClick={back}>
            {t('back')}
          </Button>
          {!report.issue && !changed && !!id && (
            <>
              <Button
                variant={completable ? 'secondary' : 'primary'}
                disabled={!enabled}
                aria-describedby={hint}
                title={t('surveyCopyName', { name: copyName })}
                onClick={() => submit(false)}
              >
                {t('surveySave')}
              </Button>
              {completable && (
                <Button
                  variant="primary"
                  disabled={!enabled}
                  aria-describedby={hint}
                  onClick={() => submit(true)}
                >
                  <Check />
                  {t('surveyUpdate')}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
