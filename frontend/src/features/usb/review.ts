import type { Machine } from '../../api/types'
import type { Target } from '../machine/travel'
import { post } from '../../api/http'

export type Stamp = { instance: string; epoch: number }
type Confirmation = { token: string; action: string; requestId: string; emitting: boolean }
export type Review = Confirmation &
  Stamp & {
    title: string
    axis?: string
    delta?: number
    speed?: number
    target?: Target
    enabled?: boolean
    job?: string
    approval?: string
  }

export const machineMode = (m: Machine) =>
  m.simulation
    ? 'simulation'
    : m.usb?.enabled && m.profile.protocol === 'grbl'
      ? 'usbMode'
      : 'diagnostics'
export const readyForWork = (m: Machine) =>
  m.connected &&
  m.state === 'idle' &&
  (m.simulation || !!(m.usb?.active && m.position && !m.air && !m.usb.uncertain))

export async function plan(
  action: string,
  options: Record<string, unknown>,
  stamp: Stamp,
): Promise<Review> {
  const { axis, delta, speed, enabled, job, approval, name, target } = options
  const args = {
    target: action === 'moveTo' || action === 'dryFrame' ? (target as Target) : undefined,
    axis: typeof axis === 'string' ? axis : undefined,
    delta: typeof delta === 'number' ? delta : undefined,
    speed: typeof speed === 'number' ? speed : undefined,
    enabled: typeof enabled === 'boolean' ? enabled : undefined,
    job: typeof job === 'string' ? job : undefined,
    approval: typeof approval === 'string' ? approval : undefined,
  }
  const receipt = await post<Confirmation>('/machine/usb/plan', { action, ...stamp, ...args })
  return { ...stamp, ...args, ...receipt, title: typeof name === 'string' ? name : '' }
}

export function execute(r: Review) {
  const checks = { present: true, protections: true }
  return r.job
    ? post('/jobs/' + r.job + '/' + r.action, {
        ...checks,
        localToken: r.token,
        approval: r.approval,
      })
    : post('/machine/usb/execute', {
        ...checks,
        token: r.token,
        instance: r.instance,
        epoch: r.epoch,
      })
}
