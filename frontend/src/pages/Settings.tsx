import { frameBrightness, remember } from '../utils/preferences'
import { NameOnlyChoice } from '../components/DeviceLogin'
import { useEffect, useState } from 'react'
import { KeyRound, Plus, UserRound, UserCog } from 'lucide-react'
import { api, post, ApiError, jsonFile, loadJson } from '../api/http'
import { useLang } from '../locales'
import { useApp } from '../components/context'
import {
  Button,
  Field,
  FileButton,
  Header,
  IconButton,
  LanguageSelect,
  Modal,
  Notice,
  Panel,
  ThemeSelect,
} from '../components/ui'
import type { Token, User, Language, Theme, Role } from '../api/types'
import { Sessions, RoleChange, EditAccount, RoleInfo } from '../features/Access'
import { stamp } from '../utils/format'

export default function Settings() {
  const { t, language, theme, setLanguage, setTheme } = useLang()
  const { user, setUser, action, admin, canOperate, logout, navigate } = useApp()
  const [users, listUsers] = useState<(User & { disabled: boolean })[]>([])
  const [tokens, listTokens] = useState<Token[]>([])
  const [secret, setSecret] = useState('')
  const [level, setLevel] = useState(() => frameBrightness())
  const [editing, edit] = useState<User>()
  const [target, changeRole] = useState<User>()
  const [modal, open] = useState('')
  const [name, setName] = useState('')
  const [days, setDays] = useState(30)
  const [scope, setScope] = useState('read')
  const [role, setRole] = useState<Role>('monitor')
  const [device, chooseDevice] = useState(false)
  const [password, setPassword] = useState('')
  useEffect(() => {
    void action(async () => {
      listTokens(await api('/tokens'))
      if (admin) listUsers(await api('/users'))
    })
  }, [admin, action, user])
  const close = () => {
    open('')
    setName('')
    setPassword('')
    chooseDevice(false)
    setSecret('')
  }
  async function add() {
    if (modal === 'users') {
      await post('/users', {
        name,
        password: device ? '' : password,
        nameOnly: device,
        role,
        language,
      })
      close()
      listUsers(await api('/users'))
    } else {
      const data = await post<{ token: string }>('/tokens', { name, scope, days })
      setSecret(data.token)
      listTokens(await api('/tokens'))
    }
  }
  return (
    <>
      <Header title={t('settings')}>
        <Button onClick={logout}>{t('logout')}</Button>
      </Header>
      <div className="two-col">
        <div className="stack">
          <Panel title={t('preferences')}>
            <Field label={t('language')}>
              <LanguageSelect />
            </Field>
            <div className="field">
              <span>{t('theme')}</span>
              <ThemeSelect />
            </div>
            <div className="row">
              <Button
                variant="primary"
                onClick={() =>
                  void action(
                    async () => setUser(await api('/me', 'PUT', { language, theme })),
                    t('saved'),
                  )
                }
              >
                {t('save')}
              </Button>
              {admin && (
                <Button onClick={() => navigate('connections/profile-camera-mqtt')}>
                  {t('connectionsSetup')}
                </Button>
              )}
            </div>
            {admin && (
              <nav className="connection-shortcuts" aria-label={t('setupDirect')}>
                {(['profile', 'camera', 'mqtt', 'summary'] as const).map((step) => (
                  <button
                    type="button"
                    className="link"
                    key={step}
                    onClick={() => navigate('connections/' + step)}
                  >
                    {t(
                      step === 'summary'
                        ? 'setupReview'
                        : step === 'camera'
                          ? 'cameras'
                          : step === 'mqtt'
                            ? 'mqtt'
                            : 'profile',
                    )}
                  </button>
                ))}
                <Button variant="ghost" onClick={() => navigate('profiles')}>
                  {t('profiles')}
                </Button>
              </nav>
            )}
            <details>
              <summary>
                {t('import')} / {t('export')}
              </summary>
              <p>{t('sysPrefsHelp')}</p>
              <div className="row">
                <Button
                  onClick={() =>
                    jsonFile({ version: 1, language, theme }, 'OpenLaserPi-preferences')
                  }
                >
                  {t('sysPreferences')}
                </Button>
                <FileButton
                  label={t('sysLoadPrefs')}
                  accept=".json"
                  choose={([file]) =>
                    void action(async () => {
                      const data = await loadJson<{
                        version: number
                        language: Language
                        theme: Theme
                      }>(file)
                      if (
                        data?.version !== 1 ||
                        !['en', 'de'].includes(data.language) ||
                        !['dark', 'light', 'system'].includes(data.theme)
                      )
                        throw new ApiError('invalid')
                      setLanguage(data.language)
                      setTheme(data.theme)
                    })
                  }
                />
              </div>
            </details>
          </Panel>
          <Panel title={t('frameBrowser')}>
            <svg
              className="frame-example"
              viewBox="0 0 280 60"
              role="img"
              aria-label={t('frameExample', { level })}
            >
              <path
                d="M12 12 H268 V48 H12Z"
                stroke="var(--border)"
                strokeWidth="1"
                strokeDasharray="4 4"
                fill="none"
              />
              <path
                d="M12 12 H268 V48 H12Z"
                stroke={level > 0 ? 'var(--cut)' : 'var(--accent-strong)'}
                strokeWidth={2 + level / 25}
                opacity={0.85 + level * 0.0015}
                fill="none"
              />
              <path
                d="M18 22 V18 H22 M258 18 H262 V22 M262 38 V42 H258 M22 42 H18 V38"
                fill="none"
                stroke="var(--muted)"
              />
              <text x="140" y="35" textAnchor="middle" fill="var(--text)" fontSize="13">
                {level} %
              </text>
            </svg>
            <Field label={t('frameLevel') + ' · ' + level + ' %'}>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={level}
                onChange={(e) => {
                  setLevel(+e.target.value)
                  remember('framePreview', e.target.value)
                }}
              />
            </Field>
            <small>{t('frameHint')}</small>
          </Panel>
        </div>
        <div className="stack">
          <Sessions edit={() => edit(user)} />
          {admin && (
            <Panel
              title={t('users')}
              action={
                <Button onClick={() => open('users')}>
                  <Plus />
                  {t('create')}
                </Button>
              }
            >
              {users
                .filter((u) => user.id !== u.id)
                .map((u) => (
                  <div key={u.id} className="list-item wrap">
                    <UserRound />
                    <div className="grow">
                      <b>{u.name}</b>
                      <small>
                        <span className={u.role === 'monitor' ? 'read-access' : undefined}>
                          {t(u.role)}
                          {u.role === 'monitor' && ' · ' + t('roleReadOnly')}
                        </span>
                        {u.nameOnly && ' · ' + t('nameOnly')}
                      </small>
                    </div>
                    <Button onClick={() => edit(u)}>{t('edit')}</Button>

                    <IconButton
                      label={t('roleUpdate', { name: u.name })}
                      onClick={() => changeRole(u)}
                    >
                      <UserCog />
                    </IconButton>

                    <Button
                      onClick={() =>
                        void action(async () => {
                          await api('/users/' + u.id + '?disabled=' + !u.disabled, 'PUT')
                          listUsers(await api('/users'))
                        })
                      }
                    >
                      {t(u.disabled ? 'enable' : 'disable')}
                    </Button>
                  </div>
                ))}
            </Panel>
          )}
          <details className="panel">
            <summary>
              {t('tokens')} · {tokens.length}
            </summary>
            <Button onClick={() => open('tokens')}>
              <Plus />
              {t('create')}
            </Button>
            {tokens.map((k) => (
              <div className="list-item" key={k.id}>
                <KeyRound />
                <div className="grow">
                  <b>{k.name}</b>
                  <small>
                    {t(k.scope)} · {t('expires')} {stamp(k.expires, language)}
                  </small>
                </div>
                <Button
                  onClick={() =>
                    void action(async () => {
                      await api('/tokens/' + k.id, 'DELETE')
                      listTokens(await api('/tokens'))
                    })
                  }
                >
                  {t('revoke')}
                </Button>
              </div>
            ))}
          </details>
        </div>
      </div>
      {editing && (
        <EditAccount
          target={editing}
          close={() => edit(undefined)}
          refresh={async () => {
            if (admin) listUsers(await api('/users'))
          }}
        />
      )}
      {target && (
        <RoleChange
          target={target}
          close={() => changeRole(undefined)}
          refresh={async () => listUsers(await api('/users'))}
        />
      )}
      {modal && (
        <Modal title={t(modal)} close={close}>
          {secret ? (
            <>
              <Notice>{t('copyToken')}</Notice>
              <pre>{secret}</pre>
              <Button onClick={close}>{t('close')}</Button>
            </>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                void action(add)
              }}
            >
              <Field label={t(modal === 'users' ? 'username' : 'name')}>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="off"
                  required
                />
              </Field>
              {modal === 'users' ? (
                <>
                  <Field label={t('role')}>
                    <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                      {['monitor', 'operator', 'admin'].map((r) => (
                        <option key={r} value={r}>
                          {t(r)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <RoleInfo role={role} nameOnly={device} />
                  <NameOnlyChoice
                    checked={device}
                    change={(v) => {
                      chooseDevice(v)
                      setPassword('')
                    }}
                  />
                  {!device && (
                    <Field label={t('password')} help={t('adminInfo')}>
                      <input
                        type="password"
                        autoComplete="new-password"
                        maxLength={256}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                    </Field>
                  )}
                </>
              ) : (
                <>
                  <Field label={t('access')}>
                    <select value={scope} onChange={(e) => setScope(e.target.value)}>
                      <option value="read">{t('read')}</option>
                      {canOperate && <option value="operate">{t('operate')}</option>}
                    </select>
                  </Field>
                  <Field label={t('days')}>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={days || ''}
                      onChange={(e) => setDays(+e.target.value)}
                    />
                  </Field>
                </>
              )}
              <Button type="submit" variant="primary">
                {t('create')}
              </Button>
            </form>
          )}
        </Modal>
      )}
    </>
  )
}
