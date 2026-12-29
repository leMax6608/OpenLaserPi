import { Button } from '../../components/ui'
import { Copy } from 'lucide-react'
import type { Entry, Profile } from '../../api/types'
import { Changes, VersionHistory, type HistoryProps } from '../../components/VersionHistory'
import { useLang, type Translate } from '../../locales'
import { stockNumber } from './materials'
import { operationName, profileChanged, type Recipe } from './model'
import { useProfiles } from './useProfiles'

function comparison(data: Recipe, profiles: Entry<Profile>[], t: Translate, language: string) {
  const s = data.settings
  const label = (value: boolean) => t(value ? 'yes' : 'no')
  const number = (value: number) => stockNumber(value, language)
  const name = profiles.find((r) => r.id === s.profileId)?.name
  const profile = s.profileId
    ? [
        name ?? t('unknown'),
        t('processRevision', { number: s.profileRevision ?? 1 }),
        s.profileId,
      ].join(' · ')
    : t('compatibleAll')
  return {
    name: data.name,
    category: data.category,
    variant: data.variant,
    thickness: number(data.thickness) + ' mm',
    supplier: data.supplier,
    process: t(operationName(s.operation)),
    speed: number(s.speed) + ' ' + s.unit,
    power: number(s.power) + '%',
    passes: String(s.passes),
    air: label(s.air),
    interval: number(s.interval) + ' mm',
    direction: t(s.direction),
    optimize: label(s.optimize),
    mode: t(s.mode),
    threshold: String(s.threshold),
    invert: label(s.invert),
    profile,
    protocol: s.protocol === 'simulator' ? t('simulation') : (s.protocol ?? ''),
    module: s.module,
    preset: s.preset,
    description: data.description,
    source: data.source,
    notes: data.notes,
    status: t(data.status),
  }
}

export function PresetChanges({
  current,
  prior,
  profiles,
  updating = false,
}: {
  updating?: boolean
  current: Recipe
  prior: Recipe
  profiles: Entry<Profile>[]
}) {
  const { t, language } = useLang()
  const left = comparison(current, profiles, t, language)
  const right = comparison({ ...prior, status: 'untested' }, profiles, t, language)
  const keys = Object.keys(left) as (keyof typeof left)[]
  return (
    <>
      <Changes
        after={updating ? t('stockAfterEdit') : undefined}
        rows={keys
          .filter((k) => left[k] !== right[k])
          .map((k) => ({
            id: k,
            label: t(k),
            current: left[k] || t('profileEmpty'),
            proposed: right[k] || t('profileEmpty'),
          }))}
      />
      {!updating && <small>{t('materialPreviousStatus', { status: t(prior.status) })}</small>}
    </>
  )
}

export function RecipeHistory({
  copy,
  ...props
}: HistoryProps & { copy: (value: Recipe) => void }) {
  const { t } = useLang()
  const profiles = useProfiles()
  function blocked(prior: Recipe) {
    const s = prior.settings
    if (!s.profileId) return
    if (!profiles) return t('loading')
    const row = profiles.find((p) => p.id === s.profileId)
    if (!row) return t('processMissing')
    if (profileChanged(s, row.id, row.revision)) return t('materialOldProfile')
  }
  const personal = (prior: Recipe): Recipe => ({
    ...prior,
    status: 'untested',
    personal: true,
    favorite: false,
  })
  return (
    <VersionHistory<Recipe>
      {...props}
      kind="materials"
      title={t('materialHistory')}
      note={t('materialHistoryInfo')}
      conflict={t('materialChanged')}
      downloadLabel={t('materialHistoryExport')}
      serialize={(prior) => ({ version: 1, presets: [personal(prior)] })}
      blocked={blocked}
      compare={(current, prior) => (
        <PresetChanges profiles={profiles ?? []} current={current} prior={prior} />
      )}
      extra={(prior) => (
        <Button onClick={() => copy(personal(prior))}>
          <Copy />
          {t('materialPastCopy')}
        </Button>
      )}
    />
  )
}
