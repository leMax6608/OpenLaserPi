import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'
import type { StudioMemory } from '../features/studio/drafts'
import type { ReviewWindow } from '../features/useReviewWindow'
import type { Preparation } from '../features/preparation'
import type { User, Snapshot } from '../api/types'
export type JobFilters = {
  text: string
  filter: string
  page: number
  from?: string
  until?: string
  profileId?: string
}
export type ReviewSummary = {
  id: string
  hash: string
  epoch: number
  instance: string
  expires: number
  travel: boolean
}
export interface AppContextValue {
  reviewSummary?: ReviewSummary
  setReviewSummary: (next?: ReviewSummary) => void
  jobFilters: JobFilters | undefined
  setJobFilters: (next?: JobFilters) => void
  path: string
  user: User
  setUser: (v: User) => void
  status: Snapshot
  online: boolean
  commands?: ReactNode
  admin: boolean
  canOperate: boolean
  refresh: () => Promise<void>
  logout: () => void
  chooseLaser: () => void
  action: (work: () => Promise<unknown>, message?: string) => Promise<boolean>
  control: (action: string, extra?: Record<string, unknown>, scope?: ReviewWindow) => void
  notify: (text: string, error?: boolean) => void
  dismissSuccess?: () => void
  studio: StudioMemory
  protectDrawing: (unsafe: boolean) => void
  unsafeDrawing: boolean
  savedProject: (id: string) => boolean
  prepared?: Preparation
  navigate: (to: string, preparation?: Preparation) => void
}
export const AppContext = createContext<AppContextValue | null>(null)
export function useApp() {
  const value = useContext(AppContext)
  if (!value) throw new Error('Missing app context')
  return value
}
