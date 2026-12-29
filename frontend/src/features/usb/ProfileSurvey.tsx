import { baudRates, surveySelection, onTicketExpiry } from './serialOptions'
import { useState, useEffect, useCallback } from 'react'
import { Cable, ExternalLink, RefreshCw, Check } from 'lucide-react'
import { api, post } from '../../api/http'
import type { Profile } from '../../api/types'
import { useApp } from '../../components/context'
import { ReadIssue, ReadStatus, type StatusReply } from './ReadIssue'
import { useLang } from '../../locales'
import { Field, KeyValue, Notice, Button, Modal } from '../../components/ui'
import { reviseLaser } from '../machine/profileActions'
import { useReviewWindow } from '../useReviewWindow'
import {
  draftProfile,
  unmeasured,
  labelFor,
  type Inventory,
  type PortChoice,
  type Survey,
  type Measurements,
} from './survey'
import type { Stamp } from './review'
import './usb.css'

const blank: Measurements = {
  width: '',
  height: '',
  axes: false,
  limits: false,
  feedback: false,
  air: false,
}

function Findings({ report: r }: { report: Survey }) {
  const { t, number, decimal } = useLang()
  const s = r.settings
  const pair = (a: number, b: number, separator = ' × ') =>
    [a, b].map((n) => (Number.isFinite(s[n]) ? decimal(s[n]) : '—')).join(separator)
  return (
    <>
      <h3>{t('surveyStatus')}</h3>
      <KeyValue
        items={[
          [t('firmware'), r.firmware],
          [t('surveyTravel'), pair(130, 131) + ' mm'],
          [t('surveyRates'), pair(110, 111, ' / ') + ' mm/min'],
          [t('surveyScale'), pair(31, 30, ' … ')],
          ...(r.named['Laser/FullPower'] !== undefined
            ? [[t('surveyFullPower'), r.named['Laser/FullPower']] as [string, string]]
            : []),
          [t('surveyHoming'), t(s[22] == null ? 'unknown' : s[22] ? 'on' : 'off')],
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
      <details>
        <summary>{t('usbSettingsLabel')}</summary>
        <pre>
          {Object.entries({ ...s, ...r.named })
            .map(([k, v]) => '$' + k + '=' + v)
            .join('\n')}
        </pre>
      </details>
      {r.issue ? (
        <Notice tone="error" alert>
          {t('error.' + r.issue)}
        </Notice>
      ) : !s[22] ? (
        <Notice>{t('surveyNoHome')}</Notice>
      ) : null}
    </>
  )
}

function Copy({
  report,
  inventory,
  port,
  baud,
  busy,
  back,
  save,
}: {
  report: Survey
  inventory: Inventory
  port: string
  baud: number
  busy: boolean
  back: () => void
  save: (profile: Profile, update: boolean) => void
}) {
  const { t, decimal } = useLang()
  const {
    status: {
      machine: { profile, profileBuiltin },
    },
  } = useApp()
  const completable = profileBuiltin === false && unmeasured(profile)
  const [id, select] = useState(inventory.frames.length ? '' : 'other')
  const [label, edit] = useState(() => labelFor(profile))
  const [values, set] = useState(blank)
  const frame = inventory.frames.find((f) => f.id === id)
  const draft = draftProfile(report, label, values, port, baud, frame)
  const inRange = !!id && draft.valid
  return (
    <>
      <small className="survey-path">
        {inventory.ports.find((dev) => dev.path === port)?.description} · {port} · {baud}
      </small>
      <Findings report={report} />
      {!report.issue && (
        <>
          {inventory.frames.length > 0 && (
            <Field label={t('surveyChooseVariant')}>
              <select
                value={id}
                onChange={(e) => {
                  const value = e.target.value
                  select(value)
                  edit(
                    labelFor(
                      profile,
                      inventory.frames.find((f) => f.id === value),
                    ),
                  )
                  set(blank)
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
          )}
          {id && (
            <>
              {frame ? (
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
              ) : (
                <small>{t('surveyOwn')}</small>
              )}
              <h3>{t('surveySize')}</h3>
              <p>{t('surveyGuide')}</p>
              <div className="form-grid">
                {(['width', 'height'] as const).map((k) => (
                  <Field key={k} label={t(k) + ' (mm)'}>
                    <input
                      maxLength={14}
                      required
                      inputMode="decimal"
                      value={values[k]}
                      onChange={(e) => set({ ...values, [k]: e.target.value, axes: false })}
                    />
                  </Field>
                ))}
              </div>
              {draft.error && (
                <Notice tone="error" alert>
                  {t(draft.error)}
                </Notice>
              )}
              <details open={!frame}>
                <summary>{t('surveyEdit')}</summary>
                <div className="form-grid">
                  {(['name', 'manufacturer', 'model', 'variant', 'module', 'watts'] as const).map(
                    (k) => (
                      <Field key={k} label={t(k)}>
                        <input
                          value={label[k]}
                          inputMode={k === 'watts' ? 'decimal' : 'text'}
                          maxLength={96}
                          required={k !== 'watts'}
                          readOnly={!!frame && k !== 'name' && k !== 'module'}
                          onChange={(e) => {
                            edit({ ...label, [k]: e.target.value })
                            set({ ...values, axes: false })
                          }}
                        />
                      </Field>
                    ),
                  )}
                </div>
              </details>
              <div className="stack small-gap">
                <small>{t('surveyLimitReason')}</small>
                {(
                  [
                    ['limits', report.settings[22] ? 'surveyVerifyHome' : 'surveyVerifyLimits'],
                    ['axes', 'surveyVerifyAxes'],
                    ['air', 'surveyAir'],
                    ['feedback', 'surveyFeedback'],
                  ] as const
                ).map(([field, text]) => (
                  <label key={field} className="check">
                    <input
                      type="checkbox"
                      checked={values[field]}
                      required={field === 'axes' || (field === 'limits' && draft.needsLimits)}
                      onChange={(e) => set({ ...values, [field]: e.target.checked })}
                    />
                    <span>
                      {t(text)}
                      {(field === 'axes' || (field === 'limits' && draft.needsLimits)) && ' *'}
                    </span>
                  </label>
                ))}
              </div>
              <Notice tone="info">
                <strong>{label.name}</strong> · {t(completable ? 'surveyUpdateHelp' : 'surveyNext')}
              </Notice>
            </>
          )}
        </>
      )}
      <div className="row between">
        <Button disabled={busy} onClick={back}>
          {t('back')}
        </Button>
        {!report.issue && id && (
          <>
            <Button
              disabled={busy || !inRange}
              variant={completable ? 'secondary' : 'primary'}
              onClick={() => save(draft.profile, false)}
            >
              {t('surveySave')}
            </Button>
            {completable && (
              <Button
                disabled={busy || !inRange}
                variant="primary"
                onClick={() =>
                  save(
                    {
                      ...draft.profile,
                      name:
                        label.name === labelFor(profile, frame).name ? profile.name : label.name,
                      notes: profile.notes,
                    },
                    true,
                  )
                }
              >
                <Check />
                {t('surveyUpdate')}
              </Button>
            )}
          </>
        )}
      </div>
    </>
  )
}

export function ProfileSurvey({ close, inline = false }: { close: () => void; inline?: boolean }) {
  const { t } = useLang()
  const {
    status: { machine: m, instance },
    action,
    online,
  } = useApp()
  const [error, fail] = useState<unknown>()
  const [reply, received] = useState<StatusReply>()
  const [stamp] = useState<Stamp>({ instance, epoch: m.epoch })
  const [savedPort] = useState(m.profile.port)
  const [inventory, display] = useState<Inventory>()
  const [expired, expire] = useState(false)
  const [selected, select] = useState('')
  const [baud, choose] = useState(m.profile.baud)
  const [busy, working] = useState(false)
  const [isolated, isolate] = useState(false)
  const visit = useReviewWindow(isolate)
  const [result, show] = useState<Survey>()
  const port = inventory?.ports.find((p) => p.ticket === selected)
  const query = new URLSearchParams({
    instance: stamp.instance,
    epoch: String(stamp.epoch),
  }).toString()
  const fresh =
    online && instance === stamp.instance && m.epoch === stamp.epoch && !m.fault && !m.usb?.active
  const load = useCallback(
    async (previous?: PortChoice) => {
      isolate(false)
      select('')
      expire(false)
      display(undefined)
      show(undefined)
      working(true)
      try {
        await action(async () => {
          const list = await api<Inventory>('/machine/usb/inventory?' + query)
          display(list)
          select(surveySelection(list.ports, savedPort, previous))
        })
      } finally {
        working(false)
      }
    },
    [action, query, savedPort],
  )
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (!inventory?.ports.length) return
    return onTicketExpiry(() => {
      expire(true)
      isolate(false)
    })
  }, [inventory])
  async function read(statusOnly = false) {
    const current = visit()
    if (!fresh || expired || busy || m.inspection || !isolated || !port || !current()) return
    isolate(false)
    working(true)
    fail(undefined)
    received(undefined)
    const query = { ...stamp, ticket: port.ticket, baud, isolated, present: true, statusOnly }
    try {
      if (statusOnly) {
        const result = await post<StatusReply>('/machine/usb/survey', query)
        received(result)
        await load(port)
      } else show(await post<Survey>('/machine/usb/survey', query))
    } catch (e) {
      fail(e)
      await load(port)
    } finally {
      isolate(false)
      working(false)
    }
  }
  async function save(profile: Profile, update: boolean) {
    if (!fresh || busy || !result || result.issue) return
    working(true)
    const done = await action(() =>
      update
        ? reviseLaser(m.profileId, m.revision, stamp, profile)
        : post('/profiles/select-new', { ...stamp, profile }),
    )
    working(false)
    if (done) close()
  }
  const body = (
    <div className="stack small-gap usb-setup usb-survey">
      {!fresh ? (
        <Notice tone="error" alert>
          {t('error.changedState')}
        </Notice>
      ) : result && inventory && port ? (
        <Copy
          report={result}
          inventory={inventory}
          baud={baud}
          port={port.path}
          busy={busy}
          save={(p, update) => void save(p, update)}
          back={() => void load()}
        />
      ) : (
        <>
          {error != null && <ReadIssue error={error} />}
          {reply && <ReadStatus reply={reply} />}
          {expired && <Notice alert>{t('surveyExpired')}</Notice>}
          {inventory && inventory.ports.length > 0 ? (
            <div className="form-grid">
              <Field label={t('setupPortChoice')}>
                <select
                  value={selected}
                  disabled={busy || expired}
                  onChange={(e) => {
                    select(e.target.value)
                    fail(undefined)
                    received(undefined)
                    isolate(false)
                  }}
                >
                  <option value="">{t('surveyChoose')}</option>
                  {inventory.ports.map((dev) => (
                    <option key={dev.ticket} value={dev.ticket}>
                      {dev.description} · {dev.path}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('baud')}>
                <select
                  value={baud}
                  disabled={busy || expired}
                  onChange={(e) => {
                    choose(Number(e.target.value))
                    fail(undefined)
                    received(undefined)
                    isolate(false)
                  }}
                >
                  {baudRates.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </Field>
            </div>
          ) : busy ? (
            <p role="status">{t('loading')}</p>
          ) : (
            <Notice>{t('surveyNoPort')}</Notice>
          )}
          {port && (
            <>
              <div className="survey-selected">
                <code>{port.path}</code>
                {port.path === savedPort && <small>{t('usbDeviceHint')}</small>}
              </div>
              <details>
                <summary>{t('surveyOnly')}</summary>
                <p>{t('surveyDescription')}</p>
                <p>
                  <code>? $I $N $$ $G $# ?</code> · {t('usbEspChecked')}
                </p>
                <pre>{inventory?.named.map((k) => '[' + k + ']').join(' ')}</pre>
              </details>
              <Notice>{t('surveyWarning')}</Notice>
              <label className="check">
                <input
                  type="checkbox"
                  disabled={busy || m.inspection || expired}
                  checked={isolated}
                  onChange={(e) => isolate(e.target.checked)}
                />
                {t('usbSetupIsolated')}
              </label>
            </>
          )}
          <div className="row survey-actions">
            <Button
              title={t('surveyRetry')}
              aria-label={t('surveyRetry')}
              className={port && !expired ? 'survey-rescan' : ''}
              disabled={busy || m.inspection}
              onClick={() => {
                fail(undefined)
                received(undefined)
                void load(port)
              }}
            >
              <RefreshCw />
              <span>{t('surveyRetry')}</span>
            </Button>
            {port && (
              <>
                <Button
                  disabled={!isolated || busy || m.inspection || expired}
                  onClick={() => void read(true)}
                >
                  {t('usbTest')}
                </Button>
                <Button
                  variant="primary"
                  disabled={!isolated || busy || m.inspection || expired}
                  onClick={() => void read()}
                >
                  <Cable />
                  {t(busy && port ? 'surveyBusy' : 'surveyRead')}
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
  if (inline && !(result && fresh))
    return (
      <div className="survey-inline" role="group" aria-label={t('surveyTitle')}>
        {body}
      </div>
    )
  return (
    <Modal
      title={t('surveyTitle')}
      close={() => {
        if (busy) return
        if (inline) void load(port)
        else close()
      }}
      wide
    >
      {body}
    </Modal>
  )
}
