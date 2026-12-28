import type { Entry, Machine, Profile } from '../../api/types'
import {
  compatible,
  copySettings,
  newProcess,
  type Design,
  type Layer,
  type MachineBinding,
  type Operation,
  type Process,
  type Recipe,
  type Summary,
} from './model'

export function selectedBinding(m: Machine): MachineBinding {
  return { revision: m.revision, profileDigest: m.profileDigest }
}
export function fitsMachine(p: Pick<Design, 'machineId' | 'machineBinding'>, m: Machine) {
  if (p.machineId !== m.profileId) return false
  if (!p.machineBinding) return m.simulation
  return (
    p.machineBinding.revision === m.revision && p.machineBinding.profileDigest === m.profileDigest
  )
}
export function fitsSummary(p: Summary, m: Machine) {
  return fitsMachine(
    {
      machineId: p.machineId,
      machineBinding:
        p.machineRevision && p.profileDigest
          ? { revision: p.machineRevision, profileDigest: p.profileDigest }
          : null,
    },
    m,
  )
}

// GRBL can report different maximum feed rates for X and Y. Studio uses
// the same lower ceiling as the live, direction-independent preflight.
export function activeProfile(m: Machine): Profile {
  const limit = !m.simulation && m.usb?.active ? m.usb.feedLimit : null
  return limit != null && m.profile.maxFeed != null && limit < m.profile.maxFeed
    ? { ...m.profile, maxFeed: limit }
    : m.profile
}

type Slot = 'cut' | 'engrave' | 'override'
export interface Destination {
  key: string
  layer: Layer
  slot: Slot
  operation: Operation
  sources: Process[]
  count: number
}
function slotKey(layer: string, slot: Slot, op: Operation) {
  return [layer, slot, op].join(':')
}
export function destinations(project: Design) {
  const outputs: Destination[] = []
  for (const layer of project.layers) {
    const members = project.objects.filter((o) => o.layer === layer.id)
    const inherited = members.filter((o) => !o.override).length
    for (const slot of ['cut', 'engrave'] as const) {
      const p = layer[slot]
      outputs.push({
        key: slotKey(layer.id, slot, p.operation),
        layer,
        slot,
        operation: p.operation,
        sources: [p],
        count: slot === layer.process ? inherited : 0,
      })
    }
    const overrides = new Map<Operation, Process[]>()
    for (const obj of members) {
      const s = obj.override
      if (!s) continue
      if (!overrides.has(s.operation)) overrides.set(s.operation, [])
      overrides.get(s.operation)!.push(s)
    }
    for (const [operation, sources] of overrides) {
      outputs.push({
        key: slotKey(layer.id, 'override', operation),
        layer,
        slot: 'override',
        operation,
        sources,
        count: sources.length,
      })
    }
  }
  return outputs
}
export function matchingPresets(m: Machine, recipes: Entry<Recipe>[]) {
  const profile = activeProfile(m)
  return recipes.filter(
    ({ data: r }) =>
      compatible(r.settings, profile, m.profileId, m.revision) &&
      (m.simulation || (r.status !== 'illustrative' && r.settings.profileId === m.profileId)),
  )
}
export const recipeKey = (r: Entry<Recipe>) => r.id + ':' + r.revision

export function resetSettings(operation: Operation, m: Machine): Process {
  const zero = newProcess(operation)
  return {
    ...zero,
    profileId: m.profileId,
    profileRevision: m.revision,
    speed: Math.min(zero.speed, activeProfile(m).maxFeed ?? zero.speed),
  }
}

// Rebuild both families and all object overrides, even on hidden layers.
// Clearing an override would silently inherit a powered layer setting.
export function copyToTarget(
  project: Design,
  name: string,
  m: Machine,
  choices: ReadonlyMap<string, string>,
  recipes: Entry<Recipe>[],
): Design | undefined {
  const eligible = new Map(matchingPresets(m, recipes).map((r) => [recipeKey(r), r]))
  const settings = new Map<string, Process>()
  for (const d of destinations(project)) {
    const selected = choices.get(d.key)
    if (selected) {
      const r = eligible.get(selected)
      if (!r || r.data.settings.operation !== d.operation) return
      settings.set(d.key, copySettings(r.data, r))
    } else {
      settings.set(d.key, resetSettings(d.operation, m))
    }
  }
  return {
    ...project,
    name,
    machineId: m.profileId,
    machineBinding: selectedBinding(m),
    layers: project.layers.map((layer) => ({
      ...layer,
      cut: settings.get(slotKey(layer.id, 'cut', 'cut'))!,
      engrave: settings.get(slotKey(layer.id, 'engrave', layer.engrave.operation))!,
    })),
    objects: project.objects.map((o) =>
      o.override
        ? { ...o, override: settings.get(slotKey(o.layer, 'override', o.override.operation))! }
        : o,
    ),
  }
}
