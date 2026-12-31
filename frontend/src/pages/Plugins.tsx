import { useState, useEffect, useCallback } from 'react'
import { Download, PackageOpen, Plus, Settings2, Trash2, Upload } from 'lucide-react'
import { useApp } from '../components/context'
import {
  Button,
  Field,
  FileButton,
  Header,
  IconButton,
  KeyValue,
  Modal,
  Notice,
  Panel,
} from '../components/ui'
import { Decimal } from '../components/Decimal'
import type { Language } from '../api/types'
import { api, jsonFile, loadJson, post } from '../api/http'
import { useLang } from '../locales'
type Text = Record<Language, string>
interface Manifest {
  id: string
  version: string
  name: Text
  description: Text
  contributes: Record<string, unknown>
}
interface Inspection {
  manifest: Manifest
  revision: number
  sha256: string
  provides: string[]
}
interface Options {
  enabled: boolean
  dashboardLimit: number | null
  analysisLimit: number | null
  notifications: boolean
  mqtt: boolean
}
interface Tool {
  metric: string
  threshold: number
}
interface Row extends Manifest {
  revision: number
  options: Options
  provides: string[]
  analysis?: Tool
  dashboard?: Tool
  manifest?: Manifest
}
interface Collection {
  api: number
  items: Row[]
  errors: number
}

function Configure({
  row,
  close,
  save,
}: {
  row: Row
  close: () => void
  save: (options: Options) => Promise<void>
}) {
  const { t, language } = useLang()
  const [options, set] = useState(row.options)
  return (
    <Modal title={row.name[language]} close={close}>
      <label className="check">
        <input
          type="checkbox"
          checked={options.enabled}
          onChange={(e) => set({ ...options, enabled: e.target.checked })}
        />
        {t('enable')}
      </label>
      {row.dashboard && (
        <Decimal
          label={t('pluginThreshold') + ' · ' + t(row.dashboard.metric)}
          min={0.001}
          max={1e9}
          value={options.dashboardLimit ?? row.dashboard.threshold}
          change={(dashboardLimit) => set({ ...options, dashboardLimit })}
        />
      )}
      {row.analysis && (
        <Decimal
          label={t('pluginThreshold') + ' · ' + t('metric.' + row.analysis.metric)}
          min={0.001}
          max={1e9}
          value={options.analysisLimit ?? row.analysis.threshold}
          change={(analysisLimit) => set({ ...options, analysisLimit })}
        />
      )}
      {row.provides.includes('notifications') && (
        <label className="check">
          <input
            type="checkbox"
            checked={options.notifications}
            onChange={(e) => set({ ...options, notifications: e.target.checked })}
          />
          {t('pluginMail')}
        </label>
      )}
      {row.provides.includes('mqttEvent') && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={options.mqtt}
              onChange={(e) => set({ ...options, mqtt: e.target.checked })}
            />
            {t('pluginMQTT')} · {String(row.manifest?.contributes.mqttEvent)}
          </label>
          <small>{t('pluginMqttHelp')}</small>
        </>
      )}
      <div className="row end">
        <Button onClick={close}>{t('cancel')}</Button>
        <Button variant="primary" onClick={() => void save(options)}>
          {t('save')}
        </Button>
      </div>
    </Modal>
  )
}

