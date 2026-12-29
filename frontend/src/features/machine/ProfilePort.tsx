import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { api } from '../../api/http'
import type { Port } from '../../api/types'
import { useLang, describe } from '../../locales'
import { Button, Field, IconButton } from '../../components/ui'
import { usePortWatch } from '../usb/usePortWatch'
import { useApp } from '../../components/context'
import { portSuggestion } from '../usb/serialOptions'

// Inventory is passive. Only a deliberate selection may change the draft.
export function ProfilePort({
  value,
  adding,
  choose,
}: {
  value: string
  adding: boolean
  choose: (path: string) => void
}) {
  const { t } = useLang()
  const { online } = useApp()
  const [ports, found] = useState<Port[]>([])
  const [manual, setManual] = useState(false)
  const [request, refresh] = useState(0)
  const [loading, pending] = useState(true)
  const [error, fail] = useState<unknown>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    pending(online)
    fail(undefined)
    found([])
    if (!online) return
    void api<{ ports: Port[] }>('/machine/ports', 'GET', undefined, signal)
      .then((result) => {
        if (!signal.aborted) found(result.ports)
      })
      .catch((e) => {
        if (!signal.aborted) fail(e)
      })
      .finally(() => {
        if (!signal.aborted) pending(false)
      })
    return () => {
      controller.abort()
    }
  }, [request, online])
  usePortWatch<{ ports: Port[] }>(
    '/machine/ports',
    online && !loading && !manual && !error,
    (result) => {
      if (JSON.stringify(ports) !== JSON.stringify(result.ports)) found(result.ports)
    },
    (e) => {
      found([])
      fail(e)
    },
    true,
  )
  const match = portSuggestion(ports, value)
  const absent = !!value && !manual && !match
  const stable = value && match !== value && match.startsWith('/dev/serial/by-id/')
  const suggested = !manual && (!value || stable) && match && ports.find((p) => p.path === match)
  return (
    <div className="stack small-gap">
      <div className="port-picker">
        <Field label={t(adding ? 'profileSerial' : 'setupPortChoice')}>
          <select
            value={manual ? 'manual' : value}
            onChange={(e) => {
              const next = e.target.value
              setManual(next === 'manual')
              if (next !== 'manual') choose(next)
            }}
          >
            <option value="">
              {t(loading ? 'loading' : ports.length ? 'profilePortLater' : 'profileNone')}
            </option>
            {value && !ports.some((d) => d.path === value) && (
              <option value={value}>{value}</option>
            )}
            {ports.map((p) => (
              <option key={p.path} value={p.path}>
                {p.description} · {p.path}
              </option>
            ))}
            <option value="manual">{t('setupManual')}</option>
          </select>
        </Field>
        <IconButton
          label={t('surveyRetry')}
          disabled={loading || !online}
          onClick={() => refresh(request + 1)}
        >
          <RefreshCw />
        </IconButton>
      </div>
      {manual && (
        <Field label={t('port')}>
          <input
            maxLength={250}
            spellCheck={false}
            value={value}
            onChange={(e) => choose(e.target.value)}
          />
        </Field>
      )}
      {!online ? null : error != null ? (
        <small role="alert" className="profile-error">
          {describe(error, t)}
        </small>
      ) : (
        !loading &&
        (absent ? (
          <small role="status">{t('profileAbsent')}</small>
        ) : suggested ? (
          <div className="row wrap port-suggestion">
            <small role="status">
              {stable && (
                <>
                  {t('profileStablePort')}
                  <br />
                </>
              )}
              {suggested.description} · {suggested.path}
            </small>
            <Button onClick={() => choose(suggested.path)}>{t('profileUsePort')}</Button>
          </div>
        ) : !manual && !ports.length ? (
          <small role="status">{t('watchUSB')}</small>
        ) : null)
      )}
    </div>
  )
}
