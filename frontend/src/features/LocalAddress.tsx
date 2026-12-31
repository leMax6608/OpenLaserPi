import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, Smartphone } from 'lucide-react'
import { api } from '../api/http'
import { Button, Field, IconButton, Modal, Notice } from '../components/ui'
import { CopyValue } from '../components/CopyValue'
import { QRCode } from '../components/QRCode'
import { useApp } from '../components/context'
import { useLang, describe } from '../locales'
import { qrMatrix } from '../utils/qr'
import { accessLinks, type AccessInfo } from './accessLinks'

function Link({ value, multiple, retry }: { value: string; multiple: boolean; retry: () => void }) {
  const { t } = useLang()
  const matrix = useMemo(() => qrMatrix(value), [value])
  return (
    <>
      <QRCode matrix={matrix} label={t('accessQR', { url: value })} />
      <CopyValue
        compact
        fallbackOnly={multiple}
        actions={
          <IconButton label={t('refresh')} onClick={retry}>
            <RefreshCw />
          </IconButton>
        }
        key={value}
        value={value}
        label={t('accessAddress')}
        copyLabel={t('accessCopy')}
        copiedLabel={t('accessCopied')}
        hint={t('accessSelection')}
      />
    </>
  )
}

function Addresses({ retry }: { retry: () => void }) {
  const { t, language } = useLang()
  const [info, setInfo] = useState<AccessInfo>()
  const [error, setError] = useState<unknown>()
  const [selected, select] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    let active = true
    void api<AccessInfo>('/system/access', 'GET', undefined, controller.signal)
      .then((reply) => {
        if (active) setInfo(reply)
      })
      .catch((reason) => {
        if (active) setError(reason)
      })
      .finally(() => clearTimeout(timer))
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [])
  if (!info && !error) return <p role="status">{t('loading')}</p>
  const links = info ? accessLinks(info, window.location.origin) : []
  const value = selected || links[0]
  return (
    <>
      {error !== undefined && (
        <Notice tone="error" alert>
          {describe(error, t)}
        </Notice>
      )}
      {info &&
        (value ? (
          <>
            <p>{t('accessScan')}</p>
            {links.length > 1 && (
              <Field label={t('accessChoice')}>
                <select dir="ltr" value={value} onChange={(e) => select(e.target.value)}>
                  {links.map((link) => (
                    <option key={link}>{link}</option>
                  ))}
                </select>
              </Field>
            )}
            <Link value={value} multiple={links.length > 1} retry={retry} />
            <small>
              {t('accessPrivate')} {value.startsWith('http:') && t('accessPlain')}
            </small>
            <details>
              <summary>{t('accessTrouble')}</summary>
              <p>
                {t('accessSame')} {info.filtered && t('accessFilter')}{' '}
                {links.length > 1 && t('accessTry')}
              </p>
            </details>
          </>
        ) : (
          <>
            <Notice>
              {t(
                info.mode === 'loopback'
                  ? 'accessLoopback'
                  : info.mode === 'proxy'
                    ? 'accessProxy'
                    : info.mode === 'container'
                      ? 'accessContainer'
                      : 'accessUnknown',
              )}
            </Notice>
            {(info.mode === 'loopback' || (info.mode === 'lan' && info.filtered)) &&
            info.managed ? (
              <>
                <p>{t('accessHostStep')}</p>
                <CopyValue
                  key={language}
                  value={
                    'sudo /opt/openlaserpi/current/deployment/raspberry-pi/network.sh --lan --' +
                    language
                  }
                  label={t('accessHostCommand')}
                  copyLabel={t('usbCopy')}
                  copiedLabel={t('usbCopied')}
                  hint={t('usbSelectionHint')}
                />
                <small>{t('accessRestart')}</small>
              </>
            ) : (
              <p>{t(info.mode === 'loopback' ? 'accessLocalHelp' : 'accessSame')}</p>
            )}
          </>
        ))}
      {!value && (
        <Button onClick={retry}>
          <RefreshCw />
          {t('refresh')}
        </Button>
      )}
    </>
  )
}

export function LocalAddress({ pair }: { pair?: () => void }) {
  const { t } = useLang()
  const { online } = useApp()
  const [visible, open] = useState(false)
  const [attempt, refresh] = useState(0)
  return (
    <>
      <Button onClick={() => open(true)}>
        <Smartphone />
        {t('accessDevice')}
      </Button>
      {visible && (
        <Modal title={t('accessDevice')} close={() => open(false)}>
          <div className="stack local-access">
            <p>{t('openElsewhere')}</p>
            {online ? (
              <Addresses key={attempt} retry={() => refresh((n) => n + 1)} />
            ) : (
              <Notice tone="error">{t('error.offline')}</Notice>
            )}
            {pair && online && (
              <Button
                onClick={() => {
                  open(false)
                  pair()
                }}
              >
                {t('pairDevice')}
              </Button>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
