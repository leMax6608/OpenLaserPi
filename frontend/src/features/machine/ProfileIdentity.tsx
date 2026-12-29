import { Field } from '../../components/ui'
import { useLang } from '../../locales'
import type { Profile } from '../../api/types'
import { suggestedName } from '../newLaser'

export function ProfileIdentity({
  data,
  update,
  errors,
  suggest = false,
  fields = ['manufacturer', 'model', 'name'],
}: {
  data: Profile
  update: (p: Profile) => void
  errors?: Partial<Record<keyof Profile, string>>
  suggest?: boolean
  fields?: ('manufacturer' | 'model' | 'name')[]
}) {
  const { t } = useLang()
  return (
    <div className="form-grid">
      {fields.map((field) => {
        const auto = suggest && field === 'name'
        const error = errors?.[field]
        return (
          <Field key={field} label={t(field)}>
            <input
              name={field}
              required={!auto}
              placeholder={auto ? suggestedName(data) || t('profileSuggest') : undefined}
              maxLength={96}
              aria-label={t(field)}
              aria-invalid={!!error}
              aria-describedby={error ? 'profile-error-' + field : undefined}
              value={data[field]}
              onChange={(e) => update({ ...data, [field]: e.target.value })}
            />
            {error && (
              <small id={'profile-error-' + field} className="profile-error">
                {error}
              </small>
            )}
          </Field>
        )
      })}
    </div>
  )
}
