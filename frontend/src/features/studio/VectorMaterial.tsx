import { useState } from 'react'
import type { Entry, Machine } from '../../api/types'
import { Button, Field, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { activeProfile } from './target'
import {
  compatible,
  copySettings,
  newProcess,
  operationName,
  recipeLabel,
  type Recipe,
} from './model'
import { stockGroups, stockNumber, type Family, type StockGroup } from './materials'

type Row = Entry<Recipe>
type Reference = Pick<Row, 'id' | 'revision'>
type Choice = { group: string; cut?: Reference; engrave?: Reference }
function byFamily(group: StockGroup | undefined, mode: Family) {
  return (
    group?.entries.filter((r) => (r.data.settings.operation === 'cut') === (mode === 'cut')) ?? []
  )
}
function single(rows: Row[]) {
  return rows.length === 1 ? rows[0] : undefined
}

export function useVectorMaterial(rows: Row[], machine: Machine, used?: Family[]) {
  const { t, language } = useLang()
  const [picked, choose] = useState<Choice>({ group: '' })
  const profile = activeProfile(machine)
  const options = stockGroups(
    rows.filter(
      ({ data: r }) =>
        r.status !== 'illustrative' &&
        r.settings.operation !== 'raster' &&
        compatible(r.settings, profile, machine.profileId, machine.revision),
    ),
    language,
  )
  const group = options.find((g) => g.id === picked.group)
  const find = (mode: Family) =>
    byFamily(group, mode).find(
      (r) => r.id === picked[mode]?.id && r.revision === picked[mode]?.revision,
    )
  const cut = find('cut'),
    engrave = find('engrave')
  const showCut = !used || used.includes('cut')
  const showEngrave = !used || used.includes('engrave')
  const stale = !!(
    (picked.group && !group) ||
    (showCut && picked.cut && !cut) ||
    (showEngrave && picked.engrave && !engrave)
  )
  const blank = (operation: 'cut' | 'line') => {
    const process = newProcess(operation)
    if (profile.maxFeed) process.speed = Math.min(process.speed, profile.maxFeed)
    return process
  }
  const settings = {
    cut: cut ? copySettings(cut.data, cut) : blank('cut'),
    engrave: engrave ? copySettings(engrave.data, engrave) : blank('line'),
  }
  function process(mode: Family) {
    const choices = byFamily(group, mode)
    const selection = mode === 'cut' ? cut : engrave
    const s = settings[mode]
    return (
      <div key={mode} className={'sign-process ' + mode}>
        {choices.length > 1 ? (
          <Field label={t(mode)}>
            <select
              value={selection?.id ?? ''}
              onChange={(e) =>
                choose({ ...picked, [mode]: choices.find((r) => r.id === e.target.value) })
              }
            >
              <option value="">{t('signZero')}</option>
              {choices.map((r) => (
                <option key={r.id} value={r.id}>
                  {recipeLabel(r.data, t)}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <b>
            {t(mode)}
            {selection ? ' · ' + recipeLabel(selection.data, t) : ''}
          </b>
        )}
        <span>
          {t(operationName(s.operation))} · {stockNumber(s.speed, language)} {s.unit} ·{' '}
          {stockNumber(s.power, language)} % · {s.passes}×{s.air ? ' · ' + t('air') : ''}
          {selection ? ' · ' + t(selection.data.status) : ''}
        </span>
      </div>
    )
  }
  const controls = (
    <div className="sign-stock stack small-gap">
      {(options.length > 0 || stale) && (
        <Field label={t('signPersonal')}>
          <select
            value={group?.id ?? ''}
            onChange={(event) => {
              const g = options.find((s) => s.id === event.target.value)
              choose({
                group: g?.id ?? '',
                cut: single(byFamily(g, 'cut')),
                engrave: single(byFamily(g, 'engrave')),
              })
            }}
          >
            <option value="">{t('signZero')}</option>
            {options.map((g) => (
              <option key={g.id} value={g.id}>
                {g.favorite ? '★ ' : ''}
                {[
                  g.title,
                  g.supplier,
                  t(g.entries[0].data.personal ? 'personalLibrary' : 'workshopLibrary'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </option>
            ))}
          </select>
        </Field>
      )}
      {stale ? (
        <Notice tone="error" alert>
          {t('signMaterialStale')}{' '}
          <Button onClick={() => choose({ group: '' })}>{t('signClear')}</Button>
        </Notice>
      ) : (
        <>
          {showEngrave && process('engrave')}
          {showCut && process('cut')}
          {((showEngrave && !engrave) || (showCut && !cut)) && (
            <small>
              {t(
                group
                  ? 'signNeedChoice'
                  : used
                    ? 'vectorNewProcess'
                    : options.length
                      ? 'signNoPreset'
                      : 'signManual',
              )}
            </small>
          )}
        </>
      )}
    </div>
  )
  return { settings, stale, controls }
}
