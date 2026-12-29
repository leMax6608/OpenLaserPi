import type { Profile } from '../api/types'

export function newLaser(): Profile {
  return {
    version: 1,
    name: '',
    manufacturer: '',
    model: '',
    variant: '',
    protocol: 'grbl',
    firmware: '',
    port: '',
    baud: 115200,
    width: null,
    height: null,
    maxFeed: null,
    maxPower: null,
    watts: null,
    module: '',
    axes: 'XY',
    zTravel: null,
    origin: 'unknown',
    xDirection: 1,
    yDirection: 1,
    notes: '',
    capabilities: {
      homing: false,
      limits: false,
      air: false,
      rotary: false,
      door: false,
      localEnable: false,
      emergencyStop: false,
    },
  }
}

export function suggestedName(p: Profile) {
  return [p.manufacturer.trim(), p.model.trim()].filter(Boolean).join(' ').slice(0, 96).trim()
}
export function namedLaser(p: Profile) {
  return p.name.trim() ? p : { ...p, name: suggestedName(p) }
}
