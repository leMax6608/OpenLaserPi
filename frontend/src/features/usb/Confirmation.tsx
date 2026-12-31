import { useState, useEffect } from 'react'
import { CheckCircle2, Keyboard, CircleDot, ShieldAlert } from 'lucide-react'
import type { ReviewWindow } from '../useReviewWindow'
import { JobFacts } from '../../components/JobFacts'
import { useApp } from '../../components/context'
import { Button, KeyValue, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { execute, cancelPlan, type Review } from './review'
import './usb.css'

export default function Confirmation({
  review: r,
  close,
}: {
  review: Review & { stillHere: ReviewWindow }
  close: () => void
}) {
  const { t, number } = useLang()
  const {
    status: { machine: m, instance },
    online,
    action,
  } = useApp()
  const usb = m.usb
  const [present, here] = useState(false)
  const [protectedSetup, secure] = useState(false)
  const [busy, working] = useState(false)
  const stale =
    !online ||
    r.instance !== instance ||
    r.epoch !== m.epoch ||
    !usb?.active ||
    !usb.owned ||
    !usb.reviewMs ||
    usb.uncertain ||
    usb.requestId !== r.requestId
  // With direct browser control the final button acknowledges the displayed conditions.
  // Hardware-input installations still require a matching local event.
  const positioning =
    !r.emitting &&
    !r.job &&
    !r.jobSummary &&
    ['jog', 'home', 'return', 'origin', 'moveTo', 'dryFrame'].includes(r.action)
  const panel = usb?.method === 'panel'
  const checked = panel || (present && (positioning || protectedSetup))
  const confirmed = !stale && (panel ? usb?.panelReady : usb?.confirmed)
  const onKey = usb?.method === 'key'
  const cancel = () => {
    if (busy) return
    close()
    cancelPlan(r.requestId)
  }
  useEffect(() => {
    // Dismiss only the pending review. Operations already submitted are owned
    // by the server, including when a browser is backgrounded.
    if (busy) return
    const leave = () => {
      close()
      cancelPlan(r.requestId)
    }
    const { stillHere } = r
    if (!stillHere()) {
      leave()
      return
    }
    stillHere.signal.addEventListener('abort', leave, { once: true })
    return () => stillHere.signal.removeEventListener('abort', leave)
  }, [busy, close, r])
  async function submit() {
    if (!r.stillHere() || !checked || !confirmed || busy) return
    working(true)
    if (await action(() => execute(r))) close()
    else working(false)
  }
  const label = t('usbAction.' + r.action)
  const hint =
    r.action === 'jog'
      ? r.axis + ' ' + number(r.delta ?? 0, ' mm', 4) + ' · ' + number(r.speed ?? 0, ' mm/min', 2)
      : r.action === 'air'
        ? t(r.enabled ? 'on' : 'off')
        : r.title
  return (
    <Modal title={label} close={cancel}>
      <div className="stack usb-confirm">
        <KeyValue
          items={[
            [t('profile'), m.profile.name],
            [t('mode'), t(r.emitting ? 'usbLaser' : 'usbMotion')],
            ...(hint ? [[label, hint] as [string, string]] : []),
            ...(r.jobSummary?.material
              ? [[t('material'), r.jobSummary.material] as [string, string]]
              : []),
            ...(r.target
              ? ([
                  [
                    t(r.action === 'dryFrame' ? 'travelCorner' : 'travelPoint'),
                    'X ' + number(r.target.x, ' mm', 4) + ' · Y ' + number(r.target.y, ' mm', 4),
                  ],
                  ...(r.action === 'dryFrame'
                    ? [
                        [
                          t('size'),
                          number(r.target.width, '', 4) + ' × ' + number(r.target.height, ' mm', 4),
                        ],
                      ]
                    : []),
                  [t('speed'), number(r.speed, ' mm/min', 4)],
                ] as [string, string][])
              : []),
          ]}
        />
        {r.jobSummary && <JobFacts report={r.jobSummary} />}
        {stale ? (
          <Notice tone="error" alert>
            {t('error.usbReviewExpired')}
          </Notice>
        ) : (
          <>
            <Notice tone={r.emitting ? 'error' : 'warning'}>
              {t(r.emitting ? 'usbEmissionWarning' : 'usbIsolationWarning')}
            </Notice>
            {panel ? (
              <p>
                {t('usbPanelStart')}{' '}
                {t(positioning ? 'usbPositionCheck' : r.job ? 'usbJobPresent' : 'usbPresent')}{' '}
                {!positioning && t(r.emitting ? 'usbLaserProtection' : 'usbMotionProtection')}
              </p>
            ) : (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={present}
                    onChange={(e) => here(e.target.checked)}
                  />
                  {t(positioning ? 'usbPositionCheck' : r.job ? 'usbJobPresent' : 'usbPresent')}
                </label>
                {!positioning && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={protectedSetup}
                      onChange={(e) => secure(e.target.checked)}
                    />
                    {t(r.emitting ? 'usbLaserProtection' : 'usbMotionProtection')}
                  </label>
                )}
                <div className={'local-step' + (confirmed ? ' confirmed' : '')} role="status">
                  {confirmed ? <CheckCircle2 /> : onKey ? <Keyboard /> : <CircleDot />}
                  <div>
                    <b>
                      {t(confirmed ? 'usbConfirmed' : onKey ? 'usbPressKey' : 'usbPressButton')}
                    </b>
                    <small>{t(confirmed ? 'usbConfirmExpires' : 'usbGesture')}</small>
                  </div>
                </div>
              </>
            )}
            <small className="usb-countdown" aria-live="off">
              {t(confirmed && !panel ? 'usbKeyTime' : 'usbTimeLeft', {
                seconds: Math.ceil(
                  (confirmed && !panel ? usb.confirmationMs : usb.reviewMs) / 1000,
                ),
              })}
            </small>
          </>
        )}
        <div className="row between">
          <Button onClick={cancel} disabled={busy}>
            {t('cancel')}
          </Button>
          <Button
            variant={r.emitting ? 'stop' : 'primary'}
            disabled={!checked || !confirmed || busy}
            onClick={() => void submit()}
          >
            {r.emitting && <ShieldAlert />}
            {label}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
