import { useState } from 'react'
import { post } from '../../api/http'
import type { Entry } from '../../api/types'
import { Decimal } from '../../components/Decimal'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useApp } from '../../components/context'
import { useLang } from '../../locales'
import { newProcess } from './model'
import type { Design, Process } from './model'
import { ProcessEditor } from './ProcessEditor'

export function Pattern({ close, initial }: { close: () => void; initial?: Process }) {
  const { t } = useLang()
  const { action, navigate } = useApp()
  const [data, set] = useState({
    name: t('testPattern'),
    type: 'matrix',
    columns: 4,
    rows: 3,
    cell: 10,
    gap: 2,
    x: 10,
    y: 10,
    speedEnd: 2000,
    powerEnd: initial?.power ?? 0,
    process: initial ?? newProcess('line'),
  })
  const [busy, wait] = useState(false)
  const patch = (p: Partial<typeof data>) => set({ ...data, ...p })
  const passes = data.type === 'passes'
  async function save() {
    if (busy) return
    wait(true)
    await action(async () => {
      const { project } = await post<{ project: Design }>('/studio/pattern', data)
      const p = await post<Entry<Design>>('/projects', project)
      navigate('workspace/' + p.id)
    })
    wait(false)
  }
  return (
    <Modal title={t('testPattern')} close={close} wide>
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
            <button aria-pressed={!passes} onClick={() => patch({ type: 'matrix' })}>
              {t('matrix')}
            </button>
            <button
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
            <Decimal
              label={t('speedEnd') + ' (' + data.process.unit + ')'}
              value={data.speedEnd}
              min={0.01}
              max={100000}
              change={(speedEnd) => patch({ speedEnd })}
            />
            {!passes && (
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
            {(data.cell + data.gap) * data.columns - data.gap} ×{' '}
            {(data.cell + data.gap) * data.rows - data.gap} mm
          </small>
          <Notice>{t('testHint')}</Notice>
        </div>
        <div className="stack">
          <h3>{passes ? t('vectorCut') : t('processing')}</h3>
          <ProcessEditor
            settings={data.process}
            operations={passes ? ['cut'] : ['cut', 'line', 'fill']}
            update={(process) =>
              patch({
                process,
                speedEnd:
                  data.speedEnd *
                  (process.unit === data.process.unit ? 1 : process.unit === 'mm/s' ? 1 / 60 : 60),
              })
            }
          />
        </div>
      </div>
      <div className="row end">
        <Button onClick={close}>{t('cancel')}</Button>
        <Button variant="primary" disabled={busy || !data.name.trim()} onClick={() => void save()}>
          {t('createTest')}
        </Button>
      </div>
    </Modal>
  )
}
