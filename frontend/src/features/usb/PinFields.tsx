import { Field, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { type Wiring, type offsets } from './pinForm'

export function PinFields({
  form,
  set,
  pending,
  validation,
}: {
  form: Wiring
  set: (value: Wiring) => void
  pending: boolean
  validation: ReturnType<typeof offsets>
}) {
  const { t } = useLang()
  const { lines, errors } = validation
  const fields: Array<keyof Wiring> = ['chip', 'label', ...lines]
  return (
    <section className="stack small-gap" aria-label={t('usbInputsTitle')}>
      <small>{t('usbFieldsHelp')}</small>
      <div className="form-grid">
        {fields.map((key) => {
          const error = form[key] && errors[key]
          const numeric = key !== 'chip' && key !== 'label'
          const title = t(
            key === 'chip' ? 'usbChipName' : key === 'label' ? 'usbChipLabel' : 'usbLine.' + key,
          )
          return (
            <Field label={title} key={key}>
              <input
                data-survey={key}
                aria-label={title}
                aria-invalid={!!error}
                aria-describedby={error ? 'channel-' + key : undefined}
                disabled={pending}
                inputMode={numeric ? 'numeric' : 'text'}
                required
                spellCheck={false}
                autoComplete="off"
                maxLength={numeric ? 4 : 31}
                value={form[key]}
                onChange={(e) => set({ ...form, [key]: e.target.value })}
              />
              {!!error && (
                <small id={'channel-' + key} className="pin-error">
                  {t(error)}
                </small>
              )}
            </Field>
          )
        })}
      </div>
      {!validation.values && <Notice tone="info">{t('usbPinMissing')}</Notice>}
    </section>
  )
}
