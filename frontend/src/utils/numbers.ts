// Decimal editing accepts a single decimal mark and no grouping, units or exponent.
export function readNumber(source: string, signed = false) {
  const value = source.trim()
  if (value.startsWith('-') && !signed) return NaN
  if (!/^-?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)) return NaN
  const n = Number(value.replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}

export function plainNumber(value: number, language: string) {
  const raw = String(value)
  if (raw.includes('e') && Number.isFinite(value))
    return value.toLocaleString(language === 'de' ? 'de-DE' : 'en-US', {
      useGrouping: false,
      maximumSignificantDigits: 17,
    })
  return raw.replace('.', language === 'de' ? ',' : '.')
}
