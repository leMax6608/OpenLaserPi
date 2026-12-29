import { useEffect, useRef } from 'react'
import { Download } from 'lucide-react'
import { ApiError, jsonFile } from '../../api/http'
import { Button, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { readback } from './readback'
import './usb.css'

export function ReadIssue({ error }: { error: unknown }) {
  const { t } = useLang()
  const summary = readback(error instanceof ApiError ? error.usb : undefined)
  const region = useRef<HTMLDivElement>(null)
  useEffect(() => {
    region.current?.scrollIntoView({ block: 'nearest' })
  }, [error])
  const title =
    summary &&
    error instanceof ApiError &&
    [
      'badFrame',
      'usbGreeting',
      'usbFirstStatus',
      'usbBuildReply',
      'usbStartupReply',
      'usbSettingsReply',
      'usbCoordinateReply',
    ].includes(error.code)
      ? t('usbReadFailed')
      : describe(error, t)
  return (
    <div ref={region} className="usb-read-error">
      <Notice tone="error" alert>
        <strong>{title}</strong>
        {summary && (
          <>
            <div className="usb-stage">
              {t('usbQuery.' + summary.stage)} · {summary.baud} {t('usbBaudUnit')}
            </div>
            <div>{t('usbHint.' + summary.kind)}</div>
          </>
        )}
      </Notice>
      {summary && (
        <details>
          <summary>{t('usbReportDetails')}</summary>
          <div className="row between">
            <small>{t('usbReportCounts', { bytes: summary.bytes, lines: summary.lines })}</small>
            <Button onClick={() => jsonFile({ version: 1, ...summary }, 'openlaserpi-usb')}>
              <Download /> {t('usbSaveReport')}
            </Button>
          </div>
          <small>{t('usbReportPrivacy')}</small>
        </details>
      )}
    </div>
  )
}

const states = new Map([
  ['Idle', 'usbIdleReply'],
  ['Alarm', 'alarm'],
  ['Run', 'running'],
  ['Jog', 'usbJogReply'],
  ['Hold', 'paused'],
  ['Door', 'door'],
  ['Home', 'homing'],
  ['Check', 'usbCheckReply'],
  ['Sleep', 'usbSleepReply'],
])

export function ReadStatus({ state }: { state: string }) {
  const { t } = useLang()
  const label = states.get(state)
  const idle = state === 'Idle'
  const value = label ? t(label) : t('unknown')
  return (
    <Notice tone={idle ? 'info' : 'error'} alert={!idle}>
      {t('usbReply')} · {value}
      {label && value !== state ? ' (' + state + ')' : ''}
      {!idle && <div>{t('usbNonIdle')}</div>}
    </Notice>
  )
}
