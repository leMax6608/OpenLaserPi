import { copiedName } from '../features/studio/projectList'
import { ProfileReviewList, useProfilePresence } from '../features/machine/ProfileImpact'
import { EditProfile } from '../features/machine/EditProfile'
import { selectProfile, canRevise, updateProfile } from '../features/machine/profileActions'
import { canSelect } from '../features/machine/profileDraft'
import { newLaser } from '../features/newLaser'
import { useState } from 'react'
import {
  useProfileList,
  matchProfiles,
  ProfileSearch,
  ProfileReadError,
  DeviceSummary,
} from '../features/machine/profileList'
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  Copy,
  Download,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Monitor,
} from 'lucide-react'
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
    navigate,
  } = useApp()
  const [review, check] = useState<string>()
  const [changed, changedProfile] = useState<string>()
  const [versions, compare] = useState<string>()
  const [log, openLog] = useState<{ id: string; start: Observation }>()
  const [simulation, plan] = useState<Entry<Profile>>()
  const [exporting, share] = useState<Profile>()
  const [search, find] = useState('')
  const [draft, edit] = useState<{
    row?: Entry<Profile>
    data: Profile
    adding?: boolean
    selected?: boolean
  }>()
  const { items, changing, error, refresh } = useProfileList()
  const list = items ?? []
  const matches = matchProfiles(list, search)
  const physical = list.some((row) => row.data.protocol !== 'simulator')
  const presence = useProfilePresence(physical)
  const selectedReview = list.find((row) => row.id === review)
  const revised = list.find((row) => row.id === changed)
  const report = (
    <div className="row firmware-entry">
      <FirmwareReport profiles={list} />
      <small>{t('reportIntro')}</small>
    </div>
  )
  const save = (data: Profile) =>
    action(async () => {
      const row = draft?.row
      if (row) await updateProfile(row, data)
      else await post('/profiles', data)
      if (!row) find('')
      if (profilesRevision == null) void refresh()
    }, t('saved'))
  return (
    <>
      <Header title={t('profiles')}>
        {admin && (
          <>
            <Button
              className="add-profile"
              variant="primary"
              onClick={() => edit({ data: newLaser(), adding: true })}
            >
              <Plus />
              {t('addLaser')}
            </Button>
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
                  find('')
                  if (profilesRevision == null) void refresh()
                })
              }
            />
          </>
        )}
      </Header>
      {admin &&
        items &&
        (physical ? (
          report
        ) : (
          <details className="firmware-extra">
            <summary>{t('reportAdvanced')}</summary>
            {report}
          </details>
        ))}
      {admin && revised && (
        <div className="row">
          <small>
            {revised.name} · {t('profileRevision', { number: revised.revision })}
          </small>
          <Button onClick={() => check(revised.id)}>{t('impactReview')}</Button>
        </div>
      )}
      {admin && selectedReview && (
        <ProfileReviewList
          id={selectedReview.id}
          name={selectedReview.name}
          close={() => check(undefined)}
        />
      )}
      <Panel>
        {presence.refresh}
        {error ? (
          <ProfileReadError error={error} retry={refresh} />
        ) : !items && online ? (
          <p role="status">{t('loading')}</p>
        ) : null}
        {list.length === 1 && <p>{t('profileLocked')}</p>}
        {(list.length > 3 || !!search) && <ProfileSearch value={search} change={find} />}
        {items && search && !matches.length && <p role="status">{t('profileNoResults')}</p>}
        {matches.map((row) => (
          <div
            key={row.id}
            className="list-item wrap profile-row"
            inert={changing}
            aria-busy={changing}
          >
            <div className="grow">
              <div className="profile-title">
                <b>{row.name}</b>
                {m.profileId === row.id && (
                  <span>
                    <Check />
                    {t('selected')}
                  </span>
                )}
              </div>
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
              <DeviceSummary profile={row.data} />
              {row.data.protocol !== 'simulator' && presence.status(row.id, row.revision)}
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
                  {m.profileId === row.id ? (
                    <Button
                      className="current-machine"
                      aria-label={t('selected') + ' · ' + t('profileOpenMachine')}
                      onClick={() => navigate('machine')}
                    >
                      {t('profileOpenMachine')} <ArrowRight />
                    </Button>
                  ) : (
                    <Button
                      disabled={!online || !canSelect(m)}
                      title={
                        !online ? t('offline') : !canSelect(m) ? t('profileSwitchBusy') : undefined
                      }
                      onClick={() =>
                        void action(
                          () => selectProfile(row, { instance, epoch: m.epoch }),
                          row.data.protocol === 'simulator'
                            ? t('selected') + ' · ' + row.name
                            : t('profileSelectedOffline'),
                        )
                      }
                    >
                      {t('select')}
                    </Button>
                  )}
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
                    {!row.builtin && (
                      <Button
                        variant="ghost"
                        onClick={() => check(row.id)}
                        aria-label={t('impactReview') + ' · ' + row.name}
                      >
                        {t('impactReview')}
                      </Button>
                    )}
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
                              find('')
                              if (profilesRevision == null) void refresh()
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
        {!m.simulation && (
          <Notice tone="info">
            {t(
              m.usb?.enabled && m.profile.protocol === 'grbl'
                ? 'usbProfileHint'
                : 'diagnosticsOnly',
            )}
          </Notice>
        )}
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
          refresh={async () => {
            changedProfile(versions)
            await refresh()
          }}
        />
      )}
      {exporting && <ExportProfile data={exporting} close={() => share(undefined)} />}
      {draft && (
        <EditProfile
          selected={draft.selected ? draft.row : undefined}
          original={draft.row}
          revised={changedProfile}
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
