import { useId, useRef, useState } from 'react'
import { Crosshair, Focus, LocateFixed, MapPin, Scan } from 'lucide-react'
import { useApp } from '../../components/context'
import { Button, Field, KeyValue, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { plainNumber } from '../../utils/numbers'
import {
  centerTarget,
  inArea,
  planTravel,
  precise,
  targetFrom,
  type Inputs,
  type TravelPlan,
  type XY,
} from './travel'
import './travel.css'

interface Props {
  control: (action: string, extra: Record<string, unknown>) => void
  enabled: boolean
  speed: number
  unit: string
  step: number
}

function MapPreview({
  plan,
  pick,
  step,
}: {
  plan: TravelPlan
  pick: (p: XY) => void
  step: number
}) {
  const { t } = useLang()
  const ref = useRef<SVGSVGElement>(null)
  const id = useId()
  const { bed, point, start, issue } = plan
  const { w, h, minX, minY } = bed
  const marker = Math.max(w, h) / 49
  const grid = 10 ** Math.floor(Math.log10(Math.max(w, h) / 4))
  const spacing = Math.max(w, h) / grid > 24 ? 2 * grid : grid
  const lower = { x: point.x - minX, y: point.y - minY }
  const visible = inArea(bed, point)
  return (
    <button
      type="button"
      className="travel-map"
      aria-label={t('travelMap')}
      onClick={(e) => {
        if (!e.detail) {
          const center = centerTarget(bed, point)
          if (Number.isFinite(center.x + center.y)) pick(center)
          return
        }
        const inverse = ref.current?.getScreenCTM()?.inverse()
        if (!inverse) return
        const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse)
        if (local.x < 0 || local.x > w || local.y < 0 || local.y > h) return
        pick({
          x: minX + Math.round(local.x * 10) / 10,
          y: minY + Math.round((h - local.y) * 10) / 10,
        })
      }}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        const p = visible ? point : start
        pick({
          x: p.x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
          y: p.y + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0),
        })
      }}
    >
      <svg ref={ref} viewBox={'0 0 ' + w + ' ' + h} aria-hidden="true">
        <defs>
          <pattern id={id} width={spacing} height={spacing} patternUnits="userSpaceOnUse">
            <path
              d={'M ' + spacing + ' 0 H 0 V ' + spacing}
              stroke="var(--grid)"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          </pattern>
        </defs>
        <g transform={'translate(0 ' + h + ') scale(1 -1)'}>
          <rect width={w} height={h} fill="var(--surface)" />
          <rect
            width={w}
            height={h}
            fill={'url(#' + id + ')'}
            stroke="var(--border)"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={[
              'M',
              -minX - marker,
              -minY,
              'h',
              2 * marker,
              'M',
              -minX,
              -minY - marker,
              'v',
              marker * 2,
            ].join(' ')}
            stroke="var(--muted)"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
          {visible && (
            <g stroke={issue && issue !== 'error.targetHere' ? 'var(--red)' : 'var(--accent)'}>
              <line
                x1={start.x - minX}
                y1={start.y - minY}
                x2={lower.x}
                y2={lower.y}
                strokeDasharray="5 4"
                strokeWidth={1.6}
                vectorEffect="non-scaling-stroke"
              />
              {point.width && point.height && !issue ? (
                <rect
                  x={lower.x}
                  y={lower.y}
                  width={point.width}
                  height={point.height}
                  fill="var(--accent)"
                  fillOpacity={0.1}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={2}
                />
              ) : null}
              <circle
                cx={lower.x}
                cy={lower.y}
                r={marker}
                fill="var(--surface)"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          )}
          <circle
            cx={start.x - minX}
            cy={start.y - minY}
            r={marker * 0.72}
            stroke="var(--surface)"
            strokeWidth={1.5}
            fill="var(--text)"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      </svg>
    </button>
  )
}

