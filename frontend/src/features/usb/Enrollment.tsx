import { useState } from 'react'
import { ReadIssue } from './ReadIssue'
import { PinFields } from './PinFields'
import { emptyWiring, offsets } from './pinForm'
import { Check, Copy, RefreshCw, Terminal } from 'lucide-react'
import { api, post, ApiError } from '../../api/http'
import { useApp } from '../../components/context'
import { Field, KeyValue, Modal, Notice, Button } from '../../components/ui'
import { useLang } from '../../locales'
import { stamp } from '../../utils/format'

export interface SetupInfo {
  stage: 'motion' | 'laser' | null
  issue: string | null
  method: 'key' | 'gpio' | null
  custom: boolean
  tested: boolean
  keys: { id: string; name: string; event: string }[]
  profileId: string
  epoch: number
  instance: string
}

interface Proposal {
  stage: 'motion' | 'laser'
  expires: number
  code: string
  firmware: string
  settings: Record<string, number>
  named: Record<string, string>
  origin: number[]
  position: number[]
}
export const utility = 'sudo /opt/openlaserpi/current/deployment/raspberry-pi/usb_setup.py'

export function Enrollment({
  config,
  close,
  reload,
}: {
  config: SetupInfo
  close: () => void
  reload: () => Promise<void>
}) {
  const {
    status: { machine: m, time, instance },
    action,
    online,
  } = useApp()
  const { t, language } = useLang()
  const [stage, setStage] = useState<'motion' | 'laser'>('motion')
  const [key, select] = useState('')
  const [gpio, setGpio] = useState(!m.profile.capabilities.homing)
  const fixture = !m.profile.capabilities.homing
  const [pins, change] = useState(emptyWiring)
  const pinCheck = offsets(pins, fixture)
  const [x, minX] = useState(fixture ? '0' : '')
  const [y, minY] = useState(fixture ? '0' : '')
  const [reviewed, review] = useState(false)
  const [isolated, isolate] = useState(false)
  const [pending, working] = useState(false)
  const [file, prepared] = useState<Proposal>()
  const [copied, mark] = useState(false)
  const changed =
    !online ||
    instance !== config.instance ||
    m.profileId !== config.profileId ||
    m.epoch !== config.epoch ||
    m.usb?.active
  const allowed = !changed && !pending && !m.inspection
  const decimal = (s: string) =>
    /^-?\d{1,4}([,.]\d{1,3})?$/.test(s) ? Number(s.replace(',', '.')) : NaN
  const validCoordinate = (v: string) => Math.abs(decimal(v)) <= 5000
  const valid =
    validCoordinate(x) && validCoordinate(y) && (!fixture || (decimal(x) === 0 && decimal(y) === 0))
  const { door, emergencyStop, localEnable } = m.profile.capabilities
  const reviewedInputs = door && emergencyStop && localEnable
  const ready =
    allowed && reviewed && isolated && valid && (gpio ? reviewedInputs && !!pinCheck.values : !!key)
  function reset() {
    review(false)
    isolate(false)
  }
  const command = file ? utility + (language === 'de' ? ' --de ' : ' ') + file.code : ''
  const inTime = file && time < file.expires
  const [issue, fail] = useState<unknown>()
  const send = async () => {
    if (!ready) return
    fail(undefined)
    working(true)
    try {
      const { ticket } = await api<{ ticket: string | null }>('/machine/ports?epoch=' + m.epoch)
      if (!ticket) throw new ApiError('serialReview')
      const proposal = await post<Proposal>('/machine/usb/enroll', {
        instance,
        epoch: m.epoch,
        stage,
        reviewed,
        isolated,
        present: true,
        ticket,
        minX: decimal(x),
        minY: decimal(y),
        ...(gpio ? { pins: pinCheck.values } : { localKey: key }),
      })
      if (!/^[a-f0-9]{64}$/.test(proposal.code)) throw new ApiError('invalid')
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
      <div className="stack usb-setup">
        {changed ? (
          <Notice alert tone="error">
            {t('error.changedState')}
          </Notice>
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
                [t('machinePosition'), file.position.join(' · ') + ' mm'],
                [t('usbLower'), x + ' · ' + y + ' mm'],
                [t('usbOrigin'), file.origin.join(' · ') + ' mm'],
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
                <textarea
                  className="command-line"
                  aria-label={t('usbCommand')}
                  readOnly
                  value={command}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <div className="row between">
                  {navigator.clipboard?.writeText && (
                    <Button
                      onClick={() =>
                        void action(async () => {
                          await navigator.clipboard.writeText(command)
                          mark(true)
                        })
                      }
                    >
                      {copied ? <Check /> : <Copy />}
                      {t(copied ? 'usbCopied' : 'usbCopy')}
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    onClick={() =>
                      void action(async () => {
                        await reload()
                        close()
                      })
                    }
                  >
                    <RefreshCw />
                    {t('usbReload')}
                  </Button>
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <p>{t('usbEnrollIntro')}</p>
            <KeyValue
              items={[
                [t('profile'), m.profile.name],
                [t('firmware'), m.profile.firmware || '—'],
                [t('port'), m.profile.port || '—'],
                [
                  t('usbArea'),
                  (m.profile.width ?? '—') + ' × ' + (m.profile.height ?? '—') + ' mm',
                ],
              ]}
            />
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
            <Notice>{t(stage === 'laser' ? 'usbPromote' : 'usbFirstStage')}</Notice>
            <h3>{t('usbLower')}</h3>
            <small>{t(fixture ? 'usbFixtureHint' : 'usbCoordinatesHint')}</small>
            <div className="form-grid">
              <Field label={t('usbMinX')}>
                <input
                  disabled={pending}
                  inputMode="decimal"
                  value={x}
                  readOnly={fixture}
                  onChange={(e) => {
                    minX(e.target.value)
                    reset()
                  }}
                  aria-invalid={x !== '' && !validCoordinate(x)}
                />
              </Field>
              <Field label={t('usbMinY')}>
                <input
                  disabled={pending}
                  inputMode="decimal"
                  value={y}
                  readOnly={fixture}
                  onChange={(e) => {
                    minY(e.target.value)
                    reset()
                  }}
                  aria-invalid={y !== '' && !validCoordinate(y)}
                />
              </Field>
            </div>
            {fixture ? (
              <small>{t('usbFixedOrigin')}</small>
            ) : (x && !validCoordinate(x)) || (y && !validCoordinate(y)) ? (
              <Notice tone="error" alert>
                {t('usbCoordinateRange')}
              </Notice>
            ) : null}
            <Field label={t('usbInput')}>
              <select
                disabled={fixture || pending}
                value={gpio ? 'gpio' : 'key'}
                onChange={(e) => {
                  setGpio(e.target.value === 'gpio')
                  reset()
                }}
              >
                <option value="key">{t('usbKey')}</option>
                <option value="gpio">{t('usbGpio')}</option>
              </select>
            </Field>
            {gpio ? (
              <>
                {!reviewedInputs && <Notice>{t('usbPinFeedback')}</Notice>}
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
                <Field label={t('usbKey')} help={t('usbKeyPrivacy')}>
                  <select
                    disabled={pending}
                    value={key}
                    onChange={(e) => {
                      select(e.target.value)
                      reset()
                    }}
                  >
                    <option value="">{t(config.keys.length ? 'usbChooseKey' : 'usbNoKey')}</option>
                    {config.keys.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} · {k.event} · {k.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                </Field>
                <small>{t('usbNoSensing')}</small>
              </>
            )}
            <p>
              {t('usbOnlyReads')} <code>? $I $N $$ $G $# ?</code> {t('usbEspChecked')}
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={reviewed}
                disabled={pending}
                onChange={(e) => review(e.target.checked)}
              />
              {t('usbEnrollmentReview')}
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={isolated}
                disabled={pending}
                onChange={(e) => isolate(e.target.checked)}
              />
              {t('usbSetupIsolated')}
            </label>
            {issue != null && <ReadIssue error={issue} />}
            <div className="row between">
              <Button onClick={close} disabled={pending}>
                {t('cancel')}
              </Button>
              <Button disabled={!ready} variant="primary" onClick={() => void action(send)}>
                {t(pending ? 'loading' : 'usbMeasure')}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
