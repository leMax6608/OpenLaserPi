import { DeviceChoice, NameOnlyChoice, Recovery } from '../components/DeviceLogin'
import { useState, useEffect, useCallback } from 'react'
import { KeyRound } from 'lucide-react'
import { api, post, ApiError, changeSignIn } from '../api/http'
import type { User, Role } from '../api/types'
import { Button, Field, Panel, Modal, Notice } from '../components/ui'
import { useLang } from '../locales'
import { useApp } from '../components/context'
import { stamp } from '../utils/format'
import { LocalAddress } from './LocalAddress'

export function RoleInfo({ role, nameOnly }: { role: Role; nameOnly?: boolean }) {
  const { t } = useLang()
  return (
    <div className="role-info" role="status">
      <strong>{t(role)}</strong>
      <small>{t('roleInfo.' + role)}</small>
      {role !== 'monitor' && <small>{t(nameOnly ? 'nameOnlyUnavailable' : 'rolePanel')}</small>}
    </div>
  )
}

interface Session {
  created: number
  expires: number
  current: 0 | 1
}

function PasswordField({
  label,
  value,
  set,
  current = false,
}: {
  label: string
  value: string
  set: (next: string) => void
  current?: boolean
}) {
  return (
    <Field label={label}>
      <input
        type="password"
        autoComplete={current ? 'current-password' : 'new-password'}
        value={value}
        onChange={(event) => set(event.target.value)}
        required
        maxLength={256}
      />
    </Field>
  )
}

function PasswordChange({ close }: { close: () => void }) {
  const { t } = useLang()
  const { action, user, setUser } = useApp()
  const [device, chooseDevice] = useState(false)
  const [local, chooseLocal] = useState(false)
  const [recovery, showRecovery] = useState<{ key: string; user: User }>()
  const [password, old] = useState('')
  const [replacement, update] = useState('')
  const [confirmation, repeat] = useState('')
  const [busy, wait] = useState(false)
  const submit = async () => {
    if (busy) return
    wait(true)
    const success = await action(async () => {
      if (!local && !device && replacement !== confirmation) throw new ApiError('passwordMismatch')
      const result = await changeSignIn<{ ok: boolean } | (User & { recoveryKey?: string })>({
        password: local && user.passwordless ? '' : password,
        replacement: device || local ? '' : replacement,
        passwordless: device,
        nameOnly: local,
      })
      if ('id' in result && result.nameOnly) {
        setUser(result)
        close()
        return
      }
      if ('id' in result && result.recoveryKey) {
        old('')
        update('')
        repeat('')
        // The server already renewed this session. Keep the one-time key
        // inside this dialog and pass only public account data to the shell.
        const { recoveryKey, ...updated } = result
        showRecovery({ key: recoveryKey, user: updated })
        return
      }
      location.hash = ''
      window.dispatchEvent(new Event('sessionexpired'))
    })
    if (!success) wait(false)
  }
  if (recovery)
    return (
      <Modal requireAction title={t('withoutPassword')} close={close}>
        <Recovery
          value={recovery.key}
          done={() => {
            setUser(recovery.user)
            close()
          }}
        />
      </Modal>
    )
  return (
    <Modal title={t('passwordTitle')} close={close}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {!user.nameOnly && (
          <NameOnlyChoice
            checked={local}
            change={(active) => {
              chooseLocal(active)
              chooseDevice(false)
              update('')
              repeat('')
              if (user.passwordless) old('')
            }}
          />
        )}
        <small>{t(device || local ? 'deviceRotate' : 'passwordSignOut')}</small>
        <input type="hidden" name="username" autoComplete="username" value={user.name} />
        {!user.nameOnly && !(local && user.passwordless) && (
          <PasswordField
            label={t(user.passwordless ? 'recoveryKey' : 'currentPassword')}
            value={password}
            set={old}
            current
          />
        )}
        {!local && (
          <details className="auth-options" open={device || undefined}>
            <summary>{t('deviceOption')}</summary>
            <DeviceChoice
              checked={device}
              change={(v) => {
                chooseDevice(v)
                update('')
                repeat('')
              }}
            />
          </details>
        )}
        {!device && !local && (
          <>
            <PasswordField label={t('newPassword')} value={replacement} set={update} />
            <PasswordField label={t('repeatPassword')} value={confirmation} set={repeat} />
          </>
        )}
        <Button variant="primary" type="submit" disabled={busy}>
          {t(local ? 'activateNameOnly' : device ? 'trustBrowser' : 'passwordAction')}
        </Button>
      </form>
    </Modal>
  )
}

