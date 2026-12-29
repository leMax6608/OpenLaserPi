import type { Machine } from '../../api/types'

// These hints mirror UI availability only. The scheduler checks the current
// session, pose, epoch and hardware permissions again on every request.
export function manualAccess(m: Machine, online: boolean, canOperate: boolean) {
  function issue() {
    if (!canOperate) return 'readOnly'
    if (!online) return 'offline'
    if (m.usb?.uncertain) return 'uncertain'
    if (m.fault || m.state === 'alarm' || m.state === 'fault') return 'manualFault'
    if (!m.connected) return 'needIdle'
    if (!m.simulation && !m.usb?.active) return 'usbPrepare'
    if (!m.simulation && !m.usb?.owned) return 'error.usbOwner'
    if (m.state === 'unreferenced') return 'usbPrepare'
    if (m.state === 'paused') return 'manualPaused'
    if (m.job || m.state !== 'idle') return 'studioNeedsIdle'
    if (!m.position || !m.work || !m.offset) return 'error.changedState'
    return null
  }
  const reason = issue()
  const airOn = !m.simulation && m.air
  return {
    free: !reason,
    idle: !reason && !airOn,
    reason: reason ?? (airOn ? 'error.airActive' : null),
  }
}