export default function Plugins() {
  const { t, language } = useLang()
  const { admin, action, canOperate, navigate } = useApp()
  const [library, set] = useState<Collection>()
  const [samples, bundled] = useState<Manifest[]>([])
  const [check, inspect] = useState<Inspection>()
  const [trust, approve] = useState(false)
  const [edit, configure] = useState<Row>()
  const reload = useCallback(async () => {
    set(await api('/plugins'))
    if (admin) bundled(await api('/plugins/examples'))
  }, [admin])
  useEffect(() => {
    void action(reload)
  }, [action, reload])
  const review = async (manifest: unknown) => {
    approve(false)
    inspect(await post('/plugins/inspect', manifest))
  }
  const save = async (row: Row, options: Options) => {
    await action(async () => {
      await api('/plugins/' + row.id + '?revision=' + row.revision, 'PUT', options)
      await reload()
      configure(undefined)
    }, t('saved'))
  }
  const features = (items: string[]) => items.map((v) => t('contribution.' + v)).join(' · ')
  const install = () =>
    void action(async () => {
      if (!check || !trust) return
      const { manifest, sha256, revision } = check
      await post('/plugins', { manifest, sha256, revision, approved: true })
      inspect(undefined)
      approve(false)
      await reload()
    }, t('saved'))
  const copy = (row: Row, kind: string) =>
    void action(async () => {
      const entry = await post<{ id: string }>('/plugins/' + row.id + '/copy/' + kind)
      if (kind === 'project') navigate('workspace/' + entry.id)
      else
        navigate(
          (
            { profile: 'profiles', camera: 'cameras', materials: 'materials' } as Record<
              string,
              string
            >
          )[kind],
        )
    }, t('saved'))
  const examples = admin && (
    <>
      <Panel title={t('pluginBuiltin')}>
        {samples.map((sample) => (
          <div key={sample.id} className="list-item wrap">
            <div className="grow">
              <b>{sample.name[language]}</b>
              <p>{sample.description[language]}</p>
            </div>
            <Button onClick={() => void action(() => review(sample))}>{t('pluginInspect')}</Button>
          </div>
        ))}
      </Panel>
      <Notice>{t('pluginSecurity')}</Notice>
    </>
  )
  return (
    <>
      <Header title={t('plugins')} subtitle={t('pluginIntro')}>
        {admin && (
          <FileButton
            label={
              <>
                <Upload />
                {t('pluginUpload')}
              </>
            }
            accept=".json"
            choose={(files) => void action(async () => review(await loadJson(files[0])))}
          />
        )}
      </Header>
      {library?.errors ? <Notice tone="error">{t('pluginSkipped')}</Notice> : null}
      {!library?.items.length && examples}
      <Panel title={t('pluginList')} action={<small>API {library?.api ?? '—'}</small>}>
        {!library ? (
          <p>{t('loading')}</p>
        ) : !library.items.length ? (
          <div className="row">
            <PackageOpen />
            <small>{t('empty')}</small>
          </div>
        ) : (
          library.items.map((row) => {
            const enabled = row.options.enabled
            return (
              <div key={row.id} className="stack">
                <div className="row between">
                  <h3>
                    {row.name[language]} <small>{row.version}</small>
                  </h3>
                  <div className="row small-gap">
                    <span className={'state ' + (enabled ? 'idle' : '')}>
                      <i />
                      {t(enabled ? 'enabled' : 'disabled')}
                    </span>
                    {admin && (
                      <>
                        <Button
                          onClick={() => void save(row, { ...row.options, enabled: !enabled })}
                        >
                          {t(enabled ? 'disable' : 'enable')}
                        </Button>
                        <IconButton label={t('pluginConfigure')} onClick={() => configure(row)}>
                          <Settings2 />
                        </IconButton>
                        <IconButton
                          label={t('download')}
                          onClick={() => jsonFile(row.manifest, row.id)}
                        >
                          <Download />
                        </IconButton>
                        <IconButton
                          label={t('pluginRemove')}
                          onClick={() => {
                            if (confirm(t('confirmDelete', { name: row.name[language] })))
                              void action(async () => {
                                await api(
                                  '/plugins/' + row.id + '?revision=' + row.revision,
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
                  </div>
                </div>
                <p>{row.description[language]}</p>
                <small>{features(row.provides)}</small>
                {enabled && canOperate && row.provides.includes('importer') && (
                  <small>{t('pluginCsvSave')}</small>
                )}
                {enabled &&
                  canOperate &&
                  row.provides.some((name) =>
                    ['materials', 'camera', 'project', 'profile'].includes(name),
                  ) && <small>{t('pluginCopiesPersist')}</small>}
                {enabled && canOperate && (
                  <div className="row">
                    {row.provides.includes('importer') && (
                      <FileButton
                        label={t('pluginCSV')}
                        accept=".csv"
                        choose={(files) =>
                          void action(async () => {
                            const data = new FormData()
                            data.append('file', files[0])
                            const entry = await post<{ id: string }>(
                              '/plugins/' + row.id + '/import',
                              data,
                            )
                            navigate('workspace/' + entry.id)
                          })
                        }
                      />
                    )}
                    {row.provides
                      .filter((k) =>
                        ['project', 'materials', ...(admin ? ['camera', 'profile'] : [])].includes(
                          k,
                        ),
                      )
                      .map((k) => (
                        <Button key={k} onClick={() => copy(row, k)}>
                          <Plus />
                          {t('contribution.' + k)}
                        </Button>
                      ))}
                  </div>
                )}
              </div>
            )
          })
        )}
        <small>{t('pluginCopyInfo')}</small>
      </Panel>
      {!!library?.items.length && examples}
      {check && (
        <Modal wide title={t('pluginInspect')} close={() => inspect(undefined)}>
          <h3>
            {check.manifest.name[language]} · {check.manifest.version}
          </h3>
          <p>{check.manifest.description[language]}</p>
          <KeyValue
            items={[
              [t('pluginType'), features(check.provides)],
              [t('pluginFingerprint'), <code>{check.sha256}</code>],
            ]}
          />
          <div className="stack small-gap">
            <strong>{t('pluginSavedData')}</strong>
            <small>{t('pluginSaveManifest')}</small>
            {check.provides.includes('importer') && <small>{t('pluginCsvSave')}</small>}
            {check.provides
              .filter((name) => ['materials', 'camera', 'project', 'profile'].includes(name))
              .map((name) => (
                <small key={name}>
                  {t('contribution.' + name)} · {t('pluginCopiesPersist')}
                </small>
              ))}
          </div>
          <details>
            <summary>{t('pluginPackage')}</summary>
            <pre>{JSON.stringify(check.manifest, null, 2)}</pre>
          </details>
          <Notice>{t('pluginSecurity')}</Notice>
          <Field label={t('confirm')}>
            <span className="check">
              <input type="checkbox" checked={trust} onChange={(e) => approve(e.target.checked)} />
              {t('pluginTrust')}
            </span>
          </Field>
          <div className="row end">
            <Button onClick={() => inspect(undefined)}>{t('cancel')}</Button>
            <Button disabled={!trust} variant="primary" onClick={install}>
              {t(check.revision ? 'pluginUpdate' : 'pluginInstall')}
            </Button>
          </div>
        </Modal>
      )}
      {edit && (
        <Configure
          row={edit}
          close={() => configure(undefined)}
          save={(options) => save(edit, options)}
        />
      )}
    </>
  )
}
