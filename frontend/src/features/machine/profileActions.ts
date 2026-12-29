import { api, post } from '../../api/http'
import type { Machine, Profile, Entry } from '../../api/types'
import type { Stamp } from '../usb/review'
import { canSelect } from './profileDraft'

export function canRevise(m: Machine) {
  return !m.simulation && m.profileBuiltin === false && m.state === 'disconnected' && canSelect(m)
}

export function selectProfile(row: Entry<Profile>, stamp: Stamp) {
  const params = new URLSearchParams({
    revision: String(row.revision),
    epoch: String(stamp.epoch),
    instance: stamp.instance,
  })
  return post('/profiles/' + row.id + '/select?' + params)
}

export function updateProfile(row: Entry<Profile>, data: Profile) {
  return api('/profiles/' + row.id + '?revision=' + row.revision, 'PUT', data)
}

export function reviseLaser(id: string, revision: number, stamp: Stamp, profile: Profile) {
  return api('/profiles/' + id + '/selected?revision=' + revision, 'PUT', { ...stamp, profile })
}
