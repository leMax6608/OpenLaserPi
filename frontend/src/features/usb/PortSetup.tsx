import { useState } from 'react'
import { Cable } from 'lucide-react'
import type { Port } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Field } from '../../components/ui'
import { useLang } from '../../locales'
import { canRevise, reviseLaser } from '../machine/profileActions'
import { baudRates, portSuggestion } from './serialOptions'

export function PortSetup({ ports, cancel }: { ports: Port[]; cancel?: () => void }) {
  const { t } = useLang()
  const {
    action,
    online,
    status: { machine: m, instance },
  } = useApp()
  const [stamp] = useState({ instance, epoch: m.epoch })
  const [path, choose] = useState(() => portSuggestion(ports, m.profile.port))
  const [baud, rate] = useState(m.profile.baud)
  const [busy, save] = useState(false)
  const matches = ports.filter((dev) => dev.path === path)
  const device = matches.length === 1 ? matches[0] : undefined
  const fresh = online && instance === stamp.instance && m.epoch === stamp.epoch && canRevise(m)
  const changed = path !== m.profile.port || baud !== m.profile.baud
  async function apply() {
    if (!fresh || busy || !changed || !device) return
    save(true)
    const done = await action(
      () => reviseLaser(m.profileId, m.revision, stamp, { ...m.profile, port: path, baud }),
      t('usbPortSaved'),
    )
    if (!done) save(false)
  }
  return (
    <fieldset className="port-setup" disabled={busy || !fresh}>
      <legend>{t('usbPortTitle')}</legend>
      {m.profile.port && (
        <small>
          {t('usbPortBefore')} · <code>{m.profile.port}</code> · {m.profile.baud} {t('usbBaudUnit')}
        </small>
      )}
      <div className="form-grid">
        <Field label={t('setupPortChoice')}>
          <select value={path} onChange={(e) => choose(e.target.value)}>
            <option value="">{t('surveyChoose')}</option>
            {ports.map((p) => (
              <option key={p.path} value={p.path}>
                {p.description} · {p.path}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('baud')}>
          <select value={baud} onChange={(e) => rate(Number(e.target.value))}>
            {baudRates.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Field>
      </div>
      {device && (
        <div className="port-detail">
          <code>{device.path}</code>
          {device.serial && (
            <small>
              {t('serialNumber')} · {device.serial}
            </small>
          )}
          {!path.startsWith('/dev/serial/by-id/') && <small>{t('usbPortTemporary')}</small>}
        </div>
      )}
      <small>{m.profile.port ? t('profileRecheck') : t('usbPortHelp')}</small>
      <div className="row">
        <Button
          variant="primary"
          disabled={!device || !changed || busy || !fresh}
          onClick={() => void apply()}
        >
          <Cable /> {t(busy ? 'loading' : 'usbPortApply')}
        </Button>
        {cancel && <Button onClick={cancel}>{t('cancel')}</Button>}
      </div>
    </fieldset>
  )
}
