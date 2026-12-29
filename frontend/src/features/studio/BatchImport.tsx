import { useEffect, useMemo, useState } from 'react'
import { ArrowDownToLine, Scan, ZoomIn } from 'lucide-react'
import { ApiError } from '../../api/http'
import { useLang, describe } from '../../locales'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { readNumber } from '../../utils/numbers'
import { arrangeFiles, type Layout, type Size } from './arrangeFiles'
import { acceptsVectors, insertFiles, readArtwork, type ArtworkFile } from './importSet'
import {
  bounds,
  importedObject,
  operationName,
  round,
  withinProjectLimits,
  type Design,
  type Layer,
  type Shape,
} from './model'
import type { Region } from './placement'
import { localPath, objectTransform, sourcePixels } from './drawing'
import './batch.css'

type Selection = NonNullable<ReturnType<typeof insertFiles>>
type Props = {
  files: ArtworkFile[]
  project: Design
  layer: Layer
  area: Region
  stamp: string
  available: boolean
  apply: (result: Selection) => void
  close: () => void
}

type Progress = { parts: Shape[]; unit?: string; ask?: boolean; issue?: unknown }

function BatchMap({
  detail,
  area,
  occupied,
  plan,
  parts,
}: {
  detail: boolean
  area: Region
  occupied: Region[]
  plan: Layout
  parts: Shape[]
}) {
  const { t } = useLang()
  const w = area.maxX - area.minX
  const h = area.maxY - area.minY
  const view = detail ? plan : { x: area.minX, y: area.minY, width: w, height: h }
  const inset = Math.max(view.width, view.height) * 0.055
  const images = useMemo(
    () =>
      parts.map((p) => {
        try {
          return p.image ? sourcePixels(p.image) : null
        } catch {
          return null
        }
      }),
    [parts],
  )
  const paths = useMemo(() => parts.map(localPath), [parts])
  return (
    <svg
      className="batch-map"
      role="img"
      aria-label={t('batchMap')}
      viewBox={[
        view.x - inset,
        -view.y - view.height - inset,
        view.width + 2 * inset,
        view.height + 2 * inset,
      ].join(' ')}
    >
      <g transform="scale(1 -1)">
        <rect className="batch-area" x={area.minX} y={area.minY} width={w} height={h} />
        {occupied.map((r, i) => (
          <rect
            className="batch-old"
            key={i}
            x={r.minX}
            y={r.minY}
            width={r.maxX - r.minX}
            height={r.maxY - r.minY}
          />
        ))}
        {plan.items.map((item, i) => (
          <g key={parts[i].id}>
            <title>{parts[i].source}</title>
            <rect className="batch-box" {...item} />
            {images[i] && (
              <image
                href={images[i]}
                x={item.x}
                y={-item.y - item.height}
                width={item.width}
                height={item.height}
                preserveAspectRatio="none"
                transform="scale(1 -1)"
                opacity=".84"
                aria-hidden="true"
              />
            )}
            {paths[i] && (
              <path
                transform={objectTransform({ ...parts[i], ...item })}
                d={paths[i]}
                vectorEffect="non-scaling-stroke"
              />
            )}
            <text
              x={item.x + item.width / 2}
              y={-item.y - item.height / 2}
              textAnchor="middle"
              dominantBaseline="central"
              transform="scale(1 -1)"
              fontSize={Math.min(inset * 1.25, item.width * 0.38, item.height * 0.48)}
            >
              {i + 1}
            </text>
          </g>
        ))}
      </g>
    </svg>
  )
}

type Options = Omit<Props, 'files' | 'stamp' | 'available'> & { parts: Shape[] }

