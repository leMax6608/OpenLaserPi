import { api, ApiError, loadJson, post } from '../api/http'
import type { Entry } from '../api/types'
import type { Design, Summary } from './studio/model'
import { searchKey } from '../utils/search'
import { copiedName } from './studio/projectList'

export function projectFile(name: string) {
  return /\.json$/i.test(name)
}

// JSON is also used for profiles and settings. Reject unrelated documents
// before sending them. The server still validates the entire project.
export async function readProject(file: File) {
  let design: Design
  try {
    design = await loadJson<Design>(file)
  } catch (e) {
    if (e instanceof ApiError && e.code === 'tooLarge') throw e
    throw new ApiError('projectFile')
  }
  if (
    !projectFile(file.name) ||
    design?.version !== 1 ||
    typeof design.name !== 'string' ||
    typeof design.machineId !== 'string' ||
    !Array.isArray(design.layers) ||
    !Array.isArray(design.objects)
  )
    throw new ApiError('projectFile')
  return design
}

export async function importProject(file: File, stillOpen: () => boolean = () => true) {
  const design = await readProject(file)
  if (!stillOpen()) return
  const rows = await api<Summary[]>('/projects')
  if (!stillOpen()) return
  const name = design.name.trim()
  const duplicate = rows.some((row) => searchKey(row.name) === searchKey(name))
  try {
    // Imports never update a previous ID or change the selected machine.
    const result = await post<Entry<Design>>(
      '/projects',
      duplicate ? { ...design, name: copiedName(name, rows) } : design,
    )
    if (!/^[a-f0-9]{32}$/.test(result.id)) throw new ApiError('invalid')
    return 'workspace/' + result.id
  } catch (e) {
    if (e instanceof ApiError && (e.status === 422 || e.code === 'invalid'))
      throw new ApiError('projectFile')
    throw e
  }
}
