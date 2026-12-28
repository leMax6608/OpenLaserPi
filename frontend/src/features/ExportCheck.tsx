import { useState } from 'react'
import type { Preview, Program } from '../api/types'
import { useLang } from '../locales'
import { useApp } from '../components/context'
import { Button, Field, Notice } from '../components/ui'
import { compatible, operationName, pwmTarget, recipeLabel } from './studio/model'
import { stockLabel, matchesMaterial } from './studio/materials'
import { usePresets } from './studio/usePresets'
import { expectations, type Checks } from './exchange'
import { useProgramFormat } from './ProgramInfo'

function Reference({ program, choose }: { program: Program; choose: (material: string) => void }) {
  const { t, language, number, decimal } = useLang()
  const {
    status: { machine: m },
    canOperate,
  } = useApp()
  const { rows } = usePresets()
  const [selected, select] = useState('')
  const [query, filter] = useState('')
  const { range, percent } = useProgramFormat()
  const max = m.profile.maxPower
  const options =
    rows
      ?.filter(
        (r) =>
          compatible(r.data.settings, m.profile, m.profileId, m.revision) &&
          matchesMaterial(r.data, query, t),
      )
      .sort((a, b) => Number(b.data.favorite) - Number(a.data.favorite)) ?? []
  const current = options.find((r) => r.id + '@' + r.revision === selected)?.data
  const settings = current?.settings
  const unit = settings?.unit ?? 'mm/min'
  const convert = (v: number) => decimal(+(v / (unit === 'mm/s' ? 60 : 1)).toFixed(4))
  const scale =
    max && program.markS ? range(program.markS, (n) => percent(n, max)) + '\u00a0%' : '—'
  return (
    <div className="stack">
      <Field label={t('search')}>
        <input
          type="search"
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            select('')
          }}
        />
      </Field>
      <Field label={t('programChoose')}>
        <select value={current ? selected : ''} onChange={(e) => select(e.target.value)}>
          <option value="">
            {t(!rows ? 'loading' : options.length ? 'programChoose' : 'programNoPreset')}
          </option>
          {options.map(({ data: d, id, revision }) => (
            <option key={id} value={id + '@' + revision}>
              {d.favorite ? '★ ' : ''}
              {recipeLabel(d, t)} · {stockLabel(d, language)} ·{' '}
              {t(d.personal ? 'personalLibrary' : 'workshopLibrary')}
            </option>
          ))}
        </select>
      </Field>
      {current && settings && (
        <>
          <b>
            {stockLabel(current, language)} · {t(operationName(settings.operation))} ·{' '}
            {t(current.status)}
          </b>
          <table className="reference-table">
            <thead>
              <tr>
                <th scope="col">{t('settings')}</th>
                <th scope="col">{t('gcode')}</th>
                <th scope="col">{t('preset')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">
                  {t('feed')} ({unit})
                </th>
                <td>{range(program.markFeed, convert)}</td>
                <td>{decimal(settings.speed)}</td>
              </tr>
              <tr>
                <th scope="row">{t('power')}</th>
                <td>{scale}</td>
                <td>{number(settings.power, ' %', 2)}</td>
              </tr>
              <tr>
                <th scope="row">S</th>
                <td>{range(program.markS, (n) => 'S' + n)}</td>
                <td>S{pwmTarget(settings.power, max)}</td>
              </tr>
              <tr>
                <th scope="row">{t('air')}</th>
                <td>{t(program.air ? 'yes' : 'no')}</td>
                <td>{t(settings.air ? 'yes' : 'no')}</td>
              </tr>
              <tr>
                <th scope="row">{t('passes')}</th>
                <td>—</td>
                <td>{settings.passes}×</td>
              </tr>
            </tbody>
          </table>
          <small>{t('programNoChange')}</small>
          {canOperate && stockLabel(current, language).length <= 100 && (
            <div className="row wrap">
              <Button onClick={() => choose(stockLabel(current, language))}>
                {t('programLabelCopy')}
              </Button>
              <small>{t('programLabel')}</small>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function ExportCheck({
  report,
  value,
  change,
}: {
  report: Preview
  value: Checks
  change: (v: Checks) => void
}) {
  const {
    status: { machine: m },
    canOperate,
  } = useApp()
  const { t } = useLang()
  const [open, show] = useState(false)
  const { valid } = expectations(value, m.profile.maxPower)
  return (
    <>
      {report.program && (
        <details className="compare-program" onToggle={(e) => show(e.currentTarget.open)}>
          <summary>{t('programCompare')}</summary>
          {open && (
            <Reference
              program={report.program}
              choose={(material) => change({ ...value, material })}
            />
          )}
        </details>
      )}
      {canOperate && (
        <>
          <b>{t('programExpect')}</b>
          <Field label={t('programMax')} help={t('programMaxHelp')}>
            <input
              value={value.limit}
              aria-label={t('programMax')}
              inputMode="numeric"
              maxLength={6}
              aria-invalid={!valid}
              onChange={(e) => change({ ...value, limit: e.target.value })}
            />
          </Field>
          {!valid && (
            <Notice tone="error" alert>
              {t('error.exportScale')}
            </Notice>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={value.pin}
              onChange={(e) => change({ ...value, pin: e.target.checked })}
            />
            {t('programPin')}
          </label>
          <small>{t('programPinHelp')}</small>
          <div className="two-col">
            <Field label={t('material')} help={t('programLabel')}>
              <input
                value={value.material}
                maxLength={100}
                onChange={(e) => change({ ...value, material: e.target.value })}
              />
            </Field>
            <Field label={t('project')} help={t('programLabel')}>
              <input
                value={value.project}
                maxLength={100}
                onChange={(e) => change({ ...value, project: e.target.value })}
              />
            </Field>
          </div>
        </>
      )}
    </>
  )
}
