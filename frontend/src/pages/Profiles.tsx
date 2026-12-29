import { copiedName } from '../features/studio/projectList'
import { EditProfile } from '../features/machine/EditProfile'
import { selectProfile, canRevise, updateProfile } from '../features/machine/profileActions'
import { canSelect } from '../features/machine/profileDraft'
import { newLaser } from '../features/newLaser'
import { useEffect, useState } from 'react'
import { ClipboardCheck, Copy, Download, Pencil, Plus, Trash2, Upload, Monitor } from 'lucide-react'
import { api, post, loadJson } from '../api/http'
import type { Entry, Profile } from '../api/types'
import { useApp } from '../components/context'
import { useLang } from '../locales'
import { ProfileHistory, ExportProfile, VersionsButton } from '../features/ProfileVersions'
import { FirmwareReport } from '../features/FirmwareReport'
import { SimulationCopy } from '../features/SimulationCopy'
import { HardwareLog } from '../features/hardware/HardwareLog'
import type { Observation } from '../features/hardware/model'
import { Button, FileButton, Header, Notice, Panel } from '../components/ui'

export default function Profiles() {
  const { t, decimal } = useLang()
  const {
    status: { machine: m, profilesRevision, instance },
    admin,
    online,
    action,
  } = useApp()
  const [versions, compare] = useState<string>()
  const [log, openLog] = useState<{ id: string; start: Observation }>()
  const [simulation, plan] = useState<Entry<Profile>>()
  const [exporting, share] = useState<Profile>()
  const [list, setList] = useState<Entry<Profile>[]>([])
  const [draft, edit] = useState<{
    row?: Entry<Profile>
    data: Profile
    adding?: boolean
    selected?: boolean
  }>()
  const refresh = async () => setList(await api('/profiles'))
  useEffect(() => {
    let current = true
    void action(async () => {
      const result = await api<Entry<Profile>[]>('/profiles')
      if (current) setList(result)
    })
    return () => {
      current = false
    }
  }, [action, profilesRevision, instance])
  const save = (data: Profile) =>
    action(async () => {
      const row = draft?.row
      if (row) await updateProfile(row, data)
      else await post('/profiles', data)
      void action(refresh)
    }, t('saved'))
  return (
    <>
      <Header title={t('profiles')}>
        {admin && (
          <>
            <FirmwareReport profiles={list} />
            <FileButton
              label={
                <>
                  <Upload />
                  {t('import')}
                </>
              }
              accept=".json"
              choose={(files) =>
                void action(async () => {
                  await post('/profiles', await loadJson(files[0]))
                  await refresh()
                })
              }
            />

            <Button variant="primary" onClick={() => edit({ data: newLaser(), adding: true })}>
              <Plus />
              {t('addLaser')}
            </Button>
          </>
        )}
      </Header>
      <Panel>
        {list.length === 1 && <p>{t('profileLocked')}</p>}
        {list.map((row) => (
          <div key={row.id} className="list-item wrap profile-row">
            <div className="grow">
              <b>{row.name}</b>
              <small>
                {row.data.protocol === 'simulator'
                  ? t('simulation')
                  : row.data.protocol.toUpperCase()}{' '}
                ·{' '}
                {row.data.width && row.data.height
                  ? decimal(row.data.width) + ' × ' + decimal(row.data.height) + ' mm'
                  : t('unknown')}
                {' · ' +
                  (row.builtin ? t('builtin') : t('profileRevision', { number: row.revision }))}
              </small>
            </div>
            <div className="row small-gap">
              {admin && (
                <>
                  {' '}
                  {!row.builtin && (row.id !== m.profileId || canRevise(m)) && (
                    <Button
                      aria-label={t('edit') + ' · ' + row.name}
                      onClick={() =>
                        edit({ row, data: row.data, selected: row.id === m.profileId })
                      }
                    >
                      <Pencil />
                      {t('edit')}
                    </Button>
                  )}
                  <Button
                    disabled={m.profileId === row.id || !online || !canSelect(m)}
                    onClick={() =>
                      void action(() => selectProfile(row, { instance, epoch: m.epoch }))
                    }
                  >
                    {t(m.profileId === row.id ? 'selected' : 'select')}
                  </Button>
                </>
              )}
            </div>
            {admin && !row.builtin && row.id === m.profileId && !m.simulation && !canRevise(m) && (
              <small>{t('laserEditBlocked')}</small>
            )}
            <details className="profile-tools">
              <summary aria-label={t('laserTools') + ' · ' + row.name}>{t('laserTools')}</summary>
              <div className="row small-gap">
                {' '}
                <Button
                  variant="ghost"
                  aria-label={t('profileExport') + ' · ' + row.name}
                  onClick={() => share(row.data)}
                >
                  <Download />
                  {t('profileExport')}
                </Button>
                {admin && (
                  <>
                    {row.data.protocol !== 'simulator' && (
                      <Button
                        variant="ghost"
                        aria-label={t('hwLog') + ' · ' + row.name}
                        onClick={() =>
                          void action(async () => {
                            const value = await api<Observation>(
                              '/profiles/' + row.id + '/validation',
                            )
                            openLog({ id: row.id, start: value })
                          })
                        }
                      >
                        <ClipboardCheck />
                        {t('hwLog')}
                      </Button>
                    )}
                    {row.data.protocol !== 'simulator' && (
                      <Button
                        variant="ghost"
                        aria-label={t('simCopyButton') + ' · ' + row.name}
                        onClick={() => plan(row)}
                      >
                        <Monitor />
                        {t('simCopyButton')}
                      </Button>
                    )}
                    {!row.builtin && <VersionsButton row={row} open={compare} />}
                    <Button
                      variant="ghost"
                      aria-label={t('duplicate') + ' · ' + row.name}
                      onClick={() =>
                        edit({ data: { ...row.data, name: copiedName(row.name, list) } })
                      }
                    >
                      <Copy />
                      {t('duplicate')}
                    </Button>
                    {!row.builtin && row.id !== m.profileId && (
                      <Button
                        variant="ghost"
                        aria-label={t('delete') + ' · ' + row.name}
                        onClick={() => {
                          if (confirm(t('profileDelete', { name: row.name })))
                            void action(async () => {
                              await api(
                                '/profiles/' + row.id + '?revision=' + row.revision,
                                'DELETE',
                              )
                              await refresh()
                            })
                        }}
                      >
                        <Trash2 />
                        {t('delete')}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </details>
          </div>
        ))}
        {!m.simulation && <Notice>{t('usbProfileHint')}</Notice>}
      </Panel>
      {log && (
        <HardwareLog
          {...log}
          revision={list.find((row) => row.id === log.id)?.revision}
          close={() => openLog(undefined)}
        />
      )}
      {simulation && (
        <SimulationCopy
          row={simulation}
          revision={list.find((row) => row.id === simulation.id)?.revision}
          close={() => plan(undefined)}
          refresh={refresh}
        />
      )}
      {versions && (
        <ProfileHistory
          id={versions}
          revision={list.find((row) => row.id === versions)?.revision}
          close={() => compare(undefined)}
          refresh={refresh}
        />
      )}
      {exporting && <ExportProfile data={exporting} close={() => share(undefined)} />}
      {draft && (
        <EditProfile
          selected={draft.selected ? draft.row : undefined}
          mode={draft.adding ? 'add' : draft.row ? 'manage' : 'duplicate'}
          goToMachine
          draft={draft.data}
          save={save}
          close={() => edit(undefined)}
        />
      )}
    </>
  )
}
