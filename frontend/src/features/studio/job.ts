import { api, ApiError, post } from '../../api/http'
import type { Asset, Job, Preview } from '../../api/types'
import { prepareJob } from '../preparation'
import type { Stamp } from '../usb/review'
import type { CutStep } from './CutSequence'
import { stockLabel, projectStock } from './materials'
import type { Design } from './model'

export type SavedSource = { id: string; revision: number }

export type StudioReport = Preview & {
  cutSequence?: CutStep[]
  review: Stamp & { design: string; program: string }
}

export function defaultMaterial(project: Design, language: string) {
  const stock = projectStock(project)
  return stock.length === 1 ? Array.from(stockLabel(stock[0], language)).slice(0, 100).join('') : ''
}

export async function inspectDesign(project: Design, origin: Stamp, signal?: AbortSignal) {
  const report = await api<StudioReport>('/studio/preview', 'POST', project, signal)
  if (origin.instance !== report.review.instance || origin.epoch !== report.review.epoch) {
    throw new ApiError('changedState')
  }
  return report
}

export async function saveProgram(
  project: Design,
  material: string,
  preview: StudioReport,
  reuse: boolean,
  saved?: SavedSource,
) {
  const { review } = preview
  const result = await post<{ file: Asset; preview: StudioReport }>('/studio/generate', {
    project,
    material,
    review,
    reuse,
    saved,
  })
  const next = result.preview.review
  if (
    result.file.hash !== review.program ||
    next.program !== review.program ||
    next.design !== review.design ||
    next.instance !== review.instance ||
    next.epoch !== review.epoch
  ) {
    throw new ApiError('conflict')
  }
  return result
}

export async function queueProgram(asset: Asset, preview: StudioReport, reuse: boolean) {
  if (asset.hash !== preview.review.program) throw new ApiError('conflict')
  const { epoch, instance } = preview.review
  const job = await post<Job>('/jobs', {
    file: asset.id,
    preview: { epoch, instance, revision: asset.revision },
    reuse,
  })
  if (job.file_id !== asset.id || job.hash !== asset.hash) throw new ApiError('conflict')
  return job
}

// A direct review uses the exact same compiler, archive and machine preflight
// as the longer export dialog. This path cannot send a motion command.
export async function prepareDesign(
  project: Design,
  language: string,
  origin: Stamp,
  current: () => boolean,
  saved?: SavedSource,
) {
  const preview = await inspectDesign(project, origin)
  if (!current()) return
  const { file } = await saveProgram(
    project,
    defaultMaterial(project, language),
    preview,
    true,
    saved,
  )
  if (!current()) return
  const job = await queueProgram(file, preview, true)
  if (!current()) return
  return prepareJob(job, origin, preview)
}
