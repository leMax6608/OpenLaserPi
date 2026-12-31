import { useEffect, useRef } from 'react'
import { Download } from 'lucide-react'
import { ApiError, jsonFile } from '../../api/http'
import { Button, KeyValue, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { ControllerFindings } from './ControllerFindings'
import { SettingIssues } from './SettingIssues'
import { readback } from './readback'
import { replyCode } from './diagnostic'
import './usb.css'

export function ReadIssue({ error }: { error: unknown }) {
  const { t } = useLang()
  const summary = readback(error instanceof ApiError ? error.usb : undefined)
  if (
    error instanceof ApiError &&
    ['espRadio', 'espScale', 'espHoming', 'espFullPower'].includes(error.code) &&
    error.controllerCheck
  ) {
    return <ControllerFindings report={error.controllerCheck} failed />
  }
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
  return <Report title={title} summary={summary} focus={error} />
}

export function FailedRequest({ value }: { value: unknown }) {
  const { t } = useLang()
  const summary = readback(value)
  if (!summary) return null
  return <Report title={t('usbQueryAtFault')} summary={summary} />
}

function Report({
  title,
  summary,
  focus,
}: {
  title: string
  summary: ReturnType<typeof readback>
  focus?: unknown
}) {
  const { t } = useLang()
  const region = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Live machine snapshots refresh continuously. Never scroll the operator
    // away from the isolation or stop controls when new status arrives.
    if (focus) region.current?.scrollIntoView({ block: 'nearest' })
  }, [focus])
  return (
    <div ref={region} className="usb-read-error">
      <Notice tone="error" alert={!!focus}>
        <strong>{title}</strong>
        {focus instanceof ApiError && <SettingIssues issues={focus.settingIssues} />}
        {summary && (
          <>
            <div className="usb-stage">
              {t('usbQuery.' + summary.stage)}
              {summary.channel && (
                <>
                  {' '}
                  <code>[{summary.channel}]</code>
                </>
              )}
              {' · '}
              {summary.baud} {t('usbBaudUnit')}
            </div>
            {summary.reply && !!focus && (
              <div>
                <code>{replyCode(summary.reply)}</code> {t('usbCheckReplyCode')}
              </div>
            )}
            <div>
              {t(
                summary.identityIssue
                  ? 'usbIdentity.' + summary.identityIssue
                  : summary.field
                    ? 'usbField.' + summary.field
                    : summary.stage === 'settings' && summary.kind === 'setting'
                      ? 'usbSettingFormat'
                      : summary.rom && summary.kind === 'text'
                        ? 'usbRomText'
                        : 'usbHint.' + summary.kind,
              )}
            </div>
          </>
        )}
      </Notice>
      {focus instanceof ApiError && <ControllerFindings report={focus.controllerCheck} />}
      {summary?.answered && (
        <small className="usb-progress">
          {t('usbAnswered')} · {summary.answered.map((step) => t('usbQuery.' + step)).join(' → ')}
        </small>
      )}
      {summary && (
        <details>
          <summary>{t('usbReportDetails')}</summary>
          <div className="row between">
            {summary.rom && <small>{t('usbRom.' + summary.rom)}</small>}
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

export interface StatusReply {
  state: string
  shape?: {
    greeting: 'grbl' | 'esp32' | 'none'
    rates: 'FS' | 'F' | 'none'
    position: 'MPos' | 'WPos'
    offset: boolean
    inputs: boolean
    activity: boolean
    locked: boolean
  }
}

export function ReadStatus({ reply }: { reply: StatusReply }) {
  const { t } = useLang()
  const region = useRef<HTMLDivElement>(null)
  useEffect(() => {
    region.current?.scrollIntoView({ block: 'nearest' })
  }, [reply])
  const { state, shape } = reply
  const label = states.get(state)
  const value = label ? t(label) : t('unknown')
  const incomplete = shape && (shape.rates !== 'FS' || shape.position !== 'MPos')
  const alert = state !== 'Idle' || !!(shape?.activity || shape?.inputs || shape?.locked)
  return (
    <div ref={region} className="usb-read-status">
      <Notice tone={alert ? 'error' : 'info'} alert={alert}>
        <strong>
          {t('usbReply')} · {value}
          {label && value !== state ? ' (' + state + ')' : ''}
        </strong>
        <div>{t('usbReplyClosed')}</div>
        {state !== 'Idle' && <div>{t('usbNonIdle')}</div>}
        {shape?.activity && <div>{t('usbUnexpectedActivity')}</div>}
        {shape?.inputs && <div>{t('usbInputReported')}</div>}
        {shape?.locked && <div>{t('usbReportedLock')}</div>}
      </Notice>
      {shape && (incomplete || shape.greeting === 'esp32') && (
        <Notice>
          {incomplete && <strong>{t('usbStatusConditions')}</strong>}
          {shape.position === 'WPos' && <div>{t('usbField.machine')}</div>}
          {shape.rates !== 'FS' && <div>{t('usbField.output')}</div>}
          {shape.greeting === 'esp32' && <div>{t('usbStatusMode')}</div>}
        </Notice>
      )}
      {shape && (
        <details>
          <summary>{t('usbReplyFormat')}</summary>
          <KeyValue
            items={[
              [
                t('usbQuery.greeting'),
                t(
                  shape.greeting === 'esp32'
                    ? 'usbEspPrefix'
                    : shape.greeting === 'grbl'
                      ? 'usbGrblPrefix'
                      : 'usbNoPrefix',
                ),
              ],
              [
                t('position'),
                shape.position === 'MPos' ? 'MPos' : shape.position === 'WPos' ? 'WPos' : '—',
              ],
              [t('usbReplyFeeds'), shape.rates === 'FS' ? 'FS' : shape.rates === 'F' ? 'F' : '—'],
              [t('usbOffsetReply'), t(shape.offset ? 'usbFieldSeen' : 'usbFieldMissing')],
            ]}
          />
          <small>{t('usbReplyLimits')}</small>
        </details>
      )}
    </div>
  )
}
