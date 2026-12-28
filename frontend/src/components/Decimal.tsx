import { useId, useState } from 'react'
import { Field } from './ui'
import { useLang } from '../locales'

export function Decimal({
  label,
  value,
  change,
  preview,
  min = -10000,
  max = 10000,
  step = 'any',
  disabled = false,
}: {
  label: string
  value: number
  change: (n: number) => void
  preview?: (draft: number | undefined) => void
  min?: number
  max?: number
  step?: number | 'any'
  disabled?: boolean
}) {
  const { t, decimal } = useLang()
  const hint = useId()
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
        required
        min={min}
        max={max}
        value={shown}
        aria-invalid={!valid}
        aria-label={label}
        aria-describedby={valid ? undefined : hint}
        onChange={(e) => {
          setDraft(e.target.value)
          preview?.(e.target.validity.valid ? e.target.valueAsNumber : NaN)
        }}
        onInvalid={(e) => {
          e.preventDefault()
          e.currentTarget.focus()
        }}
        onBlur={(e) => {
          if (!valid && e.currentTarget.form) return
          if (valid && draft != null && amount !== value) change(amount)
          setDraft(undefined)
          preview?.(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          } else if (e.key === 'Escape' && draft !== undefined) {
            e.preventDefault()
            setDraft(undefined)
            preview?.(undefined)
          }
        }}
      />
      {!valid && (
        <small role="alert" id={hint}>
          {t('error.invalid')} {decimal(min)} – {decimal(max)}
        </small>
      )}
    </Field>
  )
}
