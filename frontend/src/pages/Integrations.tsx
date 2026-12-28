import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, Radio } from 'lucide-react'
import { api } from '../api/http'
import { useApp } from '../components/context'
import { Button, Field, Header, KeyValue, Notice, Panel } from '../components/ui'
import { useLang } from '../locales'

interface Broker {
  enabled: boolean
  host: string
  port: number
  tls: boolean
  username: string
  prefix: string
  discovery: boolean
  discoveryPrefix: string
  language: string
  shareNames: boolean
  period: number
}
interface BrokerStatus {
  config: Broker
  id: string
  connected: boolean
  passwordSet: boolean
  error?: string
}
export function Mqtt() {
  const { t, language } = useLang()
  const { action, online } = useApp()
  const [draft, set] = useState<Broker>()
  const [status, show] = useState<BrokerStatus>()
  const [password, secret] = useState('')
  const [clearPassword, forget] = useState(false)
  const [allowPlaintext, accept] = useState(false)
  const [busy, wait] = useState(false)
  const load = useCallback(async () => {
    const value = await api<BrokerStatus>('/integrations/mqtt')
    show(value)
    set(
      (prev) =>
        prev ?? { ...value.config, language: value.config.host ? value.config.language : language },
    )
  }, [language])
  useEffect(() => {
    void action(load)
  }, [action, load])
  useEffect(() => {
    if (!online || busy || !status?.config.enabled) return
    const timer = setInterval(() => void load().catch(() => show(undefined)), 3500)
    return () => clearInterval(timer)
  }, [load, online, busy, status?.config.enabled])
  const saved = status?.config
  const topic = saved?.prefix + '/' + status?.id
  const pending = async () => {
    if (!draft || busy) return
    wait(true)
    await action(async () => {
      const next = await api<BrokerStatus>('/integrations/mqtt', 'PUT', {
        config: draft,
        password,
        clearPassword,
        allowPlaintext,
      })
      set(next.config)
      secret('')
      accept(false)
      forget(false)
      show(next)
    }, t('saved'))
    wait(false)
  }
  const patch = (p: Partial<Broker>) => set({ ...draft!, ...p })
  return (
    <Panel
      title={
        <>
          <Radio />
          {t('mqtt')}
        </>
      }
      action={
        <span className={'state ' + (status?.connected && online ? 'idle' : '')}>
          <i />
          {t(
            !online || !status
              ? 'unknown'
              : status.connected
                ? 'connected'
                : saved?.enabled
                  ? status.error
                    ? 'disconnected'
                    : 'connecting'
                  : 'disabled',
          )}
        </span>
      }
    >
      <p>{t('mqttHint')}</p>
      {status?.error && <Notice tone="error">{t('error.' + status.error)}</Notice>}
      {draft && status && saved ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void pending()
          }}
        >
          <div className="two-col">
            <fieldset className="stack" disabled={busy}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => patch({ enabled: e.target.checked })}
                />
                {t('enable')} MQTT
              </label>
              <div className="form-grid">
                <Field label={t('mqttServer')}>
                  <input
                    required={draft.enabled}
                    placeholder="mqtt.local"
                    maxLength={253}
                    value={draft.host}
                    onChange={(e) => patch({ host: e.target.value })}
                  />
                </Field>
                <Field label={t('mqttPort')}>
                  <input
                    type="number"
                    required
                    min={1}
                    max={65535}
                    value={draft.port || ''}
                    onChange={(e) => patch({ port: +e.target.value })}
                  />
                </Field>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.tls}
                  onChange={(e) => {
                    patch({
                      tls: e.target.checked,
                      port: [1883, 8883].includes(draft.port)
                        ? e.target.checked
                          ? 8883
                          : 1883
                        : draft.port,
                    })
                    accept(false)
                  }}
                />
                {t('mqttTLS')}
              </label>
              {!draft.tls && draft.enabled && (
                <Notice>
                  <label className="check">
                    <input
                      type="checkbox"
                      required
                      checked={allowPlaintext}
                      onChange={(e) => accept(e.target.checked)}
                    />
                    {t('mqttUnsafe')}
                  </label>
                </Notice>
              )}
              <Field label={t('username')}>
                <input
                  required={draft.enabled}
                  autoComplete="off"
                  maxLength={128}
                  value={draft.username}
                  onChange={(e) => patch({ username: e.target.value })}
                />
              </Field>
              <Field
                label={t('password')}
                help={status.passwordSet ? t('mqttCredentials') : undefined}
              >
                <input
                  autoComplete="new-password"
                  type="password"
                  maxLength={512}
                  required={draft.enabled && !status.passwordSet}
                  disabled={clearPassword}
                  value={password}
                  onChange={(e) => secret(e.target.value)}
                />
              </Field>
              {status.passwordSet && !draft.enabled && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={clearPassword}
                    onChange={(e) => {
                      forget(e.target.checked)
                      secret('')
                    }}
                  />
                  {t('mqttForget')}
                </label>
              )}
            </fieldset>
            <fieldset className="stack" disabled={busy}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.discovery}
                  onChange={(e) => patch({ discovery: e.target.checked })}
                />
                {t('mqttDiscovery')}
              </label>
              <div className="form-grid">
                <Field label={t('mqttTopic')}>
                  <input
                    required
                    value={draft.prefix}
                    maxLength={48}
                    onChange={(e) => patch({ prefix: e.target.value })}
                  />
                </Field>
                <Field label={t('mqttPrefix')}>
                  <input
                    required
                    disabled={!draft.discovery}
                    value={draft.discoveryPrefix}
                    maxLength={48}
                    onChange={(e) => patch({ discoveryPrefix: e.target.value })}
                  />
                </Field>
                <Field label={t('mqttPeriod')}>
                  <input
                    type="number"
                    required
                    min={1}
                    max={60}
                    value={draft.period || ''}
                    onChange={(e) => patch({ period: +e.target.value })}
                  />
                </Field>
                <Field label={t('language')}>
                  <select
                    value={draft.language}
                    onChange={(e) => patch({ language: e.target.value })}
                  >
                    <option value="en">English</option>
                    <option value="de">Deutsch</option>
                  </select>
                </Field>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.shareNames}
                  onChange={(e) => patch({ shareNames: e.target.checked })}
                />
                {t('mqttShare')}
              </label>
              <small>{t('mqttPrivacy')}</small>
              <KeyValue
                items={[
                  [t('mqttDevice'), <code>{status.id}</code>],
                  [t('mqttState'), <code>{topic}/state</code>],
                  [t('mqttEvents'), <code>{topic}/events/job</code>],
                  ...(saved.discovery
                    ? [
                        [
                          t('mqttConfig'),
                          <code>
                            {saved.discoveryPrefix}/device/{status.id}/config
                          </code>,
                        ] as [string, React.ReactNode],
                      ]
                    : []),
                ]}
              />
            </fieldset>
          </div>
          <div className="row end">
            <Button
              onClick={() => {
                set(saved)
                forget(false)
                secret('')
                accept(false)
              }}
            >
              {t('resetValue')}
            </Button>
            <Button
              disabled={busy || !online || (draft.enabled && clearPassword)}
              type="submit"
              variant="primary"
            >
              {t(busy ? 'loading' : 'save')}
            </Button>
          </div>
        </form>
      ) : (
        <Button onClick={() => void action(load)}>{t('retry')}</Button>
      )}
      <Notice>{t('mqttIntent')}</Notice>
    </Panel>
  )
}
export default function Integrations() {
  const { t } = useLang()
  const { admin, navigate } = useApp()
  return (
    <>
      <Header title={t('integrations')} />
      {admin ? <Mqtt /> : <Notice tone="info">{t('mqttAdmin')}</Notice>}
      <Panel
        title={t('lightburnTitle')}
        action={
          <Button onClick={() => navigate('files')}>
            {t('files')}
            <ArrowRight />
          </Button>
        }
      >
        <p>{t('lightburnHint')}</p>
      </Panel>
    </>
  )
}
