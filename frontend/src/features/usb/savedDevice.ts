import { api, ApiError } from '../../api/http'
import type { Inventory } from './survey'
import type { Stamp } from './review'

// Request a single-use ticket for the displayed selection only. A changed
// inventory requires a new review, even if it still contains just one port.
export async function savedDevice(
  { instance, epoch }: Stamp,
  generation: string | null,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ instance, epoch: String(epoch) })
  const inventory = await api<Inventory>(
    '/machine/usb/inventory?' + query,
    'GET',
    undefined,
    signal,
  )
  const saved = inventory.ports.filter((port) => port.saved === true)
  if (!generation || inventory.generation !== generation || saved.length !== 1 || !saved[0]?.ticket)
    throw new ApiError('serialReview', 409)
  return { inventory, ticket: saved[0].ticket }
}
