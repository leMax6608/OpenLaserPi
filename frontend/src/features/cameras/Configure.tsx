import { useState } from 'react'
import { api } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { Decimal } from '../../components/Decimal'
import { useLang } from '../../locales'
import { cameraConfig } from './model'
import type { Camera, CameraConfig, Kind } from './model'
type Props = {
  sample?: boolean
  cam?: Camera
  close: () => void
  done: (row: Camera) => Promise<void>
}

export function Configure({ sample, cam, close, done }: Props) {
  const { t } = useLang()
  const { action } = useApp()
  const [draft, set] = useState(
    cam?.config ??
      (sample ? { ...cameraConfig, name: t('cameraChart'), enabled: true } : cameraConfig),
  )
  const [busy, wait] = useState(false)
  const patch = (p: Partial<CameraConfig>, reset = false) =>
    set({ ...draft, ...p, calibration: reset ? null : draft.calibration })
  const source = draft.provider
  const save = async () => {
    if (busy) return
    wait(true)
    await action(async () => {
      const row = await api<Camera>(
        cam ? '/cameras/' + cam.id + '?revision=' + cam.revision : '/cameras',
        cam ? 'PUT' : 'POST',
        draft,
      )
      await done(row)
      close()
    }, t('saved'))
    wait(false)
  }
  return (
    <Modal title={t(cam ? 'cameraEdit' : 'cameraAdd')} wide close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="two-col">
          <div className="stack">
            <Field label={t('name')}>
              <input
                required
                value={draft.name}
                maxLength={96}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            <Field label={t('cameraSource')}>
              <select
                value={source}
                onChange={(e) =>
                  patch(
                    {
                      provider: e.target.value as Kind,
                      source:
                        e.target.value === 'usb'
                          ? '/dev/video0'
                          : e.target.value === 'pi'
                            ? '0'
                            : '',
                    },
                    true,
                  )
                }
              >
                {['chart', 'usb', 'pi', 'network'].map((v) => (
                  <option key={v} value={v}>
                    {t('provider.' + v)}
                  </option>
                ))}
              </select>
            </Field>
            {source !== 'chart' && (
              <Field
                label={t(
                  source === 'usb' ? 'cameraDevice' : source === 'pi' ? 'cameraIndex' : 'cameraUrl',
                )}
                help={t(source === 'network' ? 'cameraIp' : 'cameraSsh')}
              >
                <input
                  required
                  value={draft.source}
                  maxLength={200}
                  placeholder={source === 'network' ? 'http://192.168.1.50/snap.jpg' : undefined}
                  onChange={(e) => patch({ source: e.target.value }, true)}
                />
              </Field>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => patch({ enabled: e.target.checked })}
              />
              {t('enable')}
            </label>
            <h3>{t('cameraPixels')}</h3>
            <div className="form-grid">
              <Decimal
                label={t('width')}
                min={160}
                max={1920}
                step={1}
                value={draft.width}
                change={(width) => patch({ width }, true)}
              />
              <Decimal
                label={t('height')}
                min={120}
                max={1080}
                step={1}
                value={draft.height}
                change={(height) => patch({ height }, true)}
              />
              <Decimal
                label={t('fps')}
                min={0.2}
                max={4}
                value={draft.fps}
                change={(fps) => patch({ fps })}
              />
              <Field label={t('rotation')}>
                <select
                  value={draft.rotation}
                  onChange={(e) => patch({ rotation: +e.target.value }, true)}
                >
                  {[0, 90, 180, 270].map((v) => (
                    <option key={v} value={v}>
                      {v}°
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Decimal
              label={t('cameraLens')}
              min={-0.3}
              max={0.3}
              value={draft.lens}
              change={(lens) => patch({ lens }, true)}
            />
            <small>{t('cameraLensHint')}</small>
            {draft.calibration && (
              <Button onClick={() => patch({ calibration: null }, true)}>{t('cameraClear')}</Button>
            )}
          </div>
          <div className="stack">
            <h3>{t('cameraLogging')}</h3>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.dashboard}
                onChange={(e) => patch({ dashboard: e.target.checked })}
              />
              {t('cameraDashboard')}
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.snapshots}
                onChange={(e) => patch({ snapshots: e.target.checked })}
              />
              {t('cameraBefore')}
            </label>
            <Decimal
              label={t('cameraInterval')}
              value={draft.interval}
              change={(interval) => patch({ interval })}
              min={0}
              max={600}
              step={1}
            />
            <small>{t('cameraLimits')}</small>
            <Notice tone="info">{t('cameraPrivacy')}</Notice>
            <small>{t('cameraSmall')}</small>
          </div>
        </div>
        <div className="row end">
          <Button onClick={close}>{t('cancel')}</Button>
          <Button disabled={busy} type="submit" variant="primary">
            {t('save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
