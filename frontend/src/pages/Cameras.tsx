import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera as CameraIcon,
  Download,
  PenLine,
  Plus,
  RefreshCw,
  Crosshair,
  Scan,
  Trash2,
} from 'lucide-react'
import { api, post } from '../api/http'
import { useApp } from '../components/context'
import { Button, Header, IconButton, Modal, Notice, Panel } from '../components/ui'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import { Review, type Selection } from '../features/cameras/Review'
import { Configure } from '../features/cameras/Configure'
import { Preview } from '../features/cameras/Preview'
import type { Camera, Capture } from '../features/cameras/model'

export default function Cameras() {
  const { t, language, bytes } = useLang()
  const {
    action,
    admin,
    canOperate,
    status: { machine: m, instance, camerasRevision },
    online,
  } = useApp()
  const [items, set] = useState<Camera[]>([])
  const [pictures, show] = useState<Capture[]>([])
  const [test, previewChart] = useState(false)
  const [edit, form] = useState<{ camera?: Camera; sample?: boolean }>()
  const [review, align] = useState<Selection>()
  const pending = useRef(0)
  const [view, open] = useState<Capture>()
  const [key, select] = useState('')
  const [limit, more] = useState(12)
  const [watch, toggle] = useState(true)
  const [aligned, rotate] = useState(false)
  const [loaded, ready] = useState(false)
  const cam = items.find((c) => c.id === key) ?? items[0]
  const reload = useCallback(async () => {
    const request = ++pending.current
    const [rows, images] = await Promise.all([
      api<Camera[]>('/cameras'),
      api<Capture[]>('/captures'),
    ])
    if (pending.current !== request) return
    set(rows)
    show(images)
    ready(true)
  }, [])
  useEffect(() => {
    if (online) void action(reload)
  }, [action, reload, m.job?.id, online, camerasRevision, instance])
  const done = async (row: Camera) => {
    select(row.id)
    rotate(false)
    await reload()
  }
  const known = !!(m.profile.width && m.profile.height)
  const overlay =
    cam?.calibrated && cam.profile === m.profileId && cam.profileRevision === m.revision
  return (
    <>
      <Header title={t('cameras')} subtitle={t('cameraPrivacy')}>
        <IconButton label={t('refresh')} onClick={() => void action(reload)}>
          <RefreshCw />
        </IconButton>
        {admin && (
          <Button variant="primary" disabled={items.length >= 4} onClick={() => form({})}>
            <Plus />
            {t('cameraAdd')}
          </Button>
        )}
      </Header>
      <Notice>{t('cameraSafety')}</Notice>
      {!loaded ? (
        <p>{t('loading')}</p>
      ) : !cam ? (
        <Panel>
          <div className="blank">
            <CameraIcon />
            {t('empty')}
            <p>{t('cameraSmall')}</p>
            <Button onClick={() => previewChart(true)}>{t('chartTry')}</Button>
          </div>
        </Panel>
      ) : (
        <div className="two-col">
          <Panel
            title={cam.name}
            action={
              cam.recording ? (
                <small>{t('cameraRecord')}</small>
              ) : (
                <small>{t('provider.' + cam.provider)}</small>
              )
            }
          >
            {cam.enabled && watch && !review ? (
              <Preview key={cam.id} cam={cam} aligned={aligned && overlay} />
            ) : (
              <div className="blank">
                <CameraIcon />
                {t(cam.enabled ? 'cameraIdle' : 'disabled')}
              </div>
            )}
            <div className="row between">
              <label className="check">
                <input
                  type="checkbox"
                  checked={watch && cam.enabled}
                  disabled={!cam.enabled}
                  onChange={(e) => toggle(e.target.checked)}
                />
                {t('cameraToggle')}
              </label>
              {cam.enabled && canOperate && (
                <Button
                  onClick={() =>
                    void action(async () => {
                      await post('/cameras/' + cam.id + '/snapshot?revision=' + cam.revision)
                      await reload()
                    }, t('saved'))
                  }
                  disabled={!online}
                >
                  <CameraIcon />
                  {t('cameraSnapshot')}
                </Button>
              )}
            </div>
            {overlay && cam.enabled && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={aligned}
                  onChange={(e) => rotate(e.target.checked)}
                />
                {t('cameraAlign')}
              </label>
            )}
            {cam.sizeMismatch && <Notice>{t('error.cameraSize')}</Notice>}
            {cam.calibrated && !overlay && <Notice>{t('error.calibration')}</Notice>}
          </Panel>
          <Panel title={t('cameraChoose')}>
            {items.map((c) => (
              <div key={c.id} className="layer-item">
                <button
                  className="layer-select"
                  aria-pressed={c === cam}
                  onClick={() => {
                    select(c.id)
                    rotate(false)
                  }}
                >
                  <span>
                    <b>{c.name}</b>
                    <small>
                      {t(c.enabled ? 'provider.' + c.provider : 'disabled')}
                      {c.calibrated ? ' · ' + t('cameraCalibrated') : ''}
                    </small>
                  </span>
                </button>
                {admin && (
                  <>
                    <IconButton label={t('cameraEdit')} onClick={() => form({ camera: c })}>
                      <PenLine />
                    </IconButton>
                    <IconButton
                      label={t('delete')}
                      onClick={() => {
                        if (confirm(t('confirmDelete', { name: c.name })))
                          void action(async () => {
                            await api('/cameras/' + c.id + '?revision=' + c.revision, 'DELETE')
                            await reload()
                          })
                      }}
                    >
                      <Trash2 />
                    </IconButton>
                  </>
                )}
              </div>
            ))}
            {admin && cam.enabled && (
              <>
                <div className="row wrap">
                  <Button
                    disabled={!online || !known}
                    onClick={() => align({ cam, purpose: 'corners' })}
                  >
                    <Scan />
                    {t('cameraCalibrate')}
                  </Button>
                  {overlay && (
                    <Button
                      disabled={!online || !known}
                      onClick={() => align({ cam, purpose: 'alignment' })}
                    >
                      <Crosshair />
                      {t('cameraCompare')}
                    </Button>
                  )}
                </div>
                {!known && <Notice>{t('cameraBedSize')}</Notice>}
              </>
            )}
            <p>{t('cameraCheck')}</p>
            <small>{t('cameraLimits')}</small>
          </Panel>
        </div>
      )}
      {pictures.length > 0 && (
        <Panel title={t('cameraHistory')}>
          {pictures.slice(0, limit).map((r, i) => {
            const group = pictures.filter((f) => f.camera === r.camera && f.job === r.job)
            return (
              <div key={r.id} className="list-item wrap">
                <button onClick={() => open(r)} aria-label={t('showCapture')}>
                  <img
                    className="thumbnail"
                    loading="lazy"
                    src={'/api/captures/' + r.id}
                    width={90}
                    height={60}
                    alt=""
                  />
                </button>
                <div className="grow">
                  <button className="link" onClick={() => open(r)}>
                    {t('capture.' + r.kind)} ·{' '}
                    {items.find((c) => c.id === r.camera)?.name ?? r.camera.slice(0, 8)}
                  </button>
                  <small>
                    {stamp(r.created, language)} · {bytes(r.size)}{' '}
                    {r.job && ' · ' + t('job') + ' ' + r.job.slice(0, 8)}
                  </small>
                </div>
                <div className="row small-gap">
                  {r.job && group.length > 1 && pictures[i] === group[0] && !m.job && (
                    <a
                      className="btn"
                      href={'/api/cameras/' + r.camera + '/timelapse/' + r.job}
                      download
                    >
                      {t('cameraGif')}
                    </a>
                  )}
                  <a
                    className="btn ghost icon"
                    aria-label={t('download')}
                    href={'/api/captures/' + r.id}
                    download={r.id + '.jpg'}
                  >
                    <Download />
                  </a>
                  {admin && (
                    <IconButton
                      label={t('delete')}
                      onClick={() => {
                        if (confirm(t('cameraRemove')))
                          void action(async () => {
                            await api('/captures/' + r.id, 'DELETE')
                            await reload()
                          })
                      }}
                    >
                      <Trash2 />
                    </IconButton>
                  )}
                </div>
              </div>
            )
          })}
          {pictures.length > limit && (
            <Button onClick={() => more(limit + 12)}>{t('showMore')}</Button>
          )}
        </Panel>
      )}
      {test && (
        <Modal title={t('cameraChart')} close={() => previewChart(false)}>
          <img className="capture" src="/api/cameras/example" alt={t('chartPreview')} />
          <small>{t('chartHint')}</small>
          <div className="row end">
            <Button onClick={() => previewChart(false)}>{t('close')}</Button>
            {admin && (
              <Button
                variant="primary"
                onClick={() => {
                  previewChart(false)
                  form({ sample: true })
                }}
              >
                {t('chartSetUp')}
              </Button>
            )}
          </div>
        </Modal>
      )}
      {edit && (
        <Configure
          sample={edit.sample}
          cam={edit.camera}
          close={() => form(undefined)}
          done={done}
        />
      )}
      {review && (
        <Review
          {...review}
          current={items.some((c) => c.id === review.cam.id && c.revision === review.cam.revision)}
          close={() => align(undefined)}
          done={done}
        />
      )}
      {view && (
        <Modal
          wide
          title={t('capture.' + view.kind) + ' · ' + stamp(view.created, language)}
          close={() => open(undefined)}
        >
          <img className="capture" src={'/api/captures/' + view.id} alt={t('cameraSnapshot')} />
          <small>SHA-256 · {view.hash}</small>
        </Modal>
      )}
    </>
  )
}
