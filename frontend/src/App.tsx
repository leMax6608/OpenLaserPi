import { ErrorHelp, errorGuide, type Guide } from './components/ErrorHelp'
import { preference, remember, startPage } from './utils/preferences'
import { ReloadAction, ViewBoundary } from './components/ViewBoundary'
import { needsSave, parkDrawing, recoveryPath, type StudioMemory } from './features/studio/drafts'
import type { Intake } from './features/studio/intake'
import type { Preparation } from './features/preparation'
import { hasFiles } from './features/openFile'
import { faultText, replyCode } from './features/usb/diagnostic'
import { useReviewWindow, type ReviewWindow } from './features/useReviewWindow'
import { machineMode, plan, cancelPlan, type Review } from './features/usb/review'
import type { ReviewSummary } from './components/context'
import { useLive } from './hooks/useLive'
import { ExtensionAlerts } from './components/Extensions'
import { createPortal } from 'react-dom'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
} from 'react'
import {
  Box,
  FolderOpen,
  Puzzle,
  Camera,
  Radio,
  PenTool,
  Layers,
  FolderKanban,
  ListChecks,
  Check,
  CircleHelp,
  Cpu,
  ChevronDown,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  Settings2,
  HardDrive,
  SlidersHorizontal,
  Usb,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { api, ApiError, bindAccount, post, PreviousSession } from './api/http'
import type { Language, Theme, User, Setup } from './api/types'
import { describe, LocaleContext, translator, useLang } from './locales'
import { AppContext, type JobFilters } from './components/context'
import { Brand, Button, IconButton, Modal, Notice } from './components/ui'
import { JobControls, MachineState, SurfaceStatus } from './components/Status'
import { Welcome } from './pages/Welcome'
const Dashboard = lazy(() => import('./pages/Dashboard'))
const MachinePicker = lazy(() => import('./features/machine/MachinePicker'))
const Control = lazy(() => import('./pages/Control'))
const Settings = lazy(() => import('./pages/Settings'))
const Profiles = lazy(() => import('./pages/Profiles'))

const pages: Record<string, React.ComponentType> = {
  dashboard: Dashboard,
  connections: lazy(() => import('./pages/Connections')),
  plugins: lazy(() => import('./pages/Plugins')),
  cameras: lazy(() => import('./pages/Cameras')),
  integrations: lazy(() => import('./pages/Integrations')),
  workspace: lazy(() => import('./pages/Studio')),
  materials: lazy(() => import('./pages/Materials')),
  projects: lazy(() => import('./pages/Projects')),
  files: lazy(() => import('./pages/Files')),
  jobs: lazy(() => import('./pages/Jobs')),
  machine: Control,
  system: lazy(() => import('./pages/System')),
  settings: Settings,
  profiles: Profiles,
  help: lazy(() => import('./pages/Help')),
}
const groups: [string, [string, LucideIcon][]][] = [
  [
    'control',
    [
      ['dashboard', LayoutDashboard],
      ['workspace', PenTool],
      ['machine', SlidersHorizontal],
      ['jobs', ListChecks],
      ['cameras', Camera],
    ],
  ],
  [
    'library',
    [
      ['projects', FolderKanban],
      ['files', FolderOpen],
      ['materials', Layers],
    ],
  ],
  [
    'manage',
    [
      ['profiles', Box],
      ['integrations', Radio],
      ['plugins', Puzzle],
      ['settings', Settings2],
      ['system', HardDrive],
      ['help', CircleHelp],
    ],
  ],
]

const route = () => location.hash.replace(/^#\/?/, '') || 'dashboard'
const Confirmation = lazy(() => import('./features/usb/Confirmation'))
function Shell({
  user,
  setUser,
  logout,
  lastStudio,
  resume,
}: {
  lastStudio: StudioMemory['last']
  resume?: string
  user: User
  setUser: (v: User) => void
  logout: () => void
}) {
  const { t, language } = useLang()
  const { status, online, refresh, pending, interrupted, dismissInterruption } = useLive(user.id)
  const [loadedWeb] = useState(() => {
    const entry = document.querySelector<HTMLScriptElement>(
      'script[type="module"][src^="/assets/index-"]',
    )
    return entry?.src.match(/\/assets\/index-([\w-]{8})\.js$/)?.[1]
  })
  const [{ path, view }, show] = useState(() => ({
    path: location.hash ? route() : startPage(user.role !== 'monitor'),
    view: 0,
  }))
  useLayoutEffect(() => {
    if (!view && !location.hash && path !== 'dashboard')
      history.replaceState(history.state, '', '#/' + path)
  }, [path, view])
  // Remember filters between the list and an inspection in this visit only.
  // A list badge may outlive the detail view. It contains no receipt or consent.
  const [reviewSummary, setReviewSummary] = useState<ReviewSummary>()
  useEffect(() => {
    if (
      reviewSummary &&
      (!online ||
        !path.startsWith('jobs') ||
        status?.machine.epoch !== reviewSummary.epoch ||
        status.instance !== reviewSummary.instance ||
        status.time >= reviewSummary.expires)
    )
      setReviewSummary(undefined)
  }, [online, path, reviewSummary, status])
  const [jobFilters, setJobFilters] = useState<JobFilters>()
  // Never put preflight receipts in a URL, browser history or storage.
  const [prepared, stage] = useState<Preparation>()
  const [unsafeDrawing, protectDrawing] = useState(!!resume)
  const [studioPath, rememberStudio] = useState(resume ?? 'workspace')
  const entering = useRef<Intake | null>(null)
  const clipboard = useRef<StudioMemory['clipboard']['current']>(null)
  const studio = useMemo(
    () => ({ path: studioPath, remember: rememberStudio, last: lastStudio, entering, clipboard }),
    [studioPath, lastStudio],
  )
  const page = path.split('/')[0]
  const [rail, setRail] = useState(() => preference('sidebar'))
  const compact = rail === null ? page === 'workspace' : rail === 'compact'
  const [drawer, toggle] = useState(false)
  const [choosingMachine, chooseMachine] = useState<boolean | 'laser'>(false)
  const [review, reviewOnDevice] = useState<Review & { stillHere: ReviewWindow }>()
  const [leaving, waitForLogout] = useState(false)
  const [signingOut, askToLeave] = useState(false)
  const planning = useRef(false)
  const [notice, setNotice] = useState<{
    text: string
    error: boolean
    topic?: Guide
    reading?: boolean
  }>()
  const content = useRef<HTMLElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const navigation = useRef<HTMLElement>(null)
  const hasStatus = !!status
  useLayoutEffect(() => {
    const nav = navigation.current
    if (!nav) return
    const indicator = () =>
      nav.toggleAttribute('data-below', nav.scrollHeight - nav.clientHeight - nav.scrollTop > 2)
    const reveal = () => {
      const current = nav.querySelector<HTMLElement>('[aria-current=page]')
      if (current) {
        const box = nav.getBoundingClientRect()
        const link = current.getBoundingClientRect()
        if (link.top < box.top + 6) nav.scrollTop += link.top - box.top - 6
        else if (link.bottom > box.bottom - 22) nav.scrollTop += link.bottom - box.bottom + 22
      }
      indicator()
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(nav)
    nav.addEventListener('scroll', indicator)
    reveal()
    return () => {
      observer.disconnect()
      nav.removeEventListener('scroll', indicator)
    }
  }, [page, drawer, compact, language, hasStatus])
  const closeMenu = useCallback(() => {
    toggle(false)
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.top-row > .icon')?.focus(),
    )
  }, [])
  const admin = user.role === 'admin',
    canOperate = user.role !== 'monitor'
  // Keep the first save in this editor, but do not let an old view's
  // delayed success cover the next page. Faults still reach the operator.
  const currentView = useRef(view)
  useLayoutEffect(() => {
    currentView.current = view
  }, [view])
  const notify = useCallback(
    (text: string, error = false, topic?: Guide) => {
      if (error || currentView.current === view) setNotice({ text, error, topic })
    },
    [view],
  )
  const dismissSuccess = useCallback(
    () => setNotice((current) => (current?.error ? current : undefined)),
    [],
  )
  const action = useCallback(
    async (work: () => Promise<unknown>, message?: string) => {
      try {
        await work()
        if (message) notify(message)
        void refresh().catch(() => {})
        return true
      } catch (e) {
        if (!(e instanceof PreviousSession)) notify(describe(e, t), true, errorGuide(e))
        return false
      }
    },
    [t, notify, refresh],
  )
  useEffect(() => {
    if (!notice || notice.reading) return
    const id = setTimeout(() => setNotice(undefined), notice.error ? 9000 : 3500)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    const change = () => {
      const destination = route()
      dismissSuccess()
      if (destination.split('/')[0] !== 'jobs') setJobFilters(undefined)
      if (entering.current?.path !== destination) entering.current = null
      stage((current) => (current && destination === 'jobs/' + current.id ? current : undefined))
      show((prev) => ({ path: destination, view: prev.view + 1 }))
      chooseMachine(false)
      toggle(false)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [dismissSuccess])
  useLayoutEffect(() => {
    if (!view) return
    content.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [view])
  useEffect(() => {
    if (!drawer) return
    const media = window.matchMedia('(min-width:981px)')
    const resize = () => {
      if (media.matches) toggle(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu()
      if (e.key !== 'Tab') return
      const entries = sidebar.current?.querySelectorAll<HTMLElement>('a,button:not(:disabled)')
      if (!entries?.length) return
      const first = entries[0],
        last = entries[entries.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    sidebar.current?.querySelector('button')?.focus()
    media.addEventListener('change', resize)
    window.addEventListener('keydown', key)
    return () => {
      media.removeEventListener('change', resize)
      window.removeEventListener('keydown', key)
    }
  }, [drawer, closeMenu])
  const navigate = useCallback((to: string, preparation?: Preparation) => {
    stage(preparation)
    location.hash = '/' + to
    toggle(false)
  }, [])
  // The first save names the current editor. Keep the canvas, focus, history
  // and selection alive. Real hash navigation always mounts a fresh view.
  const savedProject = useCallback(
    (id: string) => {
      if (page !== 'workspace' || route() !== path || !/^[a-f0-9]{32}$/.test(id)) return false
      const target = 'workspace/' + id
      window.history.replaceState(window.history.state, '', '#/' + target)
      show((prev) => ({ ...prev, path: target }))
      return true
    },
    [page, path],
  )
  const beginReview = useReviewWindow()
  const control = useCallback(
    (cmd: string, extra?: Record<string, unknown>, scope?: ReviewWindow) => {
      if (status && !status.machine.simulation && !['abort', 'pause'].includes(cmd)) {
        const current = scope ?? beginReview()
        if (planning.current || !current()) return
        planning.current = true
        void action(async () => {
          const approval = await plan(cmd, extra ?? {}, {
            instance: status.instance,
            epoch: status.machine.epoch,
          })
          try {
            await refresh()
            if (current()) reviewOnDevice({ ...approval, stillHere: current })
            else cancelPlan(approval.requestId)
          } catch (error) {
            cancelPlan(approval.requestId)
            throw error
          }
        }).finally(() => {
          planning.current = false
        })
        return
      }
      void action(() =>
        post('/machine/control', {
          ...extra,
          action: cmd,
          instance: status?.instance,
          epoch: status?.machine.epoch,
        }),
      )
    },
    [action, status, refresh, beginReview],
  )
  const Page = pages[page] ?? Dashboard
  if (!status)
    return (
      <main className="loader">
        <Brand />
        <p>{t(pending ? 'statusPending' : 'offline')}</p>
        {!pending && <Button onClick={() => location.reload()}>{t('retry')}</Button>}
      </main>
    )
  const m = status.machine
  const lastFrame =
    interrupted &&
    t('liveLastFrame', {
      time: new Date(interrupted).toLocaleString(language, {
        dateStyle: 'short',
        timeStyle: 'medium',
      }),
    })
  const currentMachine = (
    <>
      {' '}
      <span className="machine-name" title={m.profile.name}>
        <Cpu />
        <span>{m.profile.name}</span>
      </span>
      <span className={'mode ' + (!m.simulation ? 'physical' : '')}>
        {m.simulation ? <FlaskConical /> : <Usb />}
        {t(machineMode(m))}
      </span>
    </>
  )
  async function signOut() {
    if (leaving) return
    waitForLogout(true)
    try {
      await post('/logout')
      logout()
    } catch (e) {
      // Keep the machine controls and open work available if the network fails.
      waitForLogout(false)
      askToLeave(false)
      if (!(e instanceof PreviousSession)) notify(t('logoutFailed') + ' ' + describe(e, t), true)
    }
  }
  const exit = () => {
    if (leaving) return
    const unsafe = needsSave(lastStudio.current)
    protectDrawing(unsafe)
    if ((m.usb?.active && m.usb.owned) || unsafe) {
      toggle(false)
      askToLeave(true)
    } else void signOut()
  }
  const moving = !!(
    m.usb?.owned &&
    (!online || m.air || m.job || !['idle', 'unreferenced'].includes(m.state))
  )
  return (
    <AppContext.Provider
      value={{
        path,
        user,
        setUser,
        status,
        online,
        commands: <SurfaceStatus />,
        admin,
        canOperate,
        action,
        control,
        notify,
        dismissSuccess,
        navigate,
        prepared,
        jobFilters,
        setJobFilters,
        reviewSummary,
        setReviewSummary,
        studio,
        unsafeDrawing,
        protectDrawing,
        savedProject,
        refresh,
        logout: exit,
        chooseLaser: () => chooseMachine('laser'),
      }}
    >
      <div
        onDragOver={(e) => {
          if (hasFiles(e)) e.preventDefault()
        }}
        onDrop={(e) => {
          if (hasFiles(e)) e.preventDefault()
        }}
        className={
          'shell ' +
          (compact ? 'compact-rail ' : '') +
          (page === 'workspace' ? 'workspace-shell ' : '') +
          (drawer ? 'drawer-open' : '')
        }
      >
        <a
          className="skip"
          inert={drawer}
          href="#content"
          onClick={(e) => {
            e.preventDefault()
            content.current?.focus()
          }}
        >
          {t('skip')}
        </a>
        {drawer && (
          <button className="scrim" tabIndex={-1} onClick={closeMenu} aria-label={t('close')} />
        )}
        <aside
          className="sidebar"
          id="navigation"
          ref={sidebar}
          role={drawer ? 'dialog' : undefined}
          aria-modal={drawer || undefined}
          aria-label={t('menu')}
        >
          <div className="side-logo">
            <Brand />
            <IconButton label={t('close')} onClick={closeMenu}>
              <X />
            </IconButton>
          </div>
          {drawer && <SurfaceStatus />}
          <nav ref={navigation} aria-label={t('menu')}>
            {groups.map(([group, items]) => (
              <div key={group}>
                <span className="section-label">{t(group)}</span>
                {items
                  .filter(([id]) => id !== 'system' || admin)
                  .map(([id, Icon]) => (
                    <a
                      href={'#/' + (id === 'workspace' && canOperate ? studioPath : id)}
                      key={id}
                      title={t(id)}
                      aria-label={t(id)}
                      onClick={() => toggle(false)}
                      aria-current={page === id ? 'page' : undefined}
                    >
                      <Icon />
                      <span>{t(id)}</span>
                    </a>
                  ))}
              </div>
            ))}
          </nav>
          <div className="account">
            <div className="avatar">{user.name[0].toUpperCase()}</div>
            <a
              className="grow account-link"
              href="#/settings"
              onClick={() => toggle(false)}
              title={t('account')}
            >
              <b>{user.name}</b>
              <small>{t(user.role)}</small>
            </a>
            <IconButton label={t('logout')} onClick={exit}>
              <LogOut />
            </IconButton>
          </div>
        </aside>
        <div className="main-column" inert={drawer}>
          <div className="top">
            <div className="top-row">
              <IconButton
                label={t('menu')}
                aria-controls="navigation"
                aria-expanded={drawer}
                onClick={() => toggle(!drawer)}
              >
                <Menu />
              </IconButton>
              <div className="rail-button">
                <IconButton
                  label={t(compact ? 'railOpen' : 'railClose')}
                  onClick={() => {
                    const next = compact ? 'expanded' : 'compact'
                    remember('sidebar', next)
                    setRail(next)
                  }}
                >
                  {compact ? <PanelLeftOpen /> : <PanelLeftClose />}
                </IconButton>
              </div>
              {admin ? (
                <button
                  className="machine-switch"
                  type="button"
                  onClick={() => chooseMachine(true)}
                  title={t('profileChange')}
                  aria-haspopup="dialog"
                >
                  <span className="visually-hidden">{t('profileChange')} · </span>
                  {currentMachine}
                  <ChevronDown />
                </button>
              ) : (
                currentMachine
              )}
              <MachineState />
              <div className="spacer" />
              {m.job && online && (
                <span className="top-job">
                  <span>{m.job.name || t(m.job.kind)}</span>{' '}
                  <b>{m.job.draining ? t('draining') : Math.floor(m.job.progress) + '%'}</b>
                </span>
              )}
              <JobControls />
            </div>
            {!online && (
              <Notice tone="error" alert>
                {t('stale')} {lastFrame} {t('uncertain')} {t('liveRetry')}
              </Notice>
            )}
            {online && lastFrame && (
              <Notice tone="info">
                <strong>{t('liveRestored')}</strong> {lastFrame}{' '}
                {t(
                  m.fault || m.usb?.uncertain
                    ? 'liveCheckFault'
                    : m.job
                      ? 'liveCheckJob'
                      : 'liveCheckState',
                )}{' '}
                <Button onClick={dismissInterruption}>{t('liveDismiss')}</Button>
              </Notice>
            )}
            {online &&
              m.usb?.owned &&
              m.usb.sessionSeconds != null &&
              m.usb.sessionSeconds <= 900 && (
                <Notice>
                  {t('usbSessionSoon', { minutes: Math.ceil(m.usb.sessionSeconds / 60) })}
                </Notice>
              )}
            {online && m.fault && (
              <Notice tone="error" alert>
                {replyCode(m.usb?.incident) && <b>{replyCode(m.usb?.incident)} · </b>}
                {faultText(m.fault, m.usb, t)}{' '}
                {!m.simulation && admin && page !== 'machine' && (
                  <Button onClick={() => navigate('machine')}>{t('recover')}</Button>
                )}
                {m.simulation && canOperate && m.fault !== 'historyUnavailable' && (
                  <Button onClick={() => control('recover')}>{t('recover')}</Button>
                )}
              </Notice>
            )}
            {online && loadedWeb && status.host.webBuild && status.host.webBuild !== loadedWeb && (
              <Notice tone="info">
                {t(unsafeDrawing ? 'webSaveFirst' : 'webReload')}
                {!m.job &&
                  !m.usb?.active &&
                  !m.usb?.uncertain &&
                  !m.fault &&
                  ['idle', 'disconnected'].includes(m.state) && <ReloadAction />}
              </Notice>
            )}
          </div>
          <main id="content" ref={content} tabIndex={-1} className="content">
            <ViewBoundary key={view}>
              <ExtensionAlerts />
              <Suspense fallback={<p role="status">{t('loading')}</p>}>
                <Page />
              </Suspense>
            </ViewBoundary>
          </main>
        </div>
        {choosingMachine && admin && (
          <ViewBoundary close={() => chooseMachine(false)}>
            <Suspense fallback={null}>
              <MachinePicker
                laser={choosingMachine === 'laser'}
                close={() => chooseMachine(false)}
              />
            </Suspense>
          </ViewBoundary>
        )}
        {signingOut && (
          <Modal title={t('logout')} close={() => askToLeave(false)}>
            <div className="stack">
              {m.usb?.active && m.usb.owned && (
                <Notice tone={moving ? 'error' : 'warning'}>
                  {t(moving ? 'usbSignOutLive' : 'usbSignOut')}
                </Notice>
              )}
              {unsafeDrawing && <Notice>{t('studioLeaveRisk')}</Notice>}
              <div className="row between">
                <Button onClick={() => askToLeave(false)}>{t('cancel')}</Button>
                <Button
                  variant={moving ? 'stop' : 'primary'}
                  disabled={leaving}
                  onClick={() => void signOut()}
                >
                  {t(moving ? 'usbSignOutButton' : 'logout')}
                </Button>
              </div>
            </div>
          </Modal>
        )}
        {review && (
          <ViewBoundary key={review.requestId} close={() => reviewOnDevice(undefined)}>
            <Suspense fallback={null}>
              <Confirmation review={review} close={() => reviewOnDevice(undefined)} />
            </Suspense>
          </ViewBoundary>
        )}
        {notice &&
          createPortal(
            <div
              className={'toast ' + (notice.error ? 'failure' : '')}
              role={notice.error ? 'alert' : 'status'}
            >
              {!notice.error && <Check />}
              <span>
                {notice.text}
                {notice.topic && (
                  <ErrorHelp
                    key={notice.text}
                    fallback={notice.topic}
                    onToggle={(reading) =>
                      setNotice((current) => current && { ...current, reading })
                    }
                  />
                )}
              </span>
              <IconButton label={t('close')} onClick={() => setNotice(undefined)}>
                <X />
              </IconButton>
            </div>,
            document.querySelector('dialog[open]') ?? document.body,
          )}
      </div>
    </AppContext.Provider>
  )
}

export default function App() {
  const [language, setLanguage] = useState<Language>(preference('language') === 'de' ? 'de' : 'en')
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = preference('theme')
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  })
  const [setup, setSetup] = useState<Setup>()
  const [user, setUser] = useState<User>()
  const [lastStudio, replaceStudio] = useState<StudioMemory['last']>(() => ({ current: null }))
  const [pendingDrawing, setPendingDrawing] = useState(false)
  const [resume, setResume] = useState<string>()
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!needsSave(lastStudio.current)) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [lastStudio])
  const [error, setError] = useState<unknown>()
  const t = useMemo(() => translator(language), [language])
  useEffect(() => {
    document.documentElement.lang = language
    remember('language', language)
  }, [language])
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
    }
    update()
    media.addEventListener('change', update)
    remember('theme', theme)
    return () => media.removeEventListener('change', update)
  }, [theme])
  function signedIn(value: User) {
    bindAccount(value.id)
    setUser(value)
    setLanguage(value.language)
    setTheme(value.theme)
    setSetup({ ready: true })
  }
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const first = await api<Setup>('/setup')
        if (!active) return
        if (first.ready) {
          const current = await api<User>('/me').catch((e) => {
            if (e instanceof ApiError && e.status === 401) return undefined
            throw e
          })
          if (!active) return
          if (current) {
            signedIn(current)
            return
          }
        }
        setSetup(first)
      } catch (e) {
        if (active) setError(e)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    const expired = () => {
      bindAccount()
      const current = parkDrawing(lastStudio.current)
      replaceStudio({ current })
      setPendingDrawing(!!current)
      setResume(undefined)
      setUser(undefined)
    }
    window.addEventListener('sessionexpired', expired)
    return () => window.removeEventListener('sessionexpired', expired)
  }, [lastStudio])
  const returnToApp = (value: User) => {
    const path = value.role !== 'monitor' ? recoveryPath(value.id, lastStudio.current) : undefined
    if (!path) {
      replaceStudio({ current: null })
      if (pendingDrawing) location.hash = ''
    }
    setPendingDrawing(false)
    setResume(path)
    signedIn(value)
  }
  const logout = () => {
    replaceStudio({ current: null })
    setResume(undefined)
    setPendingDrawing(false)
    bindAccount()
    location.hash = ''
    setUser(undefined)
  }
  return (
    <LocaleContext.Provider value={{ language, theme, t, setLanguage, setTheme }}>
      {error || !setup ? (
        <main className="loader">
          <Brand />
          {error ? (
            <>
              <Notice alert>{describe(error, t)}</Notice>
              <Button onClick={() => location.reload()}>{t('retry')}</Button>
            </>
          ) : (
            <p>{t('loading')}</p>
          )}
        </main>
      ) : user ? (
        <Shell
          key={user.id}
          lastStudio={lastStudio}
          resume={resume}
          user={user}
          setUser={setUser}
          logout={logout}
        />
      ) : (
        <Welcome
          key={setup.ready ? 'login' : 'start'}
          configured={() => setSetup({ ready: true })}
          setup={setup}
          signedIn={returnToApp}
          pendingDrawing={pendingDrawing}
        />
      )}
    </LocaleContext.Provider>
  )
}
