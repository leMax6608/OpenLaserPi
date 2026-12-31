import { estimateOffcuts } from './offcuts'
import { OffcutSummary } from './OffcutSummary'
import { visibleShapes } from './selection'
import { useMemo, useState } from 'react'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { readNumber } from '../../utils/numbers'
import { bounds, round, type Design } from './model'
import { sheetArea, sameSheet, sheetIssue, sheetWarning, withSheet } from './sheet'
import { canPlace, drawingArea } from './workArea'
import { fitsMachine } from './target'

export function useSheetFields(project: Design) {
  const { t, decimal } = useLang()
  const scale = project.unit === 'in' ? 25.4 : 1
  const text = (value?: number) => (value == null ? '' : decimal(round(value / scale)))
  const initial = project.sheet
  const [widthText, setWidth] = useState(text(initial?.width))
  const [heightText, setHeight] = useState(text(initial?.height))
  const [marginText, setMargin] = useState(text(initial?.margin ?? 0))
  // Opening the dialog must not round saved millimeters through display inches.
  const length = (value: string, previous?: number) =>
    previous != null && value === text(previous) ? previous : readNumber(value) * scale
  const sheet = {
    width: length(widthText, initial?.width),
    height: length(heightText, initial?.height),
    margin: length(marginText, initial?.margin),
  }
  const field = (label: string, value: string, set: (text: string) => void) => (
    <Field label={t(label) + ' (' + project.unit + ')'}>
      <input
        inputMode="decimal"
        maxLength={14}
        value={value}
        aria-invalid={!!value && !Number.isFinite(readNumber(value))}
        onChange={(e) => set(e.target.value)}
      />
    </Field>
  )
  return {
    sheet,
    incomplete: !widthText.trim() || !heightText.trim(),
    dimensions: (
      <div className="form-grid">
        {field('width', widthText, setWidth)}
        {field('height', heightText, setHeight)}
      </div>
    ),
    inset: field('placeMargin', marginText, setMargin),
  }
}

export function SheetDialog({
  project,
  change,
  close,
}: {
  project: Design
  change: (next: Design) => boolean
  close: () => void
}) {
  const { t } = useLang()
  const {
    status: { machine, instance },
    online,
    canOperate,
  } = useApp()
  const area = drawingArea(machine, online)
  const [stamp] = useState(() => ({ instance, epoch: machine.epoch, planning: area.planning }))
  const { sheet, incomplete, dimensions, inset } = useSheetFields(project)
  const fresh =
    online &&
    canPlace(area) &&
    stamp.planning === area.planning &&
    fitsMachine(project, machine) &&
    instance === stamp.instance &&
    machine.epoch === stamp.epoch
  const issue = fresh ? sheetIssue(sheet, area) : 'error.changedState'
  const next = withSheet(project, sheet)
  const { width, height, margin } = sheet
  const estimate = useMemo(
    () =>
      !issue && !incomplete
        ? estimateOffcuts(
            sheetArea({ width, height, margin }),
            visibleShapes(project).map((shape) => bounds([shape])),
          )
        : undefined,
    [width, height, margin, issue, incomplete, project],
  )
  const invalid = !canOperate || !!issue || sameSheet(project.sheet, sheet)
  return (
    <Modal title={t('sheetTitle')} close={close}>
      <p>
        {t(area.planning ? 'planningOrigin' : 'placeZeroHelp')} {t('sheetHelp')}
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!invalid && change(next)) close()
        }}
      >
        {dimensions}
        {inset}
        {fresh && incomplete ? (
          <small>{t('placeEnterSize')}</small>
        ) : issue ? (
          <Notice tone="error" alert>
            {t(issue)}
          </Notice>
        ) : (
          sheetWarning(next, area) && <Notice>{t('error.sheetPaths')}</Notice>
        )}
        {estimate && <OffcutSummary data={estimate} unit={project.unit} />}
        <small>{t('sheetRemember')}</small>
        {project.sheet && canOperate && (
          <Button
            variant="ghost"
            onClick={() => {
              if (change(withSheet(project))) close()
            }}
          >
            {t('sheetRemove')}
          </Button>
        )}
        <div className="row end">
          <Button onClick={close}>{t('cancel')}</Button>
          <Button variant="primary" type="submit" disabled={invalid}>
            {t('sheetApply')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
