import { useState, useEffect, useRef } from 'react'
import { ArrowRight, ArrowLeft, Cable, Plus } from 'lucide-react'
import { api, post } from '../api/http'
import type { Entry, Profile } from '../api/types'
import { useApp } from '../components/context'
import { Header, Panel, Button, Notice, KeyValue } from '../components/ui'
import { useLang } from '../locales'
import { UsbPanel } from '../features/usb/UsbPanel'
import { Inspection } from '../features/Inspection'
import { Mqtt } from './Integrations'
import { newLaser } from '../features/newLaser'
import { EditProfile } from './Profiles'
import { Configure } from '../features/cameras/Configure'
import { Preview } from '../features/cameras/Preview'
import type { Camera } from '../features/cameras/model'

function ProfileStep() {
  const { t } = useLang()
  const {
    action,
    status: { machine: m },
    online,
  } = useApp()
  const [dialog, open] = useState(false)
  const p = m.profile
  const save = (value: Profile) =>
    void action(async () => {
      const row = await post<Entry<Profile>>('/profiles', value)
      open(false)
      await post('/profiles/' + row.id + '/select?revision=' + row.revision)
    }, t('saved'))
  return (
    <div className="two-col">
      <Panel title={t('profile')}>
        <p>{t(m.simulation ? 'setupSimulation' : 'setupFirmware')}</p>
        <KeyValue
          items={[
            [t('name'), p.name],
            [t('protocol'), m.simulation ? t('simulation') : p.protocol.toUpperCase()],
            [t('area'), p.width && p.height ? p.width + ' × ' + p.height + ' mm' : t('unknown')],
            [t('originLabel'), t(p.origin)],
            [t('axes'), p.axes],
            [
              t('capabilities'),
              Object.entries(p.capabilities)
                .filter(([, v]) => v)
                .map(([k]) => t(k === 'homing' ? 'setupHoming' : k === 'door' ? 'setupPinDoor' : k))
                .join(' · ') || t('unknown'),
            ],
          ]}
        />
        <Button
          onClick={() => open(true)}
          disabled={!online || !!m.job || !!m.fault || m.inspection || m.usb?.active}
        >
          <Cable />
          {t(m.simulation ? 'addLaser' : 'configureCopy')}
        </Button>
        <small>{t('profileHelp')}</small>
        {dialog && (
          <EditProfile
            copy={!m.simulation}
            draft={m.simulation ? newLaser() : { ...p, name: p.name.slice(0, 93) + ' 2' }}
            close={() => open(false)}
            save={save}
          />
        )}
      </Panel>
      {m.simulation ? (
        <Panel title={t('simulation')}>
          <p>{t('simulationHelp')}</p>
          <Notice>{t('safetyBody')}</Notice>
        </Panel>
      ) : (
        <div className="stack">
          <UsbPanel />
          {!m.usb?.active && !m.fault && (
            <Inspection key={m.profileId + '-' + m.epoch + '-' + online} />
          )}
        </div>
      )}
    </div>
  )
}
function CameraStep() {
  const { t } = useLang()
  const { action } = useApp()
  const [items, set] = useState<Camera[]>([])
  const [active, select] = useState<Camera>()
  const [dialog, open] = useState(false)
  useEffect(() => {
    void action(async () => set(await api('/cameras')))
  }, [action])
  const current = active ?? items[0]
  return (
    <Panel title={t('cameras')}>
      <p>{t('cameraPrivacy')}</p>
      <div className="row">
        {items.map((cam) => (
          <Button key={cam.id} aria-pressed={current?.id === cam.id} onClick={() => select(cam)}>
            {cam.name}
          </Button>
        ))}
        <Button disabled={items.length >= 4} onClick={() => open(true)}>
          <Plus />
          {t('cameraAdd')}
        </Button>
      </div>
      {current && (current.enabled ? <Preview cam={current} /> : <p>{t('disabled')}</p>)}
      {dialog && (
        <Configure
          close={() => open(false)}
          done={async (row) => {
            select(row)
            set(await api('/cameras'))
          }}
        />
      )}
    </Panel>
  )
}
function Summary() {
  const { t } = useLang()
  const {
    status: { machine: m },
    online,
    action,
  } = useApp()
  const [camera, set] = useState<Camera[]>()
  const [broker, read] = useState<{ connected: boolean; config: { enabled: boolean } }>()
  useEffect(() => {
    void action(async () => {
      set(await api('/cameras'))
      read(await api('/integrations/mqtt'))
    })
  }, [action])
  return (
    <Panel title={t('setupReview')}>
      <KeyValue
        items={[
          [t('setupLocal'), t(online ? 'connected' : 'unknown')],
          [t('profile'), m.profile.name],
          [
            t('mode'),
            m.simulation
              ? t('simulation') + ' · ' + t(online ? m.state : 'unknown')
              : t('setupNoLink'),
          ],
          [
            t('cameras'),
            camera
              ? camera
                  .filter((c) => c.enabled)
                  .map((c) => c.name)
                  .join(' · ') || t('disabled')
              : t('unknown'),
          ],
          [
            t('mqtt'),
            t(
              !online || !broker
                ? 'unknown'
                : broker.connected
                  ? 'connected'
                  : broker.config.enabled
                    ? 'disconnected'
                    : 'disabled',
            ),
          ],
        ]}
      />
      <Notice>{t('safetyStop')}</Notice>
    </Panel>
  )
}

export default function Connections() {
  const { t } = useLang()
  const { admin, navigate } = useApp()
  const [index, show] = useState(0)
  const heading = useRef<HTMLSpanElement>(null)
  const plan = location.hash.split('/')[2]?.split('-') ?? ['profile', 'camera', 'mqtt']
  const order = [...['profile', 'camera', 'mqtt'].filter((k) => plan.includes(k)), 'summary']
  const step = order[index] ?? 'summary'
  const title =
    step === 'camera'
      ? 'setupCamera'
      : step === 'profile'
        ? 'profile'
        : step === 'mqtt'
          ? 'setupBroker'
          : 'setupReview'
  useEffect(() => {
    heading.current?.focus()
    window.scrollTo(0, 0)
  }, [index])
  if (!admin) return <Notice>{t('error.forbidden')}</Notice>
  return (
    <>
      <Header title={t('connectionsSetup')} subtitle={t('setupLater')} />
      <div className="setup-progress">
        <span ref={heading} tabIndex={-1}>
          {t('step', { step: index + 1, total: order.length })} · {t(title)}
        </span>
        <div>
          {order.map((key, i) => (
            <i key={key} className={i <= index ? 'done' : ''} />
          ))}
        </div>
      </div>

      {step === 'profile' ? (
        <ProfileStep />
      ) : step === 'camera' ? (
        <CameraStep />
      ) : step === 'mqtt' ? (
        <Mqtt />
      ) : (
        <Summary />
      )}
      <div className="row between">
        {index > 0 ? (
          <Button onClick={() => show(index - 1)}>
            <ArrowLeft />
            {t('back')}
          </Button>
        ) : (
          <span />
        )}
        <Button
          variant="primary"
          onClick={() => (step === 'summary' ? navigate('dashboard') : show(index + 1))}
        >
          {t(step === 'summary' ? 'setupDone' : 'next')}
          <ArrowRight />
        </Button>
      </div>
    </>
  )
}
