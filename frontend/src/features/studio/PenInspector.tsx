import { useRef, useState } from 'react'
import { Plus, PenTool, Scaling, X, Pentagon, Check } from 'lucide-react'
import { Button, Field } from '../../components/ui'
import { useLang } from '../../locales'
import { plainNumber, readNumber } from '../../utils/numbers'
import { round, type Point } from './model'

type Props = {
  recovered: boolean
  layer: string
  unit: 'mm' | 'in'
  points: Point[]
  finish: (closed: boolean) => void
  draw: (points: Point[]) => void
}

export function PenInspector({ recovered, layer, unit, points, draw, finish }: Props) {
  const { t, language } = useLang()
  const x = useRef<HTMLInputElement>(null)
  const [values, set] = useState(['', ''])
  const [relative, offset] = useState(false)
  const last = points.at(-1)
  const delta = last && relative
  const factor = unit === 'mm' ? 1 : 25.4
  const read = (axis: number) =>
    round(readNumber(values[axis], true) * factor + (delta ? last[axis] : 0))
  const next: Point = [read(0), read(1)]
  const valid = next.map((n) => Number.isFinite(n) && Math.abs(n) <= 10000)
  const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const length = points.reduce((n, point, i) => (i ? n + distance(points[i - 1], point) : 0), 0)
  const duplicate = last && distance(last, next) < 0.000001
  const limit = points.length >= 5000
  const enabled = !limit && !duplicate && valid.every(Boolean)
  const format = (mm: number) =>
    plainNumber(+(mm / factor).toFixed(unit === 'in' ? 6 : 4), language)
  const warning = values.some((s, i) => s.trim() && !valid[i])
    ? 'penRange'
    : duplicate
      ? 'penRepeated'
      : ''
  return (
    <section className="inspector pen-inspector" tabIndex={-1} aria-label={t('newPath')}>
      <div className="row">
        <PenTool size={17} />
        <b>{t('newPath')}</b>
      </div>
      <small>
        {layer} · {points.length === 1 ? t('penOne') : t('penCount', { count: points.length })} ·{' '}
        {format(length)} {unit}
      </small>
      {recovered && <small role="status">{t('penRecovered')}</small>}
      {last && (
        <div className="stack small-gap">
          <small>{t('penLast')}</small>
          <strong className="mono">
            X {format(last[0])} · Y {format(last[1])} {unit}
          </strong>
        </div>
      )}
      {limit ? (
        <small role="alert">{t('penLimit')}</small>
      ) : (
        <form
          className="stack"
          onKeyDown={(e) => {
            if (
              e.nativeEvent.isComposing ||
              !(e.target instanceof HTMLInputElement) ||
              e.target.type !== 'text'
            )
              return
            if (e.key === 'Escape') {
              e.preventDefault()
              set(['', ''])
              e.target.blur()
            } else if (
              e.key === 'Enter' &&
              !e.ctrlKey &&
              !e.metaKey &&
              !values.some((v) => v.trim())
            ) {
              e.preventDefault()
              finish(e.shiftKey)
            }
          }}
          onSubmit={(event) => {
            event.preventDefault()
            if (!enabled) return
            draw([...points, next])
            set(['', ''])
            x.current?.focus({ preventScroll: true })
          }}
        >
          <div className="form-grid" data-studio-jump="size" tabIndex={-1}>
            {['X', 'Y'].map((axis, i) => {
              const label = (delta ? 'Δ' : '') + axis + ' (' + unit + ')'
              return (
                <Field label={label} key={axis}>
                  <input
                    ref={i === 0 ? x : undefined}
                    type="text"
                    inputMode="decimal"
                    maxLength={20}
                    autoComplete="off"
                    aria-label={label}
                    aria-invalid={!!values[i] && !valid[i]}
                    value={values[i]}
                    onChange={(event) =>
                      set(values.map((s, idx) => (i === idx ? event.target.value : s)))
                    }
                  />
                </Field>
              )
            })}
          </div>
          {last && (
            <label className="check">
              <input
                type="checkbox"
                checked={relative}
                onChange={(e) => {
                  offset(e.target.checked)
                  set(['', ''])
                }}
              />
              {t('penRelative')}
            </label>
          )}
          {warning && <small role="alert">{t(warning)}</small>}
          <Button type="submit" disabled={!enabled}>
            <Plus />
            {t('penAdd')}
          </Button>
        </form>
      )}
      <small>{t('penTip')}</small>
    </section>
  )
}

export function PenActions({
  count,
  finish,
  cancel,
  jump,
}: {
  count: number
  finish: (closed: boolean) => void
  cancel: () => void
  jump: (to: 'drawing' | 'size') => void
}) {
  const { t } = useLang()
  return (
    <div className="studio-dock pen-dock">
      <Button variant="ghost" onClick={() => jump('drawing')}>
        <PenTool />
        {t('drawing')}
      </Button>
      <Button variant="ghost" onClick={() => jump('size')}>
        <Scaling />
        {t('mobileSize')}
      </Button>
      <Button title={t('cancel') + ' (Esc)'} onClick={cancel}>
        <X />
        <span className="wide-action">{t('cancel')}</span>
        <span className="narrow-action">{t('penCancel')}</span>
      </Button>
      <Button
        disabled={count < 3}
        aria-label={t('closePath')}
        title={t('closePath') + ' (⇧ Enter)'}
        onClick={() => finish(true)}
      >
        <Pentagon />
        <span className="wide-action">{t('closePath')}</span>
        <span className="narrow-action">{t('penClose')}</span>
      </Button>
      <Button
        variant="primary"
        disabled={count < 2}
        aria-label={t('endPath')}
        title={t('endPath') + ' (Enter)'}
        onClick={() => finish(false)}
      >
        <Check />
        <span className="wide-action">{t('endPath')}</span>
        <span className="narrow-action">{t('penFinish')}</span>
      </Button>
    </div>
  )
}
