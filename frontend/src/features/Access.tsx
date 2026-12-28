import { useState, useEffect, useCallback } from 'react'
import { KeyRound } from 'lucide-react'
import { api, post, ApiError } from '../api/http'
import type { User, Role } from '../api/types'
import { Button, Field, Panel, Modal, Notice } from '../components/ui'
import { useLang } from '../locales'
import { useApp } from '../components/context'
import { stamp } from '../utils/format'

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
  const { action, user } = useApp()
  const [password, old] = useState('')
  const [replacement, update] = useState('')
  const [confirmation, repeat] = useState('')
  const [busy, wait] = useState(false)
  const submit = async () => {
    if (busy) return
    wait(true)
    const success = await action(async () => {
      if (replacement.trim().length < 12) throw new ApiError('passwordShort')
      if (replacement !== confirmation) throw new ApiError('passwordMismatch')
      await post('/me/password', { password, replacement })
      location.hash = ''
      window.dispatchEvent(new Event('sessionexpired'))
    })
    if (!success) wait(false)
  }
  return (
    <Modal title={t('passwordTitle')} close={close}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Notice>{t('passwordSignOut')}</Notice>
        <input type="hidden" name="username" autoComplete="username" value={user.name} />
        <PasswordField label={t('currentPassword')} value={password} set={old} current />
        <PasswordField label={t('newPassword')} value={replacement} set={update} />
        <PasswordField label={t('repeatPassword')} value={confirmation} set={repeat} />
        <Button variant="primary" type="submit" disabled={busy}>
          {t('passwordAction')}
        </Button>
      </form>
    </Modal>
  )
}

export function Sessions() {
  const { t, language } = useLang()
  const { action } = useApp()
  const [sessions, set] = useState<Session[]>([])
  const [visible, open] = useState(false)
  const refresh = useCallback(async () => set(await api('/me/sessions')), [])
  useEffect(() => {
    void action(refresh)
  }, [action, refresh])
  const revoke = () =>
    void action(async () => {
      await api('/me/sessions', 'DELETE')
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
  const { action } = useApp()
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
        <Notice>{t('roleNotice', { name: target.name })}</Notice>
        <Field label={t('role')}>
          <select value={role} onChange={(e) => assign(e.target.value as Role)}>
            {['monitor', 'operator', 'admin'].map((r) => (
              <option key={r} value={r}>
                {t(r)}
              </option>
            ))}
          </select>
        </Field>
        <PasswordField label={t('currentPassword')} value={password} set={update} current />
        <Button type="submit" variant="primary" disabled={busy || role === target.role}>
          {t('roleAction')}
        </Button>
      </form>
    </Modal>
  )
}
