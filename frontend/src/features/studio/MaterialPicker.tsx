import { activeProfile } from './target'
import { useState } from 'react'
import { ChevronRight, Plus, Star } from 'lucide-react'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { compatible, operationName, recipeLabel } from './model'
import type { Recipe, Layer } from './model'
import {
  appliedEntry,
  fitsArtwork,
  hasSettings,
  matchesMaterial,
  materialDraft,
  stockPatch,
  stockGroups,
  type StockGroup,
  stockNumber,
} from './materials'
import type { Family, Artwork } from './materials'
import { MaterialSet } from './MaterialSet'
import './materials.css'

type Row = Entry<Recipe>
function Settings({
  preferred,
  group,
  layer,
  apply,
}: {
  preferred: Family
  group: StockGroup
  layer: Layer
  apply: (patch: Partial<Layer>) => void
}) {
  const { t, language } = useLang()
  const byType = (family: Family) =>
    group.entries.filter(({ data }) => (data.settings.operation === 'cut') === (family === 'cut'))
  const cuts = byType('cut'),
    lines = byType('engrave')
  const [both, pair] = useState(() => !hasSettings(layer))
  const [cutId, cut] = useState(() => appliedEntry(cuts, layer.cut)?.id ?? cuts[0]?.id ?? '')
  const [lineId, engrave] = useState(
    () => appliedEntry(lines, layer.engrave)?.id ?? lines[0]?.id ?? '',
  )
  const selectedCut = cuts.find((r) => r.id === cutId),
    selectedLine = lines.find((r) => r.id === lineId)
  function applyMode(mode: Family) {
    const rows = both ? [selectedCut, selectedLine] : [mode === 'cut' ? selectedCut : selectedLine]
    const patch = stockPatch(
      rows.filter((r): r is Row => !!r),
      mode,
    )
    if (patch) apply(patch)
  }
  function choices(
    family: Family,
    items: Row[],
    selected: Row | undefined,
    update: (s: string) => void,
  ) {
    const p = selected?.data.settings
    if (!items.length) return null
    return (
      <Field label={t(family)}>
        <select value={selected?.id ?? ''} onChange={(event) => update(event.target.value)}>
          <option value="">{t('stockCurrent')}</option>
          {items.map((row) => (
            <option key={row.id} value={row.id}>
              {recipeLabel(row.data, t)}
            </option>
          ))}
        </select>
        {selected && p && (
          <small>
            {t(operationName(p.operation))} · {stockNumber(p.speed, language)} {p.unit} ·{' '}
            {stockNumber(p.power, language)}% · {p.passes}× {p.air ? ' · ' + t('air') : ''} ·{' '}
            {t(selected.data.status)}
          </small>
        )}
      </Field>
    )
  }
  return (
    <div className="stack stock-choice">
      <h3>{group.title}</h3>
      {group.entries.some((r) => r.data.status === 'illustrative') && (
        <strong className="example-tag">{t('illustrative')}</strong>
      )}
      {choices('cut', cuts, selectedCut, cut)}
      {choices('engrave', lines, selectedLine, engrave)}
      {selectedCut && selectedLine ? (
        <div className="stack small-gap">
          <label className="check">
            <input type="checkbox" checked={both} onChange={(e) => pair(e.target.checked)} />
            {t('stockLoadBoth')}
          </label>
          <small>{t(both ? 'stockPairApply' : 'stockSingleApply')}</small>
          <div className="row stock-apply-pair">
            {(['cut', 'engrave'] as const).map((family) => (
              <Button
                key={family}
                variant={preferred === family ? 'primary' : 'secondary'}
                onClick={() => applyMode(family)}
              >
                {t(family === 'cut' ? 'stockApplyCut' : 'stockApplyEngrave')}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <Button
          variant="primary"
          disabled={!selectedCut && !selectedLine}
          onClick={() => applyMode(selectedCut ? 'cut' : 'engrave')}
        >
          {t('stockSelect')}
        </Button>
      )}
    </div>
  )
}

export function MaterialPicker({
  fromLayer = false,
  rows,
  layer,
  kind,
  apply,
  close,
}: {
  fromLayer?: boolean
  rows: Row[]
  layer: Layer
  kind: Artwork
  apply: (patch: Partial<Layer>) => void
  close: () => void
}) {
  const { t, language } = useLang()
  const {
    status: { machine: m, instance, materialsRevision },
    notify,
  } = useApp()
  const [creating, create] = useState(fromLayer)
  const [reviewed, review] = useState(materialsRevision)
  const [initial] = useState({ profile: m.profileId, revision: m.revision, instance })
  const changed =
    initial.profile !== m.profileId ||
    initial.revision !== m.revision ||
    initial.instance !== instance
  const [search, find] = useState(''),
    [thickness, filter] = useState('')
  const [selection, choose] = useState<string>()
  if (creating)
    return (
      <MaterialSet
        fromLayer={fromLayer}
        search={search}
        filter={thickness}
        rows={rows}
        layer={layer}
        kind={kind}
        close={fromLayer ? close : () => create(false)}
        done={(saved, mode) => {
          const patch = stockPatch(saved, mode)
          if (patch) apply(patch)
          close()
        }}
      />
    )
  if (changed)
    return (
      <Modal title={t('stockUse')} close={close}>
        <Notice tone="error">{t('stockProfileChange')}</Notice>
        <Button onClick={close}>{t('close')}</Button>
      </Modal>
    )
  if (reviewed !== materialsRevision)
    return (
      <Modal title={t('stockUse')} close={close}>
        <Notice tone="warning">{t('stockChoicesChanged')}</Notice>
        <Button onClick={() => review(materialsRevision)}>{t('stockUse')}</Button>
      </Modal>
    )
  const suitable = rows.filter((row) =>
    compatible(row.data.settings, activeProfile(m), m.profileId, m.revision),
  )
  const available = suitable.filter((row) => fitsArtwork(kind, row.data.settings.operation))
  const visible = stockGroups(
    available.filter(({ data }) => !thickness || data.thickness === Number(thickness)),
    language,
  ).filter((g) => g.entries.some((r) => matchesMaterial(r.data, search, t)))
  const current = appliedEntry(available, layer[layer.process])
  const active =
    visible.find((g) => g.id === selection) ??
    visible.find((g) => current && g.entries.includes(current)) ??
    visible[0]
  return (
    <Modal title={t('stockUse') + ' · ' + layer.name} close={close} wide>
      <div className="row between stock-new-row">
        <p>{t('stockSelections')}</p>
        <Button variant={available.length ? 'secondary' : 'primary'} onClick={() => create(true)}>
          <Plus />
          {t('stockNew')}
        </Button>
      </div>
      {available.length > 0 && (
        <div className="stock-search">
          <input
            type="search"
            aria-label={t('stockSearch')}
            value={search}
            placeholder={t('stockQuery')}
            onChange={(e) => find(e.target.value)}
          />
          <select
            aria-label={t('stockAnyThickness')}
            value={thickness}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">{t('stockAnyThickness')}</option>
            {[...new Set(available.map((r) => r.data.thickness))]
              .sort((a, b) => a - b)
              .map((n) => (
                <option value={n} key={n}>
                  {stockNumber(n, language)} mm
                </option>
              ))}
          </select>
        </div>
      )}
      {active ? (
        <div className="stock-selection">
          <div className="stock-list" role="group" aria-label={t('stockMatch')}>
            {visible.map((g) => (
              <button
                type="button"
                key={g.id}
                aria-pressed={g === active}
                onClick={() => choose(g.id)}
              >
                <div>
                  <b className="row">
                    {g.favorite && <Star size={15} fill="currentColor" />}
                    {g.title}
                    {g.entries.some((r) => r.data.status === 'illustrative') && (
                      <span className="example-tag">{t('illustrative')}</span>
                    )}
                  </b>
                  <small>
                    {[
                      t(g.entries[0].data.personal ? 'personalLibrary' : 'workshopLibrary'),
                      g.supplier,
                      ...new Set(g.entries.map((r) => t(operationName(r.data.settings.operation)))),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <ChevronRight />
              </button>
            ))}
          </div>
          <Settings
            preferred={materialDraft(search, thickness, t).mode ?? layer.process}
            group={active}
            layer={layer}
            key={JSON.stringify([active.id, active.entries.map((r) => [r.id, r.revision])])}
            apply={(patch) => {
              if (
                [patch.cut, patch.engrave].some((p) =>
                  active.entries.some(
                    (e) => e.id === p?.stock?.id && e.data.status === 'illustrative',
                  ),
                )
              )
                notify(t('unverifiedPreset'))
              apply(patch)
              close()
            }}
          />
        </div>
      ) : (
        <div className="stack small-gap">
          <p>{t(available.length ? 'empty' : 'stockHelpNew')}</p>
          {!!search.trim() && (
            <Button variant="primary" onClick={() => create(true)}>
              <Plus />
              {t('stockCreateSearch')}
            </Button>
          )}
        </div>
      )}
      {available.length < suitable.length && <small>{t('stockKindNote')}</small>}
      {suitable.length < rows.length && <Notice>{t('stockOtherProfiles')}</Notice>}
      <div className="row end">
        <Button onClick={close}>{t('cancel')}</Button>
      </div>
    </Modal>
  )
}
