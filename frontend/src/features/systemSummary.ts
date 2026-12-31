import type { Host } from '../api/types'

export interface Diagnostics {
  runtime: {
    platform: string
    architecture: string
    python: string
    sqlite: string
    schema: number
  }
  storage: {
    content: { files: number; projects: number; designs: number }
    usage: number
    quota: number
    database: number
    captures: number
  }
  events: { time: number; event: string; result: string }[]
  managed: boolean
}
export interface Copy {
  verifiedAt?: number
  restoredAt?: number
  archiveCreated?: number
  id: string
  size: number
  created: number
  sha256: string
}

export interface Impact {
  minimum: string | null
  meetsMinimum: boolean | null
  usb: 'unchanged' | 'repeat' | 'review' | null
  protocols: string[] | null
  profiles?: string[]
}

export function versions(host: Host, runtime: Diagnostics['runtime']) {
  return JSON.stringify(
    {
      openlaserpi: host.version ?? null,
      nativeBuild: host.nativeBuild ?? null,
      webBuild: host.webBuild ?? null,
      platform: runtime.platform,
      architecture: runtime.architecture,
      python: runtime.python,
      sqlite: runtime.sqlite,
      schema: runtime.schema,
    },
    null,
    2,
  )
}

export function diagnosticSummary(data: Pick<Diagnostics, 'events'>) {
  const groups = new Map<string, number>()
  const times = data.events.map(({ time, event }) => {
    const category = event.split('.')[0]
    groups.set(category, (groups.get(category) ?? 0) + 1)
    return time
  })
  const content = JSON.stringify(data, null, 2)
  return {
    content,
    size: new TextEncoder().encode(content).length,
    since: times.length ? Math.min(...times) : null,
    until: times.length ? Math.max(...times) : null,
    groups: [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)),
  }
}

export function archived(copy: Copy) {
  return copy.archiveCreated ?? (copy.id.startsWith('i') ? undefined : copy.created)
}

export function lastBackup(copies: Copy[]) {
  // A freshly imported old archive does not constitute a new backup.
  return copies
    .filter((item) => archived(item) !== undefined)
    .sort((a, b) => archived(b)! - archived(a)! || (b.verifiedAt ?? 0) - (a.verifiedAt ?? 0))[0]
}
