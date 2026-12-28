export function duration(seconds?: number | null) {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map((n) => n.toString().padStart(2, '0'))
    .join(':')
}
export function bytes(size?: number) {
  if (size == null) return '—'
  const power = Math.min(3, Math.max(0, Math.floor(Math.log2(size || 1) / 10)))
  return (size / 1024 ** power).toFixed(power ? 1 : 0) + ' ' + ['B', 'KiB', 'MiB', 'GiB'][power]
}
export const stamp = (n: number, language: string) =>
  new Date(n * 1000).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })
export const number = (n?: number | null, suffix = '', digits = 1) =>
  n == null ? '—' : n.toFixed(digits) + suffix
