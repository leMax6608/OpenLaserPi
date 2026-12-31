import { useEffect, useState } from 'react'
import { api } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Modal, Notice } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { stamp } from '../../utils/format'

type Item = { id: string; name: string; profileRevision: number }
type Impact = {
  revision: number
  materials: (Item & { revision: number })[]
  jobs: (Item & { created: number; state: string })[]
}
function useImpact(id: string) {
  const {
    online,
    status: { instance, profilesRevision, catalogRevision, materialsRevision },
  } = useApp()
  const [attempt, repeat] = useState(0)
  const key = [id, instance, profilesRevision, catalogRevision, materialsRevision, attempt].join(
    '/',
  )
  const [result, set] = useState<{ key: string; data?: Impact; error?: unknown }>()
  useEffect(() => {
    if (!online) return
    const c = new AbortController()
    void api<Impact>(
      '/profiles/' + id + '/impact',
      'GET',
      undefined,
      AbortSignal.any([c.signal, AbortSignal.timeout(15000)]),
    )
      .then((data) => {
        if (!c.signal.aborted) set({ key, data })
      })
      .catch((error) => {
        if (!c.signal.aborted) set({ key, error })
      })
    return () => c.abort()
  }, [id, online, key])
  const { data, error } =
    result?.key === key && online ? result : { data: undefined, error: undefined }
  const { t } = useLang()
  const pending = !online ? (
    t('offline')
  ) : error ? (
    <>
      <small>{describe(error, t)}</small>{' '}
      <button type="button" className="link" onClick={() => repeat((n) => n + 1)}>
        {t('retry')}
      </button>
    </>
  ) : (
    t('loading')
  )
  return { data, pending }
}

export function ProfileImpact({ id, revision }: { id: string; revision?: number }) {
  const { data, pending } = useImpact(id)
  const { t } = useLang()
  if (!data) return <div className="row profile-impact">{pending}</div>
  if (data.revision !== revision) return <small>{t('profileChanged')}</small>
  const current = (row: Item) => row.profileRevision === data.revision
  const materials = data.materials.filter(current).length
  const jobs = data.jobs.filter(current).length
  const older = data.jobs.length + data.materials.length - materials - jobs
  return (
    <div className="profile-impact">
      <strong>{t('impactBefore', { materials, jobs })}</strong>
      <small>
        {t('impactHelp')}
        {older > 0 && ' ' + t('impactExisting', { count: older })}
      </small>
    </div>
  )
}

export function ProfileReviewList({
  id,
  name,
  close,
}: {
  id: string
  name: string
  close: () => void
}) {
  const { data, pending } = useImpact(id)
  const { navigate } = useApp()
  const { t, language } = useLang()
  const [onlyOlder, filter] = useState(true)
  const matches = (item: Item) => !onlyOlder || item.profileRevision !== data?.revision
  const materials = data?.materials.filter(matches) ?? []
  const jobs = data?.jobs.filter(matches) ?? []
  return (
    <Modal title={t('impactReview') + ' · ' + name} close={close} wide>
      {!data ? (
        <div className="row">{pending}</div>
      ) : (
        <>
          <small>
            {t('profileRevision', { number: data.revision })} · {t('impactHelp')}
          </small>
          <label className="check">
            <input
              type="checkbox"
              checked={onlyOlder}
              onChange={(event) => filter(event.target.checked)}
            />
            {t('impactOnlyOlder')}
          </label>
          {!materials.length && !jobs.length && <Notice tone="info">{t('impactEmpty')}</Notice>}
          {!!materials.length && (
            <strong>{t('impactMaterials', { count: materials.length })}</strong>
          )}
          {materials.map((item) => (
            <div key={item.id} className="library-link">
              <button
                type="button"
                className="link"
                onClick={() => navigate('materials/' + item.id)}
              >
                {item.name}
              </button>
              <small>
                {t('testPresetRevision', { revision: item.revision })} ·{' '}
                {t('processRevision', { number: item.profileRevision })}
              </small>
            </div>
          ))}
          {!!jobs.length && <strong>{t('impactJobs', { count: jobs.length })}</strong>}
          {jobs.map((item) => (
            <div key={item.id} className="library-link">
              <button type="button" className="link" onClick={() => navigate('jobs/' + item.id)}>
                {item.name}
              </button>
              <small>
                {t(item.state)} · {stamp(item.created, language)} ·{' '}
                {t('processRevision', { number: item.profileRevision })}
              </small>
            </div>
          ))}
        </>
      )}
    </Modal>
  )
}

type Presence = Record<
  string,
  { port: string; stage: string | null; revision: number; enabled: boolean }
>
export function useProfilePresence(enabled: boolean) {
  const {
    online,
    status: { instance, profilesRevision, machine: m },
  } = useApp()
  const [attempt, retry] = useState(0)
  const key = [instance, profilesRevision, m.profileId, m.epoch, attempt].join('/')
  const [snapshot, show] = useState<{ key: string; values?: Presence }>()
  useEffect(() => {
    if (!online || !enabled) return
    const c = new AbortController()
    void api<Presence>(
      '/profiles/presence',
      'GET',
      undefined,
      AbortSignal.any([c.signal, AbortSignal.timeout(15000)]),
    )
      .then((values) => {
        if (!c.signal.aborted) show({ key, values })
      })
      .catch(() => {
        if (!c.signal.aborted) show({ key })
      })
    return () => c.abort()
  }, [online, enabled, key])
  const values = online && snapshot?.key === key ? snapshot.values : undefined
  const { t } = useLang()
  return {
    refresh: enabled && (
      <div className="row between">
        <small>{t('presenceHelp')}</small>
        <Button variant="ghost" disabled={!online} onClick={() => retry((n) => n + 1)}>
          {t('presenceRefresh')}
        </Button>
      </div>
    ),
    status: (id: string, revision: number) => {
      const item = values?.[id]
      if (!item || item.revision !== revision)
        return <small>{t(online && snapshot?.key !== key ? 'loading' : 'presenceUnknown')}</small>
      return (
        <div className="profile-presence">
          <small>{t('presencePort.' + item.port)}</small>
          <small>{t('presenceStage.' + (item.enabled ? (item.stage ?? 'none') : 'off'))}</small>
        </div>
      )
    },
  }
}
