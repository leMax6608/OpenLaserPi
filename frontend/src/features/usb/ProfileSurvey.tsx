import { usePortWatch } from './usePortWatch'
import { baudRates, surveySelection, onTicketExpiry } from './serialOptions'
import { useState, useEffect, useCallback, useRef } from 'react'
import { Cable, RefreshCw } from 'lucide-react'
import { api, post } from '../../api/http'
import type { Profile } from '../../api/types'
import { useApp } from '../../components/context'
import { ReadIssue, ReadStatus, type StatusReply } from './ReadIssue'
import { useLang } from '../../locales'
import { Field, Notice, Button, Modal } from '../../components/ui'
import { reviseLaser } from '../machine/profileActions'
import { useReviewWindow } from '../useReviewWindow'
import { type SurveyProposal, type Inventory, type PortChoice, type Survey } from './survey'
import type { Stamp } from './review'
import './usb.css'
import { SurveyResult } from './SurveyResult'

// Only used to review a copy of the exact result already requested by the user.
// The ticket has been consumed and is never submitted for a second read.
export type CompletedSurvey = { report: Survey; inventory: Inventory; ticket: string }
export function ProfileSurvey({
  completed,
  proposal,
  close,
  inline = false,
  saved = close,
}: {
  completed?: CompletedSurvey
  proposal?: SurveyProposal
  close: () => void
  inline?: boolean
  saved?: () => void
}) {
  const { t } = useLang()
  const {
    status: { machine: m, instance },
    action,
    online,
  } = useApp()
  const [error, fail] = useState<unknown>()
  const [reply, received] = useState<StatusReply>()
  const [stamp] = useState<Stamp>({ instance, epoch: m.epoch })
  const [savedPort] = useState(proposal?.port ?? m.profile.port)
  const [inventory, display] = useState<Inventory | undefined>(completed?.inventory)
  const [expired, expire] = useState(false)
  const [changed, markChanged] = useState(false)
  const [unavailable, markUnavailable] = useState(false)
  const portInput = useRef<HTMLSelectElement>(null)
  const [selected, select] = useState(completed?.ticket ?? '')
  const [baud, choose] = useState(proposal?.baud ?? m.profile.baud)
  const [busy, working] = useState(false)
  const [isolated, isolate] = useState(false)
  const visit = useReviewWindow(isolate)
  const [result, show] = useState<Survey | undefined>(completed?.report)
  const port = inventory?.ports.find((p) => p.ticket === selected)
  const query = new URLSearchParams({
    instance: stamp.instance,
    epoch: String(stamp.epoch),
  }).toString()
  const fresh =
    online && instance === stamp.instance && m.epoch === stamp.epoch && !m.fault && !m.usb?.active
  const load = useCallback(
    async (previous?: PortChoice, replaced = false, previousGeneration?: string) => {
      markChanged(replaced)
      markUnavailable(false)
      isolate(false)
      select('')
      expire(false)
      display(undefined)
      show(undefined)
      working(true)
      try {
        const loaded = await action(async () => {
          const list = await api<Inventory>('/machine/usb/inventory?' + query)
          display(list)
          if (previousGeneration && previousGeneration !== list.generation) {
            markChanged(true)
            received(undefined)
          } else if (!replaced) select(surveySelection(list.ports, savedPort, previous))
        })
        markUnavailable(!loaded)
      } finally {
        working(false)
      }
    },
    [action, query, savedPort],
  )
  useEffect(() => {
    if (!completed) void load()
  }, [completed, load])
  // A read consumes a one-shot ticket. Its displayed result must not
  // silently follow a different device, even if a path is reused.
  const returnToPorts = () => load(port, changed, inventory?.generation)
  usePortWatch(
    !!inventory?.generation &&
      fresh &&
      !busy &&
      (result ? !changed && !unavailable && !result.issue : !expired) &&
      !m.inspection,
    (list) => {
      if (!inventory || inventory.generation === list.generation) return
      if (result) {
        markChanged(true)
        return
      }
      fail(undefined)
      received(undefined)
      void load(undefined, inventory.ports.length > 0)
    },
    () => {
      if (result) {
        markUnavailable(true)
        return
      }
      isolate(false)
      select('')
      display(undefined)
      markUnavailable(true)
    },
    !inline || !!result,
  )
  useEffect(() => {
    if (!inventory?.ports.length) return
    return onTicketExpiry(() => {
      expire(true)
      isolate(false)
    })
  }, [inventory])
  async function read(statusOnly = false) {
    const current = visit()
    if (!fresh || expired || busy || m.inspection || !isolated || !port || !current()) return
    isolate(false)
    working(true)
    fail(undefined)
    received(undefined)
    const query = { ...stamp, ticket: port.ticket, baud, isolated, present: true, statusOnly }
    try {
      if (statusOnly) {
        const result = await post<StatusReply>('/machine/usb/survey', query)
        received(result)
        await load(port, false, inventory?.generation)
      } else show(await post<Survey>('/machine/usb/survey', query))
    } catch (e) {
      fail(e)
      await load(port, false, inventory?.generation)
    } finally {
      isolate(false)
      working(false)
    }
  }
  async function recheck() {
    // No epoch parameter means no review ticket and no serial access.
    if (!inventory?.generation || !fresh || busy || changed) return false
    working(true)
    try {
      const latest = await api<{ generation: string }>('/machine/ports')
      markUnavailable(false)
      if (latest.generation === inventory.generation) return true
      markChanged(true)
    } catch {
      markUnavailable(true)
    } finally {
      working(false)
    }
    return false
  }
  async function save(profile: Profile, update: boolean) {
    if (!fresh || busy || !result || result.issue || changed || unavailable) return
    const current = visit()
    if (!current() || !(await recheck()) || !current()) return
    working(true)
    const done = await action(() =>
      update
        ? reviseLaser(m.profileId, m.revision, stamp, profile)
        : post('/profiles/select-new', { ...stamp, profile }),
    )
    working(false)
    if (done) saved()
  }
  function pick(ticket: string) {
    select(ticket)
    markChanged(false)
    fail(undefined)
    received(undefined)
    isolate(false)
  }
  const rejected = inventory?.exclusions
  const restricted = !!(
    rejected &&
    (rejected.duplicate || rejected.unsupported || rejected.overflow)
  )
  const single =
    inventory?.ports.length === 1 && !selected && !changed && !savedPort && !restricted
      ? inventory.ports[0]
      : undefined
  const missing = savedPort && !port && !inventory?.ports.some((item) => item.path === savedPort)
  const body = (
    <div className="stack small-gap usb-setup usb-survey">
      {!fresh ? (
        <Notice tone="error" alert>
          {t('error.changedState')}
        </Notice>
      ) : result && inventory && port ? (
        <SurveyResult
          proposal={proposal}
          report={result}
          inventory={inventory}
          baud={baud}
          port={port.path}
          busy={busy}
          save={(p, update) => void save(p, update)}
          changed={changed}
          unavailable={unavailable}
          retry={() => void recheck()}
          back={() => void returnToPorts()}
        />
      ) : (
        <>
          {error != null && <ReadIssue error={error} />}
          {reply && <ReadStatus reply={reply} />}
          {changed && inventory && !expired && <Notice>{t('usbListChanged')}</Notice>}
          {expired && <Notice alert>{t('surveyExpired')}</Notice>}
          {restricted && rejected && (
            <Notice>
              {rejected.duplicate > 0 && (
                <div>{t('surveyDuplicateDevices', { count: rejected.duplicate })}</div>
              )}
              {rejected.unsupported > 0 && (
                <div>{t('surveyUnsupportedDevices', { count: rejected.unsupported })}</div>
              )}
              {rejected.overflow > 0 && (
                <div>{t('surveyExcessDevices', { count: rejected.overflow })}</div>
              )}
            </Notice>
          )}
          {inventory && inventory.ports.length > 0 ? (
            <div className="stack small-gap">
              {missing && (
                <small role="status">
                  {t('profileAbsent')} <code>{savedPort}</code>
                </small>
              )}
              {single ? (
                <div className="row wrap plate-choice usb-single">
                  <div>
                    <strong>{single.description}</strong>
                    <code>{single.path}</code>
                  </div>
                  <Button
                    disabled={busy || expired || m.inspection}
                    onClick={() => {
                      pick(single.ticket)
                      requestAnimationFrame(() => portInput.current?.focus())
                    }}
                  >
                    <Cable />
                    {t('profileUsePort')}
                  </Button>
                </div>
              ) : (
                <Field label={t('setupPortChoice')}>
                  <select
                    ref={portInput}
                    value={selected}
                    disabled={busy || expired}
                    onChange={(e) => pick(e.target.value)}
                  >
                    <option value="">{t('surveyChoose')}</option>
                    {inventory.ports.map((dev) => (
                      <option key={dev.ticket} value={dev.ticket}>
                        {dev.description} · {dev.path}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <details>
                <summary>
                  {t('baud')} · {baud}
                </summary>
                <Field label={t('baud')}>
                  <select
                    value={baud}
                    disabled={busy || expired}
                    onChange={(e) => {
                      choose(Number(e.target.value))
                      fail(undefined)
                      received(undefined)
                      isolate(false)
                    }}
                  >
                    {baudRates.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </Field>
              </details>
            </div>
          ) : busy ? (
            <p role="status">{t('loading')}</p>
          ) : unavailable ? (
            <Notice alert>{t('usbListFailed')}</Notice>
          ) : restricted ? null : (
            <Notice>
              {t('surveyNoPort')} {inventory && !error && t('watchUSB')}
            </Notice>
          )}
          {port && (
            <>
              <div className="survey-selected">
                <code>{port.path}</code>
                {port.path === savedPort && <small>{t('usbDeviceHint')}</small>}
              </div>
              <details>
                <summary>{t('surveyOnly')}</summary>
                <p>{t('surveyDescription')}</p>
                <p>
                  <code>? $I $N $$ $G $# ?</code> · {t('usbEspChecked')}
                </p>
                <pre>{inventory?.named.map((k) => '[' + k + ']').join(' ')}</pre>
              </details>
              <Notice>{t('surveyWarning')}</Notice>
              <label className="check">
                <input
                  type="checkbox"
                  disabled={busy || m.inspection || expired}
                  checked={isolated}
                  onChange={(e) => isolate(e.target.checked)}
                />
                {t('usbSetupIsolated')}
              </label>
            </>
          )}
          <div className="row survey-actions">
            <Button
              title={t('surveyRetry')}
              aria-label={t('surveyRetry')}
              className={port && !expired ? 'survey-rescan' : ''}
              disabled={busy || m.inspection}
              onClick={() => {
                fail(undefined)
                received(undefined)
                void returnToPorts()
              }}
            >
              <RefreshCw />
              <span>{t('surveyRetry')}</span>
            </Button>
            {port && (
              <>
                <Button
                  disabled={!isolated || busy || m.inspection || expired}
                  onClick={() => void read(true)}
                >
                  {t('usbTest')}
                </Button>
                <Button
                  variant="primary"
                  disabled={!isolated || busy || m.inspection || expired}
                  onClick={() => void read()}
                >
                  <Cable />
                  {t(busy && port ? 'surveyBusy' : 'surveyRead')}
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
  if (inline && !(result && fresh))
    return (
      <div className="survey-inline" role="group" aria-label={t('surveyTitle')}>
        {body}
      </div>
    )
  return (
    <Modal
      title={t('surveyTitle')}
      close={() => {
        if (busy) return
        if (inline) void returnToPorts()
        else close()
      }}
      wide
    >
      {body}
    </Modal>
  )
}
