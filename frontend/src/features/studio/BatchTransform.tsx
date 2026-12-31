import {
  FlipHorizontal2,
  FlipVertical2,
  BetweenHorizontalEnd,
  BetweenVerticalEnd,
} from 'lucide-react'
import { Decimal } from '../../components/Decimal'
import { IconButton } from '../../components/ui'
import { useLang } from '../../locales'
import { bounds, effective, type Design, type Shape } from './model'
import { batchTransform, mirrorSelection } from './selection'

interface Props {
  layers: Design['layers']
  selection: Shape[]
  unit: Design['unit']
  apply: (objects: Shape[]) => void
  distribute: (key: string) => void
  groups: number
}

export function BatchTransform({ selection, layers, unit, apply, distribute, groups }: Props) {
  const { t } = useLang()
  const different = (values: unknown[]) => new Set(values).size
  const byId = new Map(layers.map((l) => [l.id, l]))
  const processes = selection.map((shape) => effective(shape, byId.get(shape.layer)!))
  const fields: [string, number][] = [
    ['width', different(selection.map((o) => o.width))],
    ['height', different(selection.map((o) => o.height))],
    ['selectionRotation', different(selection.map((o) => o.rotation))],
    ['selectionLayers', different(selection.map((o) => o.layer))],
    ['selectionOperation', different(processes.map((o) => o.operation))],
    ['power', different(processes.map((o) => o.power))],
    ['speed', different(processes.map((o) => o.speed * (o.unit === 'mm/s' ? 60 : 1)))],
    ['selectionParameters', different(processes.map((o) => JSON.stringify(o)))],
  ]
  const mixed = fields.filter(([, count]) => count > 1)
  const b = bounds(selection)
  const dimensions = { x: b.minX, y: b.minY, width: b.width, height: b.height }
  const mm = unit === 'in' ? 25.4 : 1
  return (
    <>
      <div className="selection-scope">
        <b>{t('selectionScope', { count: selection.length })}</b>
        <small>
          {mixed.length
            ? t('selectionMixed') +
              ' · ' +
              mixed.map(([field, count]) => t(field) + ' × ' + count).join(' · ')
            : t('selectionSame')}
        </small>
        <small>{t('selectionUndo')}</small>
      </div>
      <h3>
        {t('studioGroupSize')} · {unit}
      </h3>
      <div className="form-grid">
        {(['x', 'y', 'width', 'height'] as const).map((key) => {
          const position = key === 'x' || key === 'y'
          return (
            <Decimal
              key={key}
              label={position ? key.toUpperCase() : t(key)}
              value={dimensions[key] / mm}
              min={(position ? -10000 : dimensions[key] < 0.001 ? 0 : 0.001) / mm}
              max={Math.max(dimensions[key], 10000) / mm}
              disabled={!position && dimensions[key] < 0.001}
              change={(v) => apply(batchTransform(selection, key, v * mm))}
            />
          )
        })}
      </div>
      <small>{t('studioRatioHint')}</small>
      <div className="row">
        <div className="grow">
          <Decimal
            label={t('studioGroupAngle')}
            value={0}
            min={-3600}
            max={3600}
            change={(v) => apply(batchTransform(selection, 'angle', v))}
          />
        </div>
        <IconButton label={t('mirrorX')} onClick={() => apply(mirrorSelection(selection, 'X'))}>
          <FlipHorizontal2 />
        </IconButton>
        <IconButton label={t('mirrorY')} onClick={() => apply(mirrorSelection(selection, 'Y'))}>
          <FlipVertical2 />
        </IconButton>
      </div>
      {groups >= 3 && (
        <div className="row small-gap">
          <IconButton label={t('studioArrangeX')} onClick={() => distribute('studioArrangeX')}>
            <BetweenHorizontalEnd />
          </IconButton>
          <IconButton label={t('studioArrangeY')} onClick={() => distribute('studioArrangeY')}>
            <BetweenVerticalEnd />
          </IconButton>
          <small>{t('studioSpacing')}</small>
        </div>
      )}
    </>
  )
}
