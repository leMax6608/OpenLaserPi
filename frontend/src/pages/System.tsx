import { needsSave } from '../features/studio/drafts'
import { preference, remember } from '../utils/preferences'
import { useCallback, useEffect, useState } from 'react'
import { Archive, ShieldCheck, FileSearch, Download, Trash2, RotateCw, Power } from 'lucide-react'
import { api, post } from '../api/http'
import { useApp } from '../components/context'
import {
  Button,
  FileButton,
  Header,
  Field,
  Panel,
  Notice,
  KeyValue,
  Modal,
  IconButton,
} from '../components/ui'
import { useLang } from '../locales'
import { stamp } from '../utils/format'

import { CopyValue } from '../components/CopyValue'
import {
  versions,
  archived,
  type Copy,
  type Diagnostics,
  type Impact,
} from '../features/systemSummary'
import { ArchiveStatus, DiagnosticPreview, UpdateImpact } from '../features/SystemDetails'

interface Report {
  sha256: string
  app: string
  created: number
  files: number
  projects: number
  jobs: number
  captures: number
}
interface Release {
  version: string
  sha256: string
  size: number
  page: string
  notes: string
}
interface Check {
  impact?: Impact | null
  channel: string
  newer: boolean
  latest: Release | null
}
type Choice = 'RESTORE' | 'DELETE' | 'RESTART' | 'STOP' | 'UPDATE'
const titles = {
  RESTORE: 'sysRestore',
  DELETE: 'delete',
  RESTART: 'sysRestart',
  STOP: 'sysStop',
  UPDATE: 'sysStage',
}
const base = '/system/backups'

