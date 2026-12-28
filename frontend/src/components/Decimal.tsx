import { useId, useState, useRef, useLayoutEffect, useContext } from 'react'
import { Field } from './ui'
import { useLang } from '../locales'
import { plainNumber, readNumber } from '../utils/numbers'
import { DecimalScope } from './decimalScope'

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
  step?: 1 | 'any'
  disabled?: boolean
}) {
  const { t, decimal, language } = useLang()
  const hint = useId()
  const input = useRef<HTMLInputElement>(null)
  const report = useContext(DecimalScope)
  const [draft, setDraft] = useState<string>()
  const whole = step === 1
  const shown = draft ?? (whole ? String(value) : plainNumber(value, language))
  const parse = (s: string) => readNumber(s, min < 0)
  const allowed = (amount: number) =>
    Number.isFinite(amount) &&
    amount >= min &&
    amount <= max &&
    (!whole || Number.isInteger(amount))
  const amount = parse(shown)
  const valid = disabled || allowed(amount)
  const error = valid ? '' : t('error.invalid') + ' ' + decimal(min) + ' – ' + decimal(max)
  useLayoutEffect(() => {
    input.current?.setCustomValidity(error)
  }, [error])
  useLayoutEffect(() => {
    if (!valid && report && input.current) return report(input.current)
  }, [valid, report])
  return (
    <Field label={label}>
      <input
        ref={input}
        type={whole ? 'number' : 'text'}
        inputMode={whole ? 'numeric' : 'decimal'}
        step={whole ? 1 : undefined}
        disabled={disabled}
        required
        min={whole ? min : undefined}
        max={whole ? max : undefined}
        value={shown}
        aria-invalid={!valid}
        aria-label={label}
        aria-describedby={valid ? undefined : hint}
        onChange={(e) => {
          const s = e.currentTarget.value
          setDraft(s)
          const next = parse(s)
          preview?.(allowed(next) ? next : NaN)
        }}
        onInvalid={(e) => {
          e.preventDefault()
          e.currentTarget.focus()
        }}
        onBlur={(e) => {
          if (!valid && (e.currentTarget.form || report)) return
          if (valid && !disabled && draft != null && amount !== value) change(amount)
          setDraft(undefined)
          preview?.(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (valid) e.currentTarget.blur()
          } else if (e.key === 'Escape' && draft !== undefined) {
            e.preventDefault()
            setDraft(undefined)
            preview?.(undefined)
          }
        }}
      />
      {!valid && (
        <small role="alert" id={hint}>
          {error}
        </small>
      )}
    </Field>
  )
}
