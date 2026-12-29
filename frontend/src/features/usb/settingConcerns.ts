// Never render arbitrary keys, messages or device strings. A survey already
// carries numeric values. Other contexts carry only a list of register IDs.
const fields: Record<string, number[]> = {
  missing: [3, 10, 13, 20, 21, 22, 23, 27, 30, 31, 32, 100, 101, 110, 111, 120, 121, 130, 131],
  units: [13],
  status: [10],
  laser: [32],
  minimum: [31],
  scale: [30],
  switches: [20, 21, 22],
  soft: [20, 22],
  direction: [3, 23],
  pullOff: [27],
  steps: [100, 101],
  feed: [110, 111],
  acceleration: [120, 121],
  travel: [130, 131],
  profileScale: [30],
  profileHoming: [22],
  profileLimits: [21, 22],
  profileWidth: [130],
  profileHeight: [131],
  profileFeed: [110, 111],
  window: [130, 131],
}

export function settingIssues(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  return Object.entries(fields).flatMap(([reason, allowed]) => {
    const incoming = (value as Record<string, unknown>)[reason]
    if (
      !Array.isArray(incoming) ||
      !incoming.length ||
      incoming.length > allowed.length ||
      incoming.some((id) => !allowed.includes(id)) ||
      new Set(incoming).size !== incoming.length
    )
      return []
    return [{ reason, ids: allowed.filter((id) => incoming.includes(id)) }]
  })
}
