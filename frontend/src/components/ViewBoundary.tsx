import { Component, type ReactNode } from 'react'
import { useLang } from '../locales'
import { useApp } from './context'
import { Button, Modal, Notice } from './ui'

function Unavailable({ close }: { close?: () => void }) {
  const { t } = useLang()
  const {
    online,
    status: { machine },
  } = useApp()
  const ready =
    online &&
    !machine.job &&
    !machine.usb?.active &&
    (machine.state === 'idle' || machine.state === 'disconnected')
  const message = (
    <div className="stack">
      <Notice tone="error" alert>
        {t('viewUnavailable')} {t(ready ? 'viewRecover' : 'viewMachine')}
      </Notice>
      <div className="row">
        {close && <Button onClick={close}>{t('close')}</Button>}
        {ready && <Button onClick={() => location.reload()}>{t('viewReload')}</Button>}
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
