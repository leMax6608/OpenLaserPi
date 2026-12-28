import { activeProfile } from './target'
import { useState } from 'react'
import { ChevronRight, Star } from 'lucide-react'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { compatible, copySettings, operationName, recipeLabel } from './model'
import type { Recipe, Layer } from './model'
import { matchesMaterial, stockId, stockLabel, stockNumber } from './materials'
import type { Family } from './materials'
import './materials.css'

type Row = Entry<Recipe>
type StockGroup = { id: string; title: string; supplier: string; favorite: boolean; entries: Row[] }
function Settings({
  group,
  layer,
  apply,
}: {
  group: StockGroup
  layer: Layer
  apply: (patch: Partial<Layer>) => void
}) {
  const { t, language } = useLang()
  const byType = (family: Family) =>
    group.entries.filter(({ data }) => (data.settings.operation === 'cut') === (family === 'cut'))
  const cuts = byType('cut'),
    lines = byType('engrave')
  const [cutId, cut] = useState(cuts[0]?.id ?? '')
  const [lineId, engrave] = useState(lines[0]?.id ?? '')
  const [mode, activate] = useState<Family>(
    cuts.length && lines.length ? layer.process : cuts.length ? 'cut' : 'engrave',
  )
  const selectedCut = cuts.find((r) => r.id === cutId),
    selectedLine = lines.find((r) => r.id === lineId)
  const target = selectedCut && selectedLine ? mode : selectedCut ? 'cut' : 'engrave'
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
      {choices('cut', cuts, selectedCut, cut)}
      {choices('engrave', lines, selectedLine, engrave)}
      {selectedCut && selectedLine && (
        <Field label={t('stockTarget')}>
          <select value={mode} onChange={(e) => activate(e.target.value as Family)}>
            <option value="cut">{t('cut')}</option>
            <option value="engrave">{t('engrave')}</option>
          </select>
        </Field>
      )}
      <Button
        variant="primary"
        disabled={!selectedCut && !selectedLine}
        onClick={() => {
          const patch: Partial<Layer> = { process: target }
          if (selectedCut) patch.cut = copySettings(selectedCut.data, selectedCut)
          if (selectedLine) patch.engrave = copySettings(selectedLine.data, selectedLine)
          apply(patch)
        }}
      >
        {t('stockSelect')}
      </Button>
    </div>
  )
}

export function MaterialPicker({
  rows,
  layer,
  apply,
  close,
}: {
  rows: Row[]
  layer: Layer
  apply: (patch: Partial<Layer>) => void
  close: () => void
}) {
  const { t, language } = useLang()
  const {
    status: { machine: m },
    notify,
  } = useApp()
  const [search, find] = useState(''),
    [thickness, filter] = useState('')
  const [selection, choose] = useState<string>()
  const available = rows.filter((row) =>
    compatible(row.data.settings, activeProfile(m), m.profileId, m.revision),
  )
  const groups = new Map<string, StockGroup>()
  for (const row of available) {
    const d = row.data
    if (thickness && d.thickness !== Number(thickness)) continue
    const id = (d.personal ? 'personal' : 'workshop') + stockId(d)
    const group = groups.get(id) ?? {
      id,
      title: stockLabel(d, language),
      supplier: d.supplier,
      favorite: false,
      entries: [],
    }
    if (d.favorite) group.favorite = true
    group.entries.push(row)
    groups.set(id, group)
  }
  const visible = [...groups.values()]
    .filter((g) => g.entries.some((r) => matchesMaterial(r.data, search, t)))
    .sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) ||
        a.title.localeCompare(b.title, language, { numeric: true }),
    )
  const active = visible.find((g) => g.id === selection) ?? visible[0]
  return (
    <Modal title={t('stockUse') + ' · ' + layer.name} close={close} wide>
      <p>{t('stockSelections')}</p>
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
        <p>{t(rows.length ? 'empty' : 'stockHelpNew')}</p>
      )}
      {available.length < rows.length && <Notice>{t('stockOtherProfiles')}</Notice>}
      <div className="row end">
        <Button onClick={close}>{t('cancel')}</Button>
      </div>
    </Modal>
  )
}
