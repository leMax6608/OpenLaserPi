import { ProfileImpact } from './machine/ProfileImpact'
import { useState } from 'react'
import { Download, History } from 'lucide-react'
import { jsonFile } from '../api/http'
import type { Entry, Profile } from '../api/types'
import { useApp } from '../components/context'
import { Button, Modal, Notice } from '../components/ui'
import { Changes, VersionHistory, type HistoryProps } from '../components/VersionHistory'
import { useLang } from '../locales'

type Value = string | number | boolean | null
const labelFor = (key: string) => {
  switch (key) {
    case 'origin':
      return 'originLabel'
    case 'homing':
      return 'setupHoming'
    case 'door':
      return 'setupPinDoor'
    default:
      return key
  }
}
function fields(profile: Profile): Record<string, Value> {
  const { capabilities, ...rest } = profile
  return { ...rest, ...capabilities }
}

function Compare({ current, prior }: { current: Profile; prior: Profile }) {
  const { t, decimal } = useLang()
  const a = fields(current),
    b = fields(prior)
  const changed = Object.keys(a).filter((k) => a[k] !== b[k])
  const text = (key: string, value: Value) => {
    if (value === null) return t('unknown')
    if (value === '') return t('profileEmpty')
    if (typeof value === 'boolean') return t(value ? 'yes' : 'no')
    if (typeof value === 'number') {
      const unit = ['width', 'height', 'zTravel'].includes(key)
        ? ' mm'
        : key === 'maxFeed'
          ? ' mm/min'
          : ''
      return decimal(value) + unit
    }
    if (key === 'origin') return t(value)
    if (key === 'protocol' && value === 'simulator') return t('simulation')
    return value
  }
  return (
    <Changes
      rows={changed.map((key) => ({
        id: key,
        label: t(labelFor(key)),
        current: text(key, a[key]),
        proposed: text(key, b[key]),
      }))}
    />
  )
}

export function ProfileHistory(props: HistoryProps) {
  const { t } = useLang()
  const {
    status: { machine },
  } = useApp()
  return (
    <VersionHistory<Profile>
      {...props}
      kind="profiles"
      title={t('profileVersions')}
      note={
        <>
          {t('profileHistoryNote')}
          <ProfileImpact id={props.id} revision={props.revision} />
        </>
      }
      conflict={t('profileChanged')}
      downloadLabel={t('profilePastDownload')}
      blocked={() => (machine.profileId === props.id ? t('error.inUse') : undefined)}
      serialize={(data) => data}
      compare={(current, prior) => <Compare current={current} prior={prior} />}
    />
  )
}

export function ExportProfile({ data, close }: { data: Profile; close: () => void }) {
  const { t } = useLang()
  const [full, include] = useState(false)
  return (
    <Modal title={t('profileExport')} close={close}>
      <div className="stack">
        <h3>{data.name}</h3>
        <p>{t('profileExportIntro')}</p>
        <label className="check">
          <input type="checkbox" checked={full} onChange={(e) => include(e.target.checked)} />
          {t('profileDetails')}
        </label>
        <Notice tone={full ? 'warning' : 'info'}>
          {t(full ? 'profileFull' : 'profileClean')} · {t('profileNoDevice')}
        </Notice>
        <div className="row end">
          <Button
            variant="primary"
            onClick={() => {
              jsonFile(full ? data : { ...data, notes: '', port: '' }, data.name)
              close()
            }}
          >
            <Download />
            {t('download')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function VersionsButton({ row, open }: { row: Entry<Profile>; open: (id: string) => void }) {
  const { t } = useLang()
  return (
    <Button
      variant="ghost"
      aria-label={t('profileVersions') + ' · ' + row.name}
      onClick={() => open(row.id)}
    >
      <History />
      {t('profileVersions')}
    </Button>
  )
}
