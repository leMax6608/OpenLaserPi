import { useEffect, useRef, useState } from 'react'
import { Check, Copy, RefreshCw } from 'lucide-react'
import { api, ApiError } from '../../api/http'
import { Button, KeyValue, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import type { SetupInfo } from './Enrollment'

type Installed = { installation: string | null }

export function LocalCommand({ value }: { value: string }) {
  const { t } = useLang()
  const field = useRef<HTMLTextAreaElement>(null)
  const [state, report] = useState<'default' | 'copied' | 'selected'>('default')
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
        report('copied')
        return
      }
    } catch {
      // Clipboard access may be missing on the LAN or denied by the browser.
    }
    const input = field.current
    if (!input) return
    input.focus()
    input.select()
    input.setSelectionRange(0, input.value.length)
    report('selected')
  }
  return (
    <div className="stack small-gap">
      <textarea
        ref={field}
        className="command-line"
        aria-label={t('usbCommand')}
        readOnly
        spellCheck={false}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="row">
        <Button onClick={() => void copy()}>
          {state === 'copied' ? <Check /> : <Copy />}
          {t(state === 'copied' ? 'usbCopied' : 'usbCopy')}
        </Button>
        {state === 'selected' && <small role="status">{t('usbSelectionHint')}</small>}
      </div>
    </div>
  )
}

// Only check the root-installed record while a specific review is visible.
// Do not scan USB devices in this loop. No callback here can open a port.
export function LocalInstallation({
  config,
  expected,
  stage,
  ready,
}: {
  config: SetupInfo
  expected: string
  stage: 'motion' | 'laser'
  ready: (info: SetupInfo) => void
}) {
  const { t } = useLang()
  const [attempt, retry] = useState(0)
  const [busy, checking] = useState(false)
  const [error, fail] = useState<unknown>()
  const { instance, epoch, profileId } = config
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: number
    let pending = false
    const inspect = async () => {
      if (pending || signal.aborted || document.visibilityState !== 'visible') return
      clearTimeout(timer)
      pending = true
      checking(true)
      fail(undefined)
      const request = AbortSignal.any([signal, AbortSignal.timeout(8000)])
      try {
        const query = new URLSearchParams({ instance, epoch: String(epoch) })
        const result = await api<Installed>(
          '/machine/usb/installation?' + query,
          'GET',
          undefined,
          request,
        )
        if (signal.aborted || document.visibilityState !== 'visible') return
        if (!expected || result.installation !== expected) {
          timer = window.setTimeout(inspect, 4000)
          return
        }
        // An installation receipt alone is not evidence that the actual
        // device and inputs are available. Refresh inventory once on a match.
        const info = await api<SetupInfo>('/machine/usb/configuration', 'GET', undefined, request)
        if (signal.aborted || document.visibilityState !== 'visible') return
        if (info.issue) throw new ApiError(info.issue)
        if (
          info.installation !== expected ||
          info.stage !== stage ||
          info.instance !== instance ||
          info.epoch !== epoch ||
          info.profileId !== profileId
        ) {
          throw new ApiError('changedState')
        }
        ready(info)
      } catch (e) {
        if (!signal.aborted) fail(e)
      } finally {
        pending = false
        if (!signal.aborted) checking(false)
      }
    }
    const visible = () => {
      if (document.visibilityState === 'visible') void inspect()
    }
    document.addEventListener('visibilitychange', visible)
    timer = window.setTimeout(inspect, attempt ? 0 : 2400)
    return () => {
      clearTimeout(timer)
      controller.abort()
      document.removeEventListener('visibilitychange', visible)
    }
  }, [attempt, expected, stage, epoch, instance, profileId, ready])

  return (
    <div className="stack small-gap">
      {!!error && (
        <Notice tone="error" alert>
          {describe(error, t)}
        </Notice>
      )}
      <div className="row between">
        {!error && <small role="status">{t('usbAwaitLocal')}</small>}
        <Button disabled={busy} onClick={() => retry((v) => v + 1)}>
          <RefreshCw />
          {t('usbReload')}
        </Button>
      </div>
    </div>
  )
}

export function ReviewedInputs({ config }: { config: SetupInfo }) {
  const { t, number } = useLang()
  const motion = config.motion
  if (!motion)
    return (
      <Notice tone="error" alert>
        {t('error.motionReview')}
      </Notice>
    )
  const device = config.keys.find((k) => k.id === motion.key)
  return (
    <>
      <h3>{t('usbVerifiedValues')}</h3>
      <KeyValue
        items={[
          [t('usbLower'), number(motion.minX, '', 3) + ' · ' + number(motion.minY, ' mm', 3)],
          [t('usbInput'), motion.pins ? t('usbGpio') : t('usbKey')],
        ]}
      />
      {motion.pins ? (
        <details>
          <summary>{t('usbInputsTitle')}</summary>
          <KeyValue
            items={Object.entries(motion.pins)
              .filter(([, v]) => v != null)
              .map(([k, v]) => [
                t(k === 'chip' ? 'usbChipName' : k === 'label' ? 'usbChipLabel' : 'usbLine.' + k),
                String(v),
              ])}
          />
        </details>
      ) : (
        <>
          {device ? (
            <b>
              {device.name} · {device.event} · {device.id.slice(0, 8)}
            </b>
          ) : (
            <Notice tone="error" alert>
              {t('error.keyUnavailable')}
            </Notice>
          )}
          <small>{t('usbNoSensing')}</small>
        </>
      )}
      <small>{t('usbVerifiedValuesHint')}</small>
    </>
  )
}
