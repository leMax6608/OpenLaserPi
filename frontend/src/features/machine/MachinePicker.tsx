import { useState, useEffect, useRef } from 'react'
import { Check, FlaskConical, Usb, Plus, Settings2, Pencil } from 'lucide-react'
import { api } from '../../api/http'
import type { Entry, Profile } from '../../api/types'
import { useApp } from '../../components/context'
import { useLang, describe } from '../../locales'
import { Button, IconButton, Modal, Notice } from '../../components/ui'
import { newLaser } from '../newLaser'
import { canSelect } from './profileDraft'
import { canRevise, selectProfile, updateProfile } from './profileActions'
import { EditProfile } from './EditProfile'

export default function MachinePicker({ close, laser }: { close: () => void; laser: boolean }) {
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
  const [editor, edit] = useState<{ row: Entry<Profile>; selected: boolean }>()
  const initial = useRef(laser)
  const [direct] = useState(() =>
    laser && canRevise(m) ? { id: m.profileId, revision: m.revision, draft: m.profile } : undefined,
  )
  const [search, find] = useState('')
  const issue = !online
    ? 'offline'
    : stamp.instance !== instance || stamp.epoch !== m.epoch
      ? 'error.changedState'
      : !canSelect(m)
        ? 'profileSwitchBusy'
        : null
  useEffect(() => {
    if (direct || editor) return
    let current = true
    void api<Entry<Profile>[]>('/profiles')
      .then((list) => {
        if (current) {
          if (initial.current && !issue && !list.some((row) => row.data.protocol !== 'simulator'))
            show(true)
          initial.current = false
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
  }, [instance, profilesRevision, online, issue, direct, editor])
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
  if (direct)
    return <EditProfile mode="manage" selected={direct} draft={direct.draft} close={close} />
  if (editor)
    return (
      <EditProfile
        mode="manage"
        selected={editor.selected ? editor.row : undefined}
        draft={editor.row.data}
        close={close}
        save={(profile) => action(() => updateProfile(editor.row, profile), t('saved'))}
      />
    )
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
            const locked = selected && !canRevise(m)
            return (
              <div className="machine-choice" key={row.id}>
                <button
                  type="button"
                  className="machine-option"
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
                {!row.builtin && (!selected || !sim) && (
                  <IconButton
                    label={t('edit') + ' · ' + row.name}
                    disabled={busy || !!issue || locked}
                    onClick={() => edit({ row, selected })}
                  >
                    <Pencil />
                  </IconButton>
                )}
              </div>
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
