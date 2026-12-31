import { useState, useEffect, useEffectEvent } from 'react'
import { api, ApiError } from '../../api/http'
import { useApp } from '../../components/context'
import { needsProfile } from './survey'
import { usePortWatch } from './usePortWatch'

export interface SetupInfo {
  panelAvailable?: boolean
  panelIssue?: string | null
  prepared?: {
    panel?: boolean
    ticket: string
    limits: [[number, number], [number, number]] | null
    expires: number
  }
  generation: string | null
  portState: 'unselected' | 'missing' | 'ambiguous' | 'unsupported' | 'detected' | null
  alternatives: { found: number; ports: { path: string; description: string }[] } | null
  stage: 'motion' | 'laser' | null
  issue: string | null
  method: 'key' | 'gpio' | 'panel' | null
  custom: boolean
  installation: string | null
  motion: {
    minX: number
    minY: number
    key: string | null
    pins: Record<string, string | number | null> | null
  } | null
  tested: boolean
  keys: { id: string; name: string; event: string }[]
  profileId: string
  epoch: number
  instance: string
}

export function needsKey(config?: SetupInfo) {
  return (
    config?.method === 'key' && (config.issue === 'keyAccess' || config.issue === 'keyUnavailable')
  )
}

// The visible setup can wait for an input to appear. This loop cannot
// select a device, authorize a proposal or start a connection.
export function useInputCheck(
  active: boolean,
  update: (info: SetupInfo) => void,
  error: (e: unknown) => void,
) {
  const {
    status: { instance, machine: m },
  } = useApp()
  const receive = useEffectEvent(update)
  const report = useEffectEvent(error)
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number
    let pending = false
    async function checkInput() {
      if (pending || signal.aborted) return
      clearTimeout(timer)
      if (!document.hidden && !document.querySelector('dialog[open]')) {
        pending = true
        try {
          const info = await api<SetupInfo>(
            '/machine/usb/configuration',
            'GET',
            undefined,
            AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          )
          if (signal.aborted) return
          if (
            info.instance !== instance ||
            info.epoch !== m.epoch ||
            info.profileId !== m.profileId
          )
            throw new ApiError('changedState', 409)
          receive(info)
        } catch (error) {
          if (!signal.aborted) report(error)
          return
        } finally {
          pending = false
        }
      }
      timer = window.setTimeout(checkInput, 6000)
    }
    const visible = () => {
      if (!document.hidden) void checkInput()
    }
    document.addEventListener('visibilitychange', visible)
    timer = window.setTimeout(checkInput, 4500)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [active, m.profileId, m.epoch, instance])
}

// This hook only enumerates devices. No endpoint here opens the serial port.
export function useUsbSetup(suspended = false, overview = false) {
  const {
    status: { machine: m, instance },
    online,
    admin,
    canOperate,
  } = useApp()
  const usb = m.usb
  const enabled = !!(usb?.enabled && m.profile.protocol === 'grbl')
  const active = !!usb?.active
  const incomplete = needsProfile(m.profile)
  const check = online && canOperate && enabled && !active && !m.fault && m.state === 'disconnected'
  const [result, display] = useState<SetupInfo>()
  const [loading, scan] = useState(false)
  const config =
    check &&
    result?.instance === instance &&
    result.epoch === m.epoch &&
    result.profileId === m.profileId
      ? result
      : undefined
  const [request, refresh] = useState(0)
  const [failure, fail] = useState<unknown>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    display(undefined)
    fail(undefined)
    scan(check)
    if (!check) return
    void api<SetupInfo>('/machine/usb/configuration', 'GET', undefined, signal)
      .then((state) => {
        if (signal.aborted) return
        if (
          state.instance !== instance ||
          state.epoch !== m.epoch ||
          state.profileId !== m.profileId
        )
          throw new ApiError('changedState', 409)
        display(state)
      })
      .catch((error: unknown) => {
        if (!signal.aborted) fail(error)
      })
      .finally(() => {
        if (!signal.aborted) scan(false)
      })
    return () => controller.abort()
  }, [check, m.profileId, m.epoch, instance, request])
  // An input arriving after boot or a local ACL renewal never changes
  // the serial inventory. Follow only the unresolved, installed input.
  const followKey = needsKey(config) && !suspended && !m.inspection && !loading
  useInputCheck(followKey, display, (error) => {
    display(undefined)
    fail(error)
  })
  usePortWatch(
    check &&
      !followKey &&
      admin &&
      !suspended &&
      !loading &&
      !m.inspection &&
      !!config?.generation &&
      (!incomplete || !!config.stage || overview || config.portState === 'detected'),
    (list) => {
      if (config?.generation !== list.generation) refresh((n) => n + 1)
    },
    (error) => {
      display(undefined)
      fail(error)
    },
  )

  return {
    config,
    loading,
    failure,
    check,
    incomplete,
    enabled,
    active,
    display,
    reload: () => refresh((n) => n + 1),
  }
}
