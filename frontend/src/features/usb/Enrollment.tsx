import { useCallback, useEffect, useRef, useState } from 'react'
import { useReviewWindow } from '../useReviewWindow'
import { LocalCommand, LocalInstallation, ReviewedInputs, utility } from './LocalInstallation'
import { PanelHint, PanelIssue, SetupProgress } from './ControlMethod'
import { ReviewJump } from './ReviewJump'
import { ReadIssue } from './ReadIssue'
import { UsbStart } from './UsbStart'
import { PinFields } from './PinFields'
import { emptyWiring, offsets } from './pinForm'
import { RefreshCw, Terminal } from 'lucide-react'
import { api, post, ApiError } from '../../api/http'
import { useApp } from '../../components/context'
import { Field, KeyValue, Modal, Notice, Button } from '../../components/ui'
import { useLang } from '../../locales'
import { stamp } from '../../utils/format'

import type { SetupInfo } from './useUsbSetup'

interface Proposal {
  installation: string
  stage: 'motion' | 'laser'
  expires: number
  code: string
  firmware: string
  settings: Record<string, number>
  named: Record<string, string>
  origin: number[]
  position: number[]
}

function sameSetup(a: SetupInfo, b: SetupInfo) {
  return (
    a.instance === b.instance &&
    a.epoch === b.epoch &&
    a.profileId === b.profileId &&
    a.stage === b.stage &&
    a.installation === b.installation &&
    a.portState === b.portState &&
    a.generation === b.generation
  )
}

