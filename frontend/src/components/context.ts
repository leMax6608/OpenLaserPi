import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'
import type { User, Snapshot } from '../api/types'
export interface AppContextValue {
  user: User
  setUser: (v: User) => void
  status: Snapshot
  online: boolean
  commands?: ReactNode
  admin: boolean
  canOperate: boolean
  refresh: () => Promise<void>
  logout: () => void
  action: (work: () => Promise<unknown>, message?: string) => Promise<boolean>
  control: (action: string, extra?: Record<string, unknown>) => void
  notify: (text: string, error?: boolean) => void
  dismissSuccess?: () => void
  navigate: (to: string) => void
}
export const AppContext = createContext<AppContextValue | null>(null)
export function useApp() {
  const value = useContext(AppContext)
  if (!value) throw new Error('Missing app context')
  return value
}
