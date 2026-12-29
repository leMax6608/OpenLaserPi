import { Customize } from '../features/DashboardLayout'
import type { Layout } from '../features/DashboardLayout'
import { HostExtensions } from '../components/Extensions'
import { DashboardCamera } from '../features/cameras/Preview'
import { libraryTypes, libraryRoute, uploadFile, useFileDrop } from '../features/openFile'
import { useEffect, useState, useRef } from 'react'
import { api } from '../api/http'
import type { JobsList, Library, Preview } from '../api/types'
import { Toolpath } from '../components/Toolpath'
import { stamp } from '../utils/format'
import {
  Activity,
  ArrowUpRight,
  Box,
  Clock,
  HardDrive,
  Server,
  SlidersHorizontal,
  PenTool,
  FileUp,
  Thermometer,
} from 'lucide-react'
import { useApp } from '../components/context'
import { JobReadout, MachineState } from '../components/Status'
import { Position } from '../components/Position'
import { Button, FileButton, Header, Panel, KeyValue, Notice } from '../components/ui'
import { useLang } from '../locales'
import { duration } from '../utils/format'
import { Metrics } from '../components/Position'

export function HostHealth() {
  const {
    status: { host: h },
    online,
  } = useApp()
  const { t, number, bytes } = useLang()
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
                ['disk', h.disk, HardDrive],
              ] as const
            ).map(([k, n, Icon]) => (
              <div key={k}>
                <span>
                  <Icon />
                  {t(k)}
                </span>
                <b>{number(n, ' %')}</b>
                {n != null && <meter min={0} max={100} value={n} aria-label={t(k)} />}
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
                duration(h.uptime),
              ],
              [
                <>
                  <HardDrive />
                  {t('disk')}
                </>,
                bytes(h.free) + ' ' + t('free'),
              ],
            ]}
          />
          {h.lowStorage && <Notice>{t('lowStorage')}</Notice>}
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
function Recent() {
  const { t, language, bytes } = useLang()
  const {
    navigate,
    action,
    online,
    status: { machine: m, catalogRevision },
  } = useApp()
  const [jobs, showJobs] = useState<JobsList>()
  const [files, showFiles] = useState<Library>()
  useEffect(() => {
    if (!online) return
    let current = true
    void action(async () => {
      const [jobs, files] = await Promise.all([
        api<JobsList>('/jobs?limit=4'),
        api<Library>('/files?limit=4'),
      ])
      if (!current) return
      showJobs(jobs)
      showFiles(files)
    })
    return () => {
      current = false
    }
  }, [action, m.epoch, catalogRevision, online])
  if (!online) return null
  return (
    <div className="form-grid recent">
      <Panel
        title={t('recentJobs')}
        action={
          <Button variant="ghost" onClick={() => navigate('jobs')}>
            {t('jobs')}
            <ArrowUpRight />
          </Button>
        }
      >
        {jobs?.items.map((j) => (
          <div className="list-item" key={j.id}>
            <div className="grow">
              <button className="link" onClick={() => navigate('jobs/' + j.id)}>
                {j.name}
              </button>
              <small>{stamp(j.created, language)}</small>
            </div>
            <span className={'state ' + j.state}>
              <i />
              {t(j.state)}
            </span>
          </div>
        ))}
        {!jobs?.items.length && <p>{t('empty')}</p>}
      </Panel>
      <Panel
        title={t('recentFiles')}
        action={
          <Button variant="ghost" onClick={() => navigate('files')}>
            {t('files')}
            <ArrowUpRight />
          </Button>
        }
      >
        {files?.files.slice(0, 4).map((f) => (
          <div className="list-item" key={f.id}>
            <div className="grow">
              <button className="link" onClick={() => navigate('files/' + f.id)}>
                {f.name}
              </button>
              <small>{stamp(f.created, language)}</small>
            </div>
            <small>{bytes(f.size)}</small>
          </div>
        ))}
        {!files?.files.length && <p>{t('empty')}</p>}
      </Panel>
    </div>
  )
}
function LiveBed() {
  const {
    status: { machine: m },
  } = useApp()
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
  return key && report ? (
    <Toolpath report={report} profile={m.profile} completed={m.job?.executed} compact />
  ) : (
    <Bed />
  )
}
export default function Dashboard() {
  const {
    status: { machine: m },
    navigate,
    studio,
    notify,
    canOperate,
    action,
    online,
  } = useApp()
  const { t } = useLang()
  const [layout, setLayout] = useState<Layout>()
  const [busy, working] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const accepts = canOperate && online && !m.job
  function open(files: File[]) {
    if (!accepts || busy) return
    if (files.length !== 1) {
      notify(t('fileDropOne'), true)
      return
    }
    working(true)
    void action(async () => {
      const file = await uploadFile(files[0])
      if (mounted.current) navigate(libraryRoute(file))
    }).finally(() => working(false))
  }
  const drop = useFileDrop(accepts && !busy, open)
  useEffect(() => {
    void action(async () => setLayout(await api<Layout>('/me/dashboard')))
  }, [action])
  return (
    <>
      <Header
        title={t('dashboard')}
        subtitle={t(
          m.simulation
            ? 'simulationOnly'
            : m.usb?.enabled && m.profile.protocol === 'grbl'
              ? m.usb.active
                ? 'usbSupervised'
                : 'usbWorkflow'
              : 'diagnosticsOnly',
        )}
      >
        {canOperate && (
          <Button variant="primary" onClick={() => navigate(studio.path)}>
            <PenTool />
            {t('openStudio')}
          </Button>
        )}
        <Button onClick={() => navigate('machine')}>
          <SlidersHorizontal />
          {t('openControls')}
        </Button>
        {layout && <Customize current={layout} change={setLayout} />}
      </Header>
      <div className="overview" {...drop.handlers}>
        <Panel title={m.profile.name} action={<MachineState />} className="main-bed">
          {online ? <LiveBed key={m.job?.id} /> : <Bed />}
          <div className="row between">
            <small>
              {t('area')} ·{' '}
              {m.profile.width && m.profile.height
                ? m.profile.width + ' × ' + m.profile.height + ' mm'
                : t('unknown')}
            </small>
            <Button variant="ghost" onClick={() => navigate('machine')}>
              {t('control')}
              <ArrowUpRight />
            </Button>
          </div>
        </Panel>
        <div className="stack">
          <Panel
            title={t(accepts ? 'fileOpenTask' : 'activeJob')}
            action={accepts ? <small>{t('noJob')}</small> : undefined}
          >
            {accepts ? (
              <div className={'start-upload' + (drop.over ? ' over' : '')}>
                <FileButton
                  disabled={busy}
                  label={
                    <>
                      <FileUp />
                      {t(busy ? 'loading' : 'fileStart')}
                    </>
                  }
                  accept={libraryTypes}
                  choose={open}
                />
                <small>{t('fileStartHelp')}</small>
                <small>
                  {t('fileStartDesign')} · {t('fileStartCode')}
                </small>
              </div>
            ) : m.job && online ? (
              <JobReadout />
            ) : (
              <>
                <h3>{t(online ? 'noJob' : 'unknown')}</h3>
                <p>{t('jobInfo')}</p>
              </>
            )}
          </Panel>
          <Panel title={t('position')}>
            <Position />
            <Metrics />
          </Panel>
        </div>
      </div>
      {layout?.camera && <DashboardCamera />}
      {layout?.recent && <Recent />}
      {layout?.tools && <HostExtensions />}
      {layout?.health ? <HostHealth /> : online && <StorageWarning />}
    </>
  )
}

function StorageWarning() {
  const {
    status: { host },
  } = useApp()
  const { t } = useLang()
  return host.lowStorage ? <Notice>{t('lowStorage')}</Notice> : null
}
