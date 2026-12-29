import { useEffect, useState } from 'react'
import { ArrowRight, Scan, Download, FileCode2 } from 'lucide-react'
import { prepareJob, traceFrame, workpieceBounds } from '../preparation'
import { readyForWork } from '../usb/review'
import { useProgramFormat } from '../ProgramInfo'
import type { Preview, Job, Asset } from '../../api/types'
import { api, post, ApiError } from '../../api/http'
import { PreviewSummary, Toolpath } from '../../components/Toolpath'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useApp } from '../../components/context'
import { describe, useLang } from '../../locales'
import type { Design } from './model'
import { projectStock, stockLabel, stockNumber } from './materials'
import { effective, operationName, pwmTarget } from './model'
import { ProgramSource } from '../path/ProgramSource'
import { CutSequence, type CutStep } from './CutSequence'

export type StudioReport = Preview & {
  cutSequence?: CutStep[]
  review: { instance: string; epoch: number; design: string; program: string }
}

export function Review({
  project,
  close,
  framing,
}: {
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
  const level = m.simulation
    ? Math.max(0, Math.min(100, Number(localStorage.getItem('framePreview')) || 0))
    : 0
  const [preview, set] = useState<StudioReport>()
  const [error, fail] = useState<unknown>()
  const [busy, wait] = useState(false)
  const [origin] = useState({ epoch: m.epoch, instance, profile: m.profile, project })
  const [file, store] = useState<Asset>()
  const [cutIndex, choose] = useState(-1)
  const { box } = useProgramFormat()
  const bounds = preview ? workpieceBounds(preview) : null
  const selected = preview?.cutSequence?.[cutIndex]
  const [stock] = useState(() => projectStock(project))
  const [material, setMaterial] = useState(() =>
    stock.length === 1 ? Array.from(stockLabel(stock[0], language)).slice(0, 100).join('') : '',
  )
  const changed =
    !online ||
    !readyForWork(m) ||
    (!m.simulation && !m.usb?.owned) ||
    origin.project !== project ||
    origin.epoch !== m.epoch ||
    origin.instance !== instance ||
    (preview !== undefined &&
      (preview.review.epoch !== m.epoch || preview.review.instance !== instance))
  useEffect(() => {
    const request = new AbortController()
    void api<StudioReport>(
      '/studio/preview',
      'POST',
      origin.project,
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
    if (busy || changed || !preview || (mode === 'frame' && !present)) return
    const { epoch, instance: server } = preview.review
    const stamp = { epoch, instance: server }
    wait(true)
    await action(async () => {
      let asset = file
      if (!asset) {
        const result = await post<{ file: Asset; preview: StudioReport }>('/studio/generate', {
          project,
          material,
          review: preview.review,
        })
        if (
          result.file.hash !== preview.review.program ||
          result.preview.review.design !== preview.review.design
        )
          throw new ApiError('conflict')
        asset = result.file
        store(asset)
        set(result.preview)
      }
      if (mode === 'save') return
      if (asset.hash !== preview.review.program) throw new ApiError('conflict')
      const job = await post<Job>('/jobs', {
        file: asset.id,
        preview: { ...stamp, revision: asset.revision },
      })
      const route = 'jobs/' + job.id
      if (mode === 'queue') {
        close()
        navigate(route, { id: job.id, hash: job.hash, fromStudio: true })
        return
      }
      const checked = await prepareJob(job, stamp, preview)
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
      else control('frame', { job: job.id, name: job.name, approval })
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
        <Notice tone="error" alert>
          {describe(error, t)}
        </Notice>
      ) : preview ? (
        <>
          {changed && <Notice tone="error">{t('changedPreview')}</Notice>}
          <div className="job-review">
            <div className="stack job-drawing">
              <Toolpath
                frame={framing ? level : undefined}
                report={preview}
                profile={origin.profile}
                live={!changed}
                highlight={selected}
                source={file ? { kind: 'files', record: file } : undefined}
              />
              {!framing && preview.cutSequence?.length ? (
                <CutSequence
                  project={origin.project}
                  steps={preview.cutSequence}
                  index={cutIndex}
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
                  {m.simulation && (
                    <small>
                      {t('frameAppearance')}
                      <b>
                        {t('simulation')} · {level} %
                      </b>
                    </small>
                  )}
                  <small>{t('frameSave')}</small>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={present}
                      disabled={changed || busy}
                      onChange={(e) => agree(e.target.checked)}
                    />
                    {t('approveInfo')}
                  </label>
                  <Button
                    variant="primary"
                    disabled={!present || changed || busy}
                    onClick={() => void perform('frame')}
                  >
                    <Scan />
                    {t(busy ? 'loading' : 'frameStudio')}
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
