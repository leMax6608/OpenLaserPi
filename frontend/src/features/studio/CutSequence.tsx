import { ArrowLeft, ArrowRight, ListOrdered } from 'lucide-react'
import { IconButton } from '../../components/ui'
import { useLang } from '../../locales'
import type { Design } from './model'

export interface CutStep {
  layer: string
  object: string
  contour: number
  depth: number
  passes: number
  first: number
  last: number
}

export function CutSequence({
  project,
  steps,
  index,
  choose,
  sampled,
}: {
  project: Design
  steps: CutStep[]
  index: number
  choose: (index: number) => void
  sampled: boolean
}) {
  const { t } = useLang()
  const labels = new Map(project.objects.map((o) => [o.id, o.name]))
  const step = steps[index]
  return (
    <section className="cut-sequence stack small-gap" aria-label={t('insideOrder')}>
      <label htmlFor="cut-sequence">
        <b>{t('insideOrder')}</b>
      </label>
      <div className="cut-sequence-tools">
        <IconButton label={t('insideBack')} onClick={() => choose(index - 1)} disabled={index <= 0}>
          <ArrowLeft />
        </IconButton>
        <select id="cut-sequence" value={index} onChange={(e) => choose(Number(e.target.value))}>
          <option value={-1}>{t('insidePaths', { count: steps.length })}</option>
          {steps.map((s, i) => (
            <option key={i} value={i}>
              {t('insideStep', {
                step: i + 1,
                name: labels.get(s.object) ?? '—',
                index: s.contour,
              })}
            </option>
          ))}
        </select>
        <IconButton
          label={t('insideNext')}
          onClick={() => choose(index + 1)}
          disabled={index === steps.length - 1}
        >
          <ArrowRight />
        </IconButton>
        <IconButton label={t('insideClear')} onClick={() => choose(-1)} disabled={!step}>
          <ListOrdered />
        </IconButton>
      </div>
      {step ? (
        <small role="status">
          {project.layers.find((l) => l.id === step.layer)?.name} ·{' '}
          {t('insideLevel', { depth: step.depth })} · {t('insidePass', { count: step.passes })} ·{' '}
          {t('insideRange', { first: step.first, last: step.last })}
        </small>
      ) : (
        <small>{t('insideContext')}</small>
      )}
      {step && sampled && (
        <small className="caution" role="status">
          {t('insideMissing')}
        </small>
      )}
    </section>
  )
}
