import { Component, type ReactNode } from 'react'
import { needsSave } from '../features/studio/drafts'
import { useLang } from '../locales'
import { useApp } from './context'
import { Button, Modal, Notice } from './ui'

export function ReloadAction({ recovery = false }: { recovery?: boolean }) {
  const { t } = useLang()
  const { path, studio, unsafeDrawing, protectDrawing, navigate } = useApp()
  if (unsafeDrawing)
    return path === studio.path ? null : (
      <Button onClick={() => navigate(studio.path)}>{t('projectReturn')}</Button>
    )
  function reload() {
    if (needsSave(studio.last.current)) {
      protectDrawing(true)
      return
    }
    location.reload()
  }
  return <Button onClick={reload}>{t(recovery ? 'viewReload' : 'reloadPage')}</Button>
}

function Unavailable({ close }: { close?: () => void }) {
  const { t } = useLang()
  const {
    online,
    unsafeDrawing,
    status: { machine },
  } = useApp()
  const ready =
    online &&
    !machine.job &&
    !machine.usb?.active &&
    !machine.usb?.uncertain &&
    !machine.fault &&
    (machine.state === 'idle' || machine.state === 'disconnected')
  const message = (
    <div className="stack">
      <Notice tone="error" alert>
        {t('viewUnavailable')}{' '}
        {t(!ready ? 'viewMachine' : unsafeDrawing ? 'saveDrawingFirst' : 'viewRecover')}
      </Notice>
      <div className="row">
        {close && <Button onClick={close}>{t('close')}</Button>}
        {ready && <ReloadAction recovery />}
      </div>
    </div>
  )
  return close ? (
    <Modal close={close} title={t('viewUnavailable')}>
      {message}
    </Modal>
  ) : (
    message
  )
}

// A failed page or dialog import must leave the live status and stop controls mounted.
export class ViewBoundary extends Component<{ children: ReactNode; close?: () => void }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <Unavailable close={this.props.close} /> : this.props.children
  }
}
