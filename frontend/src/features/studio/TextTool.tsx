import { useEffect, useRef, useState } from 'react'
import { Tag } from 'lucide-react'
import { api, ApiError } from '../../api/http'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { effective, operationName, type Design, type Layer, type Shape } from './model'
import { stockLabel, stockNumber } from './materials'
import {
  letterProject,
  needsTextLayer,
  textBox,
  vectorProcess,
  type Family,
  type LetterBox,
  type Outline,
} from './lettering'
import type { WorkArea } from './workArea'

interface Props {
  project: Design
  layer: Layer
  area: WorkArea
  editing?: Shape
  blank?: Shape
  initial?: string
  sign?: (text: string) => void
  close: () => void
  apply: (result: { project: Design; object: Shape }) => void
}

function Preview({
  box,
  outline,
  blank,
  editing,
}: {
  box: LetterBox
  outline: Outline
  blank?: Shape
  editing?: Shape
}) {
  const { t } = useLang()
  const ref = blank ?? box
  const rad = (box.rotation * Math.PI) / 180
  const width = Math.abs(Math.cos(rad)) * ref.width + Math.abs(Math.sin(rad)) * ref.height
  const height = Math.abs(Math.cos(rad)) * ref.height + Math.abs(Math.sin(rad)) * ref.width
  const frame = [-0.53 * width, -0.53 * height, 1.06 * width, 1.06 * height].join(' ')
  const d = outline.paths
    .map(
      (path) =>
        'M' +
        path
          .map(([u, v]) =>
            [
              box.width * (u - 0.5) * (editing?.mirrorX ? -1 : 1),
              box.height * (0.5 - v) * (editing?.mirrorY ? -1 : 1),
            ].join(' '),
          )
          .join('L'),
    )
    .join(' ')
  return (
    <svg className="text-drawing" viewBox={frame} role="img" aria-label={t('textProof')}>
      <g transform={'rotate(' + -box.rotation + ')'} stroke="currentColor" fill="none">
        {blank?.kind === 'rect' && (
          <rect
            x={-blank.width / 2}
            y={-blank.height / 2}
            width={blank.width}
            height={blank.height}
            vectorEffect="non-scaling-stroke"
          />
        )}
        {blank?.kind === 'ellipse' && (
          <ellipse rx={blank.width / 2} ry={blank.height / 2} vectorEffect="non-scaling-stroke" />
        )}
        <path d={d} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

type Result = { value: string; data?: Outline; error?: unknown }

export function TextTool({
  project,
  layer,
  area,
  editing,
  blank,
  apply,
  close,
  initial,
  sign,
}: Props) {
  const { t, language } = useLang()
  const [value, setValue] = useState(editing?.text ?? initial ?? '')
  const [family, choose] = useState<Family>('engrave')
  const [fit, center] = useState(Boolean(blank || editing))
  const [result, display] = useState<Result>()
  const [attempt, retry] = useState(0)
  const unchanged = !!editing && editing.text === value
  const [submitting, wait] = useState(false)
  const pending = useRef<{
    value: string
    controller: AbortController
    result: Promise<Result>
  } | null>(null)
  const target = fit ? (editing ?? blank) : undefined
  const separate = !editing && needsTextLayer(layer, family, target)
  const tooMany = separate && project.layers.length >= 64
  const current = result?.value === value ? result : undefined
  const settings = editing ? effective(editing, layer) : vectorProcess(layer, family)
  const format = (n: number) => stockNumber(n, language)

  // The submit button and the debounced proof share a single request. Keep
  // only the current outline and cancel work that has lost its input.
  function read(text: string) {
    if (pending.current?.value === text) return pending.current
    pending.current?.controller.abort()
    const controller = new AbortController()
    const result: Promise<Result> = api<Outline>(
      '/studio/text',
      'POST',
      { text },
      AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
    )
      .then((data) => ({ value: text, data }))
      .catch((error: unknown) => ({ value: text, error }))
    return (pending.current = { value: text, controller, result })
  }
  useEffect(() => {
    if (!value.trim()) return
    const timer = window.setTimeout(() => {
      const request = read(value)
      void request.result.then((next) => {
        if (!request.controller.signal.aborted) display(next)
      })
    }, 240)
    return () => {
      window.clearTimeout(timer)
      pending.current?.controller.abort()
      pending.current = null
    }
  }, [value, attempt])
  function layout(outline: Outline) {
    return textBox(area, outline.ratio, project.objects.length, target, editing)
  }
  const box = current?.data && layout(current.data)
  async function submit() {
    if (submitting || !value.trim() || tooMany || unchanged) return
    wait(true)
    const request = read(value)
    const next = await request.result
    if (request.controller.signal.aborted) return
    wait(false)
    display(next)
    if (!next.data) return
    const geometry = layout(next.data)
    if (!geometry) return
    const title = t('text') + ' ' + (1 + project.objects.filter((o) => o.kind === 'text').length)
    const changed = letterProject(
      project,
      layer,
      family,
      geometry,
      value,
      next.data.paths,
      title,
      target,
      editing,
    )
    if (changed) apply(changed)
  }
  return (
    <Modal title={t(editing ? 'editText' : 'addText')} close={close}>
      <form
        className="stack text-tool"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label={t('text')}>
          <input
            autoFocus
            required
            value={value}
            readOnly={submitting}
            maxLength={120}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        {sign && !editing && !blank && (
          <Button onClick={() => sign(value)} disabled={submitting}>
            <Tag />
            {t('signEntry')}
          </Button>
        )}
        {!editing && (
          <div className="switch laser-mode" role="group" aria-label={t('textOperation')}>
            {(['engrave', 'cut'] as const).map((mode) => (
              <button
                type="button"
                className={mode + '-text'}
                key={mode}
                disabled={submitting}
                aria-pressed={family === mode}
                onClick={() => choose(mode)}
              >
                <i className={mode} />
                {t(mode)}
              </button>
            ))}
          </div>
        )}
        {(editing || blank) && (
          <label className="check">
            <input
              type="checkbox"
              checked={fit}
              disabled={submitting}
              onChange={(e) => center(e.target.checked)}
            />
            {editing ? t('textWithin') : t('textFit', { shape: blank!.name })}
          </label>
        )}
        <div className="text-sample" aria-busy={!!value.trim() && !current}>
          {current?.error ? (
            <Notice tone="error" alert>
              {describe(current.error, t)}
              {current.error instanceof ApiError && current.error.code !== 'font' && (
                <Button
                  onClick={() => {
                    display(undefined)
                    retry((n) => n + 1)
                  }}
                >
                  {t('retry')}
                </Button>
              )}
            </Notice>
          ) : current?.data ? (
            box ? (
              <>
                <Preview
                  box={box}
                  outline={current.data}
                  blank={fit && !editing ? blank : undefined}
                  editing={editing}
                />
                <small>
                  {format(box.width)} × {format(box.height)} mm · {format(box.rotation)}°
                </small>
              </>
            ) : (
              <Notice tone="error" alert>
                {t('textFitFailed')}
              </Notice>
            )
          ) : (
            <small>{t(value.trim() ? 'loading' : 'fontHint')}</small>
          )}
        </div>
        <div className="text-settings">
          <b>
            {t(operationName(settings.operation))}
            {settings.stock ? ' · ' + stockLabel(settings.stock, language) : ''}
          </b>
          <span>
            {format(settings.speed)} {settings.unit} · {format(settings.power)} % ·{' '}
            {settings.passes}×{settings.air ? ' · ' + t('air') : ''}
          </span>
          {!editing && (
            <small>
              {t(
                separate
                  ? family === 'cut' && layer.process !== 'cut'
                    ? 'textAfter'
                    : 'textBefore'
                  : 'textInLayer',
                { layer: layer.name },
              )}
            </small>
          )}
        </div>
        {tooMany && <Notice tone="error">{t('error.limit')}</Notice>}
        <div className="row end">
          <Button onClick={close}>{t('cancel')}</Button>
          <Button
            disabled={
              submitting ||
              unchanged ||
              tooMany ||
              !value.trim() ||
              !!current?.error ||
              !!(current?.data && !box)
            }
            type="submit"
            variant="primary"
          >
            {t(submitting ? 'loading' : 'apply')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
