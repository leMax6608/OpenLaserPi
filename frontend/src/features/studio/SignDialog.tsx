import { useEffect, useMemo, useState } from 'react'
import { Scan, ZoomIn } from 'lucide-react'
import { useSignTable } from './SignTableFields'
import { qrRuns } from '../../utils/qr'
import { ApiError, api } from '../../api/http'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang, describe } from '../../locales'
import { readNumber } from '../../utils/numbers'
import { outlinePath } from './drawing'
import type { Outline } from './lettering'
import { bounds, round, type Design, type Recipe } from './model'
import type { Region } from './placement'
import { useVectorMaterial } from './VectorMaterial'
import {
  insertSigns,
  readNames,
  signPlan,
  type SignSpec,
  type Letter,
  type SignPlan,
} from './signs'
import './signs.css'

interface Props {
  project: Design
  area: Region
  stamp: string
  available: boolean
  text: string
  rows: Entry<Recipe>[]
  close: () => void
  apply: (result: NonNullable<ReturnType<typeof insertSigns>>) => void
}

type Proof = { names: string[]; letters?: Letter[]; error?: unknown }

function useLettering(value: string, enabled: boolean) {
  const names = useMemo(() => readNames(value), [value])
  const [proof, set] = useState<Proof>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!enabled || !names) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void api<Outline[]>(
        '/studio/labels',
        'POST',
        { lines: names },
        AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
      )
        .then((outlines) => {
          if (controller.signal.aborted) return
          if (outlines.length !== names.length) throw new Error('Invalid outline count')
          set({ names, letters: outlines.map((outline, i) => ({ ...outline, value: names[i] })) })
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) set({ names, error })
        })
    }, 240)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [enabled, names, attempt])
  return {
    names,
    current: proof?.names === names ? proof : undefined,
    reload: () => {
      set(undefined)
      retry((a) => a + 1)
    },
  }
}

function ProofMap({
  plan,
  area,
  occupied,
  filled,
}: {
  plan: SignPlan
  area: Region
  occupied: Region[]
  filled: boolean
}) {
  const { t, decimal, number } = useLang()
  const [detail, zoom] = useState(true)
  const { layout, signs } = plan
  const w = area.maxX - area.minX,
    h = area.maxY - area.minY
  const view = detail ? layout : { x: area.minX, y: area.minY, width: w, height: h }
  const pad = Math.max(view.width, view.height) * 0.05
  const paths = useMemo(() => signs.map(({ label }) => outlinePath(label.paths)), [signs])
  return (
    <div className="sign-preview">
      <svg
        role="img"
        aria-label={t('signPreview')}
        viewBox={[
          view.x - pad,
          -view.y - view.height - pad,
          view.width + pad * 2,
          view.height + pad * 2,
        ].join(' ')}
      >
        <g transform="scale(1 -1)">
          {!detail && (
            <>
              <rect x={area.minX} y={area.minY} width={w} height={h} className="sign-area" />
              {occupied.map((b, i) => (
                <rect
                  key={i}
                  x={b.minX}
                  y={b.minY}
                  width={b.maxX - b.minX}
                  height={b.maxY - b.minY}
                  className="sign-reserved"
                />
              ))}
            </>
          )}
          {signs.map(({ frame, label, holes, qr }, i) => (
            <g key={i}>
              <title>{label.value}</title>
              {plan.kind === 'rect' ? (
                <rect className="sign-edge" {...frame} />
              ) : (
                <ellipse
                  className="sign-edge"
                  cx={frame.x + frame.width / 2}
                  cy={frame.y + frame.height / 2}
                  rx={frame.width / 2}
                  ry={frame.height / 2}
                />
              )}
              {holes.map((hole, j) => (
                <circle
                  className="sign-edge"
                  key={j}
                  cx={hole.x + hole.width / 2}
                  cy={hole.y + hole.height / 2}
                  r={hole.width / 2}
                />
              ))}
              {qr && (
                <g
                  className="sign-qr"
                  transform={
                    'translate(' +
                    qr.x +
                    ' ' +
                    (qr.y + qr.height) +
                    ') scale(' +
                    qr.width / qr.matrix.length +
                    ' ' +
                    -qr.height / qr.matrix.length +
                    ')'
                  }
                >
                  <rect width={qr.matrix.length} height={qr.matrix.length} fill="white" />
                  <path
                    fill="black"
                    d={qrRuns(qr.matrix)
                      .map((r) => 'M' + r.x + ' ' + r.y + 'h' + r.width + 'v1h-' + r.width + 'z')
                      .join('')}
                  />
                </g>
              )}
              <path
                d={paths[i]}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                fillRule="evenodd"
                fill={filled ? 'currentColor' : 'none'}
                stroke="currentColor"
                transform={
                  'translate(' +
                  label.x +
                  ' ' +
                  label.y +
                  ') scale(' +
                  label.width +
                  ' ' +
                  label.height +
                  ')'
                }
              />
            </g>
          ))}
        </g>
      </svg>
      <div className="row between">
        <small>
          {decimal(round(layout.width))} × {decimal(round(layout.height))} mm ·{' '}
          {t('signTextHeight', { size: number(signs[0].label.height, '', 2) })}
        </small>
        <button type="button" className="link" onClick={() => zoom(!detail)}>
          {detail ? <Scan size={16} /> : <ZoomIn size={16} />}
          {t(detail ? 'batchShowBed' : 'signZoom')}
        </button>
      </div>
    </div>
  )
}

