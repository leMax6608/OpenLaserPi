import { post, ApiError } from '../api/http'
import type { Job, Proof, Preview } from '../api/types'
import type { Stamp } from './usb/review'

export type Checked = Proof & Stamp
export interface Preparation {
  id: string
  hash: string
  fromStudio?: boolean
  proof?: Checked
  error?: unknown
}

export function workpieceBounds(report: Preview) {
  return report.frameBounds ?? report.markBounds ?? report.bounds
}

export async function inspectJob(id: string, origin: Stamp): Promise<Checked> {
  const proof = await post<Proof>('/jobs/' + id + '/preflight', origin)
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
    return { id, hash, proof }
  } catch (error) {
    return { id, hash, error }
  }
}
