import { useState, type DragEvent } from 'react'
import { post, ApiError } from '../api/http'
import type { Asset } from '../api/types'

export const designTypes = '.svg,.dxf,.bmp,.png,.jpg,.jpeg'
export const programTypes = '.gc,.gcode,.nc'
export const libraryTypes = programTypes + ',' + designTypes
export function isProgram(name: string) {
  return /\.(?:gc|nc|gcode)$/i.test(name)
}

export async function uploadFile(file: File, folder = '') {
  const data = new FormData()
  data.append('file', file)
  data.append('folder', folder)
  return post<Asset>('/files?collision=keep', data)
}

export function libraryRoute(file: Pick<Asset, 'kind' | 'id'>) {
  if (!/^[a-f0-9]{32}$/.test(file.id)) throw new ApiError('invalid')
  if (file.kind === 'gcode') return 'files/' + file.id
  if (file.kind === 'design') return 'workspace/asset/' + file.id
  throw new ApiError('format')
}

export function hasFiles(e: DragEvent) {
  return e.dataTransfer.types.includes('Files')
}
export function useFileDrop(allow: boolean, receive: (files: File[]) => void) {
  const [over, set] = useState(false)
  const handlers = {
    onDragOver(e: DragEvent) {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = allow ? 'copy' : 'none'
      set(allow)
    },
    onDragLeave(e: DragEvent) {
      if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
        set(false)
    },
    onDrop(e: DragEvent) {
      if (!hasFiles(e)) return
      e.preventDefault()
      set(false)
      if (!allow || document.querySelector('dialog[open]')) return
      const files = Array.from(e.dataTransfer.files)
      if (files.length) receive(files)
    },
  }
  return { over: allow && over, handlers }
}
