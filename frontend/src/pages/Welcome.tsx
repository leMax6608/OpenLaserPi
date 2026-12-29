import { newLaser } from '../features/newLaser'
import { DeviceChoice, Recovery } from '../components/DeviceLogin'
import { useState, useRef, useEffect } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, ArrowLeft, Check, Cpu, LockKeyhole, Upload, Usb } from 'lucide-react'
import {
  Brand,
  Button,
  Field,
  LanguageSelect,
  ThemeSelect,
  Notice,
  KeyValue,
  FileButton,
} from '../components/ui'
import { useLang, describe } from '../locales'
import { post, loadJson, ApiError } from '../api/http'
import type { Profile, Setup, User } from '../api/types'

export function Welcome({ setup, signedIn }: { setup: Setup; signedIn: (user: User) => void }) {
  const { language, theme, t } = useLang()
  const [step, go] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [device, chooseDevice] = useState(false)
  const [enrolled, setEnrolled] = useState<{ user: User; key: string }>()
  const [pairing, pair] = useState(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [profile, setProfile] = useState('simulator')
  const [custom, setCustom] = useState<Profile | null>(null)
  const [camera, chooseCamera] = useState(false)
  const [mqtt, chooseBroker] = useState(false)
  const [safety, accept] = useState(false)
  const current = custom ?? setup.profiles?.find((v) => v.id === profile)?.data
  const sim = current?.protocol === 'simulator'
  const login = setup.ready
  const steps = ['welcome', 'createAdmin', 'chooseMode', 'safetyTitle', 'summary']
  const title = login ? 'signInTitle' : steps[step]
  useEffect(() => {
    if (step) heading.current?.focus()
  }, [step])
  async function pick(file: File) {
    try {
      const candidate = await loadJson<Profile>(file)
      if (
        !candidate ||
        candidate.version !== 1 ||
        typeof candidate.name !== 'string' ||
        typeof candidate.manufacturer !== 'string' ||
        typeof candidate.model !== 'string' ||
        (candidate.origin != null && typeof candidate.origin !== 'string') ||
        !['simulator', 'grbl', 'grblhal', 'fluidnc'].includes(candidate.protocol) ||
        ['width', 'height'].some(
          (k) =>
            typeof candidate[k as 'width' | 'height'] === 'object' &&
            candidate[k as 'width' | 'height'] !== null,
        )
      )
        throw new ApiError('invalid')
      setCustom(candidate)
      setError(undefined)
    } catch (e) {
      setError(e)
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(undefined)
    if (busy) return
    if (!login) {
      if (step === 1 && !/^[a-zA-Z0-9._-]{2,48}$/.test(name)) {
        setError(new ApiError('invalid'))
        return
      }
      if (step === 1 && !password && !device) {
        setError(new ApiError('chooseSignIn'))
        return
      }
      if (
        step === 2 &&
        custom &&
        ![custom.name, custom.model, custom.manufacturer].every((v) => v?.trim())
      ) {
        setError(new ApiError('invalid'))
        return
      }
      if (step === 3 && !safety) {
        setError(new ApiError('safety'))
        return
      }
      if (step < steps.length - 1) {
        go(step + 1)
        return
      }
    }
    if (login && !password) {
      setError(new ApiError('badLogin'))
      return
    }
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
              custom,
              safety,
              code,
            },
      )
      if (!login) {
        const extras = [!sim && 'profile', camera && 'camera', mqtt && 'mqtt'].filter(Boolean)
        location.hash = extras.length ? '/connections/' + extras.join('-') : '/dashboard'
      }
      if (recoveryKey) setEnrolled({ user, key: recoveryKey })
      else signedIn(user)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  if (enrolled)
    return (
      <main className="welcome">
        <div className="wizard">
          <aside className="identity">
            <Brand />
          </aside>
          <div className="setup-body">
            <Recovery value={enrolled.key} done={() => signedIn(enrolled.user)} />
          </div>
        </div>
      </main>
    )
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
        <form onSubmit={submit} className="setup-body" noValidate>
          {login ? (
            <div className="row end">
              <LanguageSelect />
            </div>
          ) : (
            <div className="setup-progress">
              <span>{t('step', { step: step + 1, total: steps.length })}</span>
              <div>
                {steps.map((key, i) => (
                  <i key={key} className={i <= step ? 'done' : ''} />
                ))}
              </div>
            </div>
          )}
          <div className="setup-content">
            <h1 ref={heading} tabIndex={-1}>
              {t(title)}
            </h1>
            {step === 0 && !login && (
              <>
                <p>{t('welcomeBody')}</p>
                <Field label={t('language')}>
                  <LanguageSelect />
                </Field>
                <div className="field">
                  <span>{t('theme')}</span>
                  <ThemeSelect />
                </div>
              </>
            )}
            {(login || step === 1) && (
              <>
                <p>{t(login ? 'signInInfo' : 'adminInfo')}</p>
                <Field label={t('username')} help={!login && t('usernameHelp')}>
                  <input
                    autoComplete="username"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={48}
                    required
                  />
                </Field>
                {!login && (
                  <DeviceChoice
                    checked={device}
                    change={(v) => {
                      chooseDevice(v)
                      setPassword('')
                      setError(undefined)
                    }}
                  />
                )}
                {!device && (
                  <Field label={t(pairing ? 'pairCode' : 'password')}>
                    <input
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
                {login && (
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
                )}
                {!login && setup.codeRequired && (
                  <Field label={t('pairing')} help={t('pairingHelp')}>
                    <input
                      autoComplete="off"
                      type="password"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </Field>
                )}
              </>
            )}
            {step === 2 && (
              <>
                <div className="choices">
                  {(
                    [
                      ['simulation', Cpu],
                      ['diagnostics', Usb],
                    ] as const
                  ).map(([v, Icon]) => (
                    <button
                      type="button"
                      className="choice"
                      key={v}
                      aria-pressed={sim === (v === 'simulation')}
                      onClick={() => {
                        setProfile('simulator')
                        setCustom(v === 'simulation' ? null : newLaser())
                      }}
                    >
                      <Icon />
                      <span>
                        <b>{t(v)}</b>
                        <small>{t(v === 'simulation' ? 'simulationHelp' : 'diagnosticHelp')}</small>
                      </span>
                      {sim === (v === 'simulation') && <Check />}
                    </button>
                  ))}
                </div>
                {custom && !sim ? (
                  <div className="form-grid">
                    {(['name', 'manufacturer', 'model'] as const).map((field) => (
                      <Field key={field} label={t(field)}>
                        <input
                          required
                          maxLength={96}
                          value={custom[field]}
                          onChange={(e) => setCustom({ ...custom, [field]: e.target.value })}
                        />
                      </Field>
                    ))}
                  </div>
                ) : (
                  <Field label={t('profile')}>
                    <select
                      value={custom ? 'custom' : profile}
                      onChange={(e) => {
                        setProfile(e.target.value)
                        setCustom(null)
                      }}
                    >
                      {custom && <option value="custom">{custom.name}</option>}
                      {setup.profiles
                        ?.filter((v) => sim === (v.data.protocol === 'simulator'))
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                )}
                <div className="row">
                  <FileButton
                    label={
                      <>
                        <Upload />
                        {t('importProfile')}
                      </>
                    }
                    accept=".json"
                    choose={(files) => void pick(files[0])}
                  />
                </div>
                {!sim && !setup.diagnostics && <Notice>{t('diagnosticOff')}</Notice>}
              </>
            )}
            {step === 3 && (
              <>
                <p>{t('safetyBody')}</p>
                <Notice>{t('safetyStop')}</Notice>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={safety}
                    onChange={(e) => accept(e.target.checked)}
                  />
                  {t('safetyAgree')}
                </label>
              </>
            )}
            {step === 4 && (
              <>
                <KeyValue
                  items={[
                    [t('admin'), name],
                    [t('mode'), t(sim ? 'simulation' : 'diagnostics')],
                    [t('profile'), current?.name],
                    [
                      t('area'),
                      current?.width && current.height
                        ? current.width + ' × ' + current.height + ' mm'
                        : t('unknown'),
                    ],
                    [t('originLabel'), t(current?.origin ?? 'unknown')],
                  ]}
                />
                {!sim && <p>{t('setupUSB')}</p>}
                <div className="stack">
                  <b>{t('setupOptions')}</b>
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
              </>
            )}
            {!!error && (
              <Notice alert tone="error">
                {describe(error, t)}
              </Notice>
            )}
          </div>
          <footer className="row between">
            {step > 0 && (
              <Button
                disabled={busy}
                onClick={() => {
                  go(step - 1)
                  setError(undefined)
                }}
              >
                <ArrowLeft />
                {t('back')}
              </Button>
            )}
            <Button className="forward" variant="primary" type="submit" disabled={busy}>
              {t(busy ? 'loading' : login ? 'login' : step === 4 ? 'completeSetup' : 'next')}
              <ArrowRight />
            </Button>
          </footer>
        </form>
      </div>
    </main>
  )
}
