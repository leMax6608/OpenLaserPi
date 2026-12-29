import { replyCode } from './features/usb/diagnostic'
import { machineMode, plan, type Review } from './features/usb/review'
import { useLive } from './hooks/useLive'
import { ExtensionAlerts } from './components/Extensions'
import { createPortal } from 'react-dom'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, useRef } from 'react'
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
import { api, post } from './api/http'
import type { Language, Theme, User, Setup } from './api/types'
import { describe, LocaleContext, translator, useLang } from './locales'
import { AppContext } from './components/context'
import { Brand, Button, IconButton, Modal, Notice } from './components/ui'
import { JobControls, MachineState, SurfaceStatus } from './components/Status'
import { Welcome } from './pages/Welcome'
import Dashboard from './pages/Dashboard'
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
}: {
  user: User
  setUser: (v: User) => void
  logout: () => void
}) {
  const { t } = useLang()
  const { status, online, refresh, pending } = useLive()
  const [path, show] = useState(route)
  const page = path.split('/')[0]
  const [rail, setRail] = useState(() => localStorage.getItem('sidebar'))
  const compact = rail === null ? page === 'workspace' : rail === 'compact'
  const [drawer, toggle] = useState(false)
  const [review, reviewOnDevice] = useState<Review>()
  const [signingOut, askToLeave] = useState(false)
  const planning = useRef(false)
  const [notice, setNotice] = useState<{ text: string; error: boolean }>()
  const content = useRef<HTMLElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const closeMenu = useCallback(() => {
    toggle(false)
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.top-row > .icon')?.focus(),
    )
  }, [])
  const admin = user.role === 'admin',
    canOperate = user.role !== 'monitor'
  const notify = useCallback((text: string, error = false) => setNotice({ text, error }), [])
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
        notify(describe(e, t), true)
        return false
      }
    },
    [t, notify, refresh],
  )
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(undefined), notice.error ? 9000 : 3500)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    const change = () => {
      show(route())
      toggle(false)
      requestAnimationFrame(() => content.current?.focus({ preventScroll: true }))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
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
  const navigate = useCallback((to: string) => {
    location.hash = '/' + to
    toggle(false)
  }, [])
  const control = useCallback(
    (cmd: string, extra?: Record<string, unknown>) => {
      if (status && !status.machine.simulation && !['abort', 'pause'].includes(cmd)) {
        if (planning.current) return
        planning.current = true
        void action(async () => {
          const approval = await plan(cmd, extra ?? {}, {
            instance: status.instance,
            epoch: status.machine.epoch,
          })
          await refresh()
          reviewOnDevice(approval)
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
    [action, status, refresh],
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
  const exit = () => {
    if (m.usb?.active && m.usb.owned) {
      toggle(false)
      askToLeave(true)
    } else logout()
  }
  const moving = !!(
    m.usb?.owned &&
    (!online || m.air || m.job || !['idle', 'unreferenced'].includes(m.state))
  )
  return (
    <AppContext.Provider
      value={{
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
        refresh,
        logout: exit,
      }}
    >
      <div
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
          <nav aria-label={t('menu')}>
            {groups.map(([group, items]) => (
              <div key={group}>
                <span className="section-label">{t(group)}</span>
                {items
                  .filter(([id]) => id !== 'system' || admin)
                  .map(([id, Icon]) => (
                    <a
                      href={'#/' + id}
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
                    localStorage.setItem('sidebar', next)
                    setRail(next)
                  }}
                >
                  {compact ? <PanelLeftOpen /> : <PanelLeftClose />}
                </IconButton>
              </div>
              <span className="machine-name">
                <Cpu />
                {m.profile.name}
              </span>
              <span className={'mode ' + (!m.simulation ? 'physical' : '')}>
                {m.simulation ? <FlaskConical /> : <Usb />}
                {t(machineMode(m))}
              </span>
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
                {t('stale')} {t('uncertain')}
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
                {t('error.' + m.fault)} {m.usb?.uncertain && <>{t('usbUncertain')} </>}
                {!m.simulation && admin && page !== 'machine' && (
                  <Button onClick={() => navigate('machine')}>{t('recover')}</Button>
                )}
                {m.simulation && canOperate && m.fault !== 'historyUnavailable' && (
                  <Button onClick={() => control('recover')}>{t('recover')}</Button>
                )}
              </Notice>
            )}
          </div>
          <main id="content" ref={content} tabIndex={-1} className="content">
            <ExtensionAlerts />
            <Suspense fallback={<p>{t('loading')}</p>}>
              <Page key={path} />
            </Suspense>
          </main>
        </div>
        {signingOut && (
          <Modal title={t('logout')} close={() => askToLeave(false)}>
            <div className="stack">
              <Notice tone={moving ? 'error' : 'warning'}>
                {t(moving ? 'usbSignOutLive' : 'usbSignOut')}
              </Notice>
              <div className="row between">
                <Button onClick={() => askToLeave(false)}>{t('cancel')}</Button>
                <Button variant={moving ? 'stop' : 'primary'} onClick={logout}>
                  {t(moving ? 'usbSignOutButton' : 'logout')}
                </Button>
              </div>
            </div>
          </Modal>
        )}
        {review && (
          <Suspense fallback={null}>
            <Confirmation
              key={review.requestId}
              review={review}
              close={() => reviewOnDevice(undefined)}
            />
          </Suspense>
        )}
        {notice &&
          createPortal(
            <div
              className={'toast ' + (notice.error ? 'failure' : '')}
              role={notice.error ? 'alert' : 'status'}
            >
              {!notice.error && <Check />}
              {notice.text}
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
  const [language, setLanguage] = useState<Language>(
    localStorage.getItem('language') === 'de' ? 'de' : 'en',
  )
  const [theme, setTheme] = useState<Theme>((localStorage.getItem('theme') as Theme) || 'system')
  const [setup, setSetup] = useState<Setup>()
  const [user, setUser] = useState<User>()
  const [error, setError] = useState<unknown>()
  const t = useMemo(() => translator(language), [language])
  useEffect(() => {
    document.documentElement.lang = language
    localStorage.setItem('language', language)
  }, [language])
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
    }
    update()
    media.addEventListener('change', update)
    localStorage.setItem('theme', theme)
    return () => media.removeEventListener('change', update)
  }, [theme])
  function signedIn(value: User) {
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
          const current = await api<User>('/me').catch(() => undefined)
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
    const expired = () => setUser(undefined)
    window.addEventListener('sessionexpired', expired)
    return () => {
      active = false
      window.removeEventListener('sessionexpired', expired)
    }
  }, [])
  const logout = () =>
    void post('/logout')
      .then(() => {
        location.hash = ''
        setUser(undefined)
      })
      .catch((e) => setError(e))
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
        <Shell user={user} setUser={setUser} logout={logout} />
      ) : (
        <Welcome setup={setup} signedIn={signedIn} />
      )}
    </LocaleContext.Provider>
  )
}
