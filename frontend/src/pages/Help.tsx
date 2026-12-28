import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, ChevronDown, Download, Keyboard, Plus, Search } from 'lucide-react'
import { api, jsonFile, post } from '../api/http'
import type { Entry } from '../api/types'
import { useApp } from '../components/context'
import { Button, Header, Notice, Panel } from '../components/ui'
import { localPath, objectTransform } from '../features/studio/drawing'
import type { Design } from '../features/studio/model'
import { describe, useLang } from '../locales'
import '../styles/help.css'

const topics = [
  ['guideSimulation', 'jobs'],
  ['guideMaterials', 'materials'],
  ['guideDesign', 'workspace'],
  ['guideCompiled', 'files'],
  ['guidePause', 'jobs'],
  ['guideOrigins', 'machine'],
  ['guideUsb', 'profiles'],
  ['guideCamera', 'cameras'],
  ['guideMqtt', 'integrations'],
  ['guideRecover', 'system'],
]

function Practice() {
  const { t } = useLang()
  const {
    action,
    navigate,
    online,
    canOperate,
    status: { machine },
  } = useApp()
  const [sample, load] = useState<Design>()
  const [error, fail] = useState<unknown>()
  const [retry, tryAgain] = useState(0)
  const [saving, save] = useState(false)
  useEffect(() => {
    let closed = false
    api<Design>('/studio/example').then(
      (project) => {
        if (!closed) load(project)
      },
      (e: unknown) => {
        if (!closed) fail(e)
      },
    )
    return () => {
      closed = true
    }
  }, [retry])
  if (error)
    return (
      <Notice tone="error">
        {describe(error, t)}{' '}
        <button
          className="link"
          onClick={() => {
            fail(undefined)
            tryAgain(retry + 1)
          }}
        >
          {t('retry')}
        </button>
      </Notice>
    )
  if (!sample) return <p role="status">{t('loading')}</p>
  const project = {
    ...sample,
    name: t('guideCompass'),
    notes: t('guideDemoNotes'),
    objects: sample.objects.map((o) => ({ ...o, name: t('guide.' + o.id) })),
    layers: sample.layers.map((l) => ({ ...l, name: t('guide.' + l.id) })),
  }
  async function create() {
    save(true)
    const success = await action(async () => {
      const row = await post<Entry<Design>>('/projects', project)
      navigate('workspace/' + row.id)
    })
    if (!success) save(false)
  }
  return (
    <Panel className="guide-practice">
      <svg viewBox="0 0 400 400" aria-label={project.name} role="img">
        <g
          transform="translate(0 400) scale(1 -1)"
          fill="none"
          strokeWidth="1.25"
          strokeLinejoin="round"
        >
          {project.objects.map((o) => (
            <path
              key={o.id}
              d={localPath(o)}
              transform={objectTransform(o)}
              vectorEffect="non-scaling-stroke"
              stroke={o.layer === 'edge' ? 'var(--muted)' : 'var(--accent)'}
            />
          ))}
        </g>
      </svg>
      <div className="guide-body">
        <h2>{t('guideExercises')}</h2>
        <p>{t('guideSource')}</p>
        {!canOperate ? (
          <small>{t('guideReadOnly')}</small>
        ) : machine.profileId !== project.machineId ? (
          <p>
            {t('guideProfile')} <a href="#/profiles">{t('profiles')}</a>
          </p>
        ) : (
          !online && <small>{t('offline')}</small>
        )}
        <div className="row">
          {canOperate && machine.profileId === project.machineId && (
            <Button variant="primary" disabled={!online || saving} onClick={() => void create()}>
              <Plus />
              {t('guideOpen')}
            </Button>
          )}
          <Button onClick={() => jsonFile(project, project.name + '.openlaserpi')}>
            <Download />
            {t('guideDownload')}
          </Button>
        </div>
      </div>
    </Panel>
  )
}

function Shortcuts() {
  const { t } = useLang()
  const ctrl = t('guideCtrl')
  const shift = t('guideShift')
  const commands: [string, string[]][] = [
    ['saveProject', [ctrl, 'S']],
    ['undo', [ctrl, 'Z']],
    ['redo', [ctrl, shift, 'Z']],
    ['selectAll', [ctrl, 'A']],
    ['duplicate', [ctrl, 'D']],
    ['group', [ctrl, 'G']],
    ['ungroup', [ctrl, shift, 'G']],
    ['delete', [t('guideDelete')]],
    ['guideCancel', ['Esc']],
    ['guideLine', [t('guideEnter')]],
    ['guideStep', ['← ↑ → ↓']],
    ['guideGrid', [shift, '← ↑ → ↓']],
  ]
  return (
    <Panel
      title={
        <>
          <Keyboard />
          {t('guideKeys')}
        </>
      }
    >
      <p>{t('guideKeysInfo')}</p>
      <dl className="guide-keys">
        {commands.map(([action, keys]) => (
          <div key={action}>
            <dt>{t(action)}</dt>
            <dd>
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

function normalized(input: string) {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/(\d)\s+mm\b/g, '$1mm')
}

export default function Help() {
  const { t } = useLang()
  const {
    admin,
    status: { host },
  } = useApp()
  const [query, search] = useState('')
  const words = normalized(query.trim()).split(/\s+/)
  const visible = topics.filter(([key, to]) => {
    const content = normalized([t(key), t(key + 'Text'), t(to)].join(' '))
    return words.every((word) => content.includes(word))
  })
  return (
    <>
      <Header
        title={t('help')}
        subtitle={'OpenLaserPi' + (host.version ? ' · ' + host.version : '')}
      />
      <div className="guide-grid">
        <div className="guide-column">
          <Practice />
          <Panel
            title={
              <>
                <BookOpen />
                {t('guideTopics')}
              </>
            }
          >
            <div className="guide-search">
              <Search />
              <input
                aria-label={t('guideFind')}
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder={t('guideHint')}
              />
            </div>
            <div className="guide-topics">
              {visible.length === 0 && <p role="status">{t('guideTopicsNone')}</p>}
              {visible.map(([key, to]) => (
                <details key={key}>
                  <summary>
                    {t(key)}
                    <ChevronDown />
                  </summary>
                  <p>{t(key + 'Text')}</p>
                  {(admin || to !== 'system') && (
                    <a className="link" href={'#/' + to}>
                      {t(to)}
                      <ArrowRight />
                    </a>
                  )}
                </details>
              ))}
            </div>
          </Panel>
        </div>
        <div className="guide-column">
          <Notice>
            <strong>{t('safetyStop')}</strong> {t('safetyBody')}
          </Notice>
          <Shortcuts />
        </div>
      </div>
    </>
  )
}
