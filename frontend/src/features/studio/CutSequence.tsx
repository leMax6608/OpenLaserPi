import { useState, useEffect } from 'react'
import { ArrowLeft, ArrowRight, ListOrdered, Play, Pause } from 'lucide-react'
import { Button, IconButton } from '../../components/ui'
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
  disabled,
}: {
  project: Design
  steps: CutStep[]
  index: number
  choose: (index: number) => void
  sampled: boolean
  disabled: boolean
}) {
  const { t } = useLang()
  const labels = new Map(project.objects.map((o) => [o.id, o.name]))
  const step = steps[index]
  const [playing, play] = useState(false)
  const select = (next: number) => {
    play(false)
    choose(next)
  }
  useEffect(() => {
    if (!playing) return
    if (disabled || index >= steps.length - 1 || document.hidden) {
      play(false)
      return
    }
    const stop = () => play(false)
    document.addEventListener('visibilitychange', stop)
    const timer = window.setTimeout(() => {
      if (!document.hidden) choose(index + 1)
    }, 1000)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [playing, disabled, index, choose, steps.length])
  return (
    <section className="cut-sequence stack small-gap" aria-label={t('insideOrder')}>
      <label htmlFor="cut-sequence">
        <b>{t('insideOrder')}</b>
      </label>
      <div className="cut-sequence-tools">
        <IconButton label={t('insideBack')} onClick={() => select(index - 1)} disabled={index <= 0}>
          <ArrowLeft />
        </IconButton>
        <select id="cut-sequence" value={index} onChange={(e) => select(Number(e.target.value))}>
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
          onClick={() => select(index + 1)}
          disabled={index === steps.length - 1}
        >
          <ArrowRight />
        </IconButton>
        <IconButton label={t('insideClear')} onClick={() => select(-1)} disabled={!step}>
          <ListOrdered />
        </IconButton>
      </div>
      <div className="row">
        <Button
          disabled={disabled || steps.length < 2}
          onClick={() => {
            if (!playing && (index < 0 || index === steps.length - 1)) choose(0)
            play(!playing)
          }}
        >
          {playing ? <Pause /> : <Play />}
          {t(playing ? 'cutPause' : 'cutPlay')}
        </Button>
        <small>{t('cutLabelsHelp')}</small>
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
