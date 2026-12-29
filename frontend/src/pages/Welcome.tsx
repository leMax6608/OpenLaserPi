import { DeviceChoice, Recovery } from '../components/DeviceLogin'
import { useState, useRef, useLayoutEffect } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, ArrowLeft, LockKeyhole } from 'lucide-react'
import { Brand, Button, Field, LanguageSelect, ThemeSelect, Notice } from '../components/ui'
import { useLang, describe } from '../locales'
import { post, ApiError } from '../api/http'
import type { Setup, User } from '../api/types'
import { SetupEquipment, type SetupChoice } from '../features/machine/SetupEquipment'
import { namedLaser } from '../features/newLaser'
import { profileIdentity } from '../features/machine/profileDraft'

export function Welcome({ setup, signedIn }: { setup: Setup; signedIn: (user: User) => void }) {
  const { language, theme, t } = useLang()
  const [machine, showMachine] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const [reading, load] = useState(false)
  const [name, setName] = useState('')
  const [device, chooseDevice] = useState(false)
  const [enrolled, setEnrolled] = useState<{ user: User; key: string }>()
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
  const title = login ? 'signInTitle' : machine ? 'chooseMode' : 'welcome'
  const focusAfterRender = useRef<string | null>(null)
  const invalid = (reason: string, field: string) => {
    focusAfterRender.current = field
    setError(new ApiError(reason))
  }
  // An asynchronous rejection can switch steps and invalidate a field in
  // one commit. Focus the final target only when its input is mounted.
  useLayoutEffect(() => {
    const target = focusAfterRender.current
    if (!target || busy) return
    focusAfterRender.current = null
    if (target === 'heading') heading.current?.focus()
    else form.current?.querySelector<HTMLElement>(target)?.focus()
  }, [busy, machine, error])
  function back() {
    showMachine(false)
    setError(undefined)
    accept(false)
    check(false)
    focusAfterRender.current = 'heading'
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || reading) return
    setError(undefined)
    const { profile, custom } = choice
    const sim = !custom || custom.protocol === 'simulator'
    if (!login) {
      if (!machine) {
        if (!/^[a-zA-Z0-9._-]{2,48}$/.test(name)) return invalid('setupName', '[name=username]')
        if (!password && !device) return invalid('chooseSignIn', '[name=password]')
        if (setup.codeRequired && !code.trim()) return invalid('pairing', '[name=setupCode]')
        focusAfterRender.current = 'heading'
        showMachine(true)
        return
      }
      check(true)
      if (custom && Object.keys(profileIdentity(namedLaser(custom), t).errors).length)
        return invalid('setupIdentity', '[aria-invalid=true]')
      if (!safety) return invalid('safety', '[name=safety]')
    } else if (!password || !name)
      return invalid('badLogin', name ? '[name=password]' : '[name=username]')
    setBusy(true)
    try {
      const { recoveryKey, ...user } = await post<User & { recoveryKey?: string }>(
        login ? '/login' : '/setup',
        login
          ? { name, password, pairing }
          : {
              name,
              password: device ? '' : password,
              passwordless: device,
              language,
              theme,
              mode: sim ? 'simulation' : 'diagnostics',
              profile,
              custom: custom ? namedLaser(custom) : null,
              safety,
              code: code.trim(),
            },
      )
      if (!login) {
        const extras = [!sim && 'profile', camera && 'camera', mqtt && 'mqtt'].filter(Boolean)
        location.hash =
          !camera && !mqtt ? (sim ? '/dashboard' : '/machine') : '/connections/' + extras.join('-')
      }
      if (recoveryKey) setEnrolled({ user, key: recoveryKey })
      else signedIn(user)
    } catch (e) {
      if (!login && e instanceof ApiError && e.code === 'pairing') {
        back()
        setCode('')
        invalid('setupCodeRejected', '[name=setupCode]')
      } else setError(e)
    } finally {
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
        {enrolled ? (
          <div className="setup-body">
            <Recovery value={enrolled.key} done={() => signedIn(enrolled.user)} />
          </div>
        ) : (
          <form
            ref={form}
            onSubmit={submit}
            className={'setup-body' + (login ? '' : ' enroll')}
            noValidate
          >
            <div className={login ? 'row end' : 'setup-progress'}>
              {!login && <span>{t('step', { step: machine ? 2 : 1, total: 2 })}</span>}
              <LanguageSelect />
            </div>
            <div className="setup-content">
              <h1 ref={heading} tabIndex={-1}>
                {t(title)}
              </h1>
              {!machine ? (
                <>
                  <p>{t(login ? 'signInInfo' : 'welcomeBody')}</p>
                  <Field label={t('username')} help={!login && t('usernameHelp')}>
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
                  {!device && (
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
                        required
                      />
                    </Field>
                  )}
                  {login ? (
                    <>
                      <Button
                        onClick={() => {
                          pair(!pairing)
                          setPassword('')
                          setError(undefined)
                        }}
                      >
                        {t(pairing ? 'usePassword' : 'usePairCode')}
                      </Button>
                      <small>{t(pairing ? 'pairFromSettings' : 'signInRecovery')}</small>
                    </>
                  ) : (
                    <>
                      <DeviceChoice
                        checked={device}
                        change={(v) => {
                          chooseDevice(v)
                          setPassword('')
                          setError(undefined)
                        }}
                      />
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
                      <ThemeSelect />
                    </>
                  )}
                </>
              ) : (
                <>
                  <p>
                    {t('admin')} · <b>{name}</b>
                  </p>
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
                  />
                  <details open={options} onToggle={(e) => expand(e.currentTarget.open)}>
                    <summary>{t('setupOptions')}</summary>
                    <div className="stack">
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
                  <Notice>{t('setupProtection')}</Notice>
                  <label className="check">
                    <input
                      name="safety"
                      type="checkbox"
                      checked={safety}
                      disabled={reading || busy}
                      onChange={(e) => accept(e.target.checked)}
                    />
                    {t('safetyAgree')}
                  </label>
                </>
              )}
              {!!error && (
                <Notice alert tone="error">
                  {describe(error, t)}
                </Notice>
              )}
            </div>
            <footer className="row between">
              {machine && (
                <Button disabled={busy || reading} onClick={back}>
                  <ArrowLeft />
                  {t('back')}
                </Button>
              )}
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
                      : machine
                        ? 'completeSetup'
                        : 'next',
                )}
                <ArrowRight />
              </Button>
            </footer>
          </form>
        )}
      </div>
    </main>
  )
}
