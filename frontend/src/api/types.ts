export type Language = 'en' | 'de'
export type Theme = 'light' | 'dark' | 'system'
export type Role = 'admin' | 'operator' | 'monitor'
export interface User {
  id: string
  name: string
  role: Role
  language: Language
  theme: Theme
  scope: string
}
export interface Profile {
  version: 1
  name: string
  manufacturer: string
  model: string
  variant: string
  protocol: 'simulator' | 'grbl' | 'grblhal' | 'fluidnc'
  firmware: string
  port: string
  baud: number
  width: number | null
  height: number | null
  maxFeed: number | null
  maxPower: number | null
  watts: number | null
  module: string
  axes: 'XY' | 'XYZ' | 'XYA'
  zTravel: number | null
  origin: string
  xDirection: number
  yDirection: number
  notes: string
  capabilities: Record<
    'homing' | 'limits' | 'air' | 'rotary' | 'door' | 'localEnable' | 'emergencyStop',
    boolean
  >
}
export interface Entry<T> {
  id: string
  kind: string
  name: string
  data: T
  revision: number
  updated: number
  owner: string
  builtin?: boolean
}
export interface Setup {
  ready: boolean
  codeRequired?: boolean
  profiles?: Entry<Profile>[]
  diagnostics?: boolean
}
export interface Run {
  kind: string
  id: string
  name: string
  total: number
  sent: number
  accepted: number
  executed: number
  elapsed: number
  progress: number
  eta: number
}
export interface Machine {
  state: string
  profile: Profile
  profileId: string
  revision: number
  simulation: boolean
  epoch: number
  inspection: boolean
  fault: string | null
  connected: boolean
  position: number[] | null
  offset: number[] | null
  work: number[] | null
  feed: number | null
  pwm: number | null
  air: boolean | null
  job: Run | null
  rate: number | null
}
export interface Host {
  cpu?: number
  memory?: number
  ramTotal?: number
  disk?: number
  free?: number
  temperature?: number | null
  uptime?: number
  version?: string
  lowStorage?: boolean
}
export interface Snapshot {
  machine: Machine
  host: Host
  time: number
}
export interface Token {
  id: string
  name: string
  scope: string
  expires: number
}
export interface Port {
  path: string
  description: string
  device: string
  serial: string
}
