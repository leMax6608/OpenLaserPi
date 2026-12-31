import { useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Focus,
  Grid2x2Plus,
  Move,
} from 'lucide-react'
import { manualAccess } from '../machine/manualAccess'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { readNumber } from '../../utils/numbers'
import { estimateOffcuts } from './offcuts'
import { OffcutSummary } from './OffcutSummary'
import { bounds, type Design, id, round } from './model'
import { localPath, objectTransform } from './drawing'
import { fitsMachine } from './target'
import { canPlace, drawingArea } from './workArea'
import { useSheetFields } from './SheetDialog'
import { sameSheet, withSheet } from './sheet'
import { arrange, nearby } from './series'
import { anchors, placementObjects, positionDesign, type Region, type Anchor } from './placement'
import './placement.css'

const arrows = {
  nw: ArrowUpLeft,
  n: ArrowUp,
  ne: ArrowUpRight,
  w: ArrowLeft,
  center: Focus,
  e: ArrowRight,
  sw: ArrowDownLeft,
  s: ArrowDown,
  se: ArrowDownRight,
}
const rect = (r: Region) => ({
  x: r.minX,
  y: r.minY,
  width: r.maxX - r.minX,
  height: r.maxY - r.minY,
})

export function PlaceDialog({
  project,
  selected,
  initialSeries = false,
  initialFit = false,
  initialHead = false,
  select,
  change,
  close,
}: {
  project: Design
  selected: string[]
  initialSeries?: boolean
  initialFit?: boolean
  initialHead?: boolean
  select: (ids: string[]) => void
  change: (next: Design) => boolean
  close: () => void
}) {
  const { t, decimal } = useLang()
  const {
    status: { machine, instance },
    online,
    canOperate,
  } = useApp()
  const ready = manualAccess(machine, online, canOperate).idle
  const [stamp] = useState(() => ({
    head: ready && machine.work ? { x: machine.work[0], y: machine.work[1] } : undefined,
    instance,
    epoch: machine.epoch,
    bed: drawingArea(machine, online),
  }))
  const bed = stamp.bed
  const area = drawingArea(machine, online)
  const [anchor, align] = useState<Anchor>(initialHead ? 'sw' : 'center')
  const [all, include] = useState(!selected.length)
  const { sheet: entered, incomplete, dimensions, inset } = useSheetFields(project)
  const [reference, relativeTo] = useState<'bed' | 'stock' | 'head'>(
    initialHead ? 'head' : project.sheet ? 'stock' : 'bed',
  )
  const atHead = reference === 'head'
  const head = atHead ? stamp.head : undefined
  const stock = reference === 'stock' || (atHead && !!project.sheet)
  const sheet = atHead ? (project.sheet ?? { width: 0, height: 0, margin: 0 }) : entered
  const [series, repeat] = useState(initialSeries)
  const [shrink, setShrink] = useState(initialFit)
  const [seed] = useState(id)
  const [pieceText, setPieces] = useState('2')
  const [columnsText, setColumns] = useState('')
  const [gapText, setGap] = useState(() => (project.unit === 'in' ? decimal(0.08) : '2'))
  const preview = useRef<HTMLDivElement>(null)
  const quantity = readNumber(pieceText)
  const columns = columnsText.trim() ? readNumber(columnsText) : undefined
  const scale = project.unit === 'in' ? 25.4 : 1
  const gap = readNumber(gapText) * scale
  const { margin, width, height } = sheet
  const resultSheet = stock ? sheet : undefined
  const objects = useMemo(
    () => placementObjects(project, all ? [] : selected),
    [project, selected, all],
  )
  const options = useMemo(
    () => ({
      anchor,
      margin,
      head,
      sheet: stock ? { width, height } : undefined,
    }),
    [anchor, margin, stock, width, height, head],
  )
  const original = useMemo(
    () =>
      arrange(
        project,
        objects,
        bed,
        options,
        series ? { count: quantity, columns, gap, seed } : undefined,
      ),
    [project, objects, bed, options, series, quantity, columns, gap, seed],
  )
  const fit = useMemo(() => {
    if (series || head || original.issue !== 'placeTooLarge') return
    const proposal = positionDesign(project, objects, bed, options, true)
    if (!proposal.issue && proposal.factor < 1)
      return { ...proposal, capacity: 0, layout: undefined }
  }, [series, original, project, objects, bed, options, head])
  const plan = shrink && fit ? fit : original
  const { others, overlap } = useMemo(
    () => nearby(project, objects, plan.issue ? [] : plan.moved),
    [project, objects, plan],
  )
  const fresh =
    online &&
    canPlace(area) &&
    fitsMachine(project, machine) &&
    (!atHead || (head && ready && head.x === machine.work?.[0] && head.y === machine.work?.[1])) &&
    stamp.instance === instance &&
    stamp.epoch === machine.epoch &&
    area.planning === bed.planning &&
    area.minX === bed.minX &&
    area.minY === bed.minY &&
    area.w === bed.w &&
    area.h === bed.h
  const valid = !plan.issue && fresh && canOperate
  const same =
    valid &&
    plan.factor === 1 &&
    !series &&
    Math.abs(plan.dx) < 1e-8 &&
    Math.abs(plan.dy) < 1e-8 &&
    sameSheet(project.sheet, resultSheet)
  const render = (value: number) => decimal(round(value / scale))
  const offcuts = useMemo(
    () =>
      stock && valid && !plan.issue
        ? estimateOffcuts(
            plan.inside,
            [...others, ...plan.moved].map((shape) => bounds([shape])),
            series ? gap : 0,
          )
        : undefined,
    [stock, valid, plan, others, series, gap],
  )
  const zoomSheet = stock && valid
  const target = zoomSheet ? plan.target : bed
  const stage = rect(target)
  const spacing = Math.max(stage.width, stage.height) * 0.035
  const view = [
    target.minX - spacing,
    -target.maxY - spacing,
    stage.width + 2 * spacing,
    stage.height + 2 * spacing,
  ].join(' ')
  const formatDimensions = (w: number, h: number) =>
    render(w) + ' × ' + render(h) + ' ' + project.unit
  return (
    <Modal title={t('placeTitle')} close={close} wide>
      <div className="placement">
        <div className="place-preview" ref={preview}>
          <svg viewBox={view} role="img" aria-label={t('placeMap')}>
            <g transform="scale(1 -1)">
              {!zoomSheet && <rect className="place-bed" {...rect(bed)} />}
              {valid && (
                <>
                  {stock && <rect className="place-sheet" {...rect(plan.target)} />}
                  {margin > 0 && <rect className="place-inset" {...rect(plan.inside)} />}
                  {offcuts?.pieces.map((piece, i) => (
                    <rect className="place-offcut" key={i} {...rect(piece)}>
                      <title>{t('offcutPiece', { n: i + 1 })}</title>
                    </rect>
                  ))}
                  {others.map((o) => (
                    <path
                      key={o.id}
                      transform={objectTransform(o)}
                      className="place-other"
                      d={o.kind === 'image' ? 'M0 0H1V1H0Z' : localPath(o)}
                    />
                  ))}
                  {plan.moved.map((o) => (
                    <path
                      key={o.id}
                      transform={objectTransform(o)}
                      className="place-shape"
                      d={o.kind === 'image' ? 'M0 0H1V1H0Z' : localPath(o)}
                    />
                  ))}
                  <rect className="place-box" {...rect(plan.box)} />
                </>
              )}
              {head && fresh ? (
                <g transform={'translate(' + head.x + ' ' + head.y + ')'}>
                  <title>{t('travelHere')}</title>
                  <circle className="place-head" r={spacing * 0.63} />
                  <path
                    className="place-zero"
                    d={'M-' + spacing + ' 0H' + spacing + 'M0 -' + spacing + 'V' + spacing}
                  />
                </g>
              ) : (
                <path
                  className="place-zero"
                  d={'M-' + spacing + ' 0H' + spacing + 'M0 -' + spacing + 'V' + spacing}
                />
              )}
            </g>
          </svg>
          <div className="place-caption" aria-live="polite">
            {bed.planning && <span>{t('planningOrigin')}</span>}
            {valid ? (
              <>
                <b>
                  {plan.layout
                    ? t('seriesSummary', {
                        count: plan.layout.count,
                        cols: plan.layout.columns,
                        rows: plan.layout.rows,
                      })
                    : t('placeSize', { count: objects.length })}{' '}
                  · {formatDimensions(plan.box.width, plan.box.height)}
                </b>
                <span>
                  {t('placeCorner')} · X {render(plan.box.minX)} · Y {render(plan.box.minY)}{' '}
                  {project.unit}
                </span>
              </>
            ) : (
              <span>
                {t('placeBed')} · {formatDimensions(bed.w, bed.h)}
              </span>
            )}
          </div>
        </div>
        <div className="place-controls stack">
          {selected.length > 0 && placementObjects(project, []).length > selected.length && (
            <div className="switch" role="group" aria-label={t('placeScope')}>
              <button
                type="button"
                aria-pressed={!all}
                onClick={() => {
                  setShrink(false)
                  include(false)
                }}
              >
                {t('selection')} ({selected.length})
              </button>
              <button
                type="button"
                aria-pressed={all}
                onClick={() => {
                  setShrink(false)
                  include(true)
                }}
              >
                {t('placeVisible')}
              </button>
            </div>
          )}
          <div className="switch" role="group" aria-label={t('placeTarget')}>
            <button
              type="button"
              aria-pressed={reference === 'bed'}
              onClick={() => {
                if (reference !== 'bed') setShrink(false)
                if (atHead) align('center')
                relativeTo('bed')
              }}
            >
              {t('placeBed')}
            </button>
            <button
              type="button"
              aria-pressed={reference === 'stock'}
              onClick={() => {
                if (reference !== 'stock') setShrink(false)
                if (atHead) align('center')
                relativeTo('stock')
              }}
            >
              {t('placeStock')}
            </button>
            {!series && (atHead || stamp.head) && (
              <button
                type="button"
                aria-pressed={atHead}
                onClick={() => {
                  if (!atHead) align('sw')
                  setShrink(false)
                  relativeTo('head')
                }}
              >
                {t('headEntry')}
              </button>
            )}
          </div>
          {atHead ? (
            <small>{t('placeHeadHint')}</small>
          ) : stock ? (
            <>
              {dimensions}
              <small>
                {t('placeZeroHelp')} {t('sheetRemember')}
              </small>
            </>
          ) : (
            project.sheet && <Notice>{t('sheetRemoved')}</Notice>
          )}
          {offcuts && <OffcutSummary data={offcuts} unit={project.unit} />}
          <div className="place-options">
            <div
              role="group"
              aria-label={t(atHead ? 'placeHeadAnchor' : 'placeAnchor')}
              className="place-anchors"
            >
              {anchors.map((key) => {
                const Icon = arrows[key]
                return (
                  <button
                    type="button"
                    key={key}
                    title={t('placeAt.' + key)}
                    aria-label={t('placeAt.' + key)}
                    aria-pressed={anchor === key}
                    onClick={() => align(key)}
                  >
                    <Icon />
                  </button>
                )
              })}
            </div>
            <div className="stack small-gap">
              {atHead
                ? fresh &&
                  head && (
                    <>
                      <b>{t('travelHere')}</b>
                      <span className="mono">
                        X {render(head.x)} · Y {render(head.y)} {project.unit}
                      </span>
                      {stock && (
                        <small>
                          {t('placeStock')} · {formatDimensions(width, height)} · {t('placeMargin')}{' '}
                          {render(margin)} {project.unit}
                        </small>
                      )}
                    </>
                  )
                : inset}
              <small>{t('placeAt.' + anchor)}</small>
            </div>
          </div>
          {fit && fresh && (
            <div className="stack small-gap">
              <label className="check">
                <input
                  type="checkbox"
                  checked={shrink}
                  onChange={(e) => setShrink(e.target.checked)}
                />
                {t('fitShrink')} · {decimal(round(fit.factor * 100))}%
              </label>
              <small>
                {formatDimensions(fit.original.width, fit.original.height)} →{' '}
                {formatDimensions(fit.box.width, fit.box.height)}
              </small>
              {shrink && <small>{t('fitProcess')}</small>}
            </div>
          )}
          {!atHead && (
            <div className="place-repeat">
              <label className="check">
                <input
                  type="checkbox"
                  checked={series}
                  onChange={(e) => {
                    setShrink(false)
                    repeat(e.target.checked)
                  }}
                />
                {t('placeSeries')}
              </label>
              {series && (
                <>
                  <div className="form-grid">
                    <Field label={t('seriesCount')}>
                      <input
                        inputMode="numeric"
                        maxLength={5}
                        value={pieceText}
                        aria-invalid={
                          !!plan.issue &&
                          ['seriesCountError', 'seriesSpace', 'seriesLimit'].includes(plan.issue)
                        }
                        onChange={(e) => setPieces(e.target.value)}
                      />
                    </Field>
                    <Field label={t('seriesGap') + ' (' + project.unit + ')'}>
                      <input
                        inputMode="decimal"
                        maxLength={14}
                        value={gapText}
                        aria-invalid={plan.issue === 'seriesGapError'}
                        onChange={(e) => setGap(e.target.value)}
                      />
                    </Field>
                    <Field label={t('seriesColumns')}>
                      <input
                        inputMode="numeric"
                        maxLength={4}
                        placeholder={t('seriesAuto')}
                        value={columnsText}
                        aria-invalid={plan.issue === 'seriesColumnsError'}
                        onChange={(e) => setColumns(e.target.value)}
                      />
                    </Field>
                    <Button
                      disabled={!fresh || plan.capacity < 2 || quantity === plan.capacity}
                      onClick={() => setPieces(String(plan.capacity))}
                    >
                      <Grid2x2Plus />
                      {t('seriesFit', { max: plan.capacity })}
                    </Button>
                  </div>
                  <small>{t('seriesHelp')}</small>
                  {valid && (
                    <Button
                      className="show-place-preview"
                      variant="ghost"
                      onClick={() => preview.current?.scrollIntoView({ block: 'start' })}
                    >
                      {t('seriesPreview')}
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
          {valid && overlap && <Notice>{t('seriesOverlap')}</Notice>}
          {!fresh && (
            <Notice tone="error" alert>
              {t('error.changedState')}
            </Notice>
          )}
          {fresh &&
            plan.issue &&
            (stock && !atHead && incomplete ? (
              <small>{t('placeEnterSize')}</small>
            ) : (
              <Notice tone="error" alert>
                {t(plan.issue, { max: plan.capacity })}
              </Notice>
            ))}
          {same && <small role="status">{t('placeUnchanged')}</small>}
          {!series && !atHead && !(fit && shrink) && <small>{t('placeHelp')}</small>}
        </div>
      </div>
      <div className="row between place-footer">
        <Button onClick={close}>{t('cancel')}</Button>
        <Button
          variant="primary"
          disabled={!valid || same}
          onClick={() => {
            if (valid && !same && change(withSheet(plan.result, resultSheet))) {
              if (series) select(plan.moved.map((o) => o.id))
              close()
            }
          }}
        >
          {series ? <Grid2x2Plus /> : <Move />}
          {series && valid
            ? t('seriesApply', { count: quantity })
            : fit && shrink
              ? t('fitApply')
              : t('placeApply')}
        </Button>
      </div>
    </Modal>
  )
}