export function Enrollment({
  config,
  close,
  installed,
}: {
  config: SetupInfo
  close: () => void
  installed: (info: SetupInfo) => void
}) {
  const {
    status: { machine: m, time, instance },
    action,
    navigate,
    studio,
    online,
  } = useApp()
  const { t, language, number, decimal: display } = useLang()
  const [stage, setStage] = useState<'motion' | 'laser'>('motion')
  const useBrowser =
    config.panelAvailable &&
    (config.prepared?.panel ||
      config.method === 'panel' ||
      (!config.method && !config.keys.length && !!config.prepared))
  const [key, select] = useState(useBrowser ? 'panel' : '')
  const panel = key === 'panel' && config.panelAvailable
  const fixture = !m.profile.capabilities.homing
  const { door, emergencyStop, localEnable } = m.profile.capabilities
  const reviewedInputs = door && emergencyStop && localEnable
  const [gpio, setGpio] = useState(fixture || (config.method === 'gpio' && !panel))
  const [showInputs, expand] = useState(
    !!config.method || !!config.keys.length || !!config.prepared,
  )
  const [pins, change] = useState(emptyWiring)
  const pinCheck = offsets(pins, fixture)
  const [x, minX] = useState(fixture ? '0' : '')
  const [y, minY] = useState(fixture ? '0' : '')
  const [reviewed, review] = useState(false)
  const [isolated, isolate] = useState(false)
  const [sending, working] = useState(false)
  const [refreshing, scanning] = useState(false)
  const [found, updateKeys] = useState<SetupInfo['keys']>()
  const [outdated, invalidate] = useState(false)
  const keys = found ?? config.keys
  const pending = sending || refreshing
  const [file, prepared] = useState<Proposal>()
  const source = config.prepared
  const expired = !!source && !file && !sending && time >= source.expires
  const changed =
    expired ||
    outdated ||
    !online ||
    instance !== config.instance ||
    m.profileId !== config.profileId ||
    m.epoch !== config.epoch ||
    m.usb?.active
  const allowed = !changed && !pending && !m.inspection
  const decimal = (s: string) =>
    /^-?\d{1,4}([,.]\d{1,3})?$/.test(s) ? Number(s.replace(',', '.')) : NaN
  const validCoordinate = (v: string, axis: number) => {
    const n = decimal(v)
    const range = source?.limits?.[axis]
    return Math.abs(n) <= 5000 && (!range || (n >= range[0] && n <= range[1]))
  }
  const valid =
    validCoordinate(x, 0) &&
    validCoordinate(y, 1) &&
    (!fixture || (decimal(x) === 0 && decimal(y) === 0))
  const promoting = stage === 'laser'
  const previous = config.motion
  const tested =
    config.stage === 'motion' &&
    config.tested &&
    !!config.installation &&
    !!previous &&
    (config.method === 'panel'
      ? config.panelAvailable
      : previous.pins
        ? reviewedInputs
        : keys.some((k) => k.id === previous.key))
  const ready =
    allowed &&
    reviewed &&
    isolated &&
    (promoting
      ? tested
      : valid &&
        (gpio
          ? reviewedInputs && !!pinCheck.values
          : panel || (!!key && keys.some((k) => k.id === key))))
  const reset = useCallback(() => {
    review(false)
    isolate(false)
  }, [])
  const visit = useReviewWindow(reset)
  const command = file ? utility + (language === 'de' ? ' --de ' : ' ') + file.code : ''
  const inTime = file && time < file.expires
  const [issue, fail] = useState<unknown>()
  const issueBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (issue != null && !pending) issueBox.current?.scrollIntoView({ block: 'nearest' })
  }, [issue, pending])
  // Enumerate only while the operator is waiting for a keyboard. A fresh
  // result cannot select a device or accept an earlier confirmation.
  const waitForKey =
    showInputs && allowed && !file && !gpio && !panel && !promoting && !keys.length && !issue
  useEffect(() => {
    if (!waitForKey) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number
    const scan = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const latest = await api<SetupInfo>(
            '/machine/usb/configuration',
            'GET',
            undefined,
            AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          )
          if (signal.aborted) return
          if (!sameSetup(latest, config)) {
            invalidate(true)
            return
          }
          if (latest.keys.length) {
            reset()
            select('')
            updateKeys(latest.keys)
            return
          }
        } catch (error) {
          if (!signal.aborted) fail(error)
          return
        }
      }
      timer = window.setTimeout(scan, 6500)
    }
    timer = window.setTimeout(scan, 6500)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [waitForKey, config, reset])
  async function refreshKeys() {
    if (!allowed || gpio || promoting) return
    reset()
    select('')
    updateKeys([])
    fail(undefined)
    scanning(true)
    try {
      const latest = await api<SetupInfo>('/machine/usb/configuration')
      if (!sameSetup(latest, config)) {
        invalidate(true)
        return
      }
      updateKeys(latest.keys)
    } catch (error) {
      fail(error)
    } finally {
      scanning(false)
    }
  }

  function guidance() {
    if (promoting) {
      if (!tested) return { field: 'stage', label: t('usbCheckPrevious') }
    } else {
      if (!validCoordinate(x, 0)) return { field: 'minX', label: t('usbMeasureX') }
      if (!validCoordinate(y, 1)) return { field: 'minY', label: t('usbMeasureY') }
      if (gpio) {
        if (!reviewedInputs) return { field: 'feedback', label: t('usbCheckWiring') }
        const invalid = Object.keys(pinCheck.errors)[0]
        if (invalid) {
          const name = t(
            invalid === 'chip'
              ? 'usbChipName'
              : invalid === 'label'
                ? 'usbChipLabel'
                : 'usbLine.' + invalid,
          )
          return { field: invalid, label: t('usbCheckSignal', { name }) }
        }
      } else if (!key) {
        return keys.length
          ? { field: 'keyboard', label: t('usbChooseKeyboard') }
          : { field: 'rescan', label: t('usbRescanAttached') }
      }
    }
    if (!reviewed) return { field: 'review', label: t('usbCheckHardware') }
    if (!isolated) return { field: 'isolate', label: t('usbCheckIsolation') }
  }
  const next = guidance()
  const envelope =
    valid && m.profile.width && m.profile.height
      ? ([
          ['X', decimal(x), m.profile.width],
          ['Y', decimal(y), m.profile.height],
        ] as const)
      : null
  const send = async () => {
    const current = visit()
    if (!ready || !current()) return
    reset()
    fail(undefined)
    working(true)
    try {
      const { ticket, generation } = source
        ? { ticket: source.ticket, generation: config.generation }
        : await api<{ ticket: string | null; generation: string }>(
            '/machine/ports?epoch=' + m.epoch,
          )
      // Do not turn a late, passive inventory response into a controller read
      // after the operator has left, even if they returned to the same URL.
      if (!current()) return
      if (generation !== config.generation) {
        invalidate(true)
        return
      }
      if (!ticket) throw new ApiError('serialReview')
      const proposal = await post<Proposal>('/machine/usb/enroll', {
        instance,
        epoch: m.epoch,
        stage,
        reviewed,
        isolated,
        present: true,
        ticket,
        ...(source ? { measured: true } : {}),
        ...(promoting
          ? { motion: config.installation }
          : {
              minX: decimal(x),
              minY: decimal(y),
              ...(gpio ? { pins: pinCheck.values } : panel ? { panel: true } : { localKey: key }),
            }),
      })
      if (
        proposal.stage !== stage ||
        !/^[a-f0-9]{64}$/.test(proposal.code) ||
        !/^[a-f0-9]{64}$/.test(proposal.installation)
      )
        throw new ApiError('invalid')
      prepared(proposal)
    } catch (error) {
      fail(error)
    } finally {
      isolate(false)
      review(false)
      working(false)
    }
  }
  return (
    <Modal
      title={t('usbEnroll')}
      close={() => {
        if (!pending) close()
      }}
      wide
    >
      <div className="stack usb-setup usb-enroll">
        {changed ? (
          <Notice alert tone="error">
            {t(expired ? 'usbMonitorExpired' : 'error.changedState')}
          </Notice>
        ) : (issue instanceof ApiError && issue.controllerCheck) || (source && issue != null) ? (
          <div className="stack small-gap">
            <ReadIssue error={issue} />
            <div className="row between">
              {!source && <Button onClick={() => fail(undefined)}>{t('back')}</Button>}
              <Button variant="primary" onClick={close}>
                {t('close')}
              </Button>
            </div>
          </div>
        ) : !showInputs ? (
          <>
            <strong>{t('usbSwitchOnly')}</strong>
            <p>{t('usbBrowserSetup')}</p>
            <strong>{t('usbSetupChoose')}</strong>
            <PanelIssue config={config} close={close} />
            <div className="row wrap">
              {config.panelAvailable && (
                <Button
                  variant="primary"
                  onClick={() => {
                    select('panel')
                    expand(true)
                    reset()
                  }}
                >
                  {t('usbPanel')}
                </Button>
              )}
              <Button onClick={() => expand(true)}>{t('usbMoreInputs')}</Button>
              <Button
                variant="ghost"
                onClick={() => {
                  close()
                  navigate(studio.path)
                }}
              >
                {t('usbOpenStudio')}
              </Button>
            </div>
            <p>{t('usbWaitForKey')}</p>
            <small>{t('usbKeySafety')}</small>
            <UsbStart config={config} reload={close} monitor />
          </>
        ) : file ? (
          <>
            <Notice tone={inTime ? 'ok' : 'warning'}>
              {inTime
                ? t('usbReviewFile', { time: stamp(file.expires, language) })
                : t('error.usbReviewExpired')}
            </Notice>
            <KeyValue
              items={[
                [t('profile'), m.profile.name],
                [t('firmware'), file.firmware],
                [t('mode'), t(file.stage === 'laser' ? 'usbLaser' : 'usbMotion')],
                [t('machinePosition'), file.position.map(display).join(' · ') + ' mm'],
                [
                  t('usbLower'),
                  promoting && previous
                    ? number(previous.minX, '', 3) + ' · ' + number(previous.minY, ' mm', 3)
                    : display(decimal(x)) + ' · ' + display(decimal(y)) + ' mm',
                ],
                [t('usbOrigin'), file.origin.map(display).join(' · ') + ' mm'],
              ]}
            />
            <details>
              <summary>{t('usbSettingsLabel')}</summary>
              <pre>
                {Object.entries({ ...file.settings, ...file.named })
                  .map(([id, value]) => '$' + id + '=' + value)
                  .join('\n')}
              </pre>
            </details>
            {inTime && (
              <>
                <h3 className="usb-heading">
                  <Terminal />
                  {t('usbLocalInstall')}
                </h3>
                <p>{t('usbLocalSteps')}</p>
                {(promoting ? previous?.key : !gpio && !panel) && (
                  <small>{t('usbLocalKeyTest')}</small>
                )}
                <LocalCommand value={command} />
                <LocalInstallation
                  config={config}
                  expected={file.installation}
                  stage={file.stage}
                  ready={installed}
                />
              </>
            )}
          </>
        ) : (
          <div className="survey-result enroll-review">
            <div className="survey-content stack">
              <SetupProgress config={config} />
              <details className="enroll-machine">
                <summary>
                  {m.profile.name} · {m.profile.width ? display(m.profile.width) : '—'} ×{' '}
                  {m.profile.height ? display(m.profile.height) : '—'} mm
                </summary>
                <KeyValue
                  items={[
                    [t('firmware'), m.profile.firmware || '—'],
                    [t('port'), m.profile.port || '—'],
                  ]}
                />
                {!promoting && <small>{t('usbEnrollIntro')}</small>}
              </details>
              {config.stage === 'motion' && config.tested && (
                <Field label={t('mode')}>
                  <select
                    disabled={pending}
                    value={stage}
                    onChange={(e) => {
                      setStage(e.target.value === 'laser' ? 'laser' : 'motion')
                      reset()
                    }}
                  >
                    <option value="motion">{t('usbMotion')}</option>
                    <option value="laser">{t('usbLaser')}</option>
                  </select>
                </Field>
              )}
              {source && (
                <div role="status" className="usb-prepared">
                  {t('usbUsingReadings', { time: stamp(source.expires, language) })}
                </div>
              )}
              <Notice>{t(stage === 'laser' ? 'usbPromote' : 'usbFirstStage')}</Notice>
              {promoting ? (
                <ReviewedInputs config={config} />
              ) : (
                <>
                  <small>{t(fixture ? 'usbFixtureHint' : 'usbCoordinatesHint')}</small>
                  {source?.limits && !fixture && (
                    <div className="enroll-envelope" id="usb-corner-limits">
                      <small>{t('usbCornerLimits')}</small>
                      {source.limits.map(([low, high], index) => (
                        <span key={index}>
                          {'XY'[index]} {number(low, '', 3)}
                          {low === high ? '' : ' … ' + number(high, '', 3)} mm
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="survey-measures">
                    <Field label={t('usbMinX')}>
                      <input
                        disabled={pending}
                        inputMode="decimal"
                        data-survey="minX"
                        value={x}
                        readOnly={fixture}
                        aria-describedby={
                          source?.limits && !fixture ? 'usb-corner-limits' : undefined
                        }
                        onChange={(e) => {
                          minX(e.target.value)
                          reset()
                        }}
                        aria-invalid={x !== '' && !validCoordinate(x, 0)}
                      />
                    </Field>
                    <Field label={t('usbMinY')}>
                      <input
                        disabled={pending}
                        inputMode="decimal"
                        data-survey="minY"
                        value={y}
                        readOnly={fixture}
                        aria-describedby={
                          source?.limits && !fixture ? 'usb-corner-limits' : undefined
                        }
                        onChange={(e) => {
                          minY(e.target.value)
                          reset()
                        }}
                        aria-invalid={y !== '' && !validCoordinate(y, 1)}
                      />
                    </Field>
                  </div>
                  {fixture ? (
                    <small>{t('usbFixedOrigin')}</small>
                  ) : (x && !validCoordinate(x, 0)) || (y && !validCoordinate(y, 1)) ? (
                    <Notice tone="error" alert>
                      {t(source?.limits ? 'usbCornerError' : 'usbCoordinateRange')}
                    </Notice>
                  ) : null}
                  {envelope && (
                    <div className="enroll-envelope">
                      <small>{t('usbCalculated')}</small>
                      {envelope.map(([axis, start, travel]) => (
                        <span key={axis}>
                          {axis} {number(start, '', 3)} … {number(start + travel, ' mm', 3)}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="enroll-key">
                    <Field label={t('usbInput')}>
                      <select
                        data-survey="keyboard"
                        aria-describedby={gpio || panel ? undefined : 'usb-key-privacy'}
                        disabled={fixture || pending}
                        value={gpio ? 'gpio' : key}
                        onChange={(e) => {
                          const value = e.target.value
                          setGpio(value === 'gpio')
                          select(value === 'gpio' ? '' : value)
                          reset()
                        }}
                      >
                        {!fixture && (
                          <>
                            <option value="">{t(keys.length ? 'usbChooseKey' : 'usbNoKey')}</option>
                            {keys.map((k) => (
                              <option key={k.id} value={k.id}>
                                F8 · {k.name} · {k.event} · {k.id.slice(0, 8)}
                              </option>
                            ))}
                          </>
                        )}
                        {config.panelAvailable && <option value="panel">{t('usbPanel')}</option>}
                        <option value="gpio">{t('usbGpio')}</option>
                      </select>
                    </Field>
                    {!gpio && !panel && (
                      <Button
                        disabled={!allowed}
                        aria-label={t('usbRescanKeyboard')}
                        title={t('usbRescanKeyboard')}
                        data-survey="rescan"
                        onClick={() => void refreshKeys()}
                      >
                        <RefreshCw />
                        <span>{t('usbRescanKeyboard')}</span>
                      </Button>
                    )}
                  </div>
                  <PanelIssue config={config} close={close} />
                  {panel ? (
                    <Notice tone="warning">
                      <PanelHint stage="motion" />
                    </Notice>
                  ) : gpio ? (
                    <>
                      {!reviewedInputs && (
                        <div tabIndex={-1} data-survey="feedback">
                          <Notice>{t('usbPinFeedback')}</Notice>
                        </div>
                      )}
                      <PinFields
                        form={pins}
                        validation={pinCheck}
                        pending={pending}
                        set={(value) => {
                          change(value)
                          reset()
                        }}
                      />
                    </>
                  ) : (
                    <>
                      {found && !refreshing && !issue && (
                        <small role="status">
                          {t(found.length ? 'usbRefreshNote' : 'usbKeyNothing')}
                        </small>
                      )}
                      {!keys.length && !found && !issue && !refreshing && (
                        <small>{t('usbKeyboardMissing')}</small>
                      )}
                      <small id="usb-key-privacy">
                        {t('usbKeyPrivacy')} {t('usbNoSensing')}
                      </small>
                    </>
                  )}
                </>
              )}
              {!source && m.profile.firmware === '1.1h.20220925' && (
                <small>{t('usbRadioStop')}</small>
              )}
              {!source && (
                <details>
                  <summary>{t('usbReadList')}</summary>
                  <p>{t('usbOnlyReads')}</p>
                  <code>? $I $N $$ $G $# ?</code> <small>{t('usbEspChecked')}</small>
                </details>
              )}
              <label className="check">
                <input
                  type="checkbox"
                  data-survey="review"
                  checked={reviewed}
                  disabled={pending}
                  onChange={(e) => review(e.target.checked)}
                />
                {t('usbEnrollmentReview')}
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  data-survey="isolate"
                  checked={isolated}
                  disabled={pending}
                  onChange={(e) => isolate(e.target.checked)}
                />
                {t('usbSetupIsolated')}
              </label>
              {issue != null && (
                <div ref={issueBox}>
                  <ReadIssue error={issue} />
                </div>
              )}
            </div>
            <div className="survey-footer">
              {next && !pending && (
                <div role="status">
                  {next.field === 'rescan' ? (
                    <Button
                      variant="ghost"
                      className="survey-next"
                      disabled={!allowed}
                      onClick={() => void refreshKeys()}
                    >
                      <RefreshCw />
                      {next.label}
                    </Button>
                  ) : (
                    <ReviewJump {...next} disabled={!allowed} />
                  )}
                </div>
              )}
              <div className="row survey-buttons">
                <Button onClick={close} disabled={pending}>
                  {t('cancel')}
                </Button>
                <Button disabled={!ready} variant="primary" onClick={() => void action(send)}>
                  {t(sending ? 'loading' : source ? 'usbPrepareRecord' : 'usbMeasure')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
