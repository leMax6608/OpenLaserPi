export type Language = 'en' | 'de'
export type Theme = 'light' | 'dark' | 'system'
export type Role = 'admin' | 'operator' | 'monitor'
export interface User {
  passwordless?: boolean
  nameOnly?: boolean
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
  contentHash?: string
  id: string
  kind: string
  name: string
  data: T
  revision: number
  updated: number
  owner: string
  builtin?: boolean
}
export interface LabelHint {
  manufacturer: string
  model: string
  watts: number
}
export interface Setup {
  labelHints?: LabelHint[]
  ready: boolean
  codeRequired?: boolean
  profiles?: Entry<Profile>[]
  diagnostics?: boolean
}
export interface Run {
  frameRef?: string
  kind: string
  id: string
  name: string
  total: number
  sent: number
  accepted: number
  executed: number
  elapsed: number
  progress: number
  draining: boolean
  eta: number
}
export interface Observation {
  id: string
  age: number | null
  samples: number
  stopping: boolean
  units: 'mm' | 'in' | null
  status: {
    state: 'Idle'
    machine: number[] | null
    work: number[] | null
    offset: number[] | null
    feed: number
    spindle: number
  } | null
}
export interface UsbIncident {
  at: number
  phase: string
  dialect: 'grbl' | 'esp32' | 'unknown'
  kind: 'alarm' | 'error' | null
  number: number | null
  line: number | null
  sent: number
  accepted: number
  executed: number
}

export interface UsbStatus {
  readback?: unknown
  settingIssues?: unknown
  controllerCheck?: unknown
  incident: UsbIncident | null
  owned: boolean
  sessionSeconds: number | null
  sampleMs: number | null
  steps: [number, number] | null
  reviewMs: number
  panelReady?: boolean
  confirmationMs: number
  enabled: boolean
  active: boolean
  stage: 'motion' | 'laser' | null
  method: 'key' | 'gpio' | 'panel' | null
  reference: 'home' | 'fixture' | null
  phase: string | null
  controller: string | null
  raw: number[] | null
  levels: Record<
    'protection' | 'enable' | 'isolated' | 'armed' | 'confirm' | 'datum',
    boolean
  > | null
  request: string | null
  requestId: string | null
  confirmed: boolean
  uncertain: boolean
  resume: boolean
  feedLimit: number | null
}
export interface Machine {
  monitor?: {
    id: string
    stopping: boolean
    samples: number
    age?: number
    state?: 'Idle' | 'Alarm'
    owner?: boolean
    recent?: boolean
    enrolled?: boolean
    homingLock?: boolean
    checks?: ('bluetooth' | 'radio' | 'pwm' | 'homing' | 'settings')[]
    units?: 'mm' | 'in'
    firmware?: string
    machine?: number[]
    work?: number[] | null
    feed?: number
    spindle?: number
  }
  monitorError?: { code: string; usb?: unknown }
  completedFrame?: string | null
  profileBuiltin?: boolean
  profileDigest: string
  usb?: UsbStatus
  state: string
  profile: Profile
  profileId: string
  revision: number
  simulation: boolean
  epoch: number
  inspection: boolean
  observation: Observation | null
  fault: string | null
  connected: boolean
  position: number[] | null
  offset: number[] | null
  work: number[] | null
  feed: number | null
  angularFeed: number | null
  pwm: number | null
  air: boolean | null
  job: Run | null
  rate: number | null
}
export interface Host {
  webBuild?: string
  nativeBuild?: string
  cpu?: number | null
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
  instance: string
  sequence: number
  catalogRevision: number
  materialsRevision?: number
  profilesRevision?: number
  camerasRevision?: number
  degraded?: Array<'plugins' | 'camera' | 'mqtt'>
  tools?: Array<{
    id: string
    kind: string
    name: Record<Language, string>
    metric: string
    threshold: number
  }>
  notices?: Array<{
    plugin: string
    name: Record<Language, string>
    event: { state: string; id: string }
  }>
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
export interface Asset {
  id: string
  name: string
  folder: string
  kind: 'gcode' | 'design'
  hash: string
  size: number
  created: number
  used: number | null
  revision: number
}
export interface Library {
  total: number
  limit: number
  offset: number
  files: Asset[]
  folders: string[]
  usage: number
  quota: number
  maxFile: number
  uploadReserve?: number
}
export type Bounds = [number, number, number, number]
export type Segment = [number, number, number, number, number, number, number, number]
export interface Program {
  header: {
    name: 'LightBurn'
    version: string
    origin: 'unknown' | 'current' | 'absolute' | 'user'
    bounds: Bounds | null
  } | null
  distance: 'absolute' | 'relative' | 'mixed'
  units: 'mm' | 'inch' | 'mixed'
  startDependent: boolean
  modes: number[]
  air: boolean
  markFeed: [number, number] | null
  markS: [number, number] | null
}
export interface ExportReview {
  sValueMax: number | null
  placement: { profile: string; revision: number; position: number[]; offset: number[] } | null
}
// Kept parallel to segments for compatibility with the v1 coordinate array.
export type PathTrace = [
  source: number,
  seconds: number,
  effectiveS: number,
  spindle: number,
  motion: number,
  air: boolean,
  part: number,
  parts: number,
]
export interface Preview {
  program?: Program
  bounds: Bounds
  frameBounds?: Bounds
  markBounds: Bounds | null
  total: number
  seconds: number
  burn: number
  travel: number
  maxFeed: number
  maxPower: number
  segments: Segment[]
  trace?: PathTrace[]
  segmentCount?: number
  sampled: boolean
  layers: string[]
  offset: number[]
  position: number[]
}
export interface JobSummary {
  id: string
  name: string
  material: string
  hash: string
  frameBounds: Bounds
  maxPower: number
  ceiling: number
  seconds: number | null
}

export interface Job {
  reused?: boolean
  id: string
  name: string
  file_id: string
  hash: string
  created: number
  state: string
  started: number | null
  finished: number | null
  duration: number
  accepted: number
  sent: number
  executed: number
  total: number
  error: string | null
  estimate: number | null
}
export interface JobDetails extends Job {
  currentFile?: { name: string; revision: number } | null
  currentProject?: { id: string; name: string; revision: number } | null
  design_hash: string | null
  profile: { id: string; revision: number; data: Profile }
  metadata: {
    material: string
    project: string
    size: number
    repeat?: string
    position?: number[]
    offset?: number[]
    incident?: UsbIncident
    simulationRate?: number | null
    review?: ExportReview
    fileRevision?: number
    source: Record<string, unknown> & { projectRevision?: number }
  }
}
export interface JobsList {
  items: Job[]
  stats: {
    history: number
    total: number
    completed: number
    failed: number
    queued: number
    duration: number
  }
}
export interface Proof {
  frameRef?: string
  canRecheck?: boolean
  approval: string
  expires: number
  preview: Preview
}