export function EditAccount({
  target,
  close,
  refresh,
}: {
  target: User
  close: () => void
  refresh: () => Promise<void>
}) {
  const { t } = useLang()
  const { user, action, setUser } = useApp()
  const [name, rename] = useState(target.name)
  const [password, confirm] = useState('')
  const [replacement, reset] = useState('')
  const [repeat, match] = useState('')
  const [busy, wait] = useState(false)
  const self = user.id === target.id
  async function submit() {
    if (busy) return
    wait(true)
    const success = await action(async () => {
      if (replacement !== repeat) throw new ApiError('passwordMismatch')
      await api('/users/' + target.id + '/access', 'PUT', {
        name,
        password,
        replacement: replacement || undefined,
      })
      if (self) setUser(await api<User>('/me'))
      await refresh()
    })
    if (success) close()
    else wait(false)
  }
  return (
    <Modal title={t('editAccount', { name: target.name })} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label={t('username')}>
          <input
            value={name}
            onChange={(e) => rename(e.target.value)}
            required
            minLength={2}
            maxLength={48}
            autoComplete="off"
          />
        </Field>
        <small>{t('usernameHelp')}</small>
        {!self && (
          <>
            <Notice>{t('adminReset')}</Notice>
            <Field label={t('newPassword')}>
              <input
                type="password"
                autoComplete="new-password"
                value={replacement}
                maxLength={256}
                onChange={(e) => {
                  reset(e.target.value)
                  if (!e.target.value) match('')
                }}
              />
            </Field>
            {replacement && (
              <PasswordField label={t('repeatPassword')} value={repeat} set={match} />
            )}
          </>
        )}
        {!user.nameOnly && (
          <PasswordField
            label={t(user.passwordless ? 'recoveryKey' : 'currentPassword') + ' · ' + user.name}
            value={password}
            set={confirm}
            current
          />
        )}
        <Button
          variant="primary"
          type="submit"
          disabled={busy || (!replacement && name === target.name)}
        >
          {t('save')}
        </Button>
      </form>
    </Modal>
  )
}

export function Sessions({ edit }: { edit: () => void }) {
  const { t, language } = useLang()
  const { action, user, admin } = useApp()
  const [pairing, showPairing] = useState('')
  useEffect(() => {
    if (!pairing) return
    const handle = setTimeout(() => showPairing(''), 180000)
    return () => clearTimeout(handle)
  }, [pairing])
  const pair = () =>
    void action(async () => showPairing((await post<{ code: string }>('/me/pair')).code))
  const [sessions, set] = useState<Session[]>([])
  const [visible, open] = useState(false)
  const refresh = useCallback(async () => set(await api('/me/sessions')), [])
  useEffect(() => {
    void action(refresh)
  }, [action, refresh, user])
  const revoke = () =>
    void action(async () => {
      await api('/me/sessions', 'DELETE')
      showPairing('')
      await refresh()
    }, t('sessionUpdated'))
  return (
    <Panel
      title={t('account')}
      action={
        <Button onClick={() => open(true)}>
          <KeyRound />
          {t('passwordTitle')}
        </Button>
      }
    >
      {user.nameOnly && (
        <Notice>
          {t('nameOnlyActive')} {t('nameOnlyUnavailable')}
        </Notice>
      )}
      <Button onClick={edit}>{t('editAccount', { name: user.name })}</Button>
      {admin && <LocalAddress pair={user.passwordless ? pair : undefined} />}
      {user.passwordless && (
        <>
          <Button onClick={pair}>{t('pairDevice')}</Button>
          {pairing && (
            <Modal title={t('pairDevice')} close={() => showPairing('')}>
              <div className="stack">
                <Notice>{t('pairInstructions', { name: user.name })}</Notice>
                <code className="wrap-code" dir="ltr">
                  {pairing}
                </code>
                <Button onClick={() => showPairing('')}>{t('close')}</Button>
              </div>
            </Modal>
          )}
        </>
      )}
      <details>
        <summary onClick={() => void action(refresh)}>
          {t('sessions')} · {sessions.length}
        </summary>
        {sessions.map((session, index) => (
          <div className="list-item" key={index}>
            <div className="grow">
              <b>{t(session.current ? 'sessionCurrent' : 'sessionOther')}</b>
              <small>
                {stamp(session.created, language)} · {t('expires')}{' '}
                {stamp(session.expires, language)}
              </small>
            </div>
          </div>
        ))}
        <p>{t('otherSessionsHint')}</p>
        <Button disabled={sessions.length < 2} onClick={revoke}>
          {t('otherSessions')}
        </Button>
      </details>
      {visible && <PasswordChange close={() => open(false)} />}
    </Panel>
  )
}

export function RoleChange({
  target,
  close,
  refresh,
}: {
  target: User
  close: () => void
  refresh: () => Promise<void>
}) {
  const { t } = useLang()
  const { action, user } = useApp()
  const [password, update] = useState('')
  const [role, assign] = useState<Role>(target.role)
  const [busy, wait] = useState(false)
  const submit = async () => {
    if (busy || role === target.role) return
    wait(true)
    const success = await action(async () => {
      await api('/users/' + target.id + '/role', 'PUT', { role, password })
      await refresh()
      close()
    }, t('saved'))
    if (!success) wait(false)
  }
  return (
    <Modal title={t('roleUpdate', { name: target.name })} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Notice>
          {t(
            user.nameOnly
              ? 'localRoleNotice'
              : user.passwordless
                ? 'deviceRoleNotice'
                : 'roleNotice',
            { name: target.name },
          )}
        </Notice>
        <Field label={t('role')}>
          <select value={role} onChange={(e) => assign(e.target.value as Role)}>
            {['monitor', 'operator', 'admin'].map((r) => (
              <option key={r} value={r}>
                {t(r)}
              </option>
            ))}
          </select>
        </Field>
        <RoleInfo role={role} nameOnly={target.nameOnly} />
        {!user.nameOnly && (
          <PasswordField
            label={t(user.passwordless ? 'recoveryKey' : 'currentPassword')}
            value={password}
            set={update}
            current
          />
        )}
        <Button type="submit" variant="primary" disabled={busy || role === target.role}>
          {t('roleAction')}
        </Button>
      </form>
    </Modal>
  )
}
