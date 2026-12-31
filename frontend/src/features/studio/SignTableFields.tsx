import { useMemo, useRef, useState } from 'react'
import { useLang } from '../../locales'
import { Field, FileButton, Notice } from '../../components/ui'
import { type Entry, type Machine } from '../../api/types'
import { activeProfile, matchingPresets, recipeKey } from './target'
import { readNumber } from '../../utils/numbers'
import { mapTable, maxTableBytes, readTable, type Columns } from './signTable'
import { rasterProcess, sampleCount } from './qrArtwork'
import { copySettings, type Recipe } from './model'

export function useSignTable(machine: Machine, presets: Entry<Recipe>[]) {
  const { t } = useLang()
  const [enabled, enable] = useState(false)
  const [raw, setRaw] = useState('')
  const [issue, fail] = useState('')
  const [filename, identify] = useState('')
  const [choice, map] = useState<Columns>()
  const [value, setSize] = useState('16')
  const [key, pick] = useState('')
  const generation = useRef(0)
  const size = readNumber(value)
  const table = useMemo(() => (enabled ? readTable(raw) : undefined), [raw, enabled])
  const columns = choice ?? (typeof table === 'object' ? table.columns : undefined)
  const mapped = useMemo(
    () => (columns && typeof table === 'object' ? mapTable(table, columns) : undefined),
    [columns, table],
  )
  const records = Array.isArray(mapped) ? mapped : []
  const qr = enabled && columns !== undefined && columns.code >= 0
  const settings = matchingPresets(machine, presets).filter(
    (r) => r.data.settings.operation === 'raster' && r.data.status !== 'illustrative',
  )
  const preset = settings.find((r) => recipeKey(r) === key)
  const expired = qr && !!key && !preset
  const modules = Math.max(1, ...records.map((r) => r.code?.matrix.length ?? 0))
  const raster = preset ? copySettings(preset.data, preset) : rasterProcess(size, modules)
  const feed = activeProfile(machine).maxFeed
  if (!preset && feed) raster.speed = Math.min(feed, raster.speed)
  const rows = records.map((r) => {
    const errors = [...r.errors]
    if (qr && r.code) {
      const n = sampleCount(size, r.code.matrix.length, raster)
      if (!(size >= 1 && size <= 5000)) errors.push('qrSizeIssue')
      else if (typeof n === 'string') errors.push(n)
    }
    return { ...r, errors }
  })
  const problem =
    issue ||
    (typeof table === 'string'
      ? table
      : typeof mapped === 'string'
        ? mapped
        : expired
          ? 'qrRecipeChanged'
          : '')
  const valid = !problem && rows.length > 0 && rows.every((r) => !r.errors.length)
  function update(text: string, source = '') {
    generation.current++
    // A row correction should not change which columns supply the label and QR code.
    if (source || text.split(/\r?\n|\r/, 1)[0] !== raw.split(/\r?\n|\r/, 1)[0]) map(undefined)
    setRaw(text)
    identify(source)
    fail(source && !text.trim() ? 'csvHeader' : '')
  }
  async function file(item?: File) {
    if (!item) return
    const stamp = ++generation.current
    setRaw('')
    identify('')
    map(undefined)
    if (item.size > maxTableBytes) return fail('csvLarge')
    fail('loading')
    try {
      const bytes = await item.arrayBuffer()
      if (generation.current === stamp)
        update(new TextDecoder('utf-8', { fatal: true }).decode(bytes), item.name)
    } catch {
      if (generation.current === stamp) fail('csvEncoding')
    }
  }
  const controls = (
    <>
      <label className="check">
        <input type="checkbox" checked={enabled} onChange={(e) => enable(e.target.checked)} />
        {t('csvToggle')}
      </label>
      {enabled && (
        <>
          <div className="csv-source">
            <FileButton
              label={t('csvFile')}
              accept=".csv,.tsv,text/csv,text/tab-separated-values"
              choose={(files) => void file(files[0])}
            />
            <small role="status">
              {issue === 'loading'
                ? t('loading')
                : filename && (
                    <>
                      {t('csvSource')} <bdi>{filename}</bdi>
                    </>
                  )}
            </small>
          </div>
          <Field label={t('csvData')} help={t('csvFormat')}>
            <textarea
              value={raw}
              onChange={(e) => update(e.target.value)}
              spellCheck={false}
              rows={4}
              placeholder={t('csvExample')}
            />
          </Field>
          {typeof table === 'object' && columns && (
            <div className="sign-fields csv-columns">
              {(
                [
                  ['name', 'csvName'],
                  ['serial', 'csvNumber'],
                  ['code', 'csvCode'],
                ] as const
              ).map(([field, label]) => (
                <Field key={field} label={t(label)}>
                  <select
                    value={columns[field]}
                    onChange={(e) => map({ ...columns, [field]: Number(e.target.value) })}
                  >
                    {field !== 'name' && <option value={-1}>{t('csvSkip')}</option>}
                    {table.header.map((name, i) => (
                      <option key={i} value={i}>
                        {name}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
              {qr && (
                <Field label={t('qrSize')}>
                  <input
                    inputMode="decimal"
                    value={value}
                    onChange={(e) => setSize(e.target.value)}
                  />
                </Field>
              )}
            </div>
          )}
          {qr && (
            <>
              <Field label={t('qrPreset')}>
                <select value={key} onChange={(e) => pick(e.target.value)}>
                  <option value="">{t('qrZero')}</option>
                  {expired && (
                    <option value={key} disabled>
                      {t('qrRecipeChanged')}
                    </option>
                  )}
                  {settings.map((r) => (
                    <option key={recipeKey(r)} value={recipeKey(r)}>
                      {r.data.name}
                    </option>
                  ))}
                </select>
              </Field>
              <small>
                {t('qrPrivacy')} {t('csvCodeReview')}
              </small>
            </>
          )}
          {problem && problem !== 'loading' && (raw || issue) && (
            <Notice tone="error" alert>
              {t(problem)}
            </Notice>
          )}
        </>
      )}
    </>
  )
  return {
    enabled,
    valid,
    controls,
    rows,
    size: qr ? size : undefined,
    raster: qr ? raster : undefined,
    value: valid ? records.map((r) => r.label).join('\n') : '',
    review: (geometry?: string, errorLine?: number) =>
      enabled && rows.length > 0 ? (
        <ol className="csv-preview" aria-label={t('csvReview')}>
          {rows.map((r) => (
            <li key={r.line} value={r.line}>
              <bdi>{r.label}</bdi>
              {qr && (
                <small>
                  {' '}
                  · QR <bdi>{r.qr}</bdi>
                </small>
              )}
              {[
                ...r.errors,
                ...(geometry ? [geometry] : []),
                ...(errorLine === r.line - 1 ? ['csvGlyph'] : []),
              ].map((label) => (
                <small className="csv-error" key={label}>
                  {t('line', { line: r.line })} · {t(label)}
                </small>
              ))}
            </li>
          ))}
        </ol>
      ) : null,
  }
}
