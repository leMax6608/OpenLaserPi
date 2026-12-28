import { useState, useEffect } from 'react'
import { RefreshCw, Plus, Minus } from 'lucide-react'
import { ApiError, post, request } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Field, IconButton, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { complete, emptyPoint, parseMark, percent, plotted, startPoints } from './alignment'
import type { Draft, Frame, Purpose, Report } from './alignment'
import type { Camera, Corner } from './model'
import Detail from './Detail'
import Offsets from './Offsets'

export interface Selection {
  cam: Camera
  purpose: Purpose
}
interface Props extends Selection {
  close: () => void
  done: (cam: Camera) => Promise<void>
  current: boolean
}

export function Review(props: Props) {
  const {
    status: { machine, instance },
    online,
  } = useApp()
  const { t, language } = useLang()
  const { cam, purpose, close, current } = props
  const [binding] = useState(() => ({
    revision: cam.revision,
    instance,
    profile: machine.profileId,
    profileRevision: machine.revision,
    purpose,
  }))
  const [result, set] = useState<Frame | { error: string }>()
  const [attempt, load] = useState(0)
  const valid =
    current &&
    binding.instance === instance &&
    binding.profile === machine.profileId &&
    binding.profileRevision === machine.revision
  useEffect(() => {
    if (!valid || !online) return
    const ctrl = new AbortController()
    let src = ''
    const timeout = window.setTimeout(() => ctrl.abort(), 22000)
    let ended = false
    const expiry = window.setTimeout(() => set({ error: 'cameraReview' }), 600000)
    void request('/cameras/' + cam.id + '/freeze', 'POST', binding, ctrl.signal)
      .then(async (response) => {
        const image = await response.blob()
        if (ended) return
        const ticket = response.headers.get('X-OpenLaserPi-Review')
        const time = Number(response.headers.get('X-OpenLaserPi-Frame'))
        if (
          !ticket ||
          !(time > 0) ||
          Number(response.headers.get('X-OpenLaserPi-Revision')) !== binding.revision
        )
          throw new ApiError('cameraReview')
        src = URL.createObjectURL(image)
        set({ src, ticket, time })
      })
      .catch((e: unknown) => {
        if (!ended) set({ error: e instanceof ApiError ? e.code : 'cameraFailed' })
      })
      .finally(() => window.clearTimeout(timeout))
    return () => {
      ended = true
      ctrl.abort()
      window.clearTimeout(timeout)
      window.clearTimeout(expiry)
      if (src) URL.revokeObjectURL(src)
    }
  }, [valid, online, binding, cam.id, attempt])
  const error = !valid
    ? 'cameraReview'
    : !online
      ? 'offline'
      : result && 'error' in result
        ? result.error
        : ''
  const still = result && 'ticket' in result ? result : undefined
  const reload = () => {
    if (still && !error && !confirm(t('cameraRenew'))) return
    set(undefined)
    load((n) => n + 1)
  }
  return (
    <Modal
      title={t(purpose === 'alignment' ? 'cameraCompare' : 'cameraCalibrate') + ' · ' + cam.name}
      close={close}
      wide
    >
      {error ? (
        <>
          <Notice tone="error" alert>
            {t('error.' + error)}
          </Notice>
          <div className="row end">
            {valid && online && <Button onClick={reload}>{t('retry')}</Button>}
            <Button onClick={close}>{t('cancel')}</Button>
          </div>
        </>
      ) : still && machine.profile.width && machine.profile.height ? (
        <>
          <div className="row between wrap">
            <small>
              {t('cameraFrozen', {
                time: new Date(still.time * 1000).toLocaleTimeString(language),
              })}
            </small>
            <Button variant="ghost" onClick={reload}>
              <RefreshCw />
              {t('cameraReplace')}
            </Button>
          </div>
          <Points
            key={still.ticket}
            {...props}
            still={still}
            w={machine.profile.width}
            h={machine.profile.height}
          />
        </>
      ) : (
        <p role="status">{t('cameraWait')}</p>
      )}
    </Modal>
  )
}

const labels = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
const fields = { x: 'cameraRefX', y: 'cameraRefY', u: 'cameraU', v: 'cameraV' }

