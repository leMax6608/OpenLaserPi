import { useEffect, useState } from 'react'
import { ArrowRight, Download, FileCode2 } from 'lucide-react'
import type { Preview, Job, Asset } from '../../api/types'
import { post } from '../../api/http'
import { PreviewSummary, Toolpath } from '../../components/Toolpath'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useApp } from '../../components/context'
import { describe, useLang } from '../../locales'
import type { Design } from './model'
import { effective, operationName } from './model'

export function Review({ project, close }: { project: Design; close: () => void }) {
  const { t } = useLang()
  const {
    action,
    navigate,
    status: { machine: m },
    online,
  } = useApp()
  const [preview, set] = useState<Preview>()
  const [error, fail] = useState<unknown>()
  const [busy, wait] = useState(false)
  const [epoch] = useState(m.epoch)
  const [file, store] = useState<Asset>()
  const [material, setMaterial] = useState('')
  const changed = !online || epoch !== m.epoch
  useEffect(() => {
    let alive = true
    void post<Preview>('/studio/preview', project)
      .then((report) => {
        if (alive) set(report)
      })
      .catch((e) => {
        if (alive) fail(e)
      })
    return () => {
      alive = false
    }
  }, [project])
  async function perform() {
    if (busy) return
    wait(true)
    await action(async () => {
      if (file) {
        const job = await post<Job>('/jobs', { file: file.id })
        close()
        navigate('jobs/' + job.id)
      } else {
        const result = await post<{ file: Asset; preview: Preview }>('/studio/generate', {
          project,
          material,
        })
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
          <Toolpath report={preview} profile={m.profile} />
          <PreviewSummary report={preview} profile={m.profile} />
          <h3>{t('effective')}</h3>
          {preview.maxPower === 0 && <Notice>{t('noOutput')}</Notice>}
          <div className="settings-review">
            {project.layers
              .filter((layer) => layer.visible)
              .map((layer) => (
                <div key={layer.id} className="stack small-gap">
                  <b>{layer.name}</b>
                  {project.objects
                    .filter((o) => o.layer === layer.id)
                    .map((o) => {
                      const settings = effective(o, layer)
                      return (
                        <div key={o.id} className="row between">
                          <span>
                            {o.name} · {t(operationName(settings.operation))}
                            {o.override ? ' · ' + t('override') : ''}
                          </span>
                          <span>
                            {settings.speed} {settings.unit} · {settings.power}% · {settings.passes}
                            × {settings.air ? ' · ' + t('air') : ''}
                            {['raster', 'fill'].includes(settings.operation)
                              ? ' · ' + settings.interval + ' mm'
                              : ''}
                          </span>
                        </div>
                      )
                    })}
                </div>
              ))}
          </div>
          {!file && (
            <Field label={t('material') + ' (' + t('optional') + ')'}>
              <input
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
