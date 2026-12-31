import { ErrorHelp } from '../../components/ErrorHelp'
import { frameBrightness } from '../../utils/preferences'
import { useEffect, useState } from 'react'
import { useReviewWindow } from '../useReviewWindow'
import { ArrowRight, Scan, Download, FileCode2, RefreshCw } from 'lucide-react'
import { prepareJob, traceFrame, workpieceBounds } from '../preparation'
import { readyForWork } from '../usb/review'
import { useProgramFormat } from '../ProgramInfo'
import type { Asset } from '../../api/types'
import { ApiError, post } from '../../api/http'
import { PreviewSummary, Toolpath } from '../../components/Toolpath'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useApp } from '../../components/context'
import { describe, useLang } from '../../locales'
import type { Design } from './model'
import { projectStock, stockLabel, stockNumber } from './materials'
import { effective, operationName, pwmTarget } from './model'
import { ProgramSource } from '../path/ProgramSource'
import { CutSequence } from './CutSequence'

import {
  defaultMaterial,
  inspectDesign,
  queueProgram,
  saveProgram,
  type StudioReport,
  type SavedSource,
} from './job'

export function Review({
  project,
  close,
  framing,
  saved,
}: {
  saved?: SavedSource
  project: Design
  close: () => void
  framing: boolean
}) {
  const { t, language, number } = useLang()
  const {
    action,
    navigate,
    control,
    status: { machine: m, instance },
    online,
  } = useApp()
  const [present, agree] = useState(false)
  const snapshot = () => ({
    epoch: m.epoch,
    instance,
    profile: m.profile,
    revision: m.revision,
    profileId: m.profileId,
    simulation: m.simulation,
    project,
  })
  const [origin, renew] = useState(snapshot)
  const [invalidated, markStale] = useState(false)
  const level = origin.simulation ? frameBrightness() : 0
  const [preview, set] = useState<StudioReport>()
  const [error, fail] = useState<unknown>()
  const [busy, wait] = useState(false)
  const [file, store] = useState<Asset>()
  const [cutIndex, choose] = useState(-1)
  const { box } = useProgramFormat()
  const bounds = preview ? workpieceBounds(preview) : null
  const selected = preview?.cutSequence?.[cutIndex]
  const [stock] = useState(() => projectStock(project))
  const [material, setMaterial] = useState(() => defaultMaterial(project, language))
  const beginReview = useReviewWindow(agree)
  const sameTarget =
    origin.project === project &&
    origin.instance === instance &&
    origin.profileId === m.profileId &&
    origin.revision === m.revision &&
    origin.simulation === m.simulation
  const ready = online && readyForWork(m) && !m.job && !m.fault && (m.simulation || !!m.usb?.owned)
  const changed =
    invalidated ||
    !ready ||
    !sameTarget ||
    origin.epoch !== m.epoch ||
    (preview !== undefined &&
      (preview.review.epoch !== m.epoch || preview.review.instance !== instance))
  // Losing live state invalidates this review even when the connection comes
  // back with the same epoch. Recalculation never queues a program or moves.
  useEffect(() => {
    if (changed) {
      agree(false)
      markStale(true)
    }
  }, [changed])
  function recalculate() {
    if (busy || !ready || !sameTarget || document.visibilityState !== 'visible') return
    agree(false)
    store(undefined)
    choose(-1)
    set(undefined)
    fail(undefined)
    markStale(false)
    renew(snapshot())
  }
  const retryable =
    !error ||
    (error instanceof ApiError &&
      (error.status === 0 || error.status === 409 || error.status === 429 || error.status >= 500))
  const recovery = (
    <Notice tone="error" alert>
      <span>{error ? describe(error, t) : t('changedPreview')}</span>
      <ErrorHelp error={error} fallback="guideOrigins" />{' '}
      {sameTarget &&
        retryable &&
        (ready ? (
          <button type="button" className="link" disabled={busy} onClick={recalculate}>
            <RefreshCw /> {t('recheckPreview')}
          </button>
        ) : (
          <span>
            {t(
              !online
                ? 'offline'
                : !m.simulation && !m.usb?.owned
                  ? 'error.usbOwner'
                  : 'studioNeedsIdle',
            )}
          </span>
        ))}
      {file && <div>{t('keepEarlierProgram', { name: file.name })}</div>}
      {(!sameTarget || !retryable) && (
        <button type="button" className="link" disabled={busy} onClick={close}>
          {t('editDrawing')}
        </button>
      )}
    </Notice>
  )
  useEffect(() => {
    const request = new AbortController()
    void inspectDesign(
      origin.project,
      origin,
      AbortSignal.any([request.signal, AbortSignal.timeout(60000)]),
    )
      .then((report) => {
        if (!request.signal.aborted) set(report)
      })
      .catch((e) => {
        if (!request.signal.aborted) fail(e)
      })
    return () => {
      request.abort()
    }
  }, [origin])
  async function perform(mode: 'save' | 'queue' | 'prepare' | 'frame') {
    if (busy || changed || !preview || (mode === 'frame' && m.simulation && !present)) return
    const { epoch, instance: server } = preview.review
    const stamp = { epoch, instance: server }
    const current = beginReview()
    if (!current()) return
    const reuse = mode === 'prepare' || mode === 'frame'
    wait(true)
    await action(async () => {
      let asset = file
      if (!asset) {
        const result = await saveProgram(project, material, preview, reuse, saved)
        if (!current()) return
        asset = result.file
        store(asset)
        set(result.preview)
      }
      if (mode === 'save') return
      if (!current()) return
      const job = await queueProgram(asset, preview, reuse)
      if (!current()) return
      const route = 'jobs/' + job.id
      if (mode === 'queue') {
        close()
        navigate(route, { id: job.id, hash: job.hash, fromStudio: true })
        return
      }
      const checked = await prepareJob(job, stamp, preview)
      if (!current()) return
      close()
      if (mode !== 'frame' || !checked.proof) {
        navigate(route, { ...checked, fromStudio: true })
        return
      }
      const approval = checked.proof.approval
      navigate(route, {
        id: job.id,
        hash: job.hash,
        fromStudio: true,
        frame: traceFrame(checked.proof, job.hash),
      })
      if (m.simulation) await post('/jobs/' + job.id + '/frame', { approval, present: true })
      else control('frame', { job: job.id, hash: job.hash, approval })
    })
    wait(false)
  }
  return (
    <Modal
      title={t(framing ? 'frameStudio' : 'review') + ' · ' + project.name}
      close={close}
      wide
      requireAction={busy}
    >
      {error ? (
        recovery
      ) : preview ? (
        <>
          {changed && recovery}
          <div className="job-review">
            <div className="stack job-drawing">
              <Toolpath
                frame={framing ? level : undefined}
                report={preview}
                profile={origin.profile}
                live={!changed}
                highlight={selected}
                sequence={framing ? undefined : preview.cutSequence}
                source={file ? { kind: 'files', record: file } : undefined}
              />
              {!framing && preview.cutSequence?.length ? (
                <CutSequence
                  project={origin.project}
                  steps={preview.cutSequence}
                  index={cutIndex}
                  disabled={changed || busy}
                  choose={choose}
                  sampled={
                    !!selected &&
                    preview.sampled &&
                    !preview.segments.some(
                      (segment) => segment[6] >= selected.first && segment[6] <= selected.last,
                    )
                  }
                />
              ) : null}
            </div>
            <div className="stack job-options">
              {origin.project.sheet && (
                <small className="review-sheet">
                  {t('placeStock')} · {stockNumber(origin.project.sheet.width, language)} ×{' '}
                  {stockNumber(origin.project.sheet.height, language)} mm · {t('placeMargin')}{' '}
                  {stockNumber(origin.project.sheet.margin, language)} mm
                </small>
              )}
              {framing && bounds ? (
                <>
                  <div className="frame-bounds">
                    <small>{t('bounds')}</small>
                    <strong>
                      {number(bounds[2] - bounds[0])} × {number(bounds[3] - bounds[1])} mm
                    </strong>
                    <small>{t('framePosition')}</small>
                    <span>{box(bounds)} mm</span>
                  </div>
                  <strong className="frame-power">{t('frameOff')}</strong>
                  <p>{t('framePathHelp')}</p>
                  {origin.simulation && (
                    <small>
                      {t('frameAppearance')}
                      <b>
                        {t('simulation')} · {level} %
                      </b>
                    </small>
                  )}
                  <small>{t('frameSave')}</small>
                  {origin.simulation ? (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={!changed && present}
                        disabled={changed || busy}
                        onChange={(e) => agree(e.target.checked)}
                      />
                      {t('approveInfo')}
                    </label>
                  ) : (
                    <small>{t('reviewLocalNext')}</small>
                  )}
                  <Button
                    variant="primary"
                    disabled={(origin.simulation && !present) || changed || busy}
                    onClick={() => void perform('frame')}
                  >
                    <Scan />
                    {t(busy ? 'loading' : origin.simulation ? 'frameStudio' : 'reviewFrame')}
                  </Button>
                </>
              ) : (
                <>
                  <PreviewSummary report={preview} profile={origin.profile} concise />
                  <h3>{t('effective')}</h3>
                  {preview.maxPower === 0 && <Notice>{t('noOutput')}</Notice>}
                  <div className="settings-review">
                    {origin.project.layers
                      .filter((layer) => layer.visible)
                      .map((layer) => (
                        <div key={layer.id} className="stack small-gap">
                          <b>
                            {layer.name}
                            {layer.process === 'cut' && layer.insideFirst
                              ? ' · ' + t('insideFirst')
                              : ''}
                          </b>
                          {origin.project.objects
                            .filter((o) => o.layer === layer.id)
                            .map((o) => {
                              const settings = effective(o, layer)
                              return (
                                <div key={o.id} className="row between">
                                  <span>
                                    {o.name} · {t(operationName(settings.operation))}
                                    {o.override ? ' · ' + t('override') : ''}
                                    {settings.stock && (
                                      <small>{stockLabel(settings.stock, language)}</small>
                                    )}
                                  </span>
                                  <span>
                                    {stockNumber(settings.speed, language)} {settings.unit} ·{' '}
                                    {stockNumber(settings.power, language)}% · {settings.passes}×{' '}
                                    {settings.air ? ' · ' + t('air') : ''}
                                    {['raster', 'fill'].includes(settings.operation)
                                      ? ' · ' + stockNumber(settings.interval, language) + ' mm'
                                      : ''}
                                    <small>
                                      {t('transferOutput')} · S
                                      {pwmTarget(settings.power, origin.profile.maxPower) ?? '—'} /{' '}
                                      {origin.profile.maxPower ?? '—'}
                                      {settings.power === 0 ? ' · ' + t('outputZero') : ''}
                                    </small>
                                  </span>
                                </div>
                              )
                            })}
                        </div>
                      ))}
                  </div>
                  {stock.length > 1 && <Notice>{t('stockMulti')}</Notice>}
                  {!framing && !file && (
                    <Field label={t('material') + ' (' + t('optional') + ')'}>
                      <input
                        disabled={busy || changed}
                        maxLength={100}
                        value={material}
                        onChange={(e) => setMaterial(e.target.value)}
                      />
                    </Field>
                  )}
                  {file && (
                    <Notice tone="ok">
                      {t('generated')} · {file.name}
                    </Notice>
                  )}
                  <small>{t('prepareHint')}</small>
                </>
              )}
            </div>
          </div>
          {!framing && (
            <div className="row job-actions">
              {file && <ProgramSource source={{ kind: 'files', record: file }} />}
              {file && (
                <a className="btn" href={'/api/files/' + file.id + '/download'} download>
                  <Download />
                  {t('download')}
                </a>
              )}
              <Button
                disabled={busy || changed}
                onClick={() => void perform(file ? 'queue' : 'save')}
              >
                {file ? (
                  t('addQueue')
                ) : (
                  <>
                    <FileCode2 />
                    {t('saveFile')}
                  </>
                )}
              </Button>
              <Button
                variant="primary"
                disabled={busy || changed}
                onClick={() => void perform('prepare')}
              >
                {t(busy ? 'loading' : 'prepareJob')}
                <ArrowRight />
              </Button>
            </div>
          )}
        </>
      ) : (
        <p>{t('loading')}</p>
      )}
    </Modal>
  )
}
