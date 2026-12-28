import { RecipeVisibility } from './RecipeVisibility'
import { useState } from 'react'
import { BookmarkPlus, Star } from 'lucide-react'
import { post } from '../../api/http'
import type { Entry, Profile } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import type { Recipe } from './model'
import { round } from './model'
import {
  blankChoice,
  numeric,
  quickRecipe,
  speedLimit,
  stockNumber,
  validChoice,
  validStockText,
} from './materials'
import type { Choice, Family } from './materials'
import './materials.css'

function Value({
  label,
  value,
  min,
  max,
  integer = false,
  update,
  placeholder,
}: {
  label: string
  value: string
  min: number
  max: number
  integer?: boolean
  update: (s: string) => void
  placeholder?: string
}) {
  const amount = numeric(value)
  const { t, language } = useLang()
  const invalid =
    !!value && !(amount >= min && amount <= max && (!integer || Number.isInteger(amount)))
  return (
    <Field label={label}>
      <input
        required
        inputMode={integer ? 'numeric' : 'decimal'}
        value={value}
        placeholder={placeholder}
        maxLength={14}
        aria-invalid={invalid}
        onChange={(event) => update(event.target.value)}
      />
      {invalid && (
        <small className="caution" role="alert">
          {t('stockLimit', {
            min: stockNumber(min, language),
            max: stockNumber(Math.floor(max * 10000) / 10000, language),
          })}
        </small>
      )}
    </Field>
  )
}

function Parameters({
  family,
  profile,
  value,
  update,
}: {
  family: Family
  profile: Profile
  value: Choice
  update: (data: Choice) => void
}) {
  const { t, language } = useLang()
  const patch = (data: Partial<Choice>) => update({ ...value, ...data })
  const cut = family === 'cut'
  function setUnits(unit: Choice['unit']) {
    const speed = numeric(value.speed)
    const scaled = unit === 'mm/s' ? speed / 60 : speed * 60
    patch({
      unit,
      speed: Number.isFinite(speed) ? stockNumber(round(scaled), language) : value.speed,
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
        <small>{t(cut ? 'stockVector' : 'stockLine')}</small>
      </label>
      {value.active && (
        <div className="stack">
          <div className="form-grid">
            <Value
              label={t('speed')}
              min={0.01}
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
          {numeric(value.power) === 0 && <small>{t('outputZero')}</small>}
        </div>
      )}
    </fieldset>
  )
}

export function MaterialSet({
  rows,
  close,
  done,
}: {
  rows: Entry<Recipe>[]
  close: () => void
  done: (rows: Entry<Recipe>[]) => Promise<void>
}) {
  const { t, language } = useLang()
  const {
    action,
    online,
    status: { machine: m, instance },
  } = useApp()
  const [target] = useState({
    key: m.profileId,
    profile: m.profile,
    revision: m.revision,
    instance,
  })
  const profile = target.profile
  const [category, material] = useState(''),
    [variant, grade] = useState(''),
    [thickness, measure] = useState('')
  const [supplier, company] = useState(''),
    [notes, note] = useState('')
  const [cut, cutSettings] = useState(() => blankChoice(true)),
    [engrave, engraveSettings] = useState(() => blankChoice(false))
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
    target.key !== m.profileId || target.revision !== m.revision || target.instance !== instance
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
    validChoice(engrave, profile)
  async function submit() {
    if (!enabled || busy || !online || changed) return
    working(true)
    await action(async () => {
      const saved = await post<Entry<Recipe>[]>('/materials/import', { version: 1, presets })
      close()
      await done(saved)
    }, t('saved'))
    working(false)
  }
  return (
    <Modal title={t('stockSetTitle')} close={close} wide>
      <form
        noValidate
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div>
          <p>{t('stockHelp')}</p>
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
        <div className="stock-pair">
          <Parameters family="cut" profile={profile} value={cut} update={cutSettings} />
          <Parameters family="engrave" profile={profile} value={engrave} update={engraveSettings} />
        </div>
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
          <Button onClick={close}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" disabled={!enabled || busy || changed || !online}>
            <BookmarkPlus />
            {t(presets.length > 1 ? 'stockSaveBoth' : 'stockSave')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
