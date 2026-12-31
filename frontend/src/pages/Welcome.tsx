import { NameOnlyChoice } from '../components/DeviceLogin'
import { useState, useRef, useLayoutEffect } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { Brand, Button, Field, LanguageSelect, ThemeSelect, Notice } from '../components/ui'
import { useLang, describe } from '../locales'
import { api, post, ApiError } from '../api/http'
import type { Setup, User } from '../api/types'
import { SetupEquipment, type SetupChoice } from '../features/machine/SetupEquipment'
import { namedLaser } from '../features/newLaser'
import { profileIdentity } from '../features/machine/profileDraft'

function measureSetup(step: 'roundtrip' | 'status', start: number) {
  // Timing is diagnostic only. Restricted browser APIs must not prevent
  // a session from opening or a form from being unlocked.
  try {
    const name = 'openlaserpi.setup.' + step
    performance.clearMeasures(name)
    performance.measure(name, { start })
  } catch {
    // Older engines may not support a numeric start mark.
  }
}

function confirmedAccount(user: User) {
  if (!user?.id || !user.name || !['admin', 'operator', 'monitor'].includes(user.role))
    throw new ApiError('offline', 0)
  return user
}

async function setupAccount(data: unknown) {
  const started = performance.now()
  try {
    return confirmedAccount(await post<User>('/setup', data))
  } catch (error) {
    // A truncated 2xx response can follow a committed setup. Read the
    // current state before allowing another explicit submission.
    if (!(error instanceof ApiError)) throw new ApiError('offline', 0)
    throw error
  } finally {
    measureSetup('roundtrip', started)
  }
}

