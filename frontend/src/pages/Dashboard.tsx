import { useMonitor } from '../features/usb/Monitor'
import { UsbDisconnect, UsbOverview } from '../features/usb/UsbStart'
import { canRevise } from '../features/machine/profileActions'
import { Customize } from '../features/DashboardLayout'
import type { Layout } from '../features/DashboardLayout'
import { HostExtensions } from '../components/Extensions'
import { DashboardCamera } from '../features/cameras/Preview'
import {
  libraryTypes,
  libraryRoute,
  uploadFile,
  useFileDrop,
  batchIssue,
} from '../features/openFile'
import { importProject, projectFile } from '../features/projectFile'
import { useEffect, useState, useRef } from 'react'
import { api } from '../api/http'
import { useJobReview } from '../features/useJobReview'
import type { Job, Preview } from '../api/types'
import { Toolpath } from '../components/Toolpath'
import { ContinueWork, Recent, useRecent } from '../features/RecentWork'
import { id } from '../features/studio/model'
import {
  Activity,
  ArrowUpRight,
  Box,
  Clock,
  HardDrive,
  Server,
  SlidersHorizontal,
  Plus,
  PenTool,
  FileUp,
  Thermometer,
} from 'lucide-react'
import { useApp } from '../components/context'
import { JobReadout, MachineState } from '../components/Status'
import { Position } from '../components/Position'
import { Button, FileButton, Header, Panel, KeyValue, Notice } from '../components/ui'
import { useLang } from '../locales'
import { formatUptime } from '../utils/format'
import { Metrics } from '../components/Position'

interface Overview {
  queued: number
  first: Pick<Job, 'id' | 'hash' | 'state' | 'name'> | null
  quota: number
  used: number
}

function useOverview() {
  const {
    online,
    status: { instance, machine, catalogRevision },
  } = useApp()
  const key = [instance, catalogRevision, machine.epoch].join('/')
  const [data, set] = useState<{ key: string; summary: Overview }>()
  useEffect(() => {
    if (!online) {
      set(undefined)
      return
    }
    const controller = new AbortController()
    void api<Overview>('/me/overview', 'GET', undefined, controller.signal)
      .then((summary) => {
        if (!controller.signal.aborted) set({ key, summary })
      })
      .catch(() => {
        if (!controller.signal.aborted) set(undefined)
      })
    return () => controller.abort()
  }, [online, key])
  return online && key === data?.key ? data.summary : undefined
}

function QueueLink({ overview }: { overview: Overview }) {
  const { navigate } = useApp()
  const { t } = useLang()
  const { ready, prepare, pending } = useJobReview()
  const job = overview.first
  if (!job) return null
  return (
    <div className="row queue-link">
      <strong>{t('overviewWaiting', { count: overview.queued })}</strong>
      <button
        className="link"
        disabled={!!pending}
        onClick={() => (ready ? prepare(job) : navigate('jobs/' + job.id))}
      >
        {t(pending ? 'loading' : ready ? 'overviewCheck' : 'overviewView', { name: job.name })}
      </button>
    </div>
  )
}

