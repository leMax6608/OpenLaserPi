import { useRef, useState } from 'react'
import { ArrowLeft, Download, Plus, Save } from 'lucide-react'
import { download } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { duration } from '../../utils/format'
import { stockLabel, stockNumber } from './materials'
import { operationName, round } from './model'
import type { Recipe } from './model'
import { cellId, cellRecipe, cellValues, columnName, moveCell } from './patternModel'
import type { PatternResult } from './patternModel'
import { RecipeEditor } from './RecipeEditor'
import '../../styles/pattern.css'

export function PatternGrid({
  result: { project, preview },
  columns,
  passes,
  close,
  back,
  save,
  busy,
  reload,
}: {
  result: PatternResult
  columns: number
  passes: boolean
  close: () => void
  back: () => void
  save: () => void
  busy: boolean
  reload: () => Promise<void>
}) {
  const { t, language } = useLang()
  const {
    status: { machine, instance },
    online,
  } = useApp()
  const [index, select] = useState(0)
  const [draft, edit] = useState<Recipe>()
  const [saved, remember] = useState('')
  const table = useRef<HTMLTableElement>(null)
  const stale =
    !online || machine.epoch !== preview.review.epoch || instance !== preview.review.instance
  const cells = project.objects
  const rows = cells.length / columns
  const active = cells[index]
  const current = active.override!
  const format = (n: number) => stockNumber(round(n), language)
  const id = cellId(index, columns)
  const caption = (i: number) => {
    const p = cells[i].override!
    return (
      t('patternCell', { id: cellId(i, columns) }) +
      ' · ' +
      format(p.speed) +
      ' ' +
      p.unit +
      ' · ' +
      format(p.power) +
      ' % · ' +
      t(p.passes === 1 ? 'patternPassOne' : 'patternPassMany', { count: p.passes })
    )
  }
  if (draft)
    return (
      <RecipeEditor
        initial={draft}
        close={() => edit(undefined)}
        done={async () => {
          await reload()
          remember(id)
        }}
      />
    )
  return (
    <Modal title={t('patternReviewTitle')} close={close} wide>
      <div className="pattern-summary">
        <b>{current.stock ? stockLabel(current.stock, language) : project.name}</b>
        <span>
          {t(operationName(current.operation))} · {t('estimated')} {duration(preview.seconds)}
        </span>
      </div>
      <p>{t('patternLegend')}</p>
      <div className="pattern-grid">
        <table ref={table} aria-label={t('patternTable')}>
          <thead>
            <tr>
              <th scope="col" aria-label={t('patternFeed')}>
                {current.unit}
              </th>
              {cells.slice(0, columns).map((cell, col) => {
                const settings = cell.override!
                return (
                  <th key={cell.id} scope="col">
                    <b>{columnName(col)}</b>{' '}
                    {passes ? settings.passes + '×' : format(settings.power) + ' %'}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, j) => rows - j - 1).map((row) => (
              <tr key={row}>
                <th scope="row">
                  <b>{row + 1}</b> · {format(cells[row * columns].override!.speed)}
                </th>
                {cells.slice(row * columns, (row + 1) * columns).map((cell, column) => {
                  const i = row * columns + column
                  return (
                    <td key={cell.id}>
                      <button
                        type="button"
                        className="pattern-cell"
                        data-index={i}
                        tabIndex={i === index ? 0 : -1}
                        aria-pressed={i === index}
                        aria-label={caption(i)}
                        title={caption(i)}
                        onClick={() => select(i)}
                        onKeyDown={(event) => {
                          const next = moveCell(event.key, i, columns, cells.length)
                          if (next === null) return
                          event.preventDefault()
                          select(next)
                          table.current
                            ?.querySelector<HTMLButtonElement>('[data-index="' + next + '"]')
                            ?.focus()
                        }}
                      >
                        {cellId(i, columns)}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pattern-values" aria-live="polite">
        <strong>{caption(index)}</strong>
        <small>
          {t('patternCorner')} · X {format(active.x)} · Y {format(active.y)} mm · {t('air')}{' '}
          {t(current.air ? 'on' : 'off')}
          {current.operation === 'fill'
            ? ' · ' + t('interval') + ' ' + format(current.interval) + ' mm'
            : ''}
        </small>
      </div>
      <div className="row">
        <Button
          disabled={busy || stale}
          onClick={() => edit(cellRecipe(active, id, project, t, machine.revision))}
        >
          <Save />
          {t('patternCopy')}
        </Button>
        <Button
          onClick={() =>
            download(cellValues(project, columns), project.name + '.csv', 'text/csv;charset=utf-8')
          }
        >
          <Download />
          {t('patternReport')}
        </Button>
      </div>
      {saved && <p role="status">{t('patternCopied', { id: saved })}</p>}
      {stale ? (
        <Notice tone="error" alert>
          {t(online ? 'patternInvalid' : 'offline')}
        </Notice>
      ) : (
        <small>{t('patternUnverified')}</small>
      )}
      <div className="row end">
        <Button onClick={back} disabled={busy}>
          <ArrowLeft />
          {t('back')}
        </Button>
        <Button onClick={save} disabled={busy || stale} variant="primary">
          <Plus />
          {t('createTest')}
        </Button>
      </div>
    </Modal>
  )
}
