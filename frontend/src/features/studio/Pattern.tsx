import { useState } from 'react'
import { post } from '../../api/http'
import type { Entry } from '../../api/types'
import { Decimal } from '../../components/Decimal'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useApp } from '../../components/context'
import { useLang } from '../../locales'
import { speedLimit, stockLabel, stockNumber, validStockText } from './materials'
import { PatternGrid } from './PatternGrid'
import type { PatternResult } from './patternModel'
import { newProcess, round } from './model'
import type { Design, Process } from './model'
import { ProcessEditor } from './ProcessEditor'

export function Pattern({
  close,
  initial,
  reload,
}: {
  close: () => void
  initial?: Process
  reload: () => Promise<void>
}) {
  const { t, language } = useLang()
  const {
    action,
    navigate,
    online,
    status: { machine },
  } = useApp()
  const [result, display] = useState<PatternResult>()
  const material = initial?.stock ? stockLabel(initial.stock, language) : ''
  const [data, set] = useState({
    name: (t('testPattern') + (material ? ' · ' + material : '')).slice(0, 96),
    type: 'matrix',
    columns: 4,
    rows: 3,
    cell: 10,
    gap: 2,
    x: 10,
    y: 10,
    speedEnd: initial?.speed ?? 2000,
    powerEnd: initial?.power ?? 0,
    process: initial ?? newProcess('line'),
  })
  const [busy, wait] = useState(false)
  const patch = (p: Partial<typeof data>) => set({ ...data, ...p })
  const passes = data.type === 'passes'
  const tooMany = passes && data.columns + data.process.passes - 1 > 20
  const limit = speedLimit(machine.profile, data.process.unit)
  async function review() {
    if (busy || tooMany) return
    wait(true)
    await action(async () =>
      display(
        await post<PatternResult>('/studio/pattern', {
          ...data,
          powerEnd: passes || data.columns === 1 ? data.process.power : data.powerEnd,
          speedEnd: data.rows === 1 ? data.process.speed : data.speedEnd,
        }),
      ),
    )
    wait(false)
  }
  async function save() {
    if (busy || !result) return
    wait(true)
    await action(async () => {
      const p = await post<Entry<Design>>('/projects', result.project)
      navigate('workspace/' + p.id)
    })
    wait(false)
  }
  if (result)
    return (
      <PatternGrid
        result={result}
        columns={data.columns}
        passes={passes}
        back={() => display(undefined)}
        save={() => void save()}
        close={close}
        busy={busy}
        reload={reload}
      />
    )
  return (
    <Modal title={t('testPattern')} close={close} wide>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void review()
        }}
      >
        <div className="two-col">
          <div className="stack">
            <Field label={t('projectName')}>
              <input
                value={data.name}
                maxLength={96}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            <div className="switch" role="group" aria-label={t('testPattern')}>
              <button
                type="button"
                aria-pressed={!passes}
                onClick={() => patch({ type: 'matrix' })}
              >
                {t('matrix')}
              </button>
              <button
                type="button"
                aria-pressed={passes}
                onClick={() =>
                  patch({ type: 'passes', process: { ...data.process, operation: 'cut' } })
                }
              >
                {t('passTest')}
              </button>
            </div>
            <div className="form-grid">
              {(['columns', 'rows', 'x', 'y', 'cell', 'gap'] as const).map((key) => (
                <Decimal
                  key={key}
                  label={
                    ['x', 'y'].includes(key)
                      ? key.toUpperCase() + ' (mm)'
                      : t(key) + (['cell', 'gap'].includes(key) ? ' (mm)' : '')
                  }
                  value={data[key]}
                  min={key === 'gap' ? 0.5 : ['x', 'y'].includes(key) ? -10000 : 1}
                  max={{ columns: 10, rows: 10, x: 10000, y: 10000, cell: 60, gap: 20 }[key]}
                  step={['columns', 'rows'].includes(key) ? 1 : 'any'}
                  change={(v) => patch({ [key]: v })}
                />
              ))}
              {data.rows > 1 && (
                <Decimal
                  label={t('speedEnd') + ' (' + data.process.unit + ')'}
                  value={data.speedEnd}
                  min={0.01}
                  max={limit}
                  change={(speedEnd) => patch({ speedEnd })}
                />
              )}
              {!passes && data.columns > 1 && (
                <Decimal
                  label={t('powerEnd') + ' (%)'}
                  value={data.powerEnd}
                  min={0}
                  max={100}
                  change={(powerEnd) => patch({ powerEnd })}
                />
              )}
            </div>
            <small>
              {t('patternSize')} ·{' '}
              {stockNumber(round((data.cell + data.gap) * data.columns - data.gap), language)} ×{' '}
              {stockNumber(round((data.cell + data.gap) * data.rows - data.gap), language)} mm
            </small>
            {(data.rows === 1 || data.columns === 1) && <small>{t('patternOne')}</small>}
            {tooMany && (
              <Notice tone="error" alert>
                {t('patternPassRange')}
              </Notice>
            )}
            <Notice>{t('testHint')}</Notice>
          </div>
          <div className="stack">
            {material && <b>{material}</b>}
            <h3>{passes ? t('vectorCut') : t('processing')}</h3>
            <ProcessEditor
              settings={data.process}
              operations={passes ? ['cut'] : ['cut', 'line', 'fill']}
              update={(process) =>
                patch({
                  process,
                  speedEnd:
                    data.speedEnd *
                    (process.unit === data.process.unit
                      ? 1
                      : process.unit === 'mm/s'
                        ? 1 / 60
                        : 60),
                })
              }
            />
          </div>
        </div>
        <div className="row end">
          <Button onClick={close}>{t('cancel')}</Button>
          <Button
            variant="primary"
            disabled={busy || tooMany || !online || !validStockText(data.name)}
            type="submit"
          >
            {t('patternReview')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
