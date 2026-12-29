import { useEffect, useState } from 'react'
import { ArrowRight, Download, FileCode2 } from 'lucide-react'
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

export function Review({ project, close }: { project: Design; close: () => void }) {
  const { t, language } = useLang()
  const {
    action,
    navigate,
    status: { machine: m, instance },
    online,
  } = useApp()
  const [preview, set] = useState<StudioReport>()
  const [error, fail] = useState<unknown>()
  const [busy, wait] = useState(false)
  const [origin] = useState({ epoch: m.epoch, instance, profile: m.profile, project })
  const [file, store] = useState<Asset>()
  const [cutIndex, choose] = useState(-1)
  const selected = preview?.cutSequence?.[cutIndex]
  const [stock] = useState(() => projectStock(project))
  const [material, setMaterial] = useState(() =>
    stock.length === 1 ? Array.from(stockLabel(stock[0], language)).slice(0, 100).join('') : '',
  )
  const changed =
    !online ||
    !m.connected ||
    m.state !== 'idle' ||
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
  async function perform() {
    if (busy || changed || !preview) return
    const { epoch, instance: server } = preview.review
    wait(true)
    await action(async () => {
      if (file) {
        const job = await post<Job>('/jobs', {
          file: file.id,
          preview: { epoch, instance: server, revision: file.revision },
        })
        close()
        navigate('jobs/' + job.id)
      } else {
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
        set(result.preview)
        store(result.file)
      }
    })
    wait(false)
  }
  return (
    <Modal title={t('review') + ' · ' + project.name} close={close} wide>
      {error ? (
        <Notice tone="error" alert>
          {describe(error, t)}
        </Notice>
      ) : preview ? (
        <>
          {changed && <Notice tone="error">{t('changedPreview')}</Notice>}
          <Toolpath
            report={preview}
            profile={origin.profile}
            live={!changed}
            highlight={selected}
            source={file ? { kind: 'files', record: file } : undefined}
          />
          {preview.cutSequence?.length ? (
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
          <PreviewSummary report={preview} profile={origin.profile} />
          <h3>{t('effective')}</h3>
          {preview.maxPower === 0 && <Notice>{t('noOutput')}</Notice>}
          <div className="settings-review">
            {origin.project.layers
              .filter((layer) => layer.visible)
              .map((layer) => (
                <div key={layer.id} className="stack small-gap">
                  <b>
                    {layer.name}
                    {layer.process === 'cut' && layer.insideFirst ? ' · ' + t('insideFirst') : ''}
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
          {!file && (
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
          <div className="row end">
            <Button onClick={close}>{t('close')}</Button>
            {file && <ProgramSource source={{ kind: 'files', record: file }} />}
            {file && (
              <a className="btn" href={'/api/files/' + file.id + '/download'} download>
                <Download />
                {t('download')}
              </a>
            )}
            <Button variant="primary" disabled={busy || changed} onClick={() => void perform()}>
              {file ? (
                <>
                  {t('addQueue')}
                  <ArrowRight />
                </>
              ) : (
                <>
                  <FileCode2 />
                  {t('saveFile')}
                </>
              )}
            </Button>
          </div>
        </>
      ) : (
        <p>{t('loading')}</p>
      )}
    </Modal>
  )
}
