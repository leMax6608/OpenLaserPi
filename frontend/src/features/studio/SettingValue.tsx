import { Field } from '../../components/ui'
import { useLang } from '../../locales'
import { numeric, stockNumber } from './materials'

export function SettingValue({
  label,
  value,
  min,
  max,
  integer = false,
  update,
  placeholder,
}: {
  label: string
  value: string
  min: number
  max: number
  integer?: boolean
  update: (s: string) => void
  placeholder?: string
}) {
  const amount = numeric(value)
  const { t, language } = useLang()
  const invalid =
    !!value && !(amount >= min && amount <= max && (!integer || Number.isInteger(amount)))
  return (
    <Field label={label}>
      <input
        required
        inputMode={integer ? 'numeric' : 'decimal'}
        value={value}
        placeholder={placeholder}
        maxLength={14}
        aria-invalid={invalid}
        onChange={(event) => update(event.target.value)}
      />
      {invalid && (
        <small className="caution" role="alert">
          {t('stockLimit', {
            min: stockNumber(min, language),
            max: stockNumber(Math.floor(max * 10000) / 10000, language),
          })}
        </small>
      )}
    </Field>
  )
}
