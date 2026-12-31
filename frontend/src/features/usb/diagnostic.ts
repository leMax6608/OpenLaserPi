import { readback } from './readback'
import type { UsbIncident, UsbStatus } from '../../api/types'
import type { Translate } from '../../locales'

export function replyCode(info?: Pick<UsbIncident, 'kind' | 'number'> | null) {
  if (!info?.kind || !Number.isInteger(info.number)) return ''
  return (info.kind === 'alarm' ? 'ALARM:' : 'error:') + info.number
}

export function replyMeaning(info: UsbIncident, t: Translate) {
  const { kind, dialect, number: code } = info
  if (code != null && Number.isInteger(code) && (dialect === 'esp32' || dialect === 'grbl')) {
    if (kind === 'alarm') {
      if (code >= 1 && code <= 9) return t('grblAlarm.' + code)
      // Some GRBL forks reuse 10. Identify the exact S30 build before assigning a meaning.
      if (dialect === 'esp32' && code === 10) return t('espAlarm.10')
    }
    if (kind === 'error') {
      if (dialect === 'esp32' && [18, 38, 39, 80, 81, 120, 130].includes(code))
        return t('espError.' + code)
      if ((code >= 1 && code <= 17) || (code >= 20 && code <= 38)) return t('grblError.' + code)
    }
  }
  return t('incidentUnknown')
}

export function faultText(
  fault: string,
  usb: Pick<UsbStatus, 'uncertain' | 'readback'> | undefined | null,
  t: Translate,
) {
  const failed = fault === 'badFrame' ? readback(usb?.readback) : undefined
  const cause = failed
    ? t('usbReadFailed') + ' · ' + t('usbQuery.' + failed.stage) + '.'
    : t(fault === 'timeout' && usb?.uncertain ? 'usbTimeoutCause' : 'error.' + fault)
  return usb?.uncertain ? cause + ' ' + t('usbUncertain') : cause
}