export function HostHealth({ overview }: { overview?: Overview }) {
  const {
    status: { host: h },
    online,
    admin,
    navigate,
  } = useApp()
  const { t, language, number, bytes } = useLang()
  return (
    <Panel
      title={
        <>
          <Server />
          {t('host')}
        </>
      }
      action={<small>{h.version}</small>}
    >
      {!online || !h.version ? (
        <p>{t('unavailable')}</p>
      ) : (
        <>
          <div className="meters">
            {(
              [
                ['cpu', h.cpu, Activity],
                ['ram', h.memory, Box],
                ['diskUsed', h.disk, HardDrive],
              ] as const
            ).map(([k, n, Icon]) => (
              <div key={k}>
                <span>
                  <Icon />
                  {t(k)}
                </span>
                <b>{number(n, ' %')}</b>
                {n != null && (
                  <meter
                    min={0}
                    max={100}
                    value={n}
                    aria-label={t(k)}
                    aria-valuetext={number(n, ' %')}
                    className={
                      k === 'diskUsed'
                        ? h.lowStorage
                          ? 'critical'
                          : n >= 90
                            ? 'high'
                            : ''
                        : undefined
                    }
                  />
                )}
              </div>
            ))}
          </div>
          <KeyValue
            items={[
              [
                <>
                  <Thermometer />
                  {t('temperature')}
                </>,
                h.temperature == null ? t('unavailable') : number(h.temperature, ' °C'),
              ],
              [
                <>
                  <Clock />
                  {t('uptime')}
                </>,
                formatUptime(h.uptime, language),
              ],
              [
                <>
                  <HardDrive />
                  {t('hostFree')}
                </>,
                bytes(h.free),
              ],
              [
                t('projectQuota'),
                overview ? bytes(overview.used) + ' / ' + bytes(overview.quota) : t('unavailable'),
              ],
            ]}
          />
          <button className="link" onClick={() => navigate(admin ? 'system/storage' : 'files')}>
            {t(admin ? 'storageOverview' : 'reviewStorage')}
          </button>
          <StorageWarning />
        </>
      )}
    </Panel>
  )
}
export function Bed() {
  const {
    status: { machine: m },
    online,
  } = useApp()
  const { t, decimal } = useLang()
  if (!m.profile.width || !m.profile.height || !online || !m.position)
    return (
      <div className="blank">
        <p>{t('unavailable')}</p>
      </div>
    )
  const w = m.profile.width,
    h = m.profile.height,
    r = Math.max(w, h) / 80
  const sx = m.position[0],
    sy = h - m.position[1]
  return (
    <div className="bed">
      <svg
        role="img"
        aria-label={t('area')}
        viewBox={[-r * 6, -r * 4, w + 12 * r, h + 9 * r].join(' ')}
      >
        <defs>
          <pattern id="cells" width={w / 20} height={h / 20} patternUnits="userSpaceOnUse">
            <path
              d={'M0 ' + h / 20 + 'V0H' + w / 20}
              fill="none"
              stroke="var(--line)"
              strokeWidth={r * 0.2}
            />
          </pattern>
        </defs>
        <rect
          width={w}
          height={h}
          fill="url(#cells)"
          stroke="var(--border)"
          strokeWidth={r * 0.25}
        />
        {[0, 1, 2, 3, 4].map((n) => (
          <g key={n} fontSize={r * 2.9} fill="var(--muted)">
            <text textAnchor="middle" x={(n * w) / 4} y={h + 5.5 * r}>
              {decimal(+((n * w) / 4).toFixed(1))}
            </text>
            <text x={-3.5 * r} textAnchor="end" y={h - (n * h) / 4 + r}>
              {decimal(+((n * h) / 4).toFixed(1))}
            </text>
          </g>
        ))}
        <g stroke="var(--accent)" fill="none" strokeWidth={r * 0.5}>
          <path d={'M0 ' + sy + 'H' + w + 'M' + sx + ' 0V' + h} strokeDasharray={r * 1.5} />
          <circle cx={sx} cy={sy} r={r * 2.5} fill="var(--surface)" />
          <circle cx={sx} cy={sy} r={r} fill="var(--accent)" />
        </g>
      </svg>
    </div>
  )
}
function LiveBed() {
  const monitor = useMonitor()
  const {
    status: { machine: m },
  } = useApp()
  const { canOperate } = useApp()
  const { t } = useLang()
  const [report, set] = useState<Preview>()
  const key = m.job?.id
  useEffect(() => {
    let active = true
    if (key)
      void api<Preview>('/jobs/' + key + '/preview')
        .then((p) => {
          if (active) set(p)
        })
        .catch(() => set(undefined))
    return () => {
      active = false
    }
  }, [key])
  if (m.usb?.enabled && !m.simulation && m.profile.protocol === 'grbl' && !m.fault && !key) {
    if (monitor) return monitor
    if (canOperate && !m.usb.active && m.state === 'disconnected') return <UsbOverview />
    if (m.usb.active && !m.position)
      return (
        <p role="status">
          {t(
            m.usb.uncertain
              ? 'usbUncertain'
              : m.state === 'unreferenced'
                ? m.usb.reference === 'fixture'
                  ? 'usbFixtureHint'
                  : 'usbHomeHint'
                : m.state,
          )}
        </p>
      )
  }
  return key && report ? (
    <Toolpath report={report} profile={m.profile} completed={m.job?.executed} compact />
  ) : (
    <Bed />
  )
}
export default function Dashboard() {
  const {
    status: { machine: m, instance },
    navigate,
    chooseLaser,
    admin,
    studio,
    notify,
    canOperate,
    action,
    online,
  } = useApp()
  const { t } = useLang()
  const [layout, setLayout] = useState<Layout>()
  const recent = useRecent(!!layout?.recent)
  const overview = useOverview()
  const compact =
    !!layout?.compactBed && online && !m.job && !m.fault && m.state === 'idle' && !!m.position

  const [busy, working] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const accepts = canOperate && online && !m.job
  const awaitingUsb =
    accepts &&
    !m.simulation &&
    m.profile.protocol === 'grbl' &&
    m.usb?.enabled &&
    !m.usb.active &&
    !m.fault &&
    (m.state === 'disconnected' || !!m.monitor)
  function open(files: File[]) {
    if (!accepts || busy) return
    const first = files[0]
    if (!first) return
    if (files.length > 1 || /\.pdf$/i.test(first.name)) {
      if (files.length > 1) {
        const problem = batchIssue(files)
        if (problem) {
          notify(t(problem === 'batchTypes' ? 'fileDropOne' : problem), true)
          return
        }
      }
      const path = 'workspace/new/' + id()
      studio.entering.current = {
        path,
        instance,
        profile: m.profileId,
        revision: m.revision,
        files,
      }
      navigate(path)
      return
    }
    working(true)
    void action(async () => {
      const target = projectFile(first.name)
        ? await importProject(first, () => mounted.current)
        : libraryRoute(await uploadFile(first))
      if (mounted.current && target) navigate(target)
    }).finally(() => working(false))
  }
  const quickLaser = admin && online && (m.simulation ? accepts : canRevise(m))
  const drop = useFileDrop(accepts && !busy, open)
  useEffect(() => {
    void action(async () => setLayout(await api<Layout>('/me/dashboard')))
  }, [action])
  const bed = (
    <Panel title={m.profile.name} action={<MachineState />} className="main-bed">
      {compact ? (
        <>
          <Position />
          <Metrics />
        </>
      ) : online ? (
        <LiveBed key={m.job?.id} />
      ) : (
        <Bed />
      )}
      <div className="row between">
        <small>
          {t('area')} ·{' '}
          {m.profile.width && m.profile.height
            ? m.profile.width + ' × ' + m.profile.height + ' mm'
            : t('unknown')}
        </small>
        {m.usb?.active && !m.job ? (
          <UsbDisconnect />
        ) : m.monitor ? null : (
          <Button variant="ghost" onClick={quickLaser ? chooseLaser : () => navigate('machine')}>
            {t(quickLaser ? (m.simulation ? 'chooseLaser' : 'profileRevise') : 'control')}
            <ArrowUpRight />
          </Button>
        )}
      </div>
    </Panel>
  )
  return (
    <>
      <Header
        title={t('dashboard')}
        subtitle={
          !!m.monitor || (awaitingUsb && !m.inspection)
            ? undefined
            : t(
                m.simulation
                  ? 'simulationOnly'
                  : m.usb?.enabled && m.profile.protocol === 'grbl'
                    ? m.usb.active
                      ? 'usbSupervised'
                      : online && m.observation
                        ? 'usbQuickScope'
                        : 'usbWorkflow'
                    : 'diagnosticsOnly',
              )
        }
      >
        {canOperate && (
          <Button
            variant="primary"
            onClick={() => navigate(accepts ? 'workspace/new/' + id() : studio.path)}
          >
            {accepts ? <Plus /> : <PenTool />}
            {t(accepts ? 'newProject' : 'openStudio')}
          </Button>
        )}
        <Button onClick={() => navigate('machine')}>
          <SlidersHorizontal />
          {t('openControls')}
        </Button>
        {layout && <Customize current={layout} change={setLayout} />}
      </Header>
      <div className={awaitingUsb ? 'overview awaiting-usb' : 'overview'} {...drop.handlers}>
        {awaitingUsb && bed}
        <Panel
          className="start-task"
          title={t(accepts ? 'fileOpenTask' : 'activeJob')}
          action={accepts ? <small>{t('noJob')}</small> : undefined}
        >
          {overview?.first && <QueueLink overview={overview} />}
          {accepts ? (
            <>
              <div className={'start-upload' + (drop.over ? ' over' : '')}>
                <FileButton
                  disabled={busy}
                  label={
                    <>
                      <FileUp />
                      {t(busy ? 'loading' : 'fileStart')}
                    </>
                  }
                  accept={libraryTypes + ',.pdf,.json'}
                  multiple
                  choose={open}
                />
                <small>{t('fileStartHelp')}</small>
                <details className="file-formats">
                  <summary>{t('fileFormats')}</summary>
                  <small>
                    {t('fileStartDesign')} · {t('fileStartCode')}
                  </small>
                </details>
              </div>
              {layout?.recent && <ContinueWork data={recent.items} />}
            </>
          ) : m.job && online ? (
            <JobReadout />
          ) : (
            <>
              <h3>{t(online ? 'noJob' : 'unknown')}</h3>
              <p>{t('jobInfo')}</p>
            </>
          )}
        </Panel>
        {!awaitingUsb && (
          <>
            {bed}
            {!compact && (
              <Panel title={t('position')}>
                <Position />
                <Metrics />
              </Panel>
            )}
          </>
        )}
      </div>
      {layout?.camera && <DashboardCamera />}
      {layout?.recent && <Recent {...recent} />}
      {layout?.tools && <HostExtensions />}
      {layout?.health ? <HostHealth overview={overview} /> : online && <StorageWarning />}
    </>
  )
}

function StorageWarning() {
  const {
    status: { host },
    admin,
    navigate,
  } = useApp()
  const { t } = useLang()
  return host.lowStorage ? (
    <Notice tone="error">
      {t('lowStorage')}{' '}
      <button className="link" onClick={() => navigate(admin ? 'system/storage' : 'files')}>
        {t(admin ? 'storageOverview' : 'reviewStorage')}
      </button>
    </Notice>
  ) : null
}
