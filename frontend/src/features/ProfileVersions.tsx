import { useEffect, useState } from 'react'
import { Download, History, RotateCcw } from 'lucide-react'
import { api, jsonFile, post } from '../api/http'
import type { Entry, Profile } from '../api/types'
import { useApp } from '../components/context'
import { Button, Field, IconButton, Modal, Notice } from '../components/ui'
import { describe, useLang } from '../locales'
import { stamp } from '../utils/format'

type Version = Pick<Entry<Profile>, 'revision' | 'updated' | 'data'>
type Summary = { current: Entry<Profile>; previous: Version[] }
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
  if (!changed.length) return <p>{t('profileUnchanged')}</p>
  return (
    <section className="version-list" aria-label={t('profileChanges')}>
      <h3>{t('profileChanges')}</h3>
      {changed.map((key) => (
        <div key={key} className="version-pair">
          <b>{t(labelFor(key))}</b>
          <div>
            <small>{t('profileCurrent')}</small>
            {text(key, a[key])}
          </div>
          <div>
            <small>{t('profileProposed')}</small>
            {text(key, b[key])}
          </div>
        </div>
      ))}
    </section>
  )
}

export function ProfileHistory({
  id,
  revision,
  close,
  refresh,
}: {
  id: string
  revision?: number
  close: () => void
  refresh: () => Promise<void>
}) {
  const { t, language } = useLang()
  const {
    status: { machine },
    action,
    online,
  } = useApp()
  const [data, show] = useState<Summary>()
  const [error, warn] = useState<unknown>()
  const [attempt, retry] = useState(0)
  const [index, select] = useState(0)
  const [busy, wait] = useState(false)
  const [approved, allow] = useState(false)
  useEffect(() => {
    const request = new AbortController()
    void api<Summary>('/profiles/' + id + '/history', 'GET', undefined, request.signal)
      .then((result) => {
        if (!request.signal.aborted) show(result)
      })
      .catch((e) => {
        if (!request.signal.aborted) warn(e)
      })
    return () => request.abort()
  }, [id, attempt])
  const prior = data?.previous[index]
  const current = data?.current
  const stale = current?.revision !== revision
  const active = machine.profileId === id
  async function restore() {
    if (!prior || !current || !approved || stale || active || !online || busy) return
    wait(true)
    const ok = await action(async () => {
      await post('/profiles/' + id + '/restore', {
        revision: current.revision,
        source: prior.revision,
        confirm: true,
      })
    }, t('profileRestored'))
    wait(false)
    if (ok) {
      close()
      void action(refresh)
    }
  }
  return (
    <Modal title={t('profileVersions')} close={close} wide>
      <div className="stack">
        {error ? (
          <>
            <Notice tone="error">{describe(error, t)}</Notice>
            <Button
              onClick={() => {
                warn(undefined)
                retry((n) => n + 1)
              }}
            >
              {t('retry')}
            </Button>
          </>
        ) : !data || !current ? (
          <p role="status">{t('loading')}</p>
        ) : (
          <>
            <div>
              <h3>{current.name}</h3>
              <small>
                {t('profileCurrent')} · {t('profileRevision', { number: current.revision })} ·{' '}
                {stamp(current.updated, language)}
              </small>
            </div>
            <p>{t('profileHistoryNote')}</p>
            {stale && <Notice tone="warning">{t('profileChanged')}</Notice>}
            {!prior ? (
              <Notice>{t('profileNoRecord')}</Notice>
            ) : (
              <>
                <div className="version-picker">
                  <Field label={t('profileOlder')}>
                    <select
                      value={index}
                      disabled={busy}
                      onChange={(e) => {
                        select(+e.target.value)
                        allow(false)
                      }}
                    >
                      {data.previous.map((v, i) => (
                        <option value={i} key={v.revision} title={stamp(v.updated, language)}>
                          {t('profileRevision', { number: v.revision })} ·{' '}
                          {new Date(v.updated * 1000).toLocaleDateString(language, {
                            dateStyle: 'short',
                          })}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <IconButton
                    label={t('profilePastDownload')}
                    onClick={() => jsonFile(prior.data, prior.data.name + '-v' + prior.revision)}
                  >
                    <Download />
                  </IconButton>
                </div>
                <Compare current={current.data} prior={prior.data} />
                {active ? (
                  <Notice>{t('error.inUse')}</Notice>
                ) : (
                  !stale && (
                    <>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={approved}
                          disabled={busy || !online}
                          onChange={(e) => allow(e.target.checked)}
                        />
                        {t('profileApprove', { number: prior.revision })}
                      </label>
                      <div className="row end">
                        <Button
                          onClick={() => void restore()}
                          variant="primary"
                          disabled={!approved || busy || !online}
                        >
                          <RotateCcw />
                          {t('profileRestore')}
                        </Button>
                      </div>
                    </>
                  )
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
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
    <IconButton label={t('profileVersions') + ' · ' + row.name} onClick={() => open(row.id)}>
      <History />
    </IconButton>
  )
}
