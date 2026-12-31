import { useEffect, useState } from 'react'
import { useApp } from '../../components/context'
import { api, ApiError, request } from '../../api/http'
export type Corner = [number, number]
export type Kind = 'chart' | 'usb' | 'pi' | 'network'
export interface CameraConfig {
  version: 1
  name: string
  enabled: boolean
  provider: Kind
  source: string
  width: number
  height: number
  fps: number
  rotation: number
  lens: number
  dashboard: boolean
  snapshots: boolean
  interval: number
  calibration: { corners: Corner[]; inputSize?: [number, number] | null } | null
}
export interface Camera {
  id: string
  name: string
  revision: number
  provider: Kind
  enabled: boolean
  fps: number
  dashboard: boolean
  available: boolean
  error?: string
  timestamp: number | null
  staleAfter: number
  calibrated: boolean
  sizeMismatch?: boolean
  profile: string
  profileRevision: number
  recording: boolean
  config?: CameraConfig
}
export interface Capture {
  id: string
  camera: string
  job: string
  created: number
  kind: string
  size: number
  hash: string
}
export const cameraConfig: CameraConfig = {
  version: 1,
  name: '',
  provider: 'chart',
  source: '',
  enabled: false,
  width: 640,
  height: 480,
  fps: 1,
  rotation: 0,
  lens: 0,
  dashboard: false,
  snapshots: false,
  interval: 0,
  calibration: null,
}

export function cameraId(c: Camera) {
  return c.id + '@' + c.revision
}

export function useCameras() {
  const {
    status: { instance, camerasRevision },
    online,
    action,
  } = useApp()
  const generation = instance + '@' + camerasRevision
  const [sources, show] = useState<{ rows: Camera[]; generation: string }>()
  useEffect(() => {
    let alive = true
    if (online)
      void action(async () => {
        const rows = await api<Camera[]>('/cameras')
        if (alive) show({ rows, generation })
      })
    return () => {
      alive = false
    }
  }, [generation, online, action])
  return online && sources?.generation === generation ? sources.rows : []
}
interface Picture {
  capturedAt: number
  src: string
  time: number
  source: string
}
export function useFrame(cam: Camera | undefined, overlay = false, enabled = true) {
  const [picture, set] = useState<Picture>()
  const [error, fail] = useState('')
  const key = cam?.id,
    fps = cam?.fps ?? 1,
    age = cam?.staleAfter ?? 8,
    active = enabled && cam?.enabled,
    revision = cam?.revision,
    identity = key + '@' + revision + '/' + overlay
  useEffect(() => {
    let disposed = false,
      url = '',
      timer = 0,
      stale = 0,
      ctrl: AbortController | undefined
    const reset = () => {
      if (url) URL.revokeObjectURL(url)
      url = ''
      set(undefined)
    }
    async function refresh() {
      if (disposed || !active || !key || document.hidden) return
      const started = performance.now()
      ctrl = new AbortController()
      const controller = ctrl
      const timed = window.setTimeout(() => controller.abort(), Math.max(8000, age * 1000))
      let delay = 1000 / fps
      try {
        const response = await request(
          '/cameras/' + key + '/frame?overlay=' + overlay + '&revision=' + revision,
          'GET',
          undefined,
          controller.signal,
        )
        const blob = await response.blob()
        if (disposed || document.hidden || controller.signal.aborted) return
        const frameTime = Number(response.headers.get('X-OpenLaserPi-Frame'))
        const elapsed = Math.max(
          Number(response.headers.get('X-OpenLaserPi-Age')),
          performance.now() - started,
        )
        const remaining = age * 1000 - elapsed
        if (
          Number(response.headers.get('X-OpenLaserPi-Revision')) !== revision ||
          !Number.isFinite(remaining) ||
          remaining <= 0 ||
          !(frameTime > 0)
        )
          throw new ApiError('cameraFailed')
        if (url) URL.revokeObjectURL(url)
        url = URL.createObjectURL(blob)
        set({
          src: url,
          time: frameTime,
          capturedAt: performance.now() - elapsed,
          source: identity,
        })
        fail('')
        window.clearTimeout(stale)
        stale = window.setTimeout(() => {
          if (!disposed) {
            reset()
            fail('cameraFailed')
          }
        }, remaining)
      } catch (e) {
        if (!disposed && !document.hidden) {
          reset()
          fail(e instanceof ApiError ? e.code : 'cameraFailed')
          delay = Math.max(3000, delay)
        }
      } finally {
        window.clearTimeout(timed)
        if (!disposed && !document.hidden && controller === ctrl)
          timer = window.setTimeout(
            () => void refresh(),
            Math.max(120, delay - (performance.now() - started)),
          )
      }
    }
    function visibility() {
      ctrl?.abort()
      window.clearTimeout(timer)
      window.clearTimeout(stale)
      reset()
      fail('')
      if (!document.hidden) void refresh()
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      disposed = true
      window.clearTimeout(timer)
      window.clearTimeout(stale)
      ctrl?.abort()
      if (url) URL.revokeObjectURL(url)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [key, fps, age, overlay, active, revision, identity])
  return { picture: picture?.source === identity && active ? picture : undefined, error }
}
