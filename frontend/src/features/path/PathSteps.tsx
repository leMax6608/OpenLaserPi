import { useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, Scan, X } from 'lucide-react'
import type { Preview } from '../../api/types'
import { IconButton } from '../../components/ui'
import { duration } from '../../utils/format'
import { useLang } from '../../locales'
import { ProgramSource, type SourceRecord } from './ProgramSource'
import { workPoints } from './steps'
import './steps.css'

export function PathSteps({
  report,
  index,
  cursor,
  total,
  air,
  source,
  center,
  choose,
  close,
}: {
  report: Preview
  index: number
  cursor: number
  total: number
  air: boolean
  source?: SourceRecord
  center: () => void
  choose: (x: number) => void
  close: () => void
}) {
  const { t } = useLang()
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  const trace = report.trace?.[index]
  const segment = report.segments[index]
  const step = t(report.sampled ? 'pathReduced' : 'pathSelected', { i: cursor + 1, total })
  return (
    <section ref={panel} className="steps" aria-label={t('pathOpen')}>
      <div className="row spread">
        <strong>{trace ? step : t('pathEmpty')}</strong>
        <div className="row small-gap">
          {trace && (
            <IconButton label={t('pathEndpoint')} onClick={center}>
              <Scan />
            </IconButton>
          )}
          <IconButton label={t('pathClose')} onClick={close}>
            <X />
          </IconButton>
        </div>
      </div>
      {trace && segment && (
        <>
          <div className="steps-track">
            <IconButton
              label={t('pathPrevious')}
              disabled={cursor === 0}
              onClick={() => choose(cursor - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <input
              type="range"
              min={1}
              max={total}
              step={1}
              value={cursor + 1}
              disabled={total === 1}
              aria-label={t('pathSeek')}
              aria-valuetext={step + ' · ' + t('line', { line: trace[0] })}
              onChange={(e) => choose(e.currentTarget.valueAsNumber - 1)}
            />
            <IconButton
              label={t('pathNext')}
              disabled={cursor === total - 1}
              onClick={() => choose(cursor + 1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
          <Details report={report} index={index} air={air} />
          <div className="row between small-gap">
            <small>{t('pathRead')}</small>
            {source && <ProgramSource source={source} line={trace[0]} />}
          </div>
        </>
      )}
    </section>
  )
}

function Details({ report, index, air }: { report: Preview; index: number; air: boolean }) {
  const { t, decimal } = useLang()
  const segment = report.segments[index]
  const [line, elapsed, effective, mode, motion, requested, part, parts] = report.trace![index]
  const [, , , , pct, feed, block, layer] = segment
  const [x, y, a, b] = workPoints(segment, report.offset).map(decimal)
  return (
    <div className="steps-info" aria-live="polite" aria-atomic="true">
      <div className="steps-source">
        <strong>
          G{motion} · M{mode}
        </strong>
        <span>
          {t('line', { line })} · {t('pathBlock', { n: block })}
        </span>
        {parts > 1 && <span>{t('pathArc', { i: part, n: parts })}</span>}
        {report.layers[layer] && <span>{report.layers[layer]}</span>}
      </div>
      <dl className="steps-properties">
        <div>
          <dt>{t('pathWork')}</dt>
          <dd>
            X{x} Y{y} → X{a} Y{b}
          </dd>
        </div>
        <div>
          <dt>{t(motion === 0 ? 'pathRapid' : 'pathSpeed')}</dt>
          <dd>{decimal(feed)} mm/min</dd>
        </div>
        <div>
          <dt>{t('pathRequested')}</dt>
          <dd>
            {effective ? 'S' + decimal(effective) + ' · ' + decimal(pct) + ' %' : t('pathZero')}
          </dd>
        </div>
        <div>
          <dt>{t('pathEnd')}</dt>
          <dd>
            ≈ {elapsed >= 60 ? duration(Math.round(elapsed)) : decimal(+elapsed.toFixed(3)) + ' s'}
          </dd>
        </div>
        {air && (
          <div>
            <dt>{t('air')}</dt>
            <dd>{t(requested ? 'on' : 'off')}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}
