import { useState, useCallback, useEffect } from 'react'
import { Copy, Download, Plus, Trash2, Upload, Shapes } from 'lucide-react'
import { api, post, jsonFile, loadJson } from '../api/http'
import type { Entry } from '../api/types'
import { useApp } from '../components/context'
import { useLang } from '../locales'
import { Button, FileButton, Header, IconButton, Panel } from '../components/ui'
import { stamp } from '../utils/format'
import { fitsSummary } from '../features/studio/target'
import type { Design, Summary } from '../features/studio/model'
export default function Projects() {
  const { t, language } = useLang()
  const {
    action,
    canOperate,
    navigate,
    status: { machine: m },
  } = useApp()
  const [rows, list] = useState<Summary[]>()
  const [search, find] = useState('')
  const reload = useCallback(async () => list(await api('/projects')), [])
  useEffect(() => {
    void action(reload)
  }, [action, reload])
  const shown = rows?.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()))
  const get = async (id: string) => (await api<Entry<Design>>('/projects/' + id)).data
  return (
    <>
      <Header title={t('projects')} subtitle={t('projectHint')}>
        {canOperate && (
          <>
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
                  await post('/projects', await loadJson(files[0]))
                  await reload()
                }, t('saved'))
              }
            />
            <Button variant="primary" onClick={() => navigate('workspace/new')}>
              <Plus />
              {t('newProject')}
            </Button>
          </>
        )}
      </Header>
      <Panel>
        <input
          type="search"
          value={search}
          aria-label={t('search')}
          placeholder={t('search')}
          onChange={(e) => find(e.target.value)}
        />
        {!shown ? (
          <p>{t('loading')}</p>
        ) : !shown.length ? (
          <div className="blank">
            <Shapes />
            {t('empty')}
          </div>
        ) : (
          shown.map((r) => (
            <div key={r.id} className="library-line">
              <div className="row">
                <Shapes />
                <div className="grow">
                  <button className="link" onClick={() => navigate('workspace/' + r.id)}>
                    {r.name}
                  </button>
                  <small>{stamp(r.updated, language)}</small>
                </div>
              </div>
              <div>
                {r.objects} {t('objects')} · {r.layers} {t('layers')}
                <small className={!fitsSummary(r, m) ? 'caution' : ''}>
                  {fitsSummary(r, m)
                    ? m.profile.name
                    : r.machineId === m.profileId
                      ? t('transferOld')
                      : t('incompatible')}
                </small>
              </div>
              <div className="row">
                <IconButton
                  label={t('download')}
                  onClick={() =>
                    void action(async () => jsonFile(await get(r.id), r.name + '.openlaserpi'))
                  }
                >
                  <Download />
                </IconButton>
                {canOperate && (
                  <>
                    <IconButton
                      label={t('duplicate')}
                      onClick={() =>
                        void action(async () => {
                          await post('/projects', {
                            ...(await get(r.id)),
                            name: r.name.slice(0, 90) + ' (2)',
                          })
                          await reload()
                        }, t('saved'))
                      }
                    >
                      <Copy />
                    </IconButton>
                    <IconButton
                      label={t('delete')}
                      onClick={() => {
                        if (confirm(t('confirmDelete', { name: r.name })))
                          void action(async () => {
                            await api(
                              '/studio/projects/' + r.id + '?revision=' + r.revision,
                              'DELETE',
                            )
                            await reload()
                          })
                      }}
                    >
                      <Trash2 />
                    </IconButton>
                  </>
                )}
                <Button onClick={() => navigate('workspace/' + r.id)}>{t('open')}</Button>
              </div>
            </div>
          ))
        )}
      </Panel>
    </>
  )
}
