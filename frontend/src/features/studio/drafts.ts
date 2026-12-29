import type { RefObject } from 'react'
import type { Entry } from '../../api/types'
import type { PendingDrawing } from './vectorLayers'
import type { ArtworkClip } from './clipboard'
import type { Intake } from './intake'
import { id, type Design, type Point, withinProjectLimits } from './model'

// Shared immutable design references keep the 40-step history bounded.
// Selection is local UI state and never goes into a project or a job.
export interface EditStep {
  project: Design
  active: string
  selected: string[]
  tab: string
}

export interface PenDraft {
  layer: string
  points: Point[]
  clean: boolean
}

export interface EditorInitial {
  pen?: PenDraft
  project: Design
  row?: Entry<Design>
  dirty: boolean
  volatile?: boolean
  drawing?: PendingDrawing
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
  clipboard: RefObject<ArtworkClip | null>
  entering: RefObject<Intake | null>
  path: string
  remember: (path: string) => void
  last: RefObject<(EditorInitial & { stored: string; instance: string }) | null>
}

type Draft = {
  contentHash?: string
  pen?: PenDraft
  project: Design
  revision?: number
  updated?: number
}
export type LocalInfo = {
  volatile?: boolean
  name: string
  path: string
  stored: string
  updated?: number
  count: number
  penPoints?: number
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
// Verify the actual project, not just the presence of a storage key. A
// quota error can leave the preceding version in the same slot.
export function assertStored(storage: Storage, stored: string, project: Design, pen?: PenDraft) {
  const saved = readDraft(storage, stored)
  if (
    !saved ||
    JSON.stringify(saved.project) !== JSON.stringify(project) ||
    JSON.stringify(saved.pen) !== JSON.stringify(pen)
  )
    throw new Error('Unsaved drawing')
}

// Verify the backup at the point of leaving. Another operation can clear
// storage after the editor successfully wrote it.
export function needsSave(last: StudioMemory['last']['current']) {
  if (!last?.dirty) return false
  if (last.volatile) return true
  try {
    assertStored(sessionStorage, last.stored, last.project, last.pen)
    return false
  } catch {
    return true
  }
}

// A library shortcut creates its own local drawing. Do not evict an older
// memory-only edit if storage was disabled or the tab ran out of space.
export function beginDraft(
  storage: Storage,
  memory: StudioMemory,
  user: string,
  instance: string,
  project: Design,
) {
  const token = id()
  const stored = localKey(user, 'new', token)
  const previous = memory.last.current
  if (previous?.dirty) assertStored(storage, previous.stored, previous.project, previous.pen)
  if (storage.getItem(stored) !== null || previous?.stored === stored)
    throw new Error('Duplicate draft')
  storage.setItem(stored, JSON.stringify({ project, updated: Date.now() / 1000 }))
  memory.last.current = { instance, stored, project, dirty: true }
  return 'workspace/new/' + token
}

function draftPath(suffix: string) {
  if (suffix === 'new' || /^[a-zA-Z0-9_-]+$/.test(suffix)) return 'workspace/' + suffix
  if (/^asset\.[0-9a-f]{32}$/.test(suffix) || /^new\.[0-9a-f]{16}$/.test(suffix))
    return 'workspace/' + suffix.replace('.', '/')
}

// A session can expire while the browser is unable to write a tab backup.
// Keep the minimum needed to recover an edit, without selection, clipboard,
// undo history, pending imports or session-specific approvals.
export function parkDrawing(
  last: StudioMemory['last']['current'],
): StudioMemory['last']['current'] {
  if (!last || !needsSave(last)) return null
  const { stored, instance, project, row, pen, outdated } = last
  return { stored, instance, project, row, pen, outdated, dirty: true, volatile: true }
}

export function recoveryPath(user: string, last: StudioMemory['last']['current']) {
  const start = prefix(user)
  if (last?.dirty && last.stored.startsWith(start))
    return draftPath(last.stored.slice(start.length))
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
    (draft.contentHash !== undefined &&
      (typeof draft.contentHash !== 'string' || !/^[a-f0-9]{64}$/.test(draft.contentHash))) ||
    typeof p.name !== 'string' ||
    !Array.isArray(p.layers) ||
    !p.layers.length ||
    p.layers.length > 64 ||
    !Array.isArray(p.objects) ||
    !Array.isArray(p.guides) ||
    p.guides.some((g) => !g || !Number.isFinite(g.position)) ||
    !Number.isFinite(p.grid) ||
    p.grid <= 0 ||
    p.layers.some(
      (l) => !l?.id || !l.cut || !l.engrave || !['cut', 'engrave'].includes(l.process),
    ) ||
    p.objects.some(
      (o) =>
        !o?.id ||
        !p.layers.some((l) => l.id === o.layer) ||
        !Array.isArray(o.paths) ||
        o.paths.some(
          (path) =>
            !Array.isArray(path) ||
            path.some(
              (point) =>
                !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite),
            ),
        ) ||
        (o.kind === 'image' && typeof o.image?.pixels !== 'string'),
    ) ||
    (draft.pen !== undefined &&
      (!draft.pen ||
        typeof draft.pen.clean !== 'boolean' ||
        !p.layers.some((l) => l.id === draft.pen?.layer) ||
        !Array.isArray(draft.pen.points) ||
        !draft.pen.points.length ||
        draft.pen.points.length > 5000 ||
        draft.pen.points.some(
          (point) =>
            !Array.isArray(point) ||
            point.length !== 2 ||
            !point.every((value) => Number.isFinite(value) && Math.abs(value) <= 10000),
        ))) ||
    !withinProjectLimits(p)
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
        penPoints: draft.pen?.points.length,
        updated: draft.updated,
      })
    } catch {
      continue
    }
  }
  return result.sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
}

// The open editor can be newer than the tab backup (quota, blocked storage,
// or eviction). Keep it first and never offer the older copy as another draft.
export function draftShelf(user: string, last: StudioMemory['last']['current']) {
  let items: LocalInfo[] = []
  let blocked = false
  try {
    items = localDrafts(sessionStorage, user)
  } catch {
    blocked = true
  }
  const path = recoveryPath(user, last)
  if (last && path) {
    const match = items.find((item) => item.stored === last.stored)
    const volatile = !!last.volatile || !match
    items = [
      {
        name: last.project.name,
        path,
        stored: last.stored,
        count: last.project.objects.length,
        penPoints: last.pen?.points.length,
        updated: volatile ? undefined : match?.updated,
        volatile,
      },
      ...items.filter((item) => item.stored !== last.stored),
    ]
  }
  return { items, blocked }
}
