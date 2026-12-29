export function duration(seconds?: number | null) {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map((n) => n.toString().padStart(2, '0'))
    .join(':')
}
export function formatUptime(seconds: number | null | undefined, language: string) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400)
  if (days < 1) return duration(seconds)
  const unit = new Intl.NumberFormat(language, { style: 'unit', unit: 'day', unitDisplay: 'long' })
  return unit.format(days) + ' · ' + duration(seconds % 86400)
}

export const stamp = (n: number, language: string) =>
  new Date(n * 1000).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })

// Keep localized readouts distinct from canonical numbers in G-code, JSON,
// editable number inputs and exported CSV data. Avoid grouping axis positions.
export function measurements(language: string) {
  const separator =
    new Intl.NumberFormat(language).formatToParts(1.5).find((part) => part.type === 'decimal')
      ?.value ?? '.'
  const decimal = (n: number) => String(n).replace('.', separator)
  const number = (n?: number | null, suffix = '', digits = 1) =>
    n == null || !Number.isFinite(n) ? '—' : n.toFixed(digits).replace('.', separator) + suffix
  const bytes = (size?: number) => {
    if (size == null || size < 0 || !Number.isFinite(size)) return '—'
    const power = Math.min(3, Math.max(0, Math.floor(Math.log2(size || 1) / 10)))
    return number(size / 1024 ** power, ' ' + ['B', 'KiB', 'MiB', 'GiB'][power], power ? 1 : 0)
  }
  return { number, decimal, bytes }
}