function Dialog({ speed, unit, step, enabled, control, close }: Props & { close: () => void }) {
  const { t, number, language } = useLang()
  const {
    status: { machine: m, instance },
    online,
  } = useApp()
  const [stamp] = useState({ epoch: m.epoch, instance })
  const inches = unit === 'in/min'
  const scale = inches ? 25.4 : 1
  const length = inches ? 'in' : 'mm'
  const write = (mm: number) =>
    plainNumber(+(precise(mm) / scale).toFixed(inches ? 7 : 4), language)
  const [frame, setFrame] = useState(false)
  const [fields, setFields] = useState<Inputs>(() => ({
    x: write(m.work?.[0] ?? 0),
    y: write(m.work?.[1] ?? 0),
    width: write(Math.min(20, m.profile.width ?? 20)),
    height: write(Math.min(20, m.profile.height ?? 20)),
  }))
  const p = targetFrom(fields, frame, scale)
  const plan = planTravel(m, online, p, speed)
  const { bed, start, dx, dy, distance, issue } = plan
  const stale =
    !online || !enabled || stamp.instance !== instance || stamp.epoch !== m.epoch || !bed.known
  const setXY = ({ x, y }: XY) => setFields({ ...fields, x: write(x), y: write(y) })
  const fmt = (n: number) => plainNumber(+(n / scale).toFixed(inches ? 6 : 4), language)
  const pos = (x: number, y: number) => 'X ' + fmt(x) + ' · Y ' + fmt(y) + ' ' + length
  const center = centerTarget(bed, p)
  const title = frame ? 'travelCorner' : 'travelPoint'
  const submit = () => {
    if (stale || issue) return
    close()
    control(frame ? 'dryFrame' : 'moveTo', { speed: precise(speed), target: p })
  }
  return (
    <Modal title={t('travelPicker')} close={close} wide>
      {stale ? (
        <Notice tone="error" alert>
          {t('error.changedState')}
        </Notice>
      ) : (
        <div className="stack travel-picker">
          <div className="row between">
            <div className="switch">
              <button type="button" aria-pressed={!frame} onClick={() => setFrame(false)}>
                <MapPin size={16} /> {t('travelPoint')}
              </button>
              <button type="button" aria-pressed={frame} onClick={() => setFrame(true)}>
                <Scan size={16} /> {t('travelFrame')}
              </button>
            </div>
            <small>{t('travelUnits', { unit: length })}</small>
          </div>
          <div className="travel-columns">
            <div className="stack small-gap">
              <MapPreview plan={plan} pick={setXY} step={step} />
              <div className="travel-legend">
                <span>
                  <i />
                  {t('travelHere')}
                </span>
                <span>
                  <Crosshair size={14} />
                  {t('travelZero')}
                </span>
                <span>
                  <i />
                  {t(title)}
                </span>
              </div>
              <small>{t('travelTip')}</small>
            </div>
            <div className="stack small-gap">
              <div className="travel-fields">
                {(['x', 'y', 'width', 'height'] as const).map((key) => {
                  const axis = key === 'x' || key === 'y'
                  if (!axis && !frame) return null
                  return (
                    <Field
                      key={key}
                      label={
                        (axis ? t(title) + ' ' + key.toUpperCase() : t(key)) + ' (' + length + ')'
                      }
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        maxLength={14}
                        value={fields[key]}
                        onChange={(event) => setFields({ ...fields, [key]: event.target.value })}
                      />
                    </Field>
                  )
                })}
              </div>
              <div className="row">
                <Button
                  onClick={() => setXY(center)}
                  disabled={!Number.isFinite(center.x + center.y)}
                >
                  <Focus />
                  {t('travelCenter')}
                </Button>
                <Button variant="ghost" onClick={() => setXY(start)}>
                  <LocateFixed />
                  {t('travelCurrent')}
                </Button>
              </div>
              <KeyValue
                items={[
                  [t('travelHere'), pos(start.x, start.y)],
                  [
                    t('travelBounds'),
                    <>
                      X {fmt(bed.minX)} … {fmt(bed.maxX)}
                      <br />Y {fmt(bed.minY)} … {fmt(bed.maxY)}
                    </>,
                  ],
                  [t('travelSpeed'), number(speed / (unit === 'mm/s' ? 60 : scale), ' ' + unit, 2)],
                ]}
              />
            </div>
          </div>
          <div className="travel-readout" role="status">
            {issue ? (
              <span>{t(issue)}</span>
            ) : (
              <>
                <span>
                  {t('travelDelta')}
                  <b>{pos(dx, dy)}</b>
                </span>
                <span>
                  {t('travelDistance')}
                  <b>
                    {fmt(distance)} {length}
                  </b>
                </span>
              </>
            )}
          </div>
          {frame && <small>{t('travelSafe')}</small>}
          {!m.simulation && <Notice>{t('travelIsolated')}</Notice>}
          <div className="row between travel-actions">
            <Button onClick={close}>{t('cancel')}</Button>
            <Button variant="primary" disabled={!!issue} onClick={submit}>
              {t(m.simulation ? 'travelSimulate' : 'travelReview')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

export function TravelPicker(props: Props) {
  const { t } = useLang()
  const [opened, open] = useState(false)
  return (
    <>
      <Button disabled={!props.enabled} onClick={() => open(true)}>
        <Scan />
        {t('travelPicker')}
      </Button>
      {opened && <Dialog {...props} close={() => open(false)} />}
    </>
  )
}
