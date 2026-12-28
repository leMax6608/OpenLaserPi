import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, ExternalLink } from 'lucide-react'
import { api, post } from '../api/http'
import type { Entry, Profile } from '../api/types'
import { useApp } from '../components/context'
import { Button, Field, Modal, Notice } from '../components/ui'
import { useLang } from '../locales'
import { numeric, stockLabel, validStockText } from './studio/materials'
import { operationName, profileChanged, pwmTarget } from './studio/model'
import { usePresets } from './studio/usePresets'
import { SettingValue } from './studio/SettingValue'
import './simulationCopy.css'

type Limits = { maxFeed: number; maxPower: number }
type Frame = { id: string; name: string; watts: number; width: number; height: number; url: string }
type Choices = { revision: number; frames: Frame[]; virtual: Limits }
type Result = { profile: Entry<Profile>; presets: string[] }
type Selection = { id: string; revision: number }

function Bed({ width, height }: { width: number; height: number }) {
  const { t, decimal } = useLang()
  const ratio = Math.min(196 / width, 113 / height)
  const w = width * ratio,
    h = height * ratio
  return (
    <div className="sim-copy-bed">
      <svg viewBox="0 0 222 138" aria-hidden="true">
        <defs>
          <pattern id="sim-grid" width="12" height="12" patternUnits="userSpaceOnUse">
            <path d="M12 0H0V12" fill="none" stroke="var(--grid)" strokeWidth="1.25" />
          </pattern>
        </defs>
        <g transform={'translate(' + (222 - w) / 2 + ' ' + (138 - h) / 2 + ')'}>
          <rect
            width={w}
            height={h}
            fill="url(#sim-grid)"
            stroke="var(--accent)"
            strokeWidth="1.4"
          />
          <path
            d={'M0 ' + h + 'h25m-5 -4l5 4 -5 4M0 ' + h + 'v-25l-4 5m4 -5l4 5'}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.8"
          />
          <circle cy={h} r="3.5" fill="var(--accent)" />
        </g>
      </svg>
      <strong>
        {decimal(width)} × {decimal(height)} mm
      </strong>
      <small>{t('simCopyIntro')}</small>
    </div>
  )
}

