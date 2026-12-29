import type { LabelHint, Profile } from '../../api/types'

// Only match a complete label, never a prefix, a serial bridge or part of a word.
function normalize(s: string) {
  return s.trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase()
}

export function nameplateFor(p: Profile, labels: LabelHint[]) {
  if (p.protocol === 'simulator' || p.module || p.variant || p.watts != null) return
  const maker = normalize(p.manufacturer)
  const model = normalize(p.model)
  const name = normalize(p.name)
  function exact(text: string, base: string, label: LabelHint) {
    const rating = String(label.watts)
    return (
      text === base || text === base + ' ' + rating + ' w' || text === base + ' ' + rating + 'w'
    )
  }
  const typed = labels.filter((label) =>
    exact(name, normalize(label.manufacturer + ' ' + label.model), label),
  )
  const matches = labels.filter((label) => {
    const brand = normalize(label.manufacturer)
    const series = normalize(label.model)
    const full = brand + ' ' + series
    if (typed.length && !typed.includes(label)) return false
    if (maker && maker !== brand) return false
    if (model) return exact(model, full, label) || exact(model, series, label)
    return exact(name, full, label) || (maker === brand && exact(name, series, label))
  })
  return matches.length === 1 ? matches[0] : undefined
}

export function applyLabel(p: Profile, hint: LabelHint): Profile {
  const title = hint.model + ' ' + hint.watts + ' W'
  return {
    ...p,
    manufacturer: p.manufacturer.trim() || hint.manufacturer,
    model: normalize(p.model) === normalize(hint.model) ? p.model.trim() : hint.model,
    variant: title,
    module: title,
    watts: hint.watts,
  }
}
