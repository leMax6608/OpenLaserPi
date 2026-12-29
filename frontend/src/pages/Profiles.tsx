import { newLaser } from '../features/newLaser'
import { useEffect, useState } from 'react'
import { ClipboardCheck, Copy, Download, Pencil, Plus, Trash2, Upload, Monitor } from 'lucide-react'
import { api, post, loadJson } from '../api/http'
import type { Entry, Profile, Port } from '../api/types'
import { useApp } from '../components/context'
import { useLang } from '../locales'
import { ProfileHistory, ExportProfile, VersionsButton } from '../features/ProfileVersions'
import { FirmwareReport } from '../features/FirmwareReport'
import { SimulationCopy } from '../features/SimulationCopy'
import { HardwareLog } from '../features/hardware/HardwareLog'
import type { Observation } from '../features/hardware/model'
import {
  Button,
  Field,
  FileButton,
  Header,
  IconButton,
  Notice,
  Modal,
  Panel,
} from '../components/ui'

export function EditProfile({
  draft,
  copy = false,
  save,
  close,
}: {
  draft: Profile
  copy?: boolean
  save: (data: Profile) => void
  close: () => void
}) {
  const { t } = useLang()
  const { action } = useApp()
  const [p, update] = useState(draft)
  const [ports, found] = useState<Port[]>([])
  const sim = p.protocol === 'simulator'
  const change = (key: keyof Profile, v: unknown) => update({ ...p, [key]: v })
  useEffect(() => {
    if (!sim) void action(async () => found((await api<{ ports: Port[] }>('/machine/ports')).ports))
  }, [sim, action])
  return (
    <Modal title={t('profile')} close={close} wide>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          save(p)
        }}
      >
        <p>{t('profileHelp')}</p>
        <div className="form-grid">
          {(['name', 'manufacturer', 'model', 'variant', 'firmware', 'module'] as const).map(
            (k) => (
              <Field key={k} label={t(k)}>
                <input
                  required={['name', 'manufacturer', 'model'].includes(k)}
                  value={p[k]}
                  maxLength={96}
                  onChange={(e) => change(k, e.target.value)}
                />
              </Field>
            ),
          )}
          {!sim && (
            <>
              <Field label={t('protocol')}>
                <select value={p.protocol} onChange={(e) => change('protocol', e.target.value)}>
                  {['grbl', 'grblhal', 'fluidnc'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
              {ports.length > 0 && (
                <Field label={t('setupPortChoice')}>
                  <select
                    value={ports.some((v) => v.path === p.port) ? p.port : ''}
                    onChange={(e) => change('port', e.target.value)}
                  >
                    <option value="">{t('setupManual')}</option>
                    {ports.map((port) => (
                      <option key={port.path} value={port.path}>
                        {port.description} · {port.path}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label={t('port')}>
                <input
                  list="ports"
                  value={p.port}
                  onChange={(e) => change('port', e.target.value)}
                />
                <datalist id="ports">
                  {ports.map((port) => (
                    <option key={port.path} value={port.path}>
                      {port.description}
                    </option>
                  ))}
                </datalist>
              </Field>
              <Field label={t('baud')}>
                <select value={p.baud} onChange={(e) => change('baud', +e.target.value)}>
                  {[9600, 19200, 38400, 57600, 115200, 230400, 250000].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </Field>
              <Field label={t('originLabel')}>
                <select value={p.origin} onChange={(e) => change('origin', e.target.value)}>
                  {['unknown', 'bottom-left', 'top-left', 'bottom-right', 'top-right'].map((v) => (
                    <option key={v} value={v}>
                      {t(v)}
                    </option>
                  ))}
                </select>
              </Field>
              {(['xDirection', 'yDirection'] as const).map((k) => (
                <Field label={t(k)} key={k}>
                  <select value={p[k]} onChange={(e) => change(k, +e.target.value)}>
                    <option value={1}>+1</option>
                    <option value={-1}>−1</option>
                  </select>
                </Field>
              ))}
            </>
          )}
          <Field label={t('axes')}>
            <select
              value={p.axes}
              onChange={(e) =>
                update({
                  ...p,
                  axes: e.target.value as Profile['axes'],
                  capabilities: { ...p.capabilities, rotary: e.target.value === 'XYA' },
                })
              }
            >
              {['XY', 'XYZ', 'XYA'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          {(['width', 'height', 'maxFeed', 'maxPower', 'watts', 'zTravel'] as const)
            .filter((k) => k !== 'zTravel' || p.axes === 'XYZ')
            .map((k) => (
              <Field
                key={k}
                label={
                  t(k) +
                  (['width', 'height', 'zTravel'].includes(k)
                    ? ' (mm)'
                    : k === 'maxFeed'
                      ? ' (mm/min)'
                      : '')
                }
              >
                <input
                  type="number"
                  step={k === 'maxPower' ? 1 : 'any'}
                  placeholder={t('unknown')}
                  value={p[k] ?? ''}
                  onChange={(e) => change(k, e.target.value === '' ? null : +e.target.value)}
                />
              </Field>
            ))}
        </div>
        <h3>{t('capabilities')}</h3>
        <div className="form-grid">
          {(Object.keys(p.capabilities) as (keyof Profile['capabilities'])[]).map((k) => (
            <label key={k} className="check">
              <input
                type="checkbox"
                disabled={k === 'rotary'}
                checked={p.capabilities[k]}
                onChange={(e) =>
                  change('capabilities', { ...p.capabilities, [k]: e.target.checked })
                }
              />
              {t(k === 'homing' ? 'setupHoming' : k === 'door' ? 'setupPinDoor' : k)}
            </label>
          ))}
        </div>
        <Field label={t('notes')}>
          <textarea value={p.notes} onChange={(e) => change('notes', e.target.value)} />
        </Field>
        <Button variant="primary" type="submit">
          {t(copy ? 'activateCopy' : 'save')}
        </Button>
      </form>
    </Modal>
  )
}

export default function Profiles() {
  const { t, decimal } = useLang()
  const {
    status: { machine: m, profilesRevision, instance },
    admin,
    action,
  } = useApp()
  const [versions, compare] = useState<string>()
  const [log, openLog] = useState<{ id: string; start: Observation }>()
  const [simulation, plan] = useState<Entry<Profile>>()
  const [exporting, share] = useState<Profile>()
  const [list, setList] = useState<Entry<Profile>[]>([])
  const [draft, edit] = useState<{ row?: Entry<Profile>; data: Profile }>()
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
    void action(async () => {
      const row = draft?.row
      if (row) await api('/profiles/' + row.id + '?revision=' + row.revision, 'PUT', data)
      else await post('/profiles', data)
      await refresh()
      edit(undefined)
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

            <Button variant="primary" onClick={() => edit({ data: newLaser() })}>
              <Plus />
              {t('addLaser')}
            </Button>
          </>
        )}
      </Header>
      <Panel>
        <p>{t('profileLocked')}</p>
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
              <IconButton
                label={t('profileExport') + ' · ' + row.name}
                onClick={() => share(row.data)}
              >
                <Download />
              </IconButton>
              {admin && (
                <>
                  {row.data.protocol !== 'simulator' && (
                    <IconButton
                      label={t('hwLog') + ' · ' + row.name}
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
                    </IconButton>
                  )}
                  {row.data.protocol !== 'simulator' && (
                    <IconButton
                      label={t('simCopyButton') + ' · ' + row.name}
                      onClick={() => plan(row)}
                    >
                      <Monitor />
                    </IconButton>
                  )}
                  {!row.builtin && <VersionsButton row={row} open={compare} />}
                  <IconButton
                    label={t('duplicate') + ' · ' + row.name}
                    onClick={() => edit({ data: { ...row.data, name: row.name + ' 2' } })}
                  >
                    <Copy />
                  </IconButton>
                  {!row.builtin && row.id !== m.profileId && (
                    <>
                      <IconButton
                        label={t('edit') + ' · ' + row.name}
                        onClick={() => edit({ row, data: row.data })}
                      >
                        <Pencil />
                      </IconButton>
                      <IconButton
                        label={t('delete') + ' · ' + row.name}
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
                      </IconButton>
                    </>
                  )}
                  <Button
                    disabled={
                      m.profileId === row.id ||
                      !!m.job ||
                      !!m.fault ||
                      m.inspection ||
                      m.usb?.active
                    }
                    onClick={() =>
                      void action(() =>
                        post('/profiles/' + row.id + '/select?revision=' + row.revision),
                      )
                    }
                  >
                    {t(m.profileId === row.id ? 'selected' : 'select')}
                  </Button>
                </>
              )}
            </div>
          </div>
        ))}
        <Notice>{t('usbProfileHint')}</Notice>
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
      {draft && <EditProfile draft={draft.data} save={save} close={() => edit(undefined)} />}
    </>
  )
}
