import type { RefObject } from 'react'
import type { Entry } from '../../api/types'
import type { Design } from './model'

// Shared immutable design references keep the 40-step history bounded.
// Selection is local UI state and never goes into a project or a job.
export interface EditStep {
  project: Design
  active: string
  selected: string[]
  tab: string
}

export interface EditorInitial {
  project: Design
  row?: Entry<Design>
  dirty: boolean
  imported?: { id: string; layer: string }
  outdated?: boolean
  focus?: {
    selected: string[]
    active: string
    tab: string
    locked: boolean
    past: EditStep[]
    future: EditStep[]
    saved?: Design
  }
}

// One editor per signed-in shell. Do not retain previews or machine approvals.
export interface StudioMemory {
  path: string
  remember: (path: string) => void
  last: RefObject<(EditorInitial & { stored: string; instance: string }) | null>
}

type Draft = { project: Design; revision?: number; updated?: number }
export type LocalInfo = {
  name: string
  path: string
  stored: string
  updated?: number
  count: number
}

function prefix(user: string) {
  return 'studio.' + user + '.'
}
export function localKey(user: string, key?: string, asset?: string) {
  const part =
    key === 'asset'
      ? 'asset.' + asset
      : key === 'new' && asset && /^[0-9a-f]{16}$/.test(asset)
        ? 'new.' + asset
        : key || 'new'
  return prefix(user) + part
}
function draftPath(suffix: string) {
  if (suffix === 'new' || /^[a-zA-Z0-9_-]+$/.test(suffix)) return 'workspace/' + suffix
  if (/^asset\.[0-9a-f]{32}$/.test(suffix) || /^new\.[0-9a-f]{16}$/.test(suffix))
    return 'workspace/' + suffix.replace('.', '/')
}

// Tab storage can be unavailable or evicted. Store data only, never executable
// markup. A local recovery goes through all normal Studio validations.
export function readDraft(storage: Storage, key: string): Draft | undefined {
  const raw = storage.getItem(key)
  if (!raw) return
  const draft = JSON.parse(raw) as Draft
  const p = draft?.project
  if (
    !p ||
    p.version !== 1 ||
    typeof p.name !== 'string' ||
    !Array.isArray(p.layers) ||
    !p.layers.length ||
    p.layers.length > 64 ||
    !Array.isArray(p.objects)
  )
    throw new Error('draft')
  return draft
}

export function localDrafts(storage: Storage, user: string): LocalInfo[] {
  const result: LocalInfo[] = []
  const start = prefix(user)
  for (let i = 0; i < storage.length; i++) {
    const stored = storage.key(i)
    if (!stored?.startsWith(start)) continue
    const path = draftPath(stored.slice(start.length))
    if (!path) continue
    try {
      const draft = readDraft(storage, stored)
      if (!draft) continue
      result.push({
        stored,
        path,
        name: draft.project.name,
        count: draft.project.objects.length,
        updated: draft.updated,
      })
    } catch {
      continue
    }
  }
  return result.sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
}