export function Welcome({
  setup,
  signedIn,
  pendingDrawing,
  configured,
}: {
  configured: () => void
  setup: Setup
  pendingDrawing?: boolean
  signedIn: (user: User) => void
}) {
  const { language, theme, t } = useLang()
  const form = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const [slow, waiting] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [checking, verify] = useState(false)

  const [reading, load] = useState(false)
  const [name, setName] = useState('')
  const [local, chooseLocal] = useState(false)
  const [pairing, pair] = useState(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [choice, setChoice] = useState<SetupChoice>({ profile: 'simulator', custom: null })
  const [camera, chooseCamera] = useState(false)
  const [mqtt, chooseBroker] = useState(false)
  const [options, expand] = useState(false)
  const [safety, accept] = useState(false)
  const [checked, check] = useState(false)
  const login = setup.ready
  const { profile, custom } = choice
  const sim = !custom || custom.protocol === 'simulator'
  const focusAfterRender = useRef<string | null>(null)
  function invalid(reason: string, field: string) {
    focusAfterRender.current = field
    setError(new ApiError(reason))
  }
  useLayoutEffect(() => {
    const target = focusAfterRender.current
    if (!target || busy) return
    focusAfterRender.current = null
    form.current?.querySelector<HTMLElement>(target)?.focus()
  }, [busy, error])

  function continueSetup(user: User) {
    const extras = [!sim && 'profile', camera && 'camera', mqtt && 'mqtt'].filter(Boolean)
    location.hash =
      !camera && !mqtt ? (sim ? '/dashboard' : '/machine') : '/connections/' + extras.join('-')
    signedIn(user)
  }
  async function checkSetup() {
    if (checking) return
    const started = performance.now()
    setUncertain(true)
    verify(true)
    setError(undefined)
    try {
      const state = await api<Setup>('/setup')
      if (typeof state?.ready !== 'boolean') throw new ApiError('offline', 0)
      if (state.ready) {
        try {
          continueSetup(confirmedAccount(await api<User>('/me')))
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) configured()
          else throw e
        }
      } else {
        setUncertain(false)
        setError(new ApiError('setupInterrupted'))
      }
    } catch (error) {
      setError(error)
    } finally {
      verify(false)
      measureSetup('status', started)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending.current || busy || reading || uncertain) return
    setError(undefined)
    if (!login) {
      if (!/^[a-zA-Z0-9._-]{2,48}$/.test(name)) return invalid('setupName', '[name=username]')
      if (!password && !local) return invalid('chooseSignIn', '[name=password]')
      if (setup.codeRequired && !code.trim()) return invalid('pairing', '[name=setupCode]')
      check(true)
      if (custom && Object.keys(profileIdentity(namedLaser(custom), t).errors).length)
        return invalid('setupIdentity', '[aria-invalid=true]')
      if (!safety) return invalid('safety', '[name=safety]')
    } else if ((!password && pairing) || !name)
      return invalid('badLogin', name ? '[name=password]' : '[name=username]')
    sending.current = true
    setBusy(true)
    const timer = login ? undefined : window.setTimeout(() => waiting(true), 1800)
    try {
      const account = {
        name,
        password: local ? '' : password,
        nameOnly: login ? !password && !pairing : local,
      }
      const user = login
        ? await post<User>('/login', { ...account, pairing })
        : await setupAccount({
            ...account,
            language,
            theme,
            mode: sim ? 'simulation' : 'diagnostics',
            profile,
            custom: custom ? namedLaser(custom) : null,
            safety,
            code: code.trim(),
          })
      if (login) signedIn(user)
      else continueSetup(user)
    } catch (e) {
      if (
        !login &&
        e instanceof ApiError &&
        (e.status === 0 || e.status >= 500 || e.code === 'configured')
      ) {
        await checkSetup()
        return
      }
      if (!login && e instanceof ApiError && e.code === 'pairing') {
        accept(false)
        setCode('')
        invalid('setupCodeRejected', '[name=setupCode]')
      } else setError(e)
    } finally {
      clearTimeout(timer)
      sending.current = false
      waiting(false)
      setBusy(false)
    }
  }
  return (
    <main className="welcome">
      <div className="wizard">
        <aside className="identity">
          <Brand />
          <img className="plotter" alt="" src="/plotter.svg" />
          <div>
            <span className="tagline">{t('tagline')}</span>
            <span className="local">
              <LockKeyhole />
              {t('local')}
            </span>
          </div>
        </aside>
        <form
          ref={form}
          onSubmit={submit}
          className={'setup-body' + (login ? '' : ' enroll')}
          noValidate
        >
          <div className="welcome-heading">
            <h1>{t(login ? 'signInTitle' : 'welcome')}</h1>
            <LanguageSelect />
          </div>
          <fieldset className="setup-content" disabled={busy || reading || uncertain}>
            {login && pendingDrawing && <Notice alert>{t('loginWithDraft')}</Notice>}
            {!login && <p>{t('welcomeBody')}</p>}
            <div className={login || local ? 'login-fields' : 'login-fields credentials'}>
              <Field label={t('username')}>
                <input
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={48}
                  required
                />
              </Field>
              {!local && (
                <Field label={t(pairing ? 'pairCode' : 'password')}>
                  <input
                    name="password"
                    type="password"
                    autoComplete={
                      pairing ? 'one-time-code' : login ? 'current-password' : 'new-password'
                    }
                    inputMode={pairing ? 'numeric' : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    maxLength={256}
                    placeholder={login && !pairing ? t('nameOnlyHint') : undefined}
                    required={!login || pairing}
                  />
                </Field>
              )}
            </div>
            {!login && (
              <NameOnlyChoice
                checked={local}
                change={(active) => {
                  chooseLocal(active)
                  setPassword('')
                  setError(undefined)
                }}
              />
            )}
            {login ? (
              <div className="login-pair">
                <Button
                  variant="ghost"
                  onClick={() => {
                    pair(!pairing)
                    setPassword('')
                    setError(undefined)
                  }}
                >
                  {t(pairing ? 'usePassword' : 'usePairCode')}
                </Button>
                {pairing && <small>{t('pairFromSettings')}</small>}
              </div>
            ) : (
              <>
                {setup.codeRequired && (
                  <Field label={t('pairing')} help={t('pairingHelp')}>
                    <input
                      name="setupCode"
                      autoComplete="off"
                      type="password"
                      maxLength={80}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      required
                    />
                  </Field>
                )}
                <SetupEquipment
                  setup={setup}
                  choice={choice}
                  busy={busy}
                  loading={(value) => {
                    load(value)
                    accept(false)
                  }}
                  validate={checked}
                  change={(value) => {
                    setChoice(value)
                    accept(false)
                    setError(undefined)
                  }}
                  expanded={options}
                />
                <details open={options} onToggle={(e) => expand(e.currentTarget.open)}>
                  <summary>{t('setupMore')}</summary>
                  <div className="stack">
                    <ThemeSelect />
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={camera}
                        onChange={(e) => chooseCamera(e.target.checked)}
                      />
                      {t('setupCamera')}
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={mqtt}
                        onChange={(e) => chooseBroker(e.target.checked)}
                      />
                      {t('setupBroker')}
                    </label>
                  </div>
                </details>
                {!sim && <Notice>{t('setupProtection')}</Notice>}
                <label className="check">
                  <input
                    name="safety"
                    type="checkbox"
                    checked={safety}
                    onChange={(e) => accept(e.target.checked)}
                  />
                  {t(sim ? 'simConsent' : 'safetyAgree')}
                </label>
              </>
            )}
            {!!error && (
              <Notice alert tone="error">
                {describe(error, t)}
              </Notice>
            )}
          </fieldset>
          <footer>
            {checking ? (
              <p role="status">{t('setupRecovering')}</p>
            ) : uncertain ? (
              <div className="stack">
                <small>{t('setupUnclear')}</small>
                <Button variant="primary" onClick={() => void checkSetup()}>
                  {t('setupCheck')}
                </Button>
              </div>
            ) : (
              <>
                {busy && slow && !login && <p role="status">{t('setupWaiting')}</p>}
                <Button
                  className="forward"
                  variant="primary"
                  type="submit"
                  disabled={busy || reading}
                >
                  {t(
                    busy || reading
                      ? 'loading'
                      : login
                        ? 'login'
                        : sim && !camera && !mqtt
                          ? 'startSim'
                          : 'completeSetup',
                  )}
                  <ArrowRight />
                </Button>
              </>
            )}
          </footer>
        </form>
      </div>
    </main>
  )
}
