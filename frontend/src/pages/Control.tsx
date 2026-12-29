import { useState } from 'react'
import { Plus, Pencil, RefreshCw, Terminal } from 'lucide-react'
import { api, post } from '../api/http'
import { useApp } from '../components/context'
import { Header, Panel, Button } from '../components/ui'
import { Position, Metrics } from '../components/Position'
import { JobReadout } from '../components/Status'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import { UsbPanel } from '../features/usb/UsbPanel'
import { EditProfile } from '../features/machine/EditProfile'
import { newLaser } from '../features/newLaser'
import { canRevise } from '../features/machine/profileActions'
import { canSelect } from '../features/machine/profileDraft'
import { Inspection } from '../features/Inspection'
import { Manual } from '../features/machine/Manual'

export default function Control() {
  const { t, language } = useLang()
  const {
    admin,
    online,
    canOperate,
    action,
    control,
    status: { machine: m, instance },
    navigate,
  } = useApp()
  const [unit, setUnit] = useState('mm/min')
  const [adding, add] = useState(false)
  const [editing, edit] = useState<{ id: string; revision: number }>()
  const [query, choose] = useState('?')
  const [log, display] = useState<{ time: number; command: string; reply: string }[]>([])
  const [failure, setFailure] = useState('alarm')
  const free =
    online && m.state === 'idle' && canOperate && m.connected && (m.simulation || !!m.usb?.owned)
  const idle = free && (m.simulation || !m.air)
  const refresh = async () => display(await api('/machine/log'))
  return (
    <>
      <Header title={t('machine')} subtitle={m.profile.name}>
        {admin && <Button onClick={() => navigate('profiles')}>{t('profiles')}</Button>}
        {admin && canRevise(m) && (
          <Button
            disabled={!online}
            onClick={() => edit({ id: m.profileId, revision: m.revision })}
          >
            <Pencil />
            {t('profileRevise')}
          </Button>
        )}
        {admin && m.simulation && (
          <Button
            variant="primary"
            disabled={!online || !canSelect(m)}
            title={!online ? t('offline') : !canSelect(m) ? t('profileSwitchBusy') : undefined}
            onClick={() => add(true)}
          >
            <Plus />
            {t('addLaser')}
          </Button>
        )}
      </Header>
      {admin && adding && <EditProfile mode="add" draft={newLaser()} close={() => add(false)} />}
      {admin && editing && (
        <EditProfile
          mode="manage"
          draft={m.profile}
          selected={editing}
          close={() => edit(undefined)}
        />
      )}
      {!m.simulation && <UsbPanel />}
      {!m.simulation
        ? !m.usb?.active &&
          !m.fault && <Inspection key={m.profileId + '-' + m.epoch + '-' + online} />
        : null}
      {(m.simulation || (m.usb?.active && m.connected && m.state !== 'unreferenced')) && (
        <div className="two-col control-layout">
          <div className="stack">
            <Panel
              className="manual-panel"
              title={t('manual')}
              action={
                m.simulation &&
                canOperate &&
                online &&
                !m.fault && (
                  <Button
                    disabled={!!m.job}
                    onClick={() => control(m.connected ? 'disconnect' : 'connect')}
                  >
                    {t(m.connected ? 'disconnect' : 'connect')}
                  </Button>
                )
              }
            >
              {!idle && (
                <p>
                  {t(
                    !canOperate
                      ? 'readOnly'
                      : m.usb?.active && !m.usb.owned
                        ? 'error.usbOwner'
                        : m.air
                          ? 'error.airActive'
                          : 'needIdle',
                  )}
                </p>
              )}
              <Manual
                key={[instance, m.profileId, m.revision, m.connected].join(':')}
                free={free}
                unit={unit}
                setUnit={setUnit}
                idle={idle}
              />
            </Panel>
            {canOperate && m.simulation && (
              <Panel
                className="console-panel"
                title={
                  <>
                    <Terminal />
                    {t('console')}
                  </>
                }
                action={
                  <Button onClick={() => void action(refresh)}>
                    <RefreshCw />
                    {t('log')}
                  </Button>
                }
              >
                <p>{t('consoleInfo')}</p>
                <div className="row">
                  <select
                    aria-label={t('query')}
                    value={query}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {['?', '$I', '$$', '$G', '$#'].map((q) => (
                      <option key={q}>{q}</option>
                    ))}
                  </select>
                  <Button
                    disabled={!idle}
                    onClick={() =>
                      void action(async () => {
                        await post('/machine/console', { command: query })
                        await refresh()
                      })
                    }
                  >
                    {t('query')}
                  </Button>
                </div>
                {log.length > 0 && (
                  <pre>
                    {log
                      .map((l) => stamp(l.time, language) + '  › ' + l.command + '\n' + l.reply)
                      .join('\n')}
                  </pre>
                )}
              </Panel>
            )}
          </div>
          <div className="stack">
            <Panel title={t('coordinates')} className="coordinates">
              <Position inches={unit === 'in/min'} />
              <Metrics />
              <JobReadout />
            </Panel>
            {admin && m.simulation && (
              <Panel title={t('inject')} className="inject-panel">
                <div className="row">
                  <select
                    aria-label={t('fault')}
                    value={failure}
                    onChange={(e) => setFailure(e.target.value)}
                  >
                    {[
                      'alarm',
                      'reset',
                      'door',
                      'linkLost',
                      'timeout',
                      'badFrame',
                      'controllerError',
                      'stall',
                    ].map((k) => (
                      <option key={k} value={k}>
                        {t(k)}
                      </option>
                    ))}
                  </select>
                  <Button
                    disabled={
                      !online || !m.connected || !!m.fault || (failure === 'stall' && !m.job)
                    }
                    onClick={() => void action(() => post('/machine/inject', { kind: failure }))}
                  >
                    {t('inject')}
                  </Button>
                </div>
              </Panel>
            )}
          </div>
        </div>
      )}
    </>
  )
}
