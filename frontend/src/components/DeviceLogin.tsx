import { useState } from 'react'
import { Button, Notice } from './ui'
import { useLang } from '../locales'

export function DeviceChoice({
  checked,
  change,
  invite = false,
}: {
  checked: boolean
  change: (active: boolean) => void
  invite?: boolean
}) {
  const { t } = useLang()
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => change(e.target.checked)} />
        {t('withoutPassword')}
      </label>
      {checked && <Notice tone="info">{t(invite ? 'inviteDevice' : 'trustDevice')}</Notice>}
    </>
  )
}

export function Recovery({
  value,
  done,
  invite = false,
}: {
  value: string
  done: () => void
  invite?: boolean
}) {
  const { t } = useLang()
  const [saved, confirm] = useState(false)
  return (
    <section className="stack">
      <strong>{t('recoveryKey')}</strong>
      <Notice>{t(invite ? 'shareRecovery' : 'storeRecovery')}</Notice>
      <code className="wrap-code" dir="ltr">
        {value}
      </code>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => confirm(e.target.checked)} />
        {t('keySaved')}
      </label>
      <Button variant="primary" disabled={!saved} onClick={done}>
        {t('next')}
      </Button>
    </section>
  )
}

export function NameOnlyChoice({
  checked,
  change,
}: {
  checked: boolean
  change: (active: boolean) => void
}) {
  const { t } = useLang()
  return (
    <div className="name-only">
      <label className="check">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => change(event.target.checked)}
        />
        {t('nameOnly')}
      </label>
      {checked && (
        <Notice>
          {t('nameOnlyWarning')} <strong>{t('nameOnlyUnavailable')}</strong>
        </Notice>
      )}
    </div>
  )
}
