import { useState, useRef } from 'react'
import { PlugZap, ListChecks } from 'lucide-react'
import { api, ApiError } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Notice, Modal } from '../../components/ui'
import { useLang } from '../../locales'
import type { Discovery } from '../Inspection'
import { useReviewWindow } from '../useReviewWindow'
import { Findings } from './Findings'
import type { Survey } from './survey'
import { savedDevice } from './savedDevice'
import { ProfileSurvey, type CompletedSurvey } from './ProfileSurvey'
import { ReadIssue } from './ReadIssue'

// A single explicit click confirms isolation for one diagnostic session.
// No stored consent, automatic reconnect or fallback to another serial device.
export function QuickCheck({ generation }: { generation: string | null }) {
  const { t } = useLang()
  const {
    status: { machine: m, instance },
    online,
    action,
  } = useApp()
  const begin = useReviewWindow()
  const [pending, setPending] = useState<'state' | 'controller'>()
  const [reading, display] = useState<CompletedSurvey>()
  const [copy, edit] = useState(false)
  const close = () => {
    edit(false)
    display(undefined)
  }
  const [failure, fail] = useState<unknown>()
  const [finished, finish] = useState(false)
  const lock = useRef(false)
  const disabled =
    !!pending || !!reading || !generation || m.inspection || !online || m.state !== 'disconnected'
  function inspect(kind: 'state' | 'controller', isolated: boolean) {
    if (!isolated || disabled || lock.current) return
    const visit = begin()
    if (!visit()) return
    lock.current = true
    setPending(kind)
    fail(undefined)
    finish(false)
    void action(async () => {
      try {
        const signal = AbortSignal.any([visit.signal, AbortSignal.timeout(45000)])
        if (kind === 'controller') {
          const stamp = { instance, epoch: m.epoch }
          const { inventory, ticket } = await savedDevice(stamp, generation, signal)
          if (!visit()) return
          const report = await api<Survey>(
            '/machine/usb/survey',
            'POST',
            {
              ...stamp,
              ticket,
              baud: m.profile.baud,
              present: true,
              isolated,
            },
            signal,
          )
          if (visit()) display({ report, inventory, ticket })
          return
        }
        const review = await api<Discovery>(
          '/machine/ports?epoch=' + m.epoch,
          'GET',
          undefined,
          signal,
        )
        if (!visit()) return
        const matches = review.ports.filter(
          (p) => p.path === m.profile.port || p.device === m.profile.port,
        )
        if (review.generation !== generation) throw new ApiError('serialReview', 409)
        if (!review.enabled || !review.ticket || !review.queries?.length || matches.length !== 1) {
          fail('missing')
          return
        }
        await api<unknown>(
          '/machine/inspect',
          'POST',
          { ticket: review.ticket, watch: true, isolated },
          signal,
        )
        if (visit()) finish(true)
      } catch (error) {
        if (visit()) {
          if (error instanceof ApiError && error.code === 'inspectionEnded') finish(true)
          else fail(error)
        }
      } finally {
        lock.current = false
        setPending(undefined)
      }
    })
  }
  if (m.observation) return null
  if (reading && copy) return <ProfileSurvey completed={reading} close={close} />
  return (
    <div className="stack small-gap">
      <p id="quick-confirm">{t('quickConfirm')}</p>
      <div className="quick-actions">
        <div>
          <Button
            aria-describedby="quick-confirm"
            disabled={disabled}
            value="confirm-isolated"
            onClick={(e) => inspect('controller', e.currentTarget.value === 'confirm-isolated')}
          >
            <ListChecks />
            {t(pending === 'controller' ? 'surveyBusy' : 'controllerProbe')}
          </Button>
          <small>
            {t(m.profile.firmware === '1.1h.20220925' ? 'controllerEspScope' : 'controllerScope')}
          </small>
        </div>
        <div>
          <Button
            aria-describedby="quick-confirm"
            disabled={disabled}
            value="confirm-isolated"
            onClick={(e) => inspect('state', e.currentTarget.value === 'confirm-isolated')}
          >
            <PlugZap />
            {t(pending === 'state' ? 'loading' : 'usbCheckStatus')}
          </Button>
          <small>{t('usbQuickScope')}</small>
        </div>
      </div>
      {reading && (
        <Modal title={t('surveyStatus')} close={close} wide>
          <div className="usb-setup survey-result">
            <div className="survey-content stack small-gap">
              <small>{t('controllerClosed')}</small>
              {m.profile.firmware && reading.report.firmware !== m.profile.firmware && (
                <Notice alert tone="error">
                  {t('error.firmware')}
                </Notice>
              )}
              <Findings report={reading.report} />
            </div>
            <div className="survey-footer">
              <div className="row survey-buttons">
                {!reading.report.issue && (
                  <Button onClick={() => edit(true)}>{t('controllerCopy')}</Button>
                )}
                <Button variant="primary" onClick={close}>
                  {t('close')}
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
      {finished && <small role="status">{t('quickEnded')}</small>}
      {failure === 'missing' ? (
        <Notice alert>{t('quickMissing')}</Notice>
      ) : (
        failure != null && <ReadIssue error={failure} />
      )}
    </div>
  )
}
