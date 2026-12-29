import { useEffect, useMemo, useState } from 'react'
import { Layers, Square, Scan } from 'lucide-react'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { outlinePath } from './drawing'
import { stockNumber } from './materials'
import { bounds, type Design, type Recipe } from './model'
import type { Region } from './placement'
import { useVectorMaterial } from './VectorMaterial'
import {
  insertDrawing,
  planDrawing,
  type Choice,
  type PendingDrawing,
  type Step,
} from './vectorLayers'
import './vector.css'

type Props = {
  drawing: PendingDrawing
  project: Design
  rows: Entry<Recipe>[]
  area: Region
  stamp: string
  available: boolean
  close: () => void
  apply: (result: NonNullable<ReturnType<typeof insertDrawing>>) => void
}

export function DrawingLayers({
  drawing,
  project,
  rows,
  area,
  stamp,
  available,
  close,
  apply,
}: Props) {
  const { t, language } = useLang()
  const {
    status: { machine },
  } = useApp()
  const { asset, source, parts, limited } = drawing
  const svg = source === 'svg'
  const [initial, refresh] = useState({ stamp, project })
  const [expired, expire] = useState(false)
  const stale = expired || !available || stamp !== initial.stamp || project !== initial.project
  useEffect(() => {
    if (stale) expire(true)
  }, [stale])
  const [flat, combine] = useState(limited)
  const [single, setSingle] = useState<Choice>('engrave')
  const [choices, assign] = useState<Step[]>(() => parts.map(() => 'engrave'))
  const [focus, highlight] = useState<number>()
  const [limit, hit] = useState(false)
  const [resize, allow] = useState(false)
  const paths = useMemo(
    () => (limited ? [outlinePath(asset.paths!)] : parts.map((p) => outlinePath(p.paths))),
    [asset, parts, limited],
  )
  const occupied = useMemo(() => project.objects.map((o) => bounds([o])), [project.objects])
  const { minX, minY, maxX, maxY } = area
  const plan = useMemo(
    () => planDrawing(drawing, choices, flat ? single : null, { minX, minY, maxX, maxY }, occupied),
    [drawing, choices, flat, single, minX, minY, maxX, maxY, occupied],
  )
  const used = flat ? [single] : choices.filter((v): v is Choice => v !== 'omit')
  const skipped = flat ? 0 : choices.length - used.length
  const material = useVectorMaterial(rows, machine, used)
  const preview = typeof plan === 'string' ? undefined : plan
  const size = preview?.layout.items[0]
  const factor = preview?.layout.scale ?? 1
  const ready = preview && (factor === 1 || resize) && !stale && !material.stale && !limit
  const display = (number: number) => stockNumber(+number.toFixed(4), language)
  const dimensions = (width: number, height: number) =>
    display(width) + ' × ' + display(height) + ' mm'
  const pad = Math.max(asset.width, asset.height) / 18
  function reset() {
    allow(false)
    hit(false)
    highlight(undefined)
  }
  function change(index: number, step: Step) {
    reset()
    if (flat) {
      if (step !== 'omit') setSingle(step)
    } else assign(choices.map((choice, i) => (i === index ? step : choice)))
  }
  function insert() {
    if (!ready || !preview) return
    const result = insertDrawing(project, drawing, preview, material.settings, t)
    if (result) apply(result)
    else hit(true)
  }
  function line(label: string, count: number, index: number, active: Step) {
    const name = flat ? t('vectorSingle') : label || t('vectorUnknown')
    const steps: Step[] = flat ? ['engrave', 'cut'] : ['engrave', 'cut', 'omit']
    const detail = (
      <>
        {!flat && svg && label && <i style={{ backgroundColor: label }} aria-hidden="true" />}
        <strong>{name}</strong>
        <small>{t(count === 1 ? 'vectorOne' : 'vectorMany', { count })}</small>
      </>
    )
    return (
      <div
        key={index}
        role="group"
        aria-label={name}
        className={'vector-line ' + (focus === index ? 'focused' : '')}
      >
        {flat ? (
          <div className="vector-describe">{detail}</div>
        ) : (
          <button
            type="button"
            className="vector-describe"
            title={t('vectorFocus', { name })}
            aria-description={t('vectorFocus', { name })}
            aria-pressed={focus === index}
            onClick={(e) => {
              if (focus !== index)
                e.currentTarget
                  .closest('.vector-setup')
                  ?.querySelector('.vector-map')
                  ?.scrollIntoView({ block: 'nearest' })
              highlight(focus === index ? undefined : index)
            }}
          >
            {detail}
            <Scan aria-hidden="true" size={16} />
          </button>
        )}
        <div className="vector-choices">
          {steps.map((step) => (
            <button
              type="button"
              key={step}
              className={step}
              aria-pressed={active === step}
              onClick={() => change(index, step)}
            >
              {t(step === 'omit' ? 'vectorOmit' : step)}
            </button>
          ))}
        </div>
      </div>
    )
  }
  return (
    <Modal title={t(svg ? 'vectorSvg' : 'vectorDxf')} close={close} wide>
      {stale ? (
        <Notice tone="error" alert>
          {t('vectorExpired')}
        </Notice>
      ) : (
        <div className="vector-setup">
          <div className="vector-map">
            <b>{drawing.name}</b>
            <svg
              role="img"
              aria-label={t('vectorView')}
              viewBox={[-pad, -pad, asset.width + 2 * pad, asset.height + 2 * pad].join(' ')}
            >
              <g
                transform={
                  'translate(0 ' +
                  asset.height +
                  ') scale(' +
                  asset.width +
                  ' ' +
                  -asset.height +
                  ')'
                }
              >
                {paths.map((d, i) => (
                  <path
                    key={i}
                    d={d}
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                    className={(flat ? single : choices[i]) + (focus === i ? ' lit' : '')}
                    opacity={focus === undefined || focus === i ? 1 : 0.16}
                  />
                ))}
              </g>
            </svg>
            <div className="row">
              <small>{t('vectorSize')}</small>
              <strong>{dimensions(asset.width, asset.height)}</strong>
            </div>
            {size && (skipped > 0 || factor < 1) && (
              <div className="row">
                <small>{t('vectorResult')}</small>
                <strong>{dimensions(size.width, size.height)}</strong>
              </div>
            )}
          </div>
          <div className="vector-options stack small-gap">
            {limited ? (
              <Notice>{t('vectorLimit')}</Notice>
            ) : (
              <div className="vector-mode">
                <Button
                  aria-pressed={!flat}
                  onClick={() => {
                    reset()
                    combine(false)
                  }}
                >
                  <Layers />
                  {t(svg ? 'vectorSvgParts' : 'vectorDxfParts')}
                </Button>
                <Button
                  aria-pressed={flat}
                  onClick={() => {
                    reset()
                    combine(true)
                  }}
                >
                  <Square />
                  {t('vectorSingle')}
                </Button>
              </div>
            )}
            <div>
              {flat
                ? line('', asset.paths!.length, 0, single)
                : parts.map((p, i) => line(p.label, p.paths.length, i, choices[i]))}
            </div>
            {typeof plan === 'string' && <Notice alert>{t(plan)}</Notice>}
            {limit && (
              <Notice tone="error" alert>
                {t('studioChangeLimit')}
              </Notice>
            )}
            {factor < 1 && (
              <label className="check">
                <input type="checkbox" checked={resize} onChange={(e) => allow(e.target.checked)} />
                {t('vectorReduce', { percent: display(factor * 100) })}
              </label>
            )}
          </div>
          {used.length > 0 && <div className="vector-stock">{material.controls}</div>}
        </div>
      )}
      <div className="row sign-foot vector-foot">
        {!stale && (
          <small className="grow" aria-live="polite">
            {skipped > 0 && <strong>{t('vectorSkipped', { count: skipped })} · </strong>}
            {used.length > 1 && t('vectorHint')}
          </small>
        )}
        <Button onClick={close}>{t('cancel')}</Button>
        {stale ? (
          available &&
          project === initial.project && (
            <Button
              variant="primary"
              onClick={() => {
                reset()
                refresh({ stamp, project })
                expire(false)
              }}
            >
              {t('signReplan')}
            </Button>
          )
        ) : (
          <Button variant="primary" disabled={!ready} onClick={insert}>
            {t(used.length <= 1 ? 'vectorAddOne' : 'vectorAdd', { count: used.length })}
          </Button>
        )}
      </div>
    </Modal>
  )
}
