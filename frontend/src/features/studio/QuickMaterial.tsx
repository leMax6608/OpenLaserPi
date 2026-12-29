import { BookOpen, BookmarkPlus, Star } from 'lucide-react'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import { Button } from '../../components/ui'
import { useLang } from '../../locales'
import {
  appliedLabel,
  compatible,
  operationName,
  recipeLabel,
  type Layer,
  type Recipe,
} from './model'
import {
  appliedEntry,
  changedSettings,
  fitsArtwork,
  stockLabel,
  stockNumber,
  type Artwork,
} from './materials'
import { activeProfile } from './target'
import { UpdatePreset } from './UpdatePreset'
import { ProcessValues } from './ProcessEditor'

interface Props {
  layer: Layer
  matched: boolean
  kind: Artwork
  recipes: Entry<Recipe>[]
  invalid: boolean
  modify: (patch: Partial<Layer>) => void
  pick: (value: boolean | 'copy') => void
  choosePreset: (row: Entry<Recipe>) => void
}

export function QuickMaterial({
  layer: l,
  matched,
  kind,
  recipes,
  invalid,
  modify,
  pick,
  choosePreset,
}: Props) {
  const { t, language } = useLang()
  const {
    online,
    status: { machine: m },
  } = useApp()
  const target = activeProfile(m)
  const settings = l[l.process]
  const activeRecipe = appliedEntry(recipes, settings)
  const favorites =
    matched && !activeRecipe
      ? recipes.filter((row) => {
          const v = row.data.settings
          return (
            row.data.favorite &&
            row.data.status !== 'illustrative' &&
            fitsArtwork(kind, v.operation) &&
            (v.operation === 'cut') === (l.process === 'cut') &&
            compatible(v, target, m.profileId, m.revision)
          )
        })
      : []
  const canSave =
    matched &&
    kind !== 'mixed' &&
    fitsArtwork(kind, settings.operation) &&
    compatible(settings, target, m.profileId, m.revision)
  function favoriteDetails(row: Entry<Recipe>) {
    const v = row.data.settings
    return [
      stockNumber(v.speed, language) + ' ' + v.unit,
      stockNumber(v.power, language) + ' %',
      v.passes + '×',
      v.air ? t('air') : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const favoriteDescription = (row: Entry<Recipe>) =>
    recipeLabel(row.data, t) + ' · ' + favoriteDetails(row)
  const modified = activeRecipe && changedSettings(activeRecipe, settings)
  const stockName = settings.stock
    ? stockLabel(settings.stock, language)
    : appliedLabel(settings, t)
  return (
    <>
      <div className="stock-toolbar">
        <button
          type="button"
          className="btn quick-stock"
          onClick={() => pick(true)}
          disabled={!matched || invalid || kind === 'mixed'}
          title={t('stockUse')}
        >
          <BookOpen size={16} /> <span>{stockName || t('stockUse')}</span>
          {stockName && <span className="visually-hidden"> · {t('stockUse')}</span>}
          {modified && <small>{t('quickLocal')}</small>}
        </button>
        <Button
          className="remember-material"
          title={t('stockRememberHelp')}
          aria-label={t('stockRemember')}
          disabled={!canSave || invalid || !online}
          onClick={() => pick('copy')}
        >
          <BookmarkPlus size={16} />
          {t('stockRememberShort')}
        </Button>
      </div>
      <UpdatePreset
        row={activeRecipe}
        settings={settings}
        disabled={!canSave || invalid}
        apply={choosePreset}
      />
      {favorites.length === 1 ? (
        <button
          type="button"
          className="quick-favorite"
          disabled={invalid}
          onClick={() => choosePreset(favorites[0])}
          title={t('stockFavoriteUse')}
        >
          <Star aria-hidden="true" size={15} />
          <span className="grow">
            <span className="favorite-name">
              <b>{recipeLabel(favorites[0].data, t)}</b>
              <span className="favorite-action">{t('apply')}</span>
            </span>
            <small>{favoriteDetails(favorites[0])}</small>
            <span className="visually-hidden"> · {t('stockFavoriteUse')}</span>
          </span>
        </button>
      ) : (
        favorites.length > 1 && (
          <select
            value=""
            disabled={invalid}
            aria-label={t('stockFavoriteUse')}
            onChange={(event) => {
              const match = favorites.find((r) => r.id === event.target.value)
              if (match) choosePreset(match)
            }}
          >
            <option value="" disabled>
              {t('favorites')} · {t(l.process)}
            </option>
            {favorites.map((row) => (
              <option key={row.id} value={row.id}>
                {favoriteDescription(row)}
              </option>
            ))}
          </select>
        )
      )}
      <ProcessValues
        compact
        key={l.process}
        settings={settings}
        profile={target}
        change={(patch) => modify({ [l.process]: { ...settings, ...patch } })}
      />
      <div className="quick-extras">
        <small className={settings.power === 0 ? 'caution' : ''}>
          {t(operationName(settings.operation))}
          {settings.power === 0 && ' · ' + t('quickOff')}
        </small>
        {(target.capabilities.air || settings.air) && (
          <label className="check">
            <input
              type="checkbox"
              checked={settings.air}
              disabled={!target.capabilities.air && !settings.air}
              onChange={(e) => modify({ [l.process]: { ...settings, air: e.target.checked } })}
            />
            {t('air')}
          </label>
        )}
      </div>
    </>
  )
}
