import { SettingValue as Value } from './SettingValue'
import { RecipeVisibility } from './RecipeVisibility'
import { activeProfile } from './target'
import { useLayoutEffect, useRef, useState } from 'react'
import { BookmarkPlus, Star } from 'lucide-react'
import { post } from '../../api/http'
import type { Entry, Profile } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import type { Layer, Process, Recipe } from './model'
import { compatible, newProcess, operationName, pwmTarget } from './model'
import {
  processChoice,
  materialDraft,
  fitsArtwork,
  convertSpeed,
  numeric,
  quickRecipe,
  speedLimit,
  stockNumber,
  validChoice,
  validStockText,
} from './materials'
import type { Artwork, Choice, Family } from './materials'
import './materials.css'

function Parameters({
  family,
  profile,
  value,
  engraving,
  update,
}: {
  family: Family
  profile: Profile
  value: Choice
  engraving?: Process
  update: (data: Choice) => void
}) {
  const { t, language } = useLang()
  const patch = (data: Partial<Choice>) => update({ ...value, ...data })
  const cut = family === 'cut'
  function setUnits(unit: Choice['unit']) {
    const speed = numeric(value.speed)
    const scaled = convertSpeed(speed, unit)
    patch({
      unit,
      speed: Number.isFinite(speed) ? stockNumber(scaled, language) : value.speed,
    })
  }
  return (
    <fieldset
      className={'stock-settings ' + family}
      aria-label={t(cut ? 'stockCutTitle' : 'stockEngraveTitle')}
    >
      <label className="check">
        <input
          type="checkbox"
          checked={value.active}
          onChange={(e) => patch({ active: e.target.checked })}
        />
        <strong className={family + '-text'}>{t(family)}</strong>
        <small>
          {t(cut ? 'stockVector' : engraving ? operationName(engraving.operation) : 'stockLine')}
        </small>
      </label>
      {value.active && (
        <div className="stack">
          <div className="form-grid">
            <Value
              label={t('speed')}
              min={value.unit === 'mm/s' ? 0.01 / 60 : 0.01}
              max={speedLimit(profile, value.unit)}
              value={value.speed}
              update={(speed) => patch({ speed })}
            />
            <Field label={t('units')}>
              <select
                value={value.unit}
                onChange={(e) => setUnits(e.target.value as Choice['unit'])}
              >
                <option>mm/min</option>
                <option>mm/s</option>
              </select>
            </Field>
            <Value
              label={t('power') + ' (%)'}
              min={0}
              max={100}
              value={value.power}
              update={(power) => patch({ power })}
            />
            <Value
              label={t('passes')}
              min={1}
              max={20}
              integer
              value={value.passes}
              update={(passes) => patch({ passes })}
            />
          </div>
          <label className="check">
            <input
              type="checkbox"
              disabled={!profile.capabilities.air}
              checked={value.air}
              onChange={(e) => patch({ air: e.target.checked })}
            />
            {t('air')} {!profile.capabilities.air && ' · ' + t('unavailable')}
          </label>
          {numeric(value.power) > 0 && pwmTarget(numeric(value.power), profile.maxPower) === 0 && (
            <small role="alert" className="caution">
              {t('error.powerResolution')}
            </small>
          )}
          {engraving && ['fill', 'raster'].includes(engraving.operation) && (
            <small>
              {t('interval')} · {stockNumber(engraving.interval, language)} mm
              {engraving.operation === 'raster' &&
                ' · ' +
                  t(engraving.mode) +
                  (engraving.mode === 'threshold' ? ' ' + engraving.threshold : '') +
                  (engraving.invert ? ' · ' + t('invert') : '')}
            </small>
          )}
          {numeric(value.power) === 0 && <small>{t('outputZero')}</small>}
        </div>
      )}
    </fieldset>
  )
}