export function SimulationCopy({
  row,
  revision,
  close,
  refresh,
}: {
  row: Entry<Profile>
  revision: number | undefined
  close: () => void
  refresh: () => Promise<void>
}) {
  const { t, decimal, language } = useLang()
  const {
    action,
    online,
    status: { machine: m, instance },
  } = useApp()
  const active = row.data
  const path = '/profiles/' + row.id + '/simulation'
  const [server] = useState(instance)
  const [options, setOptions] = useState<Choices>()
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const [title, rename] = useState('')
  const [area, selectArea] = useState(active.width && active.height ? 'profile' : 'custom')
  const [manualW, widthText] = useState('')
  const [manualH, heightText] = useState('')
  const [limits, selectLimits] = useState(active.maxFeed && active.maxPower ? 'profile' : 'virtual')
  const [manualF, feedText] = useState('')
  const [manualS, powerText] = useState('')
  const [air, setAir] = useState(false)
  const [review, setReview] = useState(false)
  const [picks, pick] = useState<Selection[]>([])
  const [confirm, approve] = useState(false)
  const [pending, wait] = useState(false)
  const [created, finish] = useState<Result>()
  const { rows, reload } = usePresets()
  const first = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    let current = true
    void action(async () => {
      const next = await api<Choices>(path)
      if (current) setOptions(next)
    }).then((ok) => {
      if (current && !ok) fail(true)
    })
    return () => {
      current = false
    }
  }, [path, action, attempt])
  useEffect(() => {
    if (review || created) first.current?.focus()
  }, [review, created])

  const ref = options?.frames.find((f) => 'frame:' + f.id === area)
  const width = ref?.width ?? (area === 'profile' ? (active.width ?? 0) : numeric(manualW))
  const height = ref?.height ?? (area === 'profile' ? (active.height ?? 0) : numeric(manualH))
  const presetLimits = limits === 'profile' ? active : options?.virtual
  const maxFeed = limits === 'custom' ? numeric(manualF) : (presetLimits?.maxFeed ?? 0)
  const maxPower = limits === 'custom' ? numeric(manualS) : (presetLimits?.maxPower ?? 0)
  const sizeValid = width >= 0.001 && height >= 0.001 && width <= 5000 && height <= 5000
  const suggested = (ref?.name ?? row.name).slice(0, 81) + ' · ' + t('simulation')
  const name = title.trim() || suggested
  const stale =
    revision !== row.revision ||
    server !== instance ||
    (options && options.revision !== row.revision)
  const valid =
    validStockText(name) &&
    sizeValid &&
    maxFeed >= 1 &&
    maxFeed <= 100000 &&
    Number.isInteger(maxPower) &&
    maxPower >= 1 &&
    maxPower <= 65535
  const choices = (rows ?? [])
    .filter((r) => r.data.settings.profileId === row.id)
    .map((r) => {
      const s = r.data.settings
      const reason =
        profileChanged(s, row.id, row.revision) ||
        (s.module && s.module !== active.module) ||
        (s.protocol && s.protocol !== active.protocol)
          ? 'simCopyWrongRevision'
          : s.air && !air
            ? 'simCopyNeedsAir'
            : s.speed * (s.unit === 'mm/s' ? 60 : 1) > maxFeed
              ? 'simCopyTooFast'
              : ''
      return { entry: r, reason }
    })
  const changed = picks.some(
    (p) =>
      !choices.some(
        ({ entry, reason }) => !reason && entry.id === p.id && entry.revision === p.revision,
      ),
  )
  const blocked = !!m.job || !!m.fault || m.inspection
  const titleKey = created ? 'simCopyStatus' : review ? 'simCopyReviewTitle' : 'simCopyTitle'

  async function save() {
    if (!options || !online || stale || !confirm || !valid || pending || changed || !rows) return
    wait(true)
    await action(async () => {
      const next = await post<Result>(path, {
        name,
        revision: row.revision,
        area: ref ? 'reference' : area,
        reference: ref?.id ?? '',
        width,
        height,
        limits,
        maxFeed,
        maxPower,
        air,
        presets: picks,
        confirm,
      })
      finish(next)
      await refresh()
    })
    wait(false)
  }

  return (
    <Modal title={t(titleKey)} close={close} wide={!created}>
      {created ? (
        <>
          <h3 ref={first} tabIndex={-1} className="sim-copy-heading">
            <CheckCircle2 />
            {created.profile.name}
          </h3>
          <small>{t('simCopyCount', { count: created.presets.length })}</small>
          <p>{t('simCopySuccess')}</p>
          {blocked && <Notice>{t('simCopyBlocked')}</Notice>}
          <div className="row end wrap">
            <Button onClick={close}>{t('simCopyChooseLater')}</Button>
            <Button
              variant="primary"
              disabled={!online || blocked || pending}
              onClick={() => {
                wait(true)
                void action(async () => {
                  await post(
                    '/profiles/' +
                      created.profile.id +
                      '/select?revision=' +
                      created.profile.revision,
                  )
                  close()
                }, t('simCopySelected')).finally(() => wait(false))
              }}
            >
              {t('simCopyActivate')}
            </Button>
          </div>
        </>
      ) : stale ? (
        <Notice alert>{t('simCopyChanged')}</Notice>
      ) : failed ? (
        <Button
          onClick={() => {
            fail(false)
            retry(attempt + 1)
          }}
        >
          {t('retry')}
        </Button>
      ) : !options ? (
        <p role="status">{t('loading')}</p>
      ) : !review ? (
        <>
          <div>
            <p>{t('simCopySubtitle')}</p>
            <small>
              {t('profile')} · {row.name}
            </small>
          </div>
          <div className="sim-copy-plan">
            <div className="stack">
              <Field label={t('simCopyGeometry')}>
                <select value={area} onChange={(e) => selectArea(e.target.value)}>
                  {active.width && active.height && (
                    <option value="profile">{t('simCopyFromProfile')}</option>
                  )}
                  {options.frames.length > 0 && (
                    <optgroup label={t('simCopyStandard')}>
                      {options.frames.map((frame) => (
                        <option value={'frame:' + frame.id} key={frame.id}>
                          {frame.name} · {decimal(frame.watts)} W · {decimal(frame.width)} ×{' '}
                          {decimal(frame.height)} mm
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="custom">{t('simCopySize')}</option>
                </select>
              </Field>
              {area === 'custom' && (
                <div className="sim-copy-inputs">
                  <SettingValue
                    label={t('width') + ' (mm)'}
                    value={manualW}
                    update={widthText}
                    min={0.001}
                    max={5000}
                  />
                  <SettingValue
                    label={t('height') + ' (mm)'}
                    value={manualH}
                    update={heightText}
                    min={0.001}
                    max={5000}
                  />
                </div>
              )}
              {ref && (
                <div className="stack small-gap">
                  <small>{t('simCopySourceNote')}</small>
                  <a
                    className="sim-copy-reference"
                    href={ref.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('simCopyManufacturer')} <ExternalLink size={14} />
                  </a>
                </div>
              )}
              <Field label={t('simCopyLabel')}>
                <input
                  maxLength={96}
                  value={title}
                  onChange={(e) => rename(e.target.value)}
                  placeholder={suggested}
                  aria-invalid={!validStockText(name)}
                />
              </Field>
            </div>
            {sizeValid ? (
              <Bed width={width} height={height} />
            ) : (
              <div className="sim-copy-empty">
                <small>{t('simCopyNumbers')}</small>
              </div>
            )}
          </div>
          <div className="sim-copy-plan compact">
            <Field label={t('simCopyLimits')}>
              <select value={limits} onChange={(e) => selectLimits(e.target.value)}>
                {active.maxFeed && active.maxPower && (
                  <option value="profile">{t('simCopyExisting')}</option>
                )}
                <option value="virtual">{t('simCopyVirtual')}</option>
                <option value="custom">{t('simCopyCustom')}</option>
              </select>
            </Field>
            {limits === 'custom' ? (
              <div className="sim-copy-inputs">
                <SettingValue
                  label={t('maxFeed') + ' (mm/min)'}
                  value={manualF}
                  update={feedText}
                  min={1}
                  max={100000}
                />
                <SettingValue
                  label={t('maxPower')}
                  value={manualS}
                  update={powerText}
                  min={1}
                  max={65535}
                  integer
                />
              </div>
            ) : (
              <strong>
                {decimal(maxFeed)} mm/min · S0–S{maxPower}
              </strong>
            )}
          </div>
          <label className="check">
            <input type="checkbox" checked={air} onChange={(e) => setAir(e.target.checked)} />
            {t('simCopySetup')}
          </label>
          <small>{t('simCopyScaleHelp')}</small>
          {!valid && <small className="caution">{t('simCopyError')}</small>}
          <div className="row end wrap">
            <Button onClick={close}>{t('cancel')}</Button>
            <Button variant="primary" disabled={!valid || !online} onClick={() => setReview(true)}>
              {t('simCopyReview')} <ArrowRight />
            </Button>
          </div>
        </>
      ) : (
        <>
          <div>
            <h3 ref={first} tabIndex={-1} className="sim-copy-heading">
              {name}
            </h3>
            <small>
              {decimal(width)} × {decimal(height)} mm · {decimal(maxFeed)} mm/min · S0–S{maxPower} ·{' '}
              {t('simCopySetup')} {t(air ? 'yes' : 'no')}
            </small>
          </div>
          <div className="stack small-gap">
            <strong>{t('simCopyStep2')}</strong>
            {!rows ? (
              <Button onClick={() => void action(reload)}>{t('retry')}</Button>
            ) : choices.length === 0 ? (
              <p>{t('simCopyNoMaterials')}</p>
            ) : (
              <>
                <small>{t('simCopyChoose', { name: row.name })}</small>
                <div className="sim-copy-materials">
                  {choices.map(({ entry, reason }) => {
                    const selected = picks.some(
                      (p) => p.id === entry.id && p.revision === entry.revision,
                    )
                    const { settings: s } = entry.data
                    return (
                      <label className="check" key={entry.id}>
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={!!reason || (!selected && picks.length >= 50)}
                          onChange={(e) => {
                            approve(false)
                            pick([
                              ...picks.filter((p) => p.id !== entry.id),
                              ...(e.target.checked
                                ? [{ id: entry.id, revision: entry.revision }]
                                : []),
                            ])
                          }}
                        />
                        <span>
                          <b>{entry.name}</b> · {t(operationName(s.operation))}
                          <small>
                            {stockLabel(entry.data, language)} · {decimal(s.speed)} {s.unit} ·{' '}
                            {decimal(s.power)} % · S{pwmTarget(s.power, maxPower)} · {s.passes}×
                          </small>
                          {reason && <small className="caution">{t(reason)}</small>}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </>
            )}
          </div>
          {picks.length >= 50 && <Notice>{t('simCopyLimit')}</Notice>}
          {changed && <Notice alert>{t('simCopyChanges')}</Notice>}
          <div className="row between">
            <small>{t('simCopyCount', { count: picks.length })}</small>
            {picks.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => {
                  pick([])
                  approve(false)
                }}
              >
                {t('simCopyClear')}
              </Button>
            )}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={confirm}
              disabled={changed}
              onChange={(e) => approve(e.target.checked)}
            />
            {t('simCopyConfirm')}
          </label>
          <div className="row end wrap">
            <Button
              disabled={pending}
              onClick={() => {
                setReview(false)
                approve(false)
              }}
            >
              {t('back')}
            </Button>
            <Button
              variant="primary"
              disabled={!online || !confirm || changed || pending || !rows}
              onClick={() => void save()}
            >
              {t('simCopyButton')}
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}
