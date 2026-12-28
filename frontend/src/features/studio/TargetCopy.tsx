import { useMemo, useState } from 'react'
import { CopyPlus } from 'lucide-react'
import type { Entry } from '../../api/types'
import { post } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { stockNumber, validStockText } from './materials'
import {
  effective,
  operationName,
  pwmTarget,
  recipeLabel,
  type Design,
  type Process,
  type Recipe,
} from './model'
import {
  activeProfile,
  copyToTarget,
  destinations,
  fitsMachine,
  matchingPresets,
  recipeKey,
  resetSettings,
} from './target'
import { visibleShapes } from './selection'
import { selectionFrame, workArea } from './workArea'
import { useProfiles } from './useProfiles'

interface Props {
  project: Design
  dirty: boolean
  recipes: Entry<Recipe>[]
  close: () => void
}

export function TargetCopy({ project, dirty, recipes, close }: Props) {
  const { t, language } = useLang()
  const {
    action,
    navigate,
    online,
    status: { machine: m, instance },
  } = useApp()
  const source = useProfiles()?.find((row) => row.id === project.machineId)?.data
  const [origin] = useState(() => ({ machine: m, instance }))
  const target = activeProfile(origin.machine)
  const [name, rename] = useState(
    () =>
      Array.from(project.name).slice(0, 59).join('') +
      ' · ' +
      Array.from(target.name).slice(0, 34).join(''),
  )
  const [busy, wait] = useState(false)
  const [confirmed, confirm] = useState(false)
  const [choices, set] = useState<Map<string, string>>(new Map())
  const [layer, select] = useState(project.layers[0].id)
  const slots = useMemo(() => destinations(project), [project])
  const offers = useMemo(() => matchingPresets(origin.machine, recipes), [origin, recipes])
  const copy = useMemo(
    () => copyToTarget(project, name.trim(), origin.machine, choices, recipes),
    [project, name, origin, choices, recipes],
  )
  const changed =
    !online ||
    origin.instance !== instance ||
    origin.machine.profileId !== m.profileId ||
    origin.machine.profileDigest !== m.profileDigest ||
    origin.machine.revision !== m.revision ||
    activeProfile(m).maxFeed !== target.maxFeed
  const visible = copy ? visibleShapes(copy) : []
  const powered = copy
    ? visible.filter(
        (obj) =>
          effective(
            obj,
            copy.layers.find((l) => l.id === obj.layer)!,
          ).power > 0,
      ).length
    : 0
  const area = selectionFrame(workArea(m, online), visible)
  function values(s: Process) {
    return (
      stockNumber(s.speed, language) +
      ' ' +
      s.unit +
      ' · ' +
      stockNumber(s.power, language) +
      '% · ' +
      s.passes +
      '×' +
      (s.air ? ' · ' + t('air') : '') +
      (['fill', 'raster'].includes(s.operation)
        ? ' · ' + stockNumber(s.interval, language) + ' mm'
        : '')
    )
  }
  async function create() {
    if (!copy || !fitsMachine(copy, m) || changed || busy || !confirmed || !validStockText(name))
      return
    wait(true)
    const done = await action(async () => {
      const saved = await post<Entry<Design>>('/projects', copy)
      navigate('workspace/' + saved.id)
    }, t('saved'))
    if (!done) wait(false)
  }
  return (
    <Modal
      title={t('transferTitle')}
      close={() => {
        if (!busy) close()
      }}
      wide
    >
      <div className="transfer-heading">
        <div>
          <small>{t('transferSource')}</small>
          <b>{source?.name || project.machineId}</b>
          <small>
            {project.machineBinding
              ? t('profileRevision', { number: project.machineBinding.revision })
              : t('transferNoVersion')}
          </small>
        </div>
        <div>
          <small>{t('transferDest')}</small>
          <b>
            {target.name} · {t('profileRevision', { number: origin.machine.revision })}
          </b>
          <small>
            {target.module && <>{target.module} · </>}
            {target.width == null ? '—' : stockNumber(target.width, language)} ×{' '}
            {target.height == null ? '—' : stockNumber(target.height, language)} mm ·{' '}
            {target.maxFeed == null ? '—' : stockNumber(target.maxFeed, language)} mm/min ·{' '}
            <span className="transfer-scale">
              {t('transferScale')} {target.maxPower == null ? '—' : 'S0–' + target.maxPower}
            </span>
          </small>
        </div>
      </div>
      <p>{t('transferGeometry')}</p>
      {dirty && <Notice>{t('transferDraft')}</Notice>}
      {area?.outside && <Notice>{t('transferFit')}</Notice>}
      <fieldset className="stack transfer-settings" disabled={busy || changed}>
        <div className="form-grid">
          <Field label={t('transferName')}>
            <input maxLength={96} required value={name} onChange={(e) => rename(e.target.value)} />
          </Field>
          <Field label={t('transferLayers')}>
            <select value={layer} onChange={(e) => select(e.target.value)}>
              {project.layers.map((l, i) => (
                <option key={l.id} value={l.id}>
                  {i + 1} · {l.name}
                  {l.visible ? '' : ' · ' + t('hidden')}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {!validStockText(name) && <Notice tone="error">{t('invalidName')}</Notice>}
        {slots
          .filter((d) => d.layer.id === layer)
          .map((d) => {
            const current = choices.get(d.key) || ''
            const rows = offers.filter((r) => r.data.settings.operation === d.operation)
            const replacement = rows.find((r) => recipeKey(r) === current)
            const old = d.sources[0]
            const label = t(operationName(d.operation))
            const multiple = d.sources.some((p) => values(p) !== values(old))
            const scope =
              d.slot === 'override'
                ? t(d.count === 1 ? 'transferOneOverride' : 'transferObject', { count: d.count })
                : d.count
                  ? t(d.count === 1 ? 'transferOne' : 'transferObjects', { count: d.count })
                  : t('transferOff')
            const printed = replacement?.data.settings
            return (
              <div key={d.key} className="transfer-row">
                <div>
                  <b>{label}</b>
                  <small>{scope}</small>
                  <small>
                    {multiple
                      ? t('transferDetails', { count: d.count })
                      : t('transferBefore') + ' · ' + values(old)}
                  </small>
                </div>
                <div>
                  <select
                    aria-label={label + ' · ' + scope}
                    value={current}
                    onChange={(e) => {
                      const next = new Map(choices)
                      if (e.target.value) next.set(d.key, e.target.value)
                      else next.delete(d.key)
                      set(next)
                      confirm(false)
                    }}
                  >
                    <option value="">{t('transferBase')}</option>
                    {current && !replacement && (
                      <option disabled value={current}>
                        {t('transferBlocked')}
                      </option>
                    )}
                    {rows.map((r) => (
                      <option key={r.id} value={recipeKey(r)}>
                        {recipeLabel(r.data, t)} ·{' '}
                        {t(r.data.personal ? 'personalLibrary' : 'workshopLibrary')}
                      </option>
                    ))}
                  </select>
                  {!current && (
                    <small>{values(resetSettings(d.operation, origin.machine))} · S0</small>
                  )}
                  {printed && replacement && (
                    <small>
                      {values(printed)} · S{pwmTarget(printed.power, target.maxPower)} ·{' '}
                      {t(replacement.data.status)}
                    </small>
                  )}
                </div>
              </div>
            )
          })}
        {!origin.machine.simulation && <small>{t('transferExact')}</small>}
        <details>
          <summary>
            {t('transferSummary')} ·{' '}
            {t('transferApplied', { chosen: choices.size, total: slots.length })}
          </summary>
          <div className="settings-review">
            {slots.map((d) => {
              const item = offers.find((r) => recipeKey(r) === choices.get(d.key))
              return (
                <div className="row between" key={d.key}>
                  <span>
                    {d.layer.name} · {t(operationName(d.operation))}
                    {d.slot === 'override' ? ' · ' + t('override') : ''}
                  </span>
                  <span>
                    {item
                      ? recipeLabel(item.data, t) + ' · ' + values(item.data.settings)
                      : t('transferBase')}
                  </span>
                </div>
              )
            })}
          </div>
        </details>
        {!copy && <Notice tone="error">{t('transferBlocked')}</Notice>}
        {copy && (
          <b aria-live="polite">
            {t(powered === 1 ? 'transferOnePower' : 'transferPower', { count: powered })}
          </b>
        )}
        <label className="check">
          <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
          {t('transferConfirm')}
        </label>
      </fieldset>
      {changed && <Notice tone="error">{t('transferChanged')}</Notice>}
      <div className="row end">
        <Button disabled={busy} onClick={close}>
          {t('cancel')}
        </Button>
        <Button
          variant="primary"
          onClick={() => void create()}
          disabled={changed || busy || !copy || !confirmed || !validStockText(name)}
        >
          <CopyPlus />
          {t('transferSave')}
        </Button>
      </div>
    </Modal>
  )
}
