import { useState } from 'react'
import { Field } from './ui'
import { useLang } from '../locales'

export function Decimal({
  label,
  value,
  change,
  min = -10000,
  max = 10000,
  step = 'any',
  disabled = false,
}: {
  label: string
  value: number
  change: (n: number) => void
  min?: number
  max?: number
  step?: number | 'any'
  disabled?: boolean
}) {
  const { t } = useLang()
  const [draft, setDraft] = useState<string>()
  const shown = draft ?? String(+value.toFixed(5))
  const amount = Number(shown)
  const valid =
    !!shown.length &&
    Number.isFinite(amount) &&
    amount >= min &&
    amount <= max &&
    (step !== 1 || Number.isInteger(amount))
  return (
    <Field label={label}>
      <input
        type="number"
        step={step}
        disabled={disabled}
        min={min}
        max={max}
        value={shown}
        aria-invalid={!valid}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (valid && draft != null && amount !== value) change(amount)
          setDraft(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          } else if (e.key === 'Escape') setDraft(undefined)
        }}
      />
      {!valid && (
        <small role="alert">
          {t('error.invalid')} {min} – {max}
        </small>
      )}
    </Field>
  )
}