function Points({
  cam,
  purpose,
  close,
  done,
  still,
  w,
  h,
}: Props & { still: Frame; w: number; h: number }) {
  const { t, language, decimal } = useLang()
  const { action } = useApp()
  const [draft, set] = useState(() => startPoints(cam, purpose, w, h, language))
  const [index, select] = useState(0)
  const [pixels, size] = useState<Corner>([0, 0])
  const [result, display] = useState<Report>()
  const [busy, wait] = useState(false)
  const measure = purpose === 'alignment'
  const chart = cam.provider === 'chart'
  const marks = draft.map((p) => parseMark(p, w, h))
  const count = marks.filter((p) => complete(p, measure)).length
  const bad = marks.findIndex((p) => !complete(p, measure))
  const valid = bad === -1
  const update = (patch: Partial<Draft>) => {
    set(draft.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  }
  const submit = async () => {
    if (!valid || busy) return
    wait(true)
    await action(
      async () => {
        const base = '/cameras/' + cam.id
        const ticket = still.ticket
        if (measure) {
          display(await post<Report>(base + '/alignment', { ticket, marks }))
        } else {
          const row = await post<Camera>(base + '/calibrate', {
            ticket,
            corners: marks.map((p) => [p.u, p.v]),
          })
          await done(row)
          close()
        }
      },
      measure ? undefined : t('saved'),
    )
    wait(false)
  }
  if (result) return <Offsets result={result} back={() => display(undefined)} close={close} />
  const numeric = (key: keyof Draft) => {
    const value = draft[index][key]
    const invalid = value.length > 0 && !Number.isFinite(marks[index][key])
    return (
      <Field
        label={t(fields[key])}
        help={
          invalid
            ? t('error.invalid') + ' 0 – ' + decimal(key === 'x' ? w : key === 'y' ? h : 100)
            : undefined
        }
      >
        <input
          required
          inputMode="decimal"
          value={value}
          aria-label={t(fields[key])}
          aria-invalid={invalid}
          onChange={(e) => update({ [key]: e.target.value })}
        />
      </Field>
    )
  }
  return (
    <div className="stack camera-review">
      <p>{t(measure ? (chart ? 'cameraChartHelp' : 'cameraMarksHelp') : 'cameraClick')}</p>
      <div className="observation-grid">
        <div
          className={'calibration' + (measure ? ' flat' : '')}
          style={
            measure
              ? { aspectRatio: String(w / h), width: 'min(100%, ' + (w / h) * 35 + 'dvh)' }
              : undefined
          }
          onClick={(e) => {
            if (busy) return
            const box = e.currentTarget.getBoundingClientRect()
            update({
              u: percent((e.clientX - box.left) / box.width, language),
              v: percent((e.clientY - box.top) / box.height, language),
            })
            if (!measure || complete({ ...marks[index], u: 0, v: 0 }, true))
              select((index + 1) % draft.length)
          }}
        >
          <img
            alt={cam.name}
            src={still.src}
            draggable={false}
            onLoad={(e) => size([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])}
          />
          {!measure && valid && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polygon
                points={marks.map(({ u, v }) => [100 * u, 100 * v].join(',')).join(' ')}
                stroke="var(--focus)"
                vectorEffect="non-scaling-stroke"
                strokeWidth="2"
                fill="none"
              />
            </svg>
          )}
          {marks.map(
            ({ u, v }, i) =>
              plotted(marks[i]) && (
                <span
                  key={i}
                  aria-hidden="true"
                  className={'registration' + (i === index ? ' chosen' : '')}
                  style={{ left: 100 * u + '%', top: 100 * v + '%' }}
                >
                  <b style={{ left: u > 0.88 ? -17 : 13, top: v < 0.09 ? 10 : -14 }}>{i + 1}</b>
                </span>
              ),
          )}
        </div>
        <Detail
          point={marks[index]}
          pixels={pixels}
          update={update}
          src={still.src}
          disabled={busy}
        />
      </div>
      <div className="row between wrap">
        <div className="row grow">
          <select
            aria-label={t(measure ? 'cameraMark' : 'cameraCorner')}
            disabled={busy}
            value={index}
            onChange={(e) => select(+e.target.value)}
          >
            {marks.map((m, i) => (
              <option key={i} value={i}>
                {measure ? t('cameraMark') + ' ' + (i + 1) : i + 1 + ' · ' + t(labels[i])}
                {!complete(m, measure) ? ' · ' + t('cameraPointIncomplete') : ''}
              </option>
            ))}
          </select>
          {measure && (
            <>
              <IconButton
                label={t('cameraAddMark')}
                disabled={busy || draft.length >= 12}
                onClick={() => {
                  set([...draft, emptyPoint])
                  select(draft.length)
                }}
              >
                <Plus />
              </IconButton>
              <IconButton
                label={t('cameraRemoveMark')}
                disabled={busy || draft.length <= 3}
                onClick={() => {
                  set(draft.filter((_, i) => i !== index))
                  select(Math.max(0, index - 1))
                }}
              >
                <Minus />
              </IconButton>
            </>
          )}
        </div>
        <small role="status">{t('cameraPointCount', { count, total: draft.length })}</small>
      </div>
      <fieldset disabled={busy} className={'check-coordinates' + (measure ? ' four' : '')}>
        {measure && numeric('x')}
        {measure && numeric('y')}
        {numeric('u')}
        {numeric('v')}
      </fieldset>
      <small>{t(measure ? 'cameraReferenceHelp' : 'cameraCheck')}</small>
      <div className="row end wrap">
        <Button onClick={close} disabled={busy}>
          {t('cancel')}
        </Button>
        <Button variant="primary" disabled={!valid || busy} onClick={() => void submit()}>
          {t(measure ? 'cameraMeasure' : 'save')}
        </Button>
      </div>
    </div>
  )
}
