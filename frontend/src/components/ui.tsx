import { AppContext } from './context'
import { useEffect, useRef, useContext } from 'react'
import type { ReactNode, ButtonHTMLAttributes } from 'react'
import { AlertTriangle, Check, ChevronDown, Globe2, Monitor, Moon, Sun, X } from 'lucide-react'
import { useLang } from '../locales'
import type { Language } from '../api/types'

export function Brand() {
  return (
    <span className="brand">
      <img src="/mark.svg" alt="" width="34" height="34" />
      OpenLaserPi
    </span>
  )
}
export function Button({
  children,
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'stop'
}) {
  return (
    <button type="button" className={'btn ' + variant + ' ' + className} {...props}>
      {children}
    </button>
  )
}
export function IconButton({
  label,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <Button aria-label={label} title={label} variant="ghost" className="icon" {...rest}>
      {children}
    </Button>
  )
}
export function Field({
  label,
  children,
  help,
}: {
  label: ReactNode
  children: ReactNode
  help?: ReactNode
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {help && <small>{help}</small>}
    </label>
  )
}
export function Notice({
  children,
  alert = false,
  tone = 'warning',
}: {
  children: ReactNode
  alert?: boolean
  tone?: 'warning' | 'info' | 'error' | 'ok'
}) {
  return (
    <div className={'notice ' + tone} role={alert ? 'alert' : 'status'}>
      {tone === 'ok' ? <Check /> : <AlertTriangle />}
      <div>{children}</div>
    </div>
  )
}
export function Panel({
  title,
  action,
  children,
  className = '',
}: {
  title?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={'panel ' + className}>
      {title && (
        <div className="section-title">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}
export function Header({
  title,
  children,
  subtitle,
}: {
  title: string
  children?: ReactNode
  subtitle?: ReactNode
}) {
  return (
    <header className="page-title">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="row">{children}</div>
    </header>
  )
}
export function Modal({
  title,
  children,
  close,
  wide = false,
  requireAction = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  requireAction?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const context = useContext(AppContext)
  const commands = context?.commands
  const dismissSuccess = context?.dismissSuccess
  const { t } = useLang()
  useEffect(() => {
    const el = ref.current!
    dismissSuccess?.()
    el.showModal()
    // React autofocus runs while a native dialog is still hidden. Only
    // opt-in text fields may move focus after the dialog is actually open.
    const input = el.querySelector<HTMLElement>('[data-dialog-focus]')
    if (
      input &&
      (input.dataset.dialogFocus === 'always' || !window.matchMedia('(pointer:coarse)').matches)
    )
      input.focus({ preventScroll: true })
    return () => el.close()
  }, [dismissSuccess])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!requireAction) close()
      }}
    >
      <div className="section-title">
        <h2>{title}</h2>
        {!requireAction && (
          <IconButton label={t('close')} onClick={close}>
            <X />
          </IconButton>
        )}
      </div>
      {commands}
      {children}
    </dialog>
  )
}
export function LanguageSelect() {
  const { t, language, setLanguage } = useLang()
  return (
    <div className="lang">
      <Globe2 />
      <select
        aria-label={t('language')}
        value={language}
        onChange={(e) => setLanguage(e.target.value as Language)}
      >
        <option lang="en" value="en">
          English
        </option>
        <option lang="de" value="de">
          Deutsch
        </option>
      </select>
      <ChevronDown />
    </div>
  )
}
export function ThemeSelect() {
  const { theme, setTheme, t } = useLang()
  return (
    <div className="switch" role="group" aria-label={t('theme')}>
      {(
        [
          ['system', Monitor],
          ['light', Sun],
          ['dark', Moon],
        ] as const
      ).map(([v, Icon]) => (
        <button type="button" key={v} aria-pressed={theme === v} onClick={() => setTheme(v)}>
          <Icon />
          {t(v === 'system' ? 'systemTheme' : v)}
        </button>
      ))}
    </div>
  )
}
export function KeyValue({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kv">
      {items.map(([name, value], i) => (
        <div key={i}>
          <dt>{name}</dt>
          <dd>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
export function FileButton({
  label,
  accessibleName,
  accept,
  multiple = false,
  choose,
  disabled = false,
}: {
  label: ReactNode
  accessibleName?: string
  accept: string
  multiple?: boolean
  choose: (files: File[]) => void
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button
        aria-label={accessibleName}
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {label}
      </Button>
      <input
        hidden
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          if (files.length) choose(files)
          e.target.value = ''
        }}
      />
    </>
  )
}
