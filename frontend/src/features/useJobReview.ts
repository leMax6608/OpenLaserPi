import { useEffect, useRef, useState } from 'react'
import { ApiError, post } from '../api/http'
import type { Job } from '../api/types'
import { useApp } from '../components/context'
import { inspectJob, type Preparation } from './preparation'
import { readyForWork } from './usb/review'

export function canRepeat(job: Pick<Job, 'state'>) {
  return ['completed', 'aborted', 'failed', 'interrupted'].includes(job.state)
}

// A repeat is always an independent queue record. Retain its ID on a failed
// preflight, and abandon navigation if the operator left this page meanwhile.
export function useJobReview() {
  const {
    action,
    canOperate,
    navigate,
    online,
    status: { machine, instance },
  } = useApp()
  const [pending, setPending] = useState<string>()
  const lock = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const ready =
    online && canOperate && readyForWork(machine) && (machine.simulation || !!machine.usb?.owned)

  function prepare(original: Pick<Job, 'id' | 'hash' | 'state'>, check = true) {
    if (!online || !canOperate || lock.current || (check && !ready)) return
    const queued = original.state === 'queued'
    if (queued ? !check : !canRepeat(original)) return
    const origin = { instance, epoch: machine.epoch }
    lock.current = true
    setPending(original.id)
    void action(async () => {
      const job = queued
        ? original
        : await post<Job>('/jobs/' + original.id + '/repeat', check ? origin : undefined)
      if (!mounted.current) return
      const result: Preparation = { id: job.id, hash: original.hash }
      if (job.hash !== original.hash) throw new ApiError('conflict')
      if (check) {
        try {
          result.proof = await inspectJob(job.id, origin)
        } catch (error) {
          result.error = error
        }
      }
      if (mounted.current) navigate('jobs/' + job.id, check ? result : undefined)
    }).finally(() => {
      lock.current = false
      if (mounted.current) setPending(undefined)
    })
  }
  return { prepare, pending, ready }
}
