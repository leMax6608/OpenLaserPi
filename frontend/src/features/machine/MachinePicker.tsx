import { useState, useEffect } from 'react'
import { Check, FlaskConical, Usb, Plus, Settings2 } from 'lucide-react'
import { api } from '../../api/http'
import type { Entry, Profile } from '../../api/types'
import { useApp } from '../../components/context'
import { useLang, describe } from '../../locales'
import { Button, Modal, Notice } from '../../components/ui'
import { newLaser } from '../newLaser'
import { canSelect } from './profileDraft'
import { selectProfile } from './profileActions'
import { EditProfile } from './EditProfile'

export default function MachinePicker({ close }: { close: () => void }) {
  const {
    status: { machine: m, profilesRevision, instance },
    action,
    online,
    navigate,
  } = useApp()
  const { t, decimal } = useLang()
  const [stamp] = useState({ epoch: m.epoch, instance })
  const [items, set] = useState<Entry<Profile>[]>()
  const [error, fail] = useState<unknown>()
  const [busy, wait] = useState(false)
  const [add, show] = useState(false)
  const [search, find] = useState('')
  const issue = !online
    ? 'offline'
    : stamp.instance !== instance || stamp.epoch !== m.epoch
      ? 'error.changedState'
      : !canSelect(m)
        ? 'profileSwitchBusy'
        : null
  useEffect(() => {
    let current = true
    void api<Entry<Profile>[]>('/profiles')
      .then((list) => {
        if (current) {
          set(list)
          fail(undefined)
        }
      })
      .catch((e) => {
        if (current) fail(e)
      })
    return () => {
      current = false
    }
  }, [instance, profilesRevision, online])
  async function pick(row: Entry<Profile>) {
    if (issue || busy || row.id === m.profileId) return
    wait(true)
    if (
      await action(
        () => selectProfile(row, stamp),
        row.data.protocol === 'simulator'
          ? t('selected') + ' · ' + row.name
          : t('profileSelectedOffline'),
      )
    )
      close()
    else wait(false)
  }
  if (add) return <EditProfile mode="add" goToMachine draft={newLaser()} close={close} />
  const matches = items?.filter(({ name, data }) =>
    [name, data.model, data.manufacturer, data.variant]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  return (
    <Modal title={t('profileChange')} close={close} requireAction={busy}>
      {issue ? <Notice>{t(issue)}</Notice> : <p>{t('profileChangeHelp')}</p>}
      {items && items.length > 6 && (
        <input
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          value={search}
          onChange={(e) => find(e.target.value)}
        />
      )}
      {error ? (
        <Notice tone="error" alert>
          {describe(error, t)}
        </Notice>
      ) : matches ? (
        <div className="machine-options">
          {matches.length === 0 && <p>{t('empty')}</p>}
          {matches.map((row) => {
            const sim = row.data.protocol === 'simulator'
            const selected = m.profileId === row.id
            const { width, height } = row.data
            return (
              <button
                type="button"
                className="machine-option"
                key={row.id}
                aria-pressed={selected}

                disabled={busy || selected || !!issue}
                onClick={() => void pick(row)}
              >
                <span className="visually-hidden">{t('select')} · </span>
                {sim ? <FlaskConical /> : <Usb />}
                <span>
                  <b>{row.name}</b>
                  <small>
                    {sim ? t('simulation') : row.data.protocol.toUpperCase()}
                    {width && height
                      ? ' · ' + decimal(width) + ' × ' + decimal(height) + ' mm'
                      : ''}
                  </small>
                </span>
                {selected && <Check />}
              </button>
            )
          })}
        </div>
      ) : (
        <p role="status">{t('loading')}</p>
      )}
      <div className="row between">
        <Button
          onClick={() => {
            close()
            navigate('profiles')
          }}
          disabled={busy}
        >
          <Settings2 />
          {t('profileManage')}
        </Button>
        <Button onClick={() => show(true)} variant="primary" disabled={busy || !!issue}>
          <Plus />
          {t('addLaser')}
        </Button>
      </div>
    </Modal>
  )
}
