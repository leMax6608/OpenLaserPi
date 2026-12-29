import { useEffect, useState } from 'react'
import type { Job, Machine } from '../api/types'
import { useApp } from '../components/context'
import { inspectJob, type Checked, type FrameTrace } from './preparation'

interface FrameContext {
  instance: string
  machine: Pick<Machine, 'state' | 'epoch' | 'job' | 'completedFrame' | 'connected' | 'fault'>
  job?: Pick<Job, 'state' | 'hash'>
  online: boolean
  ready: boolean
}

export function frameStep(trace: FrameTrace, ctx: FrameContext) {
  const { machine, job, online, ready } = ctx
  if (
    !online ||
    !machine.connected ||
    machine.fault ||
    trace.instance !== ctx.instance ||
    (job && (trace.hash !== job.hash || job.state !== 'queued'))
  )
    return 'discard'

  if (machine.job) {
    return machine.job.kind === 'frame' && machine.job.frameRef === trace.reference
      ? 'running'
      : 'discard'
  }
  if (machine.state !== 'idle') return 'discard'
  // The USB confirmation and the initial job details can take longer than a
  // short frame. They are never themselves evidence of completed travel.
  if (machine.epoch === trace.epoch || !job) return 'waiting'
  if (machine.completedFrame !== trace.reference || !ready) return 'discard'
  return trace.recheck ? 'inspect' : 'manual'
}

export function useFrameReview(
  id: string,
  initial: FrameTrace | undefined,
  job: Job | undefined,
  ready: boolean,
  checked: (result: Checked) => void,
  fail: (error: unknown) => void,
) {
  const {
    online,
    status: { instance, machine },
  } = useApp()
  const [trace, track] = useState(initial)
  const step = trace ? frameStep(trace, { instance, machine, job, online, ready }) : 'none'
  const epoch = machine.epoch

  useEffect(() => {
    if (!trace) return
    const reset = () => track(undefined)
    if (step === 'discard' || document.visibilityState !== 'visible') {
      reset()
      return
    }
    const controller = new AbortController()
    const leave = () => {
      controller.abort()
      reset()
    }
    document.addEventListener('visibilitychange', leave)
    window.addEventListener('pagehide', leave)
    if (step === 'inspect') {
      // Defer past a possible effect teardown. No motion endpoint is reachable
      // from this effect, including on an error, a reload or an abort.
      queueMicrotask(() => {
        if (controller.signal.aborted) return
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
        void inspectJob(id, { instance, epoch, afterFrame: trace.reference }, signal)
          .then((result) => {
            if (!controller.signal.aborted) checked(result)
          })
          .catch((error) => {
            if (!controller.signal.aborted) fail(error)
          })
          .finally(() => {
            if (!controller.signal.aborted) reset()
          })
      })
    }
    return () => {
      controller.abort()
      document.removeEventListener('visibilitychange', leave)
      window.removeEventListener('pagehide', leave)
    }
  }, [trace, step, id, epoch, instance, checked, fail])

  return { track, step }
}
