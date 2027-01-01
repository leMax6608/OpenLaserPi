import { useApp } from '../../components/context'
import { Button } from '../../components/ui'
import { useLang } from '../../locales'
import type { SetupInfo } from './useUsbSetup'

export function PanelHint({
  stage,
  owner = false,
}: {
  stage: SetupInfo['stage']
  owner?: boolean
}) {
  const { t } = useLang()
  return (
    <span>
      <strong>
        {t(stage !== 'laser' ? 'usbPanelMotion' : owner ? 'usbPanelOwnerReady' : 'usbPanelReady')}
      </strong>{' '}
      {t('usbPanelHint')}
    </span>
  )
}

export function SetupProgress({ config }: { config: SetupInfo }) {
  const { t } = useLang()
  const step = config.stage === 'laser' ? 3 : config.stage !== 'motion' ? 0 : config.tested ? 2 : 1
  return (
    <ol className="usb-progress" aria-label={t('usbSetupProgress')}>
      {['usbSetupMotion', 'usbSetupFrame', 'usbSetupLaser'].map((key, i) => (
        <li
          key={key}
          aria-current={step === i ? 'step' : undefined}
          className={step > i ? 'done' : undefined}
        >
          {step > i && <span aria-hidden>✓ </span>}
          {t(key)}
        </li>
      ))}
      {step === 3 && <li aria-current="step">{t('usbSetupDone')}</li>}
    </ol>
  )
}

export function PanelIssue({ config, close }: { config?: SetupInfo; close?: () => void }) {
  const { t } = useLang()
  const { user, navigate } = useApp()
  if (config?.panelIssue === 'usbPanelLocal' && user.nameOnly)
    return (
      <div className="stack small-gap">
        <small>{t('usbBrowserPassword')}</small>
        {close && (
          <Button
            onClick={() => {
              close()
              navigate('settings')
            }}
          >
            {t('settings')} → {t('account')}
          </Button>
        )}
      </div>
    )
  return config?.panelIssue ? <small>{t('error.' + config.panelIssue)}</small> : null
}