export default function System() {
  const { t, language, bytes } = useLang()
  const {
    admin,
    path,
    user,
    studio,
    navigate,
    unsafeDrawing,
    protectDrawing,
    status: { host, machine },
    online,
    action,
  } = useApp()
  const [preview, setPreview] = useState<Diagnostics>()
  const [diagnostics, setDiagnostics] = useState<Diagnostics>()
  const [copies, setCopies] = useState<Copy[]>([])
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Check>()
  const [prepared, setPrepared] = useState<Release>()
  const [plan, setPlan] = useState<{ command: Choice; copy?: Copy; report?: Report }>()
  const [password, setPassword] = useState('')
  const [word, setWord] = useState('')
  const [outcome, setOutcome] = useState('')
  const [channel, setChannel] = useState(() =>
    preference('release-channel') === 'preview' ? 'preview' : 'stable',
  )
  const refresh = useCallback(async () => {
    const [stats, items] = await Promise.all([api<Diagnostics>('/system'), api<Copy[]>(base)])
    setDiagnostics(stats)
    setCopies(items)
  }, [])
  useEffect(() => {
    if (admin) void action(refresh)
  }, [action, admin, refresh])
  const loaded = !!diagnostics
  useEffect(() => {
    if (loaded && path === 'system/storage')
      document.getElementById('storage')?.scrollIntoView({ block: 'start' })
  }, [loaded, path])
  if (!admin) return <Notice>{t('error.forbidden')}</Notice>
  if (!diagnostics) return <p>{t('loading')}</p>
  const { runtime, storage, managed } = diagnostics
  const allowed =
    online &&
    !machine.inspection &&
    !machine.usb?.active &&
    !machine.usb?.uncertain &&
    (machine.simulation || (machine.state === 'disconnected' && !machine.connected)) &&
    !machine.job &&
    !machine.fault &&
    ['idle', 'disconnected'].includes(machine.state)
  const disabled = !allowed || busy
  async function run(work: () => Promise<unknown>, message?: string) {
    if (busy) return
    setBusy(true)
    try {
      await action(work, message)
    } finally {
      setBusy(false)
    }
  }
  async function create(file?: File) {
    await post(file ? base + '/import' : base, file)
    await refresh()
  }
  function close() {
    setPlan(undefined)
    setPassword('')
    setWord('')
  }
  const interrupts = plan && ['RESTORE', 'RESTART', 'STOP'].includes(plan.command)
  async function execute() {
    if (!plan) return
    if (interrupts && needsSave(studio.last.current)) {
      protectDrawing(true)
      return
    }
    const { command, copy, report } = plan
    const data = { confirmation: word, password }
    if (command === 'DELETE' && copy) {
      await api(base + '/' + copy.id, 'DELETE')
      await refresh()
    } else if (command === 'RESTORE' && copy && report) {
      await post(base + '/' + copy.id + '/restore', { ...data, sha256: report.sha256 })
      close()
      location.hash = ''
      location.reload()
      return
    } else if (command === 'UPDATE' && result?.latest) {
      const { version, sha256 } = result.latest
      const prepared = await post<{ release: Release }>('/system/updates', {
        ...data,
        channel,
        version,
        sha256,
      })
      setPrepared(prepared.release)
      await refresh()
    } else if (command === 'STOP' || command === 'RESTART') {
      await post('/system/service', data)
      setOutcome(command === 'STOP' ? 'sysStopped' : 'sysRestarting')
    }
    close()
  }
  const { latest } = result ?? {}
  return (
    <>
      <Header title={t('sysTitle')} subtitle={t('sysIntro')}>
        <Button
          onClick={() => void run(async () => setPreview(await api<Diagnostics>('/system')))}
          disabled={busy}
        >
          <FileSearch />
          {t('sysPreviewData')}
        </Button>
      </Header>
      {preview && <DiagnosticPreview data={preview} close={() => setPreview(undefined)} />}
      {outcome && <Notice tone="info">{t(outcome)}</Notice>}
      {!allowed && !outcome && <Notice>{t('sysBusy')}</Notice>}
      {busy && !plan && <Notice tone="info">{t('sysWorking')}</Notice>}
      <div className="two-col">
        <div className="stack">
          <Panel title={t('sysBackups')}>
            <div className="row">
              <Button
                disabled={disabled || copies.length >= 8}
                variant="primary"
                onClick={() => void run(() => create(), t('sysCreated'))}
              >
                <Archive />
                {t('sysNew')}
              </Button>
              <FileButton
                disabled={disabled || copies.length >= 8}
                accept=".olpb"
                label={t('sysImport')}
                choose={([file]) => void run(() => create(file), t('sysImported'))}
              />
            </div>
            <Notice tone="info">{t('sysKey')}</Notice>
            {copies.length >= 8 && <Notice>{t('error.backupCount')}</Notice>}
            {!copies.length && <p>{t('sysNone')}</p>}
            {copies.map((copy) => (
              <div key={copy.id} className="list-item wrap">
                <div className="grow">
                  <ArchiveStatus copy={copy} />
                  <small>
                    {t(
                      copy.id.startsWith('r')
                        ? 'sysRecovery'
                        : copy.id.startsWith('i')
                          ? 'sysImported'
                          : 'sysManual',
                    )}{' '}
                    · {bytes(copy.size)} · {copy.sha256.slice(0, 8)}
                  </small>
                </div>
                <div className="row small-gap">
                  <Button
                    disabled={disabled}
                    onClick={() =>
                      void run(async () => {
                        const report = await post<Report>(base + '/' + copy.id + '/inspect')
                        setPlan({ copy, command: 'RESTORE', report })
                        await refresh()
                      })
                    }
                  >
                    <ShieldCheck />
                    {t('sysInspect')}
                  </Button>
                  <a
                    className="btn ghost icon"
                    href={'/api' + base + '/' + copy.id}
                    download
                    title={t('download')}
                    aria-label={t('download')}
                  >
                    <Download />
                  </a>
                  <IconButton
                    label={t('delete')}
                    disabled={disabled}
                    onClick={() => setPlan({ copy, command: 'DELETE' })}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              </div>
            ))}
          </Panel>
          <Panel title={t('sysRelease')}>
            {(host.nativeBuild || host.webBuild) && (
              <div className="row">
                {host.nativeBuild && (
                  <small>
                    {t('sysServerBuild')} · <code>{host.nativeBuild}</code>
                  </small>
                )}
                {host.webBuild && (
                  <small>
                    {t('sysWebBuild')} · <code>{host.webBuild}</code>
                  </small>
                )}
              </div>
            )}
            <div className="row">
              <b>OpenLaserPi {host.version}</b>
              <select
                className="release-channel"
                aria-label={t('sysChannel')}
                value={channel}
                disabled={busy}
                onChange={(e) => {
                  setChannel(e.target.value)
                  setResult(undefined)
                  remember('release-channel', e.target.value)
                }}
              >
                <option value="stable">{t('sysStable')}</option>
                <option value="preview">{t('sysPreview')}</option>
              </select>
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const next = await post<Check>('/system/releases?channel=' + channel)
                    await refresh()
                    setResult(next)
                  })
                }
              >
                {t('sysCheck')}
              </Button>
            </div>
            <small>{t('sysNetwork')}</small>
            {result && (
              <Notice tone={result.newer ? 'ok' : 'info'}>
                {t(result.newer ? 'sysAvailable' : 'sysCurrent')}
              </Notice>
            )}
            {latest && (
              <>
                <a href={latest.page} target="_blank" rel="noreferrer">
                  {t('sysRead')} · {latest.version} · {bytes(latest.size)}
                </a>
                {result?.newer && (
                  <UpdateImpact
                    current={host.version}
                    target={latest.version}
                    impact={result.impact}
                    copies={copies}
                  />
                )}
                <pre className="release-notes" tabIndex={0}>
                  {latest.notes}
                </pre>
                {result?.newer && managed && (
                  <Button disabled={disabled} onClick={() => setPlan({ command: 'UPDATE' })}>
                    {t('sysStage')}
                  </Button>
                )}
              </>
            )}
            {prepared && (
              <>
                <Notice tone="ok">{t('sysPrepared')}</Notice>
                <code className="wrap-code">
                  sudo python3 -I /opt/openlaserpi/current/deployment/raspberry-pi/apply_update.py{' '}
                  {prepared.version} {prepared.sha256}
                </code>
              </>
            )}
            {!managed && <p>{t('sysUnmanaged')}</p>}
          </Panel>
        </div>
        <div className="stack">
          <div id="storage" style={{ scrollMarginTop: 'calc(var(--top) + 32px)' }}>
            <Panel title={t('sysSummary')}>
              <KeyValue
                items={[
                  [t('sysOS'), runtime.platform + ' · ' + runtime.architecture],
                  ['Python', runtime.python],
                  ['SQLite', runtime.sqlite],
                  [t('sysSchema'), runtime.schema],
                  [t('diskUsed'), host.disk == null ? t('unavailable') : host.disk + ' %'],
                  [t('hostFree'), bytes(host.free)],
                  [t('projectQuota'), bytes(storage.usage) + ' / ' + bytes(storage.quota)],
                  [t('sysFiles'), bytes(storage.content.files)],
                  [t('projects'), bytes(storage.content.projects)],
                  [t('archiveDesigns'), bytes(storage.content.designs)],
                  [t('sysDB'), bytes(storage.database)],
                  [t('sysImages'), bytes(storage.captures)],
                ]}
              />
              <small>{t('storageDifference')}</small>
              <small>{t('sysPrivacy')}</small>
              <CopyValue
                value={versions(host, runtime)}
                label={t('sysVersions')}
                copyLabel={t('sysCopyVersions')}
                copiedLabel={t('sysCopiedVersions')}
                hint={t('sysSelectVersions')}
                fallbackOnly
              />
            </Panel>
          </div>
          {managed && (
            <Panel title={t('sysService')}>
              <p>{t('sysServiceWarning')}</p>
              <div className="row">
                <Button disabled={disabled} onClick={() => setPlan({ command: 'RESTART' })}>
                  <RotateCw />
                  {t('sysRestart')}
                </Button>
                <Button
                  variant="danger"
                  disabled={disabled}
                  onClick={() => setPlan({ command: 'STOP' })}
                >
                  <Power />
                  {t('sysStop')}
                </Button>
              </div>
            </Panel>
          )}
        </div>
      </div>
      {plan && (
        <Modal title={t(titles[plan.command])} close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void run(execute)
            }}
          >
            {plan.report && (
              <>
                <Notice tone="ok">{t('sysVerified')}</Notice>
                <b>
                  {stamp(plan.report.created, language)} · {plan.report.app}
                </b>
                <KeyValue
                  items={[
                    [t('files'), plan.report.files],
                    [t('jobs'), plan.report.jobs],
                    [t('projects'), plan.report.projects],
                    [t('sysImages'), plan.report.captures],
                  ]}
                />
              </>
            )}
            {plan.copy && !plan.report && (
              <b>
                {stamp(archived(plan.copy) ?? plan.copy.created, language)} ·{' '}
                {bytes(plan.copy.size)}
              </b>
            )}
            {plan.command === 'UPDATE' && latest && (
              <UpdateImpact
                current={host.version}
                target={latest.version}
                impact={result?.impact}
                copies={copies}
              />
            )}
            {(plan.copy || plan.command === 'UPDATE') && (
              <code className="wrap-code">
                SHA-256 · {plan.report?.sha256 ?? plan.copy?.sha256 ?? latest?.sha256}
              </code>
            )}
            <Notice>
              {t(
                plan.command === 'DELETE'
                  ? 'sysBackupDelete'
                  : plan.command === 'RESTORE'
                    ? 'sysWarning'
                    : plan.command === 'UPDATE'
                      ? 'sysUpdateWarning'
                      : 'sysServiceWarning',
              )}
            </Notice>
            {interrupts && unsafeDrawing && (
              <Notice>
                {t(plan.command === 'RESTORE' ? 'restoreDrawingFirst' : 'saveDrawingFirst')}{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    close()
                    navigate(studio.path)
                  }}
                >
                  {t('projectReturn')}
                </button>
              </Notice>
            )}
            {plan.command !== 'DELETE' && (
              <>
                {!user.nameOnly && (
                  <Field label={t(user.passwordless ? 'recoveryKey' : 'password')}>
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </Field>
                )}
                <Field label={t('sysConfirm', { word: plan.command })}>
                  <input
                    autoComplete="off"
                    spellCheck={false}
                    required
                    value={word}
                    onChange={(e) => setWord(e.target.value)}
                  />
                </Field>
              </>
            )}
            {busy && <Notice tone="info">{t('sysWorking')}</Notice>}
            <div className="row end">
              <Button type="button" disabled={busy} onClick={close}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                type="submit"
                disabled={
                  disabled ||
                  (interrupts && unsafeDrawing) ||
                  (plan.command !== 'DELETE' &&
                    (word !== plan.command || (!user.nameOnly && !password)))
                }
              >
                {t(titles[plan.command])}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
