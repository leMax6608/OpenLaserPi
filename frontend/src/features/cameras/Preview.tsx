import { useState, useEffect } from 'react'
import { Camera as CameraIcon } from 'lucide-react'
import { useLang } from '../../locales'
import { useApp } from '../../components/context'
import { Button, Notice, Panel } from '../../components/ui'
import { useFrame, useCameras } from './model'
import type { Camera } from './model'

function FrameAge({ capturedAt }: { capturedAt: number }) {
  const { t } = useLang()
  const [now, tick] = useState(() => performance.now())
  useEffect(() => {
    const timer = setInterval(() => tick(performance.now()), 500)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - capturedAt) / 1000))
  return <>{seconds ? t('chartAge', { seconds }) : t('chartNow')}</>
}

export function Preview({ cam, aligned = false }: { cam: Camera; aligned?: boolean }) {
  const { t, language } = useLang()
  const { online } = useApp()
  const { picture, error } = useFrame(cam, aligned, online)
  return (
    <>
      <div className="camera-view">
        {picture && online ? (
          <img alt={cam.name} src={picture.src} />
        ) : (
          <div className="blank">
            <CameraIcon />
            {t(error || !online ? 'cameraStale' : 'cameraWait')}
          </div>
        )}
      </div>
      <div className="row between">
        <small>{cam.provider === 'chart' ? t('cameraChart') : t('provider.' + cam.provider)}</small>
        {picture && online && (
          <small>
            {t(cam.provider === 'chart' ? 'chartBadge' : 'cameraLive')} ·{' '}
            {new Date(picture.time * 1000).toLocaleTimeString(language)} ·{' '}
            <FrameAge capturedAt={picture.capturedAt} />
          </small>
        )}
      </div>
      {error && <Notice tone="error">{t('error.' + error)}</Notice>}
    </>
  )
}
export function DashboardCamera() {
  const { navigate } = useApp()
  const { t } = useLang()
  const items = useCameras().filter((c) => c.enabled && c.dashboard)
  const [choice, select] = useState('')
  const cam = items.find((c) => c.id === choice) ?? items[0]
  if (!cam) return null
  return (
    <Panel
      title={
        <>
          <CameraIcon />
          {cam.name}
        </>
      }
      action={
        <Button variant="ghost" onClick={() => navigate('cameras')}>
          {t('cameras')}
        </Button>
      }
    >
      {items.length > 1 && (
        <select
          aria-label={t('cameraChoose')}
          value={cam.id}
          onChange={(e) => select(e.target.value)}
        >
          {items.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      <Preview cam={cam} />
      <small>{t('cameraSafety')}</small>
    </Panel>
  )
}