function LayoutReview({ project, layer, area, parts, close, apply }: Options) {
  const { t, decimal } = useLang()
  const [detail, zoom] = useState(true)
  const [spacing, setSpacing] = useState('3')
  const [columns, setColumns] = useState(0)
  const [allowScale, resize] = useState(false)
  const [reuse, assign] = useState(false)
  const gap = readNumber(spacing)
  const valid = gap >= 0 && gap <= 500
  const occupied = useMemo(() => project.objects.map((o) => bounds([o])), [project.objects])
  const plan = useMemo(
    () => arrangeFiles(area, occupied, parts, gap, columns, true),
    [area, occupied, parts, gap, columns],
  )
  const scaled = !!plan && plan.scale < 1
  const imageCount = parts.filter((part) => part.kind === 'image').length
  const settings = layer[layer.process]
  const available = imageCount < parts.length && acceptsVectors(layer)
  const empty = available && project.objects.length === 0 && !settings.stock && settings.power === 0
  const target = available && (empty || reuse) ? layer : undefined
  const layerName = t('batchLayer')
  const result = useMemo(
    () => plan && insertFiles(project, parts, plan, layerName, target, t),
    [project, parts, plan, layerName, target, t],
  )
  const allowed = !!result && (!scaled || allowScale)
  const size = (s: Size) => decimal(round(s.width)) + ' × ' + decimal(round(s.height)) + ' mm'
  return (
    <>
      <div className="batch-layout">
        <div className="stack small-gap">
          {plan && (
            <>
              <BatchMap detail={detail} area={area} occupied={occupied} plan={plan} parts={parts} />
              <div className="row between">
                <strong>{size(plan)}</strong>
                <button type="button" className="link batch-zoom" onClick={() => zoom(!detail)}>
                  {detail ? <Scan size={16} /> : <ZoomIn size={16} />}
                  {t(detail ? 'batchShowBed' : 'batchShowSelection')}
                </button>
              </div>
            </>
          )}
          <div className="batch-options">
            <Field label={t('seriesColumns')}>
              <select
                value={columns}
                onChange={(e) => {
                  setColumns(Number(e.target.value))
                  resize(false)
                }}
              >
                <option value="0">{t('batchAuto')}</option>
                {parts.map((p, i) => (
                  <option value={i + 1} key={p.id}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('batchGap')}>
              <input
                inputMode="decimal"
                maxLength={14}
                value={spacing}
                aria-invalid={!valid}
                onChange={(e) => {
                  setSpacing(e.target.value)
                  resize(false)
                }}
              />
            </Field>
          </div>
          {!valid ? (
            <Notice alert tone="error">
              {t('batchGapError')}
            </Notice>
          ) : !plan ? (
            <Notice alert>{t('batchNoSpace')}</Notice>
          ) : !result ? (
            <Notice alert tone="error">
              {t('studioChangeLimit')}
            </Notice>
          ) : scaled ? (
            <Notice>
              <label className="check">
                <input
                  type="checkbox"
                  checked={allowScale}
                  onChange={(e) => resize(e.target.checked)}
                />
                {t('batchScale', { percent: decimal(round(plan.scale * 100)) })}
              </label>
            </Notice>
          ) : (
            <small>{t('batchOriginal')}</small>
          )}
        </div>
        <div className="stack small-gap">
          <b>{t(scaled ? 'batchScaledSizes' : 'batchSizes')}</b>
          <ol className="batch-items">
            {parts.map((part, index) => (
              <li key={part.id}>
                <bdi>{part.source}</bdi>
                <small>{size(plan?.items[index] ?? part)}</small>
              </li>
            ))}
          </ol>
          {available && !empty && (
            <label className="check">
              <input type="checkbox" checked={reuse} onChange={(e) => assign(e.target.checked)} />
              <span>
                {t('batchReuse', { name: layer.name })}
                <small>
                  {t(operationName(settings.operation))} · {decimal(settings.power)} % ·{' '}
                  {decimal(settings.speed)} {settings.unit} · {settings.passes}×
                </small>
              </span>
            </label>
          )}
          <small>
            {t(
              reuse && available
                ? imageCount
                  ? 'batchImagePolicy'
                  : 'batchVectorPolicy'
                : imageCount
                  ? 'batchZero'
                  : 'batchVectorZero',
            )}
          </small>
        </div>
      </div>
      <div className="row between batch-actions">
        <Button onClick={close}>{t('cancel')}</Button>
        <Button
          disabled={!allowed}
          variant="primary"
          onClick={() => {
            if (allowed && result) apply(result)
          }}
        >
          <ArrowDownToLine />
          {t('batchAdd', { count: parts.length })}
        </Button>
      </div>
    </>
  )
}

// Read one file at a time through the same parser as single imports.
// Unit-less DXFs pause on their own file. No request writes to the library.
export function BatchImport({
  files,
  project,
  layer,
  area,
  stamp,
  available,
  apply,
  close,
}: Props) {
  const { t } = useLang()
  const [saved] = useState({ project, area, stamp, layer })
  const [progress, update] = useState<Progress>({ parts: [] })
  const { parts, unit, ask, issue } = progress
  const next = files[parts.length]
  const current =
    available && stamp === saved.stamp && project === saved.project && layer === saved.layer
  const [changed, invalidate] = useState(false)
  useEffect(() => {
    if (!current) invalidate(true)
  }, [current])
  const stale = changed || !current
  useEffect(() => {
    if (stale || !next || issue || ask) return
    const controller = new AbortController()
    async function read() {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
        const data = await readArtwork(next, unit ?? '', signal)
        if (controller.signal.aborted) return
        const part = importedObject(data, next.name, layer.id)
        const objects = [...project.objects, ...parts, part]
        if (!withinProjectLimits({ ...project, objects })) throw new ApiError('limit')
        update({ parts: [...parts, part] })
      } catch (error) {
        if (controller.signal.aborted) return
        if (!unit && error instanceof ApiError && error.code === 'dxfUnits')
          update({ parts, ask: true })
        else update({ parts, unit, issue: error })
      }
    }
    const timer = window.setTimeout(() => void read(), 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [next, stale, issue, ask, unit, parts, project, layer])
  return (
    <Modal title={t('batchTitle')} wide close={close}>
      {stale ? (
        <div className="stack">
          <Notice alert tone="error">
            {t('error.changedState')}
          </Notice>
          <div className="row">
            <Button onClick={close}>{t('cancel')}</Button>
          </div>
        </div>
      ) : next ? (
        <div className="stack batch-loading">
          <div role="status">
            <small>{t('batchProgress', { index: parts.length + 1, total: files.length })}</small>
            <bdi>{next.name}</bdi>
          </div>
          <progress value={parts.length} max={files.length} aria-label={t('batchTitle')} />
          {issue != null ? (
            <Notice tone="error" alert>
              {describe(issue, t)} {t('batchUnchanged')}
            </Notice>
          ) : ask ? (
            <p>{t('error.dxfUnits')}</p>
          ) : null}
          <div className="row">
            <Button onClick={close}>{t('cancel')}</Button>
            {issue != null && <Button onClick={() => update({ parts, unit })}>{t('retry')}</Button>}
            {ask &&
              ['mm', 'in'].map((u) => (
                <Button key={u} onClick={() => update({ parts, unit: u })}>
                  {u}
                </Button>
              ))}
          </div>
        </div>
      ) : (
        <LayoutReview
          project={project}
          layer={layer}
          parts={parts}
          area={saved.area}
          close={close}
          apply={apply}
        />
      )}
    </Modal>
  )
}
