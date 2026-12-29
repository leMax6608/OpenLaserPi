import { useState } from 'react'
import { Download, RefreshCw, Terminal } from 'lucide-react'
import { api, jsonFile } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import type { Stamp } from './review'

interface Exchange {
  atMs: number
  command: string
  reply: string
  durationUs: number | null
  line: number | null
}

export function UsbTrace() {
  const {
    status: { machine: m, instance },
    action,
    online,
  } = useApp()
  const { t, number, language } = useLang()
  const [dialog, show] = useState<{ rows: Exchange[]; at: number; on: Stamp }>()
  const [filter, search] = useState('')
  const [loading, busy] = useState(false)
  const current = dialog && online && dialog.on.epoch === m.epoch && dialog.on.instance === instance
  const pretty = (s: string) =>
    ['sent', 'writeFailed', 'noReply'].includes(s) ? t('usbTrace.' + s) : s
  const match = filter.trim().toLocaleLowerCase(language)
  const when = new Intl.DateTimeFormat(language, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    fractionalSecondDigits: 3,
  })
  const rows =
    dialog?.rows
      .filter((r) =>
        (r.command + ' ' + pretty(r.reply)).toLocaleLowerCase(language).includes(match),
      )
      .reverse() ?? []
  async function load() {
    busy(true)
    const on = { instance, epoch: m.epoch }
    await action(async () => {
      const rows = await api<Exchange[]>(
        '/machine/usb/trace?instance=' + instance + '&epoch=' + on.epoch,
      )
      show({ rows, on, at: Date.now() })
    })
    busy(false)
  }
  return (
    <>
      <Button disabled={!online || loading} onClick={() => void load()}>
        <Terminal />
        {t('usbTrace')}
      </Button>
      {dialog && (
        <Modal
          wide
          title={t('usbTrace')}
          close={() => {
            show(undefined)
            search('')
          }}
        >
          <div className="stack small-gap usb-trace">
            <details>
              <summary>{t('usbTraceHelp')}</summary>
              <p>{t('usbTraceGuide')}</p>
              <small>{t('usbTraceTiming')}</small>
            </details>
            <div className="row">
              <Field label={t('usbTraceFilter')}>
                <input type="search" value={filter} onChange={(e) => search(e.target.value)} />
              </Field>
              <Button
                aria-label={t('usbTraceReload')}
                title={t('usbTraceReload')}
                disabled={!online || loading}
                onClick={() => void load()}
              >
                <RefreshCw />
                <span>{t('usbTraceReload')}</span>
              </Button>
              <Button
                aria-label={t('download') + ' · JSON'}
                title={t('download') + ' · JSON'}
                disabled={!current || !dialog.rows.length}
                onClick={() =>
                  jsonFile(
                    { capturedMs: dialog.at, events: dialog.rows },
                    'openlaserpi-usb-' + dialog.at,
                  )
                }
              >
                <Download />
                <span>{t('download')} · JSON</span>
              </Button>
            </div>
            {!current ? (
              <Notice tone="warning">{t('usbTraceNoLink')}</Notice>
            ) : rows.length ? (
              <div className="usb-log-scroll" tabIndex={0} role="region" aria-label={t('usbTrace')}>
                <table>
                  <caption>{t('usbTraceSnapshot', { time: when.format(dialog.at) })}</caption>
                  <thead>
                    <tr>
                      {['usbTraceAt', 'usbTraceCommand', 'incidentResponse', 'usbTraceLatency'].map(
                        (k) => (
                          <th key={k} scope="col">
                            {k === 'incidentResponse' ? t('usbTraceReply') : t(k)}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((entry, i) => (
                      <tr key={i}>
                        <td>
                          <time dateTime={new Date(entry.atMs).toISOString()}>
                            {when.format(entry.atMs)}
                          </time>
                        </td>
                        <td>
                          {entry.line !== null && <small>{t('line', { line: entry.line })} </small>}
                          <code>{entry.command || '—'}</code>
                        </td>
                        <td
                          className={
                            /^(ALARM:|error:|writeFailed|noReply)/.test(entry.reply)
                              ? 'usb-negative'
                              : ''
                          }
                        >
                          {pretty(entry.reply) === entry.reply ? (
                            <code>{entry.reply}</code>
                          ) : (
                            pretty(entry.reply)
                          )}
                        </td>
                        <td>
                          {entry.durationUs == null
                            ? '—'
                            : number(entry.durationUs / 1000, ' ms', 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>{t('usbTraceEmpty')}</p>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
