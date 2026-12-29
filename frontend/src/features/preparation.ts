import { api, ApiError } from '../api/http'
import type { Job, Proof, Preview } from '../api/types'
import type { Stamp } from './usb/review'

export type Checked = Proof & Stamp & { afterFrame?: string }
export type FrameTrace = Stamp & { reference: string; hash: string; recheck: boolean }

// Keep only the identity of the contour in this view. Never pass consent,
// hardware confirmation or the spent preflight token along with it.
export function traceFrame(proof: Checked, hash: string): FrameTrace | undefined {
  const { frameRef, instance, epoch, canRecheck } = proof
  if (frameRef) return { reference: frameRef, instance, epoch, hash, recheck: canRecheck === true }
}

export interface Preparation {
  id: string
  hash: string
  reused?: boolean
  fromStudio?: boolean
  frame?: FrameTrace
  proof?: Checked
  error?: unknown
}

export function workpieceBounds(report: Preview) {
  return report.frameBounds ?? report.markBounds ?? report.bounds
}

export async function inspectJob(
  id: string,
  origin: Stamp & { afterFrame?: string },
  signal?: AbortSignal,
): Promise<Checked> {
  const proof = await api<Proof>('/jobs/' + id + '/preflight', 'POST', origin, signal)
  return { ...proof, ...origin }
}

// The queue entry is durable even if the subsequent inspection fails. Continue
// with that entry so a retry never has to regenerate a file or enqueue it twice.
export async function prepareJob(job: Job, origin: Stamp, original: Preview): Promise<Preparation> {
  const { id, hash } = job
  try {
    const proof = await inspectJob(id, origin)
    if (
      !workpieceBounds(proof.preview).every((v, i) => v === workpieceBounds(original)[i]) ||
      !original.position.every((v, i) => v === proof.preview.position[i]) ||
      !original.offset.every((v, i) => v === proof.preview.offset[i]) ||
      original.maxPower !== proof.preview.maxPower ||
      original.total !== proof.preview.total
    )
      throw new ApiError('conflict')
    return { id, hash, proof, reused: job.reused }
  } catch (error) {
    return { id, hash, error, reused: job.reused }
  }
}
