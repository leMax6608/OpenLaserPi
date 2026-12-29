import { useState } from 'react'
import { Download, Settings2 } from 'lucide-react'
import { api, jsonFile } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Field, KeyValue, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { duration, stamp } from '../../utils/format'
import type { Survey } from './survey'
import type { Stamp } from './review'

type Report = Pick<Survey, 'firmware' | 'settings' | 'named' | 'origin'> & {
  captured: number
  minX: number
  minY: number
  feed: number
}

export function ConnectionReport() {
  const {
    status: { machine: m, instance },
    action,
    online,
  } = useApp()
  const { t, number, language, decimal } = useLang()
  const [dialog, show] = useState<{ report: Report; on: Stamp }>()
  const [search, filter] = useState('')
  const [loading, pending] = useState(false)
  const usb = m.usb
  const fresh = !!(online && m.connected && usb?.active && !usb.uncertain && usb.sampleMs != null)
  const r =
    dialog?.on.epoch === m.epoch && dialog.on.instance === instance && fresh
      ? dialog.report
      : undefined
  const match = search.trim().toLocaleLowerCase(language)
  const rows = r
    ? [
        ...Object.entries(r.settings).map(([id, value]) => [
          '$' + id,
          t('setting.' + id),
          decimal(value),
        ]),
        ...Object.entries(r.named).map(([id, value]) => ['[' + id + ']', '', value || '—']),
      ].filter(([key, title]) => (key + ' ' + title).toLocaleLowerCase(language).includes(match))
    : []
  const mm = (v: number[]) => v.map((x) => number(x, '', 4)).join(' · ') + ' mm'
  async function load() {
    pending(true)
    const on = { instance, epoch: m.epoch }
    await action(async () => {
      const report = await api<Report>(
        '/machine/usb/evidence?instance=' + instance + '&epoch=' + m.epoch,
      )
      filter('')
      show({ report, on })
    })
    pending(false)
  }
  return (
    <>
      <Button disabled={!fresh || loading} onClick={() => void load()} title={t('usbSettingsLink')}>
        <Settings2 /> {t('usbConnectionReport')}
      </Button>
      {dialog && (
        <Modal title={t('usbConnectionReport')} close={() => show(undefined)} wide>
          {r && usb ? (
            <div className="stack usb-readings">
              <small>{t('usbReportHint')}</small>
              <KeyValue
                items={[
                  [t('firmware'), r.firmware],
                  [t('usbLastCheck'), stamp(r.captured, language)],
                  [t('usbReportLimit'), number(r.feed, ' mm/min', 2)],
                  [t('usbReportCorner'), mm([r.minX, r.minY])],
                  [t('usbReportWco'), mm(r.origin)],
                  [t('usbReportAge'), number(usb.sampleMs, ' ms', 0)],
                  ...(usb.owned
                    ? [[t('usbReportSession'), duration(usb.sessionSeconds)] as [string, string]]
                    : []),
                ]}
              />
              <div className="row">
                <Field label={t('usbSearchSettings')}>
                  <input type="search" value={search} onChange={(e) => filter(e.target.value)} />
                </Field>
                <Button onClick={() => jsonFile(r, 'openlaserpi-grbl-' + r.captured)}>
                  <Download />
                  {t('download')} · JSON
                </Button>
              </div>
              {rows.length ? (
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t('reportField')}</th>
                      <th scope="col">{t('reportObserved')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(([key, title, value]) => (
                      <tr key={key}>
                        <th scope="row">
                          <code>{key}</code> {title}
                        </th>
                        <td>{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p>{t('usbNoSettings')}</p>
              )}
            </div>
          ) : (
            <Notice alert tone="error">
              {t(online ? 'error.changedState' : 'stale')}
            </Notice>
          )}
        </Modal>
      )}
    </>
  )
}
