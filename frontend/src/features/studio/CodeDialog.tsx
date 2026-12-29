import { useEffect, useMemo, useState } from 'react'
import { QrCode } from 'lucide-react'
import type { Entry } from '../../api/types'
import { QRCode } from '../../components/QRCode'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { plainNumber, readNumber } from '../../utils/numbers'
import { activeProfile, matchingPresets, recipeKey } from './target'
import { copySettings, effective, recipeLabel, type Design, type Recipe, type Shape } from './model'
import type { Region } from './placement'
import { codeBox, codeFor, maxBlank, placeCode, rasterProcess, sampleCount } from './qrArtwork'
import './qr.css'

interface Props {
  project: Design
  area: Region
  stamp: string
  available: boolean
  rows: Entry<Recipe>[]
  blank?: Shape
  editing?: Shape
  close: () => void
  apply: (result: NonNullable<ReturnType<typeof placeCode>>) => void
}

export function CodeDialog({
  project,
  area,
  stamp,
  available,
  rows,
  editing,
  blank,
  close,
  apply,
}: Props) {
  const { t, language } = useLang()
  const {
    status: { machine },
  } = useApp()
  const [initial, refresh] = useState({ project, stamp })
  const [expired, expire] = useState(false)
  const stale = expired || stamp !== initial.stamp || project !== initial.project || !available
  useEffect(() => {
    if (stale) expire(true)
  }, [stale])
  const [value, write] = useState(editing?.text ?? '')
  const [center, align] = useState(!!blank)
  const [limit, hit] = useState(false)
  const [width, resize] = useState(() =>
    plainNumber(
      editing?.width ??
        Math.min(
          32,
          blank ? maxBlank(blank) : Math.min(area.maxX - area.minX, area.maxY - area.minY),
        ),
      language,
    ),
  )
  const [key, pick] = useState('')
  const choices = matchingPresets(machine, rows).filter(
    (r) => r.data.settings.operation === 'raster' && r.data.status !== 'illustrative',
  )
  const preset = choices.find((row) => recipeKey(row) === key)
  const active = editing && project.layers.find((l) => l.id === editing.layer)
  const code = useMemo(() => codeFor(value), [value])
  const size = readNumber(width)
  const { minX, minY, maxX, maxY } = area
  const box = useMemo(
    () =>
      codeBox(
        { minX, minY, maxX, maxY },
        project.objects,
        size,
        center ? blank : undefined,
        editing,
      ),
    [minX, minY, maxX, maxY, project.objects, size, center, blank, editing],
  )
  const matrix = typeof code === 'string' ? undefined : code.matrix
  const settings =
    editing && active
      ? effective(editing, active)
      : preset
        ? copySettings(preset.data, preset)
        : rasterProcess(size, matrix?.length ?? 33)
  const profile = activeProfile(machine)
  if (!editing && !preset && profile.maxFeed)
    settings.speed = Math.min(settings.speed, profile.maxFeed)
  const samples = matrix ? sampleCount(size, matrix.length, settings) : 0
  const issue = stale
    ? 'signInvalidated'
    : key && !preset
      ? 'qrRecipeChanged'
      : typeof box === 'string'
        ? box
        : typeof code === 'string'
          ? code
          : typeof samples === 'string'
            ? samples
            : limit
              ? 'studioChangeLimit'
              : undefined
  const digits = (n: number) => plainNumber(Math.round(n * 1000) / 1000, language)
  function insert() {
    if (issue || typeof code === 'string' || typeof box === 'string') return
    const result = placeCode(project, t, code, box, settings, editing)
    if (result) apply(result)
    else hit(true)
  }
  return (
    <Modal title={t(editing ? 'qrEdit' : 'qrTitle')} wide close={close}>
      <div className="code-layout" onChange={() => hit(false)}>
        <div className="stack">
          <Field label={t('qrText')} help={t('qrPrivacy')}>
            <textarea
              maxLength={240}
              rows={3}
              value={value}
              onChange={(e) => write(e.target.value)}
              dir="auto"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
            />
          </Field>
          {value.trim() !== value && <small>{t('qrTrim')}</small>}
          <Field label={t('qrSize')}>
            <input
              inputMode="decimal"
              value={width}
              onChange={(e) => resize(e.target.value)}
              aria-invalid={typeof box === 'string'}
            />
          </Field>
          {blank && !editing && (
            <label className="row">
              <input type="checkbox" checked={center} onChange={(e) => align(e.target.checked)} />
              {t('qrCenter', { name: blank.name })}
            </label>
          )}
          {editing && (editing.mirrorX || editing.mirrorY || editing.width !== editing.height) && (
            <Notice>{t('qrSquare')}</Notice>
          )}
          {!editing && (choices.length > 0 || !!key) && (
            <Field label={t('qrPreset')}>
              <select value={key} onChange={(e) => pick(e.target.value)}>
                <option value="">{t('qrZero')}</option>
                {key && !preset && (
                  <option disabled value={key}>
                    {t('qrRecipeChanged')}
                  </option>
                )}
                {choices.map((r) => (
                  <option key={recipeKey(r)} value={recipeKey(r)}>
                    {recipeLabel(r.data, t)} · {digits(r.data.thickness)} mm
                  </option>
                ))}
              </select>
            </Field>
          )}
          {!editing && !key && <small>{t('qrManual')}</small>}
        </div>
        <div className="stack code-details">
          <div className="code-proof">
            {matrix ? (
              <QRCode matrix={matrix} label={t('qrPreview')} />
            ) : (
              <>
                <QrCode aria-hidden />
                <span>{t('qrEmpty')}</span>
              </>
            )}
          </div>
          {matrix &&
            typeof box !== 'string' &&
            typeof samples === 'number' &&
            !stale &&
            !(key && !preset) && (
              <div className="stack small-gap">
                <b>
                  {digits(size)} × {digits(size)} mm
                </b>
                <small>
                  {t('qrDots', { count: matrix.length, step: digits(settings.interval) })}
                </small>
                <small>
                  {digits(settings.speed)} {settings.unit} · {digits(settings.power)} % ·{' '}
                  {settings.passes}×{settings.air ? ' · ' + t('air') : ''}
                </small>
              </div>
            )}
          <small>{t('qrKeepClear')}</small>
        </div>
      </div>
      {issue && issue !== 'qrEmpty' && (
        <Notice tone="error" alert>
          {t(issue)}
        </Notice>
      )}
      <div className="row code-foot">
        <Button onClick={close}>{t('cancel')}</Button>
        {stale && available && project === initial.project ? (
          <Button
            onClick={() => {
              refresh({ project, stamp })
              expire(false)
              hit(false)
            }}
          >
            {t('signReplan')}
          </Button>
        ) : (
          <Button variant="primary" onClick={insert} disabled={!!issue}>
            {t(editing ? 'qrReplace' : 'qrInsert')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
