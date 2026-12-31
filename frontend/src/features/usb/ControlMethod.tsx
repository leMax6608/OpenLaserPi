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

export function PanelIssue({ config }: { config?: SetupInfo }) {
  const { t } = useLang()
  return config?.panelIssue ? <small>{t('error.' + config.panelIssue)}</small> : null
}
