import { useMemo, useState } from 'react'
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
  Move,
} from 'lucide-react'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { readNumber } from '../../utils/numbers'
import { type Design, round } from './model'
import { localPath, objectTransform } from './drawing'
import { fitsMachine } from './target'
import { workArea } from './workArea'
import { positionDesign, anchors, placementObjects, type Region, type Anchor } from './placement'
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
  change,
  close,
}: {
  project: Design
  selected: string[]
  change: (next: Design) => boolean
  close: () => void
}) {
  const { t, decimal } = useLang()
  const {
    status: { machine, instance },
    online,
    canOperate,
  } = useApp()
  const [stamp] = useState(() => ({
    instance,
    epoch: machine.epoch,
    bed: workArea(machine, online),
  }))
  const bed = stamp.bed
  const area = workArea(machine, online)
  const [anchor, align] = useState<Anchor>('center')
  const [all, include] = useState(!selected.length)
  const [marginText, setMargin] = useState('0')
  const [stock, setStock] = useState(false)
  const [widthText, setWidth] = useState('')
  const [heightText, setHeight] = useState('')
  const scale = project.unit === 'in' ? 25.4 : 1
  const margin = readNumber(marginText) * scale
  const width = readNumber(widthText) * scale
  const height = readNumber(heightText) * scale
  const objects = useMemo(
    () => placementObjects(project, all ? [] : selected),
    [project, selected, all],
  )
  const plan = useMemo(
    () =>
      positionDesign(project, objects, bed, {
        anchor,
        margin,
        sheet: stock ? { width, height } : undefined,
      }),
    [project, objects, bed, anchor, margin, stock, width, height],
  )
  const fresh =
    online &&
    area.known &&
    fitsMachine(project, machine) &&
    stamp.instance === instance &&
    stamp.epoch === machine.epoch &&
    area.minX === bed.minX &&
    area.minY === bed.minY &&
    area.w === bed.w &&
    area.h === bed.h
  const valid = !plan.issue && fresh && canOperate
  const same = valid && !plan.dx && !plan.dy
  const render = (value: number) => decimal(round(value / scale))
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
        <div className="place-preview">
          <svg viewBox={view} role="img" aria-label={t('placeMap')}>
            <g transform="scale(1 -1)">
              {!zoomSheet && <rect className="place-bed" {...rect(bed)} />}
              {valid && (
                <>
                  {stock && <rect className="place-sheet" {...rect(plan.target)} />}
                  {margin > 0 && <rect className="place-inset" {...rect(plan.inside)} />}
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
              <path
                className="place-zero"
                d={'M-' + spacing + ' 0H' + spacing + 'M0 -' + spacing + 'V' + spacing}
              />
            </g>
          </svg>
          <div className="place-caption" aria-live="polite">
            {valid ? (
              <>
                <b>
                  {t('placeSize', { count: objects.length })} ·{' '}
                  {formatDimensions(plan.box.width, plan.box.height)}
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
              <button type="button" aria-pressed={!all} onClick={() => include(false)}>
                {t('selection')} ({selected.length})
              </button>
              <button type="button" aria-pressed={all} onClick={() => include(true)}>
                {t('placeVisible')}
              </button>
            </div>
          )}
          <div className="switch" role="group" aria-label={t('placeTarget')}>
            <button type="button" aria-pressed={!stock} onClick={() => setStock(false)}>
              {t('placeBed')}
            </button>
            <button type="button" aria-pressed={stock} onClick={() => setStock(true)}>
              {t('placeStock')}
            </button>
          </div>
          {stock && (
            <>
              <div className="form-grid">
                <Field label={t('width') + ' (' + project.unit + ')'}>
                  <input
                    inputMode="decimal"
                    maxLength={14}
                    value={widthText}
                    onChange={(e) => setWidth(e.target.value)}
                  />
                </Field>
                <Field label={t('height') + ' (' + project.unit + ')'}>
                  <input
                    inputMode="decimal"
                    maxLength={14}
                    value={heightText}
                    onChange={(e) => setHeight(e.target.value)}
                  />
                </Field>
              </div>
              <small>{t('placeZeroHelp')}</small>
            </>
          )}
          <div className="place-options">
            <div role="group" aria-label={t('placeAnchor')} className="place-anchors">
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
              <Field label={t('placeMargin') + ' (' + project.unit + ')'}>
                <input
                  inputMode="decimal"
                  maxLength={14}
                  value={marginText}
                  aria-invalid={!Number.isFinite(margin)}
                  onChange={(e) => setMargin(e.target.value)}
                />
              </Field>
              <small>{t('placeAt.' + anchor)}</small>
            </div>
          </div>
          {!fresh && (
            <Notice tone="error" alert>
              {t('error.changedState')}
            </Notice>
          )}
          {fresh &&
            plan.issue &&
            (stock && (!widthText || !heightText) ? (
              <small>{t('placeEnterSize')}</small>
            ) : (
              <Notice tone="error" alert>
                {t(plan.issue)}
              </Notice>
            ))}
          {same && <small role="status">{t('placeUnchanged')}</small>}
          <small>{t('placeHelp')}</small>
        </div>
      </div>
      <div className="row between place-footer">
        <Button onClick={close}>{t('cancel')}</Button>
        <Button
          variant="primary"
          disabled={!valid || same}
          onClick={() => {
            if (valid && !same && change(plan.result)) close()
          }}
        >
          <Move />
          {t('placeApply')}
        </Button>
      </div>
    </Modal>
  )
}
