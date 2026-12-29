import type { Machine } from '../../api/types'
import { batchIssue } from '../openFile'

// Transfer browser file handles between views once. The server never
// receives a source PDF. A page refresh has no import to replay.
export type Intake = {
  path: string
  instance: string
  profile: string
  revision: number
  files: File[]
}

export function acceptsIntake(request: Intake, path: string, instance: string, machine: Machine) {
  if (
    request.path !== path ||
    request.instance !== instance ||
    request.profile !== machine.profileId ||
    request.revision !== machine.revision ||
    machine.job
  )
    return false
  if (request.files.length === 1) return /\.pdf$/i.test(request.files[0].name)
  return !batchIssue(request.files)
}