export function MaterialSet({
  fromLayer = false,
  search = '',
  filter = '',
  rows,
  layer,
  kind,
  close,
  done,
}: {
  fromLayer?: boolean
  search?: string
  filter?: string
  rows: Entry<Recipe>[]
  layer?: Layer
  kind?: Artwork
  close: () => void
  done: (rows: Entry<Recipe>[], mode: Family) => Promise<void> | void
}) {
  const { t, language } = useLang()
  const {
    action,
    notify,
    online,
    status: { machine: m, instance },
  } = useApp()
  const [target] = useState({
    key: m.profileId,
    profile: activeProfile(m),
    revision: m.revision,
    instance,
  })
  const profile = target.profile
  const currentStock = fromLayer && layer ? layer[layer.process].stock : undefined
  const [draft] = useState(() => materialDraft(search, filter, t))
  const [category, material] = useState(currentStock?.category ?? draft.category),
    [variant, grade] = useState(currentStock?.variant ?? ''),
    [thickness, measure] = useState(
      currentStock
        ? stockNumber(currentStock.thickness, language)
        : draft.thickness
          ? stockNumber(draft.thickness, language)
          : '',
    )
  const [supplier, company] = useState(currentStock?.supplier ?? ''),
    [notes, note] = useState('')
  const image = kind === 'image'
  const engraving = image
    ? layer?.engrave.operation === 'raster'
      ? layer.engrave
      : newProcess('raster')
    : kind === 'vector' && layer?.engrave.operation === 'raster'
      ? undefined
      : layer?.engrave
  const [mode, activate] = useState<Family>(
    image ? 'engrave' : (draft.mode ?? layer?.process ?? 'cut'),
  )
  function source(family: Family) {
    if (!fromLayer || !layer) return
    const process = layer[family]
    if (
      !fitsArtwork(kind ?? 'empty', process.operation) ||
      !compatible(process, profile, target.key, target.revision)
    )
      return
    return process
  }
  const [cut, cutSettings] = useState(() => processChoice(source('cut'), mode === 'cut', language)),
    [engrave, engraveSettings] = useState(() =>
      processChoice(source('engrave'), mode === 'engrave', language),
    )
  const [personal, visibility] = useState(true)
  const [favorite, star] = useState(false),
    [busy, working] = useState(false)
  const stock = {
    category: category.trim(),
    variant: variant.trim(),
    thickness: numeric(thickness),
    supplier: supplier.trim(),
  }
  const materialValid = !!stock.category && stock.thickness >= 0.001 && stock.thickness <= 500
  const changed =
    target.key !== m.profileId ||
    target.revision !== m.revision ||
    target.instance !== instance ||
    profile.maxFeed !== activeProfile(m).maxFeed
  const current = useRef(false)
  useLayoutEffect(() => {
    current.current = online && !changed
    return () => {
      current.current = false
    }
  }, [online, changed])
  const options = { cut, engrave }
  const presets = (['cut', 'engrave'] as const)
    .filter((key) => options[key].active)
    .map((key) => ({
      ...quickRecipe(
        key,
        stock,
        options[key],
        profile,
        target.key,
        favorite,
        notes.trim(),
        language,
        t,
        target.revision,
        engraving,
        source(key),
      ),
      personal,
    }))
  const nameError =
    materialValid &&
    (!validStockText(stock.category) ||
      presets.some((p) => !validStockText(p.name) || Array.from(p.name).length > 96))
  const duplicate =
    materialValid &&
    presets.some((p) => rows.some((r) => r.name === p.name && !!r.data.personal === personal))
  const enabled =
    materialValid &&
    !nameError &&
    !!presets.length &&
    validChoice(cut, profile) &&
    validChoice(engrave, profile) &&
    (!layer || presets.every((p) => compatible(p.settings, profile, target.key, target.revision)))
  async function submit() {
    if (!enabled || busy || !online || changed) return
    working(true)
    await action(async () => {
      const saved = await post<Entry<Recipe>[]>('/materials/import', { version: 1, presets })
      if (layer && !current.current) {
        notify(t('stockSavedOnly'), true)
        close()
        return
      }
      close()
      await done(saved, mode)
      notify(t('saved'))
    })
    working(false)
  }
  return (
    <Modal
      title={t(fromLayer ? 'stockRemember' : 'stockSetTitle')}
      close={close}
      wide
      requireAction={busy}
    >
      <form
        noValidate
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div>
          <p>{fromLayer ? t('stockRememberHelp') : image ? t('stockImageOnly') : t('stockHelp')}</p>
          {layer && <b>{t('stockApplyLayer', { name: layer.name })} · </b>}
          <small>
            {t('profile')} · {profile.name}
            {profile.module ? ' · ' + profile.module : ''}
          </small>
        </div>
        {changed && <Notice tone="error">{t('stockProfileChange')}</Notice>}
        {(!profile.maxFeed || !profile.maxPower) && <Notice>{t('stockMissing')}</Notice>}
        <div className="stock-base">
          <Field label={t('stockMaterial')}>
            <input
              required
              value={category}
              placeholder={t('stockExample')}
              maxLength={96}
              list="stock-kinds"
              onChange={(e) => material(e.target.value)}
              onBlur={() => {
                if (thickness.trim() || fromLayer) return
                const parsed = materialDraft(category, '', t)
                if (parsed.category && parsed.thickness && !parsed.mode) {
                  material(parsed.category)
                  measure(stockNumber(parsed.thickness, language))
                }
              }}
            />
            <datalist id="stock-kinds">
              {[...new Set(rows.map((row) => row.data.category))].map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <Field label={t('stockVariant')}>
            <input
              value={variant}
              placeholder={t('stockVariantHint')}
              maxLength={96}
              onChange={(e) => grade(e.target.value)}
            />
          </Field>
          <Value
            label={t('stockThickness')}
            placeholder={t('stockThicknessHint')}
            value={thickness}
            min={0.001}
            max={500}
            update={measure}
          />
        </div>
        <div className={image ? 'stock-single' : 'stock-pair'}>
          {!image && <Parameters family="cut" profile={profile} value={cut} update={cutSettings} />}
          <Parameters
            family="engrave"
            profile={profile}
            value={engrave}
            engraving={engraving}
            update={engraveSettings}
          />
        </div>
        {layer && cut.active && engrave.active && (
          <Field label={t('stockTarget')}>
            <select value={mode} onChange={(e) => activate(e.target.value as Family)}>
              <option value="cut">{t('cut')}</option>
              <option value="engrave">{t('engrave')}</option>
            </select>
          </Field>
        )}
        <RecipeVisibility personal={personal} change={visibility} />
        <div className="row between">
          <label className="check">
            <input type="checkbox" checked={favorite} onChange={(e) => star(e.target.checked)} />
            <Star />
            {t('favorite')}
          </label>
          {materialValid && presets.length > 0 && (
            <div className="row" aria-label={t('stockNamePreview')}>
              {presets.map((p) => (
                <small key={p.settings.operation}>{p.name}</small>
              ))}
            </div>
          )}
        </div>
        <details>
          <summary>{t('stockOptions')}</summary>
          <div className="form-grid">
            <Field label={t('supplier')}>
              <input maxLength={128} value={supplier} onChange={(e) => company(e.target.value)} />
            </Field>
            <Field label={t('notes')}>
              <textarea maxLength={1000} value={notes} onChange={(e) => note(e.target.value)} />
            </Field>
          </div>
        </details>
        <small role="status" className={nameError || duplicate ? 'caution' : ''}>
          {t(
            !presets.length
              ? 'stockNone'
              : nameError
                ? 'stockNameError'
                : !enabled
                  ? 'stockEnterValues'
                  : duplicate
                    ? 'stockDuplicate'
                    : 'stockHint',
          )}
        </small>
        <div className="row end">
          <Button disabled={busy} onClick={close}>
            {t('cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={!enabled || busy || changed || !online}>
            <BookmarkPlus />
            {t(layer ? 'stockSaveUse' : presets.length > 1 ? 'stockSaveBoth' : 'stockSave')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
