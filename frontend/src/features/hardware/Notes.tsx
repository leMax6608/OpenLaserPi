import { ExternalLink } from 'lucide-react'
import { Field, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { counts, distance, groups, statuses, type Draft, type Frame, type Result } from './model'

type Props = { draft: Draft; update: (next: Draft) => void; locked: boolean }

export function Equipment({ draft, update, locked, frames }: { frames: Frame[] } & Props) {
  const { t, decimal } = useLang()
  return (
    <div className="stack">
      <p>{t('hwIntro')}</p>
      <div className="form-grid">
        {(
          [
            ['variant', 'variant'],
            ['module', 'module'],
            ['board', 'hwBoard'],
            ['frame', 'hwFrame'],
          ] as const
        ).map(([field, label]) => (
          <Field key={field} label={t(label)}>
            <input
              readOnly={locked}
              maxLength={120}
              value={draft[field]}
              onChange={(event) => update({ ...draft, [field]: event.target.value })}
            />
          </Field>
        ))}
        {(['width', 'height'] as const).map((field) => {
          const invalid = Number.isNaN(distance(draft[field]))
          const label = t(field === 'width' ? 'hwTravelX' : 'hwTravelY')
          return (
            <Field key={field} label={label}>
              <input
                readOnly={locked}
                maxLength={16}
                aria-label={label}
                aria-invalid={invalid}
                value={draft[field]}
                inputMode="decimal"
                onChange={(event) => update({ ...draft, [field]: event.target.value })}
              />
              {invalid && (
                <small role="alert" className="caution">
                  {t('hwInputRange')}
                </small>
              )}
            </Field>
          )
        })}
      </div>
      {frames.length > 0 && (
        <details className="hardware-sources">
          <summary>{t('hwSources')}</summary>
          <p>{t('hwNominal')}</p>
          {frames.map((frame) => (
            <a target="_blank" rel="noopener noreferrer" key={frame.id} href={frame.url}>
              <span>
                {frame.name} · {decimal(frame.watts)} W
              </span>
              <span>
                {decimal(frame.width)} × {decimal(frame.height)} mm
              </span>
              <ExternalLink aria-hidden />
            </a>
          ))}
        </details>
      )}
      <Field label={t('hwDocuments')}>
        <input
          maxLength={500}
          readOnly={locked}
          value={draft.source}
          onChange={(e) => update({ ...draft, source: e.target.value })}
        />
      </Field>
      <Field label={t('hwObservations')} help={t('hwPrivacy')}>
        <textarea
          rows={3}
          maxLength={2400}
          readOnly={locked}
          value={draft.observations}
          onChange={(e) => update({ ...draft, observations: e.target.value })}
        />
      </Field>
    </div>
  )
}

export function Checklist({ draft, update, locked }: Props) {
  const { t, language } = useLang()
  const guide = language === 'de' ? 'de/hardware.md' : 'hardware/validation.md'
  return (
    <div className="stack">
      <div className="row between">
        <strong>{t('hwCounts', counts(draft.checks))}</strong>
        <a
          target="_blank"
          rel="noopener noreferrer"
          href={'https://github.com/leMax6608/OpenLaserPi/blob/main/docs/' + guide}
        >
          {t('hwHelp')} <ExternalLink aria-hidden />
        </a>
      </div>
      <Notice>{t('hwNoApproval')}</Notice>
      {Object.entries(groups).map(([group, items], index) => (
        <section key={group} className="hardware-checks">
          <h3>
            {index + 1} · {t('hwSection.' + group)}
          </h3>
          {items.map((item) => (
            <label key={item} className={'hardware-item ' + draft.checks[item]}>
              <span>{t('hwCheck.' + item)}</span>
              <select
                disabled={locked}
                value={draft.checks[item]}
                onChange={(e) =>
                  update({
                    ...draft,
                    checks: { ...draft.checks, [item]: e.currentTarget.value as Result },
                  })
                }
              >
                {Object.entries(statuses).map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </section>
      ))}
    </div>
  )
}