export function SignDialog({ project, area, stamp, available, text, rows, close, apply }: Props) {
  const { t } = useLang()
  const {
    status: { machine },
  } = useApp()
  const [initial, refreshLayout] = useState({ stamp, project })
  const [expired, expire] = useState(false)
  const stale = expired || stamp !== initial.stamp || project !== initial.project || !available
  useEffect(() => {
    if (stale) expire(true)
  }, [stale])
  const [value, write] = useState(text)
  const [values, set] = useState({ width: '80', height: '30', gap: '3', inset: '3', diameter: '4' })
  const [kind, style] = useState<SignSpec['kind']>('rect')
  const [holes, drill] = useState<SignSpec['holes']>(0)
  const [columns, across] = useState(0)
  const [limit, hit] = useState(false)
  const csv = useSignTable(machine, rows)
  const { names, current, reload } = useLettering(
    csv.enabled ? csv.value : value,
    !stale && (!csv.enabled || csv.valid),
  )
  const count = names?.length ?? 0
  const { minX, minY, maxX, maxY } = area
  const material = useVectorMaterial(rows, machine)
  const occupied = useMemo(() => project.objects.map((o) => bounds([o])), [project.objects])
  const codes = csv.enabled && csv.valid && csv.size !== undefined ? csv.rows : undefined
  const letters = useMemo(
    () =>
      codes ? current?.letters?.map((l, i) => ({ ...l, code: codes[i].code })) : current?.letters,
    [current, codes],
  )
  const plan = useMemo(
    () =>
      letters &&
      signPlan(
        {
          kind,
          qrSize: csv.size,
          holes,
          columns: columns > letters.length ? 0 : columns,
          width: readNumber(values.width),
          height: readNumber(values.height),
          inset: readNumber(values.inset),
          gap: letters.length > 1 ? readNumber(values.gap) : 3,
          diameter: readNumber(values.diameter),
        },
        { minX, minY, maxX, maxY },
        occupied,
        letters,
      ),
    [values, letters, kind, holes, columns, minX, minY, maxX, maxY, occupied, csv.size],
  )
  const ready = plan && typeof plan !== 'string' && !material.stale && !stale ? plan : undefined
  const numeric = (key: keyof typeof values, label: string) => (
    <Field label={label}>
      <input
        inputMode="decimal"
        value={values[key]}
        onChange={(e) => {
          set({ ...values, [key]: e.target.value })
          hit(false)
        }}
      />
    </Field>
  )
  function insert() {
    if (!ready) return
    const result = insertSigns(project, ready, { ...material.settings, raster: csv.raster }, t)
    if (result) apply(result)
    else hit(true)
  }
  return (
    <Modal title={t('signEntry')} close={close} wide>
      {stale ? (
        <Notice tone="error" alert>
          {t('signInvalidated')}
        </Notice>
      ) : (
        <div className="sign-studio" onChange={() => hit(false)}>
          <div className="stack small-gap sign-controls">
            {csv.controls}
            {!csv.enabled && (
              <Field label={t('signNames')} help={t('signNote')}>
                <textarea
                  autoFocus
                  value={value}
                  rows={4}
                  onChange={(e) => {
                    write(e.target.value)
                    hit(false)
                  }}
                  spellCheck={false}
                />
              </Field>
            )}
            {csv.review(
              typeof plan === 'string' ? plan : undefined,
              current?.error instanceof ApiError ? current.error.line : undefined,
            )}
          </div>
          <div className="sign-proof" aria-live="polite">
            {csv.enabled && !csv.valid ? (
              <div className="sign-empty">{t('csvInspect')}</div>
            ) : !csv.enabled && !value.trim() ? (
              <div className="sign-empty">{t('signBlank')}</div>
            ) : !names ? (
              <Notice tone="error" alert>
                {t('signLines')}
              </Notice>
            ) : current?.error ? (
              <Notice tone="error" alert>
                {csv.enabled && current.error instanceof ApiError && current.error.line
                  ? t('error.' + current.error.code)
                  : describe(current.error, t)}{' '}
                <Button onClick={reload}>{t('retry')}</Button>
              </Notice>
            ) : typeof plan === 'string' ? (
              <Notice tone="error" alert>
                {t(plan)}
              </Notice>
            ) : plan ? (
              <ProofMap
                plan={plan}
                occupied={occupied}
                area={area}
                filled={material.settings.engrave.operation === 'fill'}
              />
            ) : (
              <div className="sign-empty">{t('loading')}</div>
            )}
          </div>
          <div className="sign-fields">
            {numeric('width', t('width') + ' (mm)')}
            {numeric('height', t('height') + ' (mm)')}
            <Field label={t('signStyle')}>
              <select
                value={kind}
                onChange={(e) => style(e.target.value === 'ellipse' ? 'ellipse' : 'rect')}
              >
                <option value="rect">{t('rect')}</option>
                <option value="ellipse">{t('ellipse')}</option>
              </select>
            </Field>
            {numeric('inset', t('signInsetLabel'))}
            <Field label={t('signHoles')}>
              <select
                value={holes}
                onChange={(e) => {
                  drill(Number(e.target.value) as SignSpec['holes'])
                  hit(false)
                }}
              >
                <option value={0}>{t('signNoHoles')}</option>
                <option value={1}>{t('signLeft')}</option>
                <option value={2}>{t('signSides')}</option>
              </select>
            </Field>
            {holes > 0 && numeric('diameter', t('signHoleDiameter'))}
            {count > 1 && (
              <>
                <Field label={t('columns')}>
                  <select
                    value={columns > count ? 0 : columns}
                    onChange={(e) => across(Number(e.target.value))}
                  >
                    <option value={0}>{t('batchAuto')}</option>
                    {names?.map((_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </Field>
                {numeric('gap', t('batchGap'))}
              </>
            )}
          </div>
          <div className="stack small-gap sign-details">
            {material.controls}
            {limit && (
              <Notice tone="error" alert>
                {t('studioChangeLimit')}
              </Notice>
            )}
          </div>
        </div>
      )}
      <div className="row sign-foot">
        {!stale && (
          <small className="grow">
            {t(csv.raster ? 'csvOrder' : holes ? 'signOrder' : 'signOrderPlain')}
          </small>
        )}
        <Button onClick={close}>{t('cancel')}</Button>
        {stale && available && project === initial.project && (
          <Button
            variant="primary"
            onClick={() => {
              reload()
              refreshLayout({ stamp, project })
              expire(false)
              hit(false)
            }}
          >
            {t('signReplan')}
          </Button>
        )}
        {!stale && (
          <Button variant="primary" disabled={!ready || limit} onClick={insert}>
            {t(count > 1 ? 'signAddMany' : 'signAddOne', { count })}
          </Button>
        )}
      </div>
    </Modal>
  )
}
