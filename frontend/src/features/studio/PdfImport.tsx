import { useEffect, useRef, useState } from 'react'
import { describe, useLang } from '../../locales'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { renderPage, type ConversionStage, type RasterPage } from './pdf'
import { artworkName, round, type Imported } from './model'

function Preview({ data }: { data: RasterPage }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { t } = useLang()
  const { cols, rows, pixels } = data.image
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const gray = atob(pixels)
    const raw = ctx.createImageData(cols, rows)
    for (let i = 0; i < gray.length; i++) {
      raw.data.fill(gray.charCodeAt(i), 4 * i, 4 * i + 3)
      raw.data[4 * i + 3] = 255
    }
    ctx.putImageData(raw, 0, 0)
  }, [pixels, cols, rows])
  return (
    <canvas
      className="pdf-preview"
      ref={ref}
      width={cols}
      height={rows}
      role="img"
      aria-label={t('pdfPreview')}
    />
  )
}

export function PdfImport({
  file,
  close,
  add,
}: {
  file: File
  close: () => void
  add: (data: Imported, name: string, interval: number) => void
}) {
  const { t } = useLang()
  const [page, select] = useState(1)
  const [resolution, size] = useState(768)
  const [output, setOutput] = useState<{ value: RasterPage; page: number; resolution: number }>()
  const [stage, progress] = useState<ConversionStage>('reader')
  const [issue, fail] = useState<unknown>()
  const current =
    output?.page === page && output.resolution === resolution ? output.value : undefined
  useEffect(() => {
    const abort = new AbortController()
    void renderPage(file, page, resolution, abort.signal, (next) => {
      if (!abort.signal.aborted) progress(next)
    })
      .then((result) => {
        if (!abort.signal.aborted) setOutput({ value: result, page, resolution })
      })
      .catch((error) => {
        if (!abort.signal.aborted) fail(error)
      })
    return () => abort.abort()
  }, [file, page, resolution])
  const interval = current
    ? Math.max(0.25, Math.ceil(Math.max(current.width, current.height) / 4) / 100)
    : 0
  return (
    <Modal title={t('pdfTitle')} close={close} wide>
      <div className="stack">
        <p>{t('pdfInfo')}</p>
        <div className="row">
          <Field label={t('pdfPage')}>
            <select
              value={page}
              disabled={!output}
              onChange={(e) => {
                select(+e.target.value)
                fail(undefined)
                progress('reader')
              }}
            >
              {Array.from({ length: output?.value.pages ?? 1 }, (_, i) => (
                <option key={i + 1}>{i + 1}</option>
              ))}
            </select>
          </Field>
          <Field label={t('pdfPixels')}>
            <select
              value={resolution}
              onChange={(e) => {
                size(+e.target.value)
                fail(undefined)
                progress('reader')
              }}
            >
              {[256, 512, 768, 1000].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
        </div>
        {issue ? (
          <Notice alert tone="error">
            {describe(issue, t)}
          </Notice>
        ) : current ? (
          <>
            <Preview data={current} />
            <div className="row between">
              <b>
                {round(current.width)} × {round(current.height)} mm
              </b>
              <span>
                {current.image.cols} × {current.image.rows} px
              </span>
              <span>
                {t('interval')} · {interval} mm
              </span>
            </div>
            <Notice>{t('pdfVerify')}</Notice>
            {interval > 10 && <Notice tone="error">{t('error.bounds')}</Notice>}
          </>
        ) : (
          <p role="status">{t(stage === 'rendering' ? 'pdfLoading' : 'pdfStage.' + stage)}</p>
        )}
        <div className="row end">
          <Button onClick={close}>{t('cancel')}</Button>
          <Button
            disabled={!current || interval > 10}
            variant="primary"
            onClick={() => {
              if (current)
                add(
                  {
                    kind: 'image',
                    width: round(current.width),
                    height: round(current.height),
                    image: current.image,
                  },
                  artworkName(file.name, 78) + ' · ' + t('pdfPage') + ' ' + page,
                  interval,
                )
            }}
          >
            {t('pdfAdd')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
